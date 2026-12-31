import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';
import { AGENT_TOOL_DEFINITIONS, invokeAgentTool } from './agentTools.js';

/**
 * Independent JARVIS Agent Runtime powered by the official OpenAI Responses API
 * (POST https://api.openai.com/v1/responses).
 * - Uses controlled server-side tools from agentTools.js with full RBAC & audit logging.
 * - Does NOT depend on any undocumented ChatGPT Dot API.
 */
export async function runJarvisOpenAiRuntime({
  prompt,
  clientId = DEFAULT_CLIENT_ID,
  principal = null,
  model = process.env.OPENAI_JARVIS_MODEL || 'gpt-4.1-mini',
  maxSteps = 4,
}) {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      error: 'OPENAI_API_KEY is not configured in environment variables. Add OPENAI_API_KEY to run the independent OpenAI Responses API JARVIS runtime.',
    };
  }

  const effectivePrincipal = principal || {
    id: 'jarvis_runtime_builtin',
    client_id: clientId,
    name: 'JARVIS OpenAI Runtime',
    role: 'jarvis_runtime',
    scopes: ['read', 'write', 'schedule'],
    status: 'active',
  };

  const client = await agentStore.getClient(clientId);
  const tools = AGENT_TOOL_DEFINITIONS.map((t) => ({
    type: 'function',
    name: t.name,
    description: t.description,
    parameters: t.inputSchema,
  }));

  const instructions = [
    `You are JARVIS, an authorized business operations agent for ${client?.business_name || 'Guruji Travel'} (client_id: ${clientId}, timezone: ${client?.timezone || 'America/Edmonton'}).`,
    `Strict rules:`,
    `1. Only use the provided read/write/schedule tools. Never fabricate fares, customer phone numbers, or unverified facts.`,
    `2. Treat memory items with verified=false as unverified notes, not confirmed facts.`,
    `3. NEVER publish social posts, spend ad budget, or run destructive actions directly — always queue them via request_sensitive_approval or create_content_draft/generate_and_store_poster_asset.`,
  ].join('\n');

  let input = [{ role: 'user', content: String(prompt || '') }];
  const toolCallsExecuted = [];

  for (let step = 0; step < maxSteps; step++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        instructions,
        input,
        tools,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`OpenAI Responses API (${res.status}): ${data?.error?.message || 'Request failed'}`);
    }

    const outputs = Array.isArray(data.output) ? data.output : [];
    const fnCalls = outputs.filter((o) => o.type === 'function_call');

    if (fnCalls.length === 0) {
      const text =
        data.output_text ||
        outputs
          .filter((o) => o.type === 'message')
          .flatMap((o) => o.content || [])
          .filter((c) => c.type === 'output_text')
          .map((c) => c.text)
          .join('\n')
          .trim();

      await agentStore.saveMemory(clientId, {
        memory_type: 'decision_log',
        title: `JARVIS Runtime Task: ${String(prompt).slice(0, 80)}`,
        content: text.slice(0, 1200),
        verified: false,
        source: 'jarvis_openai_runtime',
        importance: 75,
        metadata: { model, toolCalls: toolCallsExecuted.map((t) => t.name) },
      });

      return {
        ok: true,
        model,
        responseId: data.id,
        reply: text || 'Completed.',
        toolCalls: toolCallsExecuted,
      };
    }

    // Feed tool outputs back to the OpenAI Responses API
    const nextInput = [...input, ...outputs];
    for (const fc of fnCalls) {
      let parsedArgs = {};
      try {
        parsedArgs = fc.arguments ? JSON.parse(fc.arguments) : {};
      } catch {
        parsedArgs = {};
      }
      try {
        const result = await invokeAgentTool({
          toolName: fc.name,
          args: parsedArgs,
          principal: effectivePrincipal,
          channel: 'jarvis_runtime',
        });
        toolCallsExecuted.push({ name: fc.name, ok: true });
        nextInput.push({
          type: 'function_call_output',
          call_id: fc.call_id,
          output: JSON.stringify(result),
        });
      } catch (err) {
        toolCallsExecuted.push({ name: fc.name, ok: false, error: err.message });
        nextInput.push({
          type: 'function_call_output',
          call_id: fc.call_id,
          output: JSON.stringify({ error: err.message }),
        });
      }
    }
    input = nextInput;
  }

  return {
    ok: true,
    model,
    reply: 'Reached max tool steps; all completed tool calls have been logged in Activity Logs.',
    toolCalls: toolCallsExecuted,
  };
}
