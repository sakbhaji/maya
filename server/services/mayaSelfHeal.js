import crypto from 'crypto';
import {
  config,
  isGeminiConfigured,
  isGitHubConfigured,
  isMetaAIConfigured,
  isVercelConfigured,
} from '../config.js';
import { supabase } from '../supabaseClient.js';
import { writeMemory } from './mayaMemory.js';

const HTTP_TIMEOUT_MS = 10000;
const PROTECTED_FILES = new Set([
  'server/services/mayaPolicy.js',
  'server/services/mayaSelfHeal.js',
  'server/config.js',
  'server/middleware/authGuard.js',
  'server/services/agentAuth.js',
  'server/services/agentStore.js',
  'server/routes/mcp.js',
  'server/routes/whatsapp.js',
]);

async function fetchWithTimeout(fetchFn, url, options = {}, timeoutMs = HTTP_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strict file allowlist: MAYA may only propose patches inside `server/*.js`,
 * never the live dashboard UI (`src/`), `.env`, `package.json`, or her own safety guardrails.
 */
export function isAllowedSelfHealPath(filePath = '') {
  const clean = String(filePath || '').trim().replace(/^\/+/, '');
  if (!clean || clean.includes('..')) return false;
  if (!/^server\/[a-zA-Z0-9_/-]+\.js$/.test(clean)) return false;
  if (PROTECTED_FILES.has(clean)) return false;
  return true;
}

function githubHeaders() {
  return {
    Authorization: `Bearer ${config.githubToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'MAYA-SelfHeal-Agent',
  };
}

async function githubRequest(path, { method = 'GET', body = null, fetchFn = fetch } = {}) {
  if (!isGitHubConfigured) {
    throw new Error('GITHUB_TOKEN is not configured in environment variables.');
  }
  const repo = config.githubRepo || 'sakbhaji/maya';
  const url = `https://api.github.com/repos/${repo}${path}`;
  const res = await fetchWithTimeout(fetchFn, url, {
    method,
    headers: githubHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `GitHub API HTTP ${res.status}`);
  }
  return data;
}

/**
 * Fetch recent runtime/build errors from Vercel API (if configured)
 * plus recent failed Meta/Social tasks from Supabase as an always-on fallback.
 */
export async function fetchRecentVercelErrors({ limit = 12, fetchFn = fetch } = {}) {
  const cap = Math.max(1, Math.min(30, Number(limit) || 12));
  const vercelErrors = [];
  let latestDeployment = null;
  let vercelWarning = null;

  if (isVercelConfigured) {
    try {
      const teamQuery = config.vercelTeamId ? `&teamId=${encodeURIComponent(config.vercelTeamId)}` : '';
      const depUrl = `https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(
        config.vercelProjectId
      )}&limit=2${teamQuery}`;
      const depRes = await fetchWithTimeout(fetchFn, depUrl, {
        headers: { Authorization: `Bearer ${config.vercelToken}` },
      });
      const depJson = await depRes.json().catch(() => ({}));
      if (!depRes.ok) {
        vercelWarning = depJson?.error?.message || `Vercel deployments HTTP ${depRes.status}`;
      } else {
        const dep = (depJson.deployments || [])[0] || null;
        if (dep) {
          latestDeployment = {
            uid: dep.uid,
            url: dep.url ? `https://${dep.url}` : null,
            state: dep.readyState || dep.state || 'UNKNOWN',
            createdAt: dep.createdAt ? new Date(dep.createdAt).toISOString() : null,
            commit: dep.meta?.githubCommitSha?.slice(0, 7) || null,
            commitMessage: dep.meta?.githubCommitMessage || null,
          };

          const evUrl = `https://api.vercel.com/v3/deployments/${encodeURIComponent(
            dep.uid
          )}/events?limit=80${teamQuery}`;
          const evRes = await fetchWithTimeout(fetchFn, evUrl, {
            headers: { Authorization: `Bearer ${config.vercelToken}` },
          });
          const evJson = await evRes.json().catch(() => []);
          const events = Array.isArray(evJson) ? evJson : evJson.events || [];
          for (const ev of events) {
            const text = String(ev?.payload?.text || ev?.text || '').trim();
            const isErr =
              ev?.type === 'stderr' ||
              ev?.type === 'error' ||
              /\b(error|exception|failed|unhandled|typeerror|referenceerror|syntaxerror)\b/i.test(text);
            if (isErr && text) {
              vercelErrors.push({
                source: 'vercel',
                ts: ev.created ? new Date(ev.created).toISOString() : null,
                message: text.slice(0, 300),
              });
            }
          }
        }
      }
    } catch (err) {
      vercelWarning = err.message;
    }
  } else {
    vercelWarning = 'VERCEL_TOKEN / VERCEL_PROJECT_ID not configured yet (showing Supabase errors only).';
  }

  const supabaseErrors = [];
  if (supabase) {
    try {
      const { data } = await supabase
        .from('meta_reply_logs')
        .select('channel, error_message, created_at')
        .eq('status', 'failed')
        .order('created_at', { ascending: false })
        .limit(cap);
      for (const row of data || []) {
        supabaseErrors.push({
          source: `supabase:${row.channel || 'social'}`,
          ts: row.created_at,
          message: String(row.error_message || 'Unknown failure').slice(0, 300),
        });
      }
    } catch {
      // non-blocking
    }
  }

  return {
    ok: true,
    vercelConfigured: isVercelConfigured,
    githubConfigured: isGitHubConfigured,
    latestDeployment,
    vercelWarning,
    errors: [...vercelErrors.slice(0, cap), ...supabaseErrors.slice(0, cap)].slice(0, cap),
  };
}

export async function getGitHubFile(filePath, ref = config.githubBaseBranch || 'main', fetchFn = fetch) {
  const clean = String(filePath || '').trim().replace(/^\/+/, '');
  const encodedPath = clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const data = await githubRequest(`/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`, { fetchFn });
  const content = Buffer.from(String(data.content || ''), 'base64').toString('utf8');
  return { path: data.path, sha: data.sha, content };
}

function extractJsonObject(raw = '') {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI did not return a valid JSON patch object.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

async function generateMinimalPatchWithAI({ filePath, fileContent, errorSummary, fetchFn = fetch }) {
  const systemPrompt = `You are MAYA's senior Node.js self-healing engineer for Guruji Travel.
Given a backend JS file and a reported error/bug, produce the SMALLEST safe fix as a strict JSON object with keys:
- "diagnosis": short 1-sentence root cause
- "summary": short 1-sentence description of the fix (used in PR title/body)
- "find": EXACT verbatim substring from the file (3 to 25 lines) that uniquely matches once
- "replace": replacement code for that exact substring

RULES:
1. Return ONLY raw JSON (no prose outside JSON).
2. Keep existing exports, routes, and behavior intact.
3. Never hardcode API keys, tokens, or secrets.
4. Ensure valid ESM JavaScript syntax.`;

  const userPrompt = `File: ${filePath}
Reported Error / Issue:
${errorSummary}

Current File Content:
\`\`\`js
${fileContent.slice(0, 24000)}
\`\`\``;

  if (isMetaAIConfigured) {
    try {
      const res = await fetchWithTimeout(
        fetchFn,
        `${config.metaAiBaseUrl}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.metaAiApiKey}`,
          },
          body: JSON.stringify({
            model: config.metaAiModel,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.15,
            max_tokens: 1400,
          }),
        },
        15000
      );
      if (res.ok) {
        const json = await res.json();
        const content = json.choices?.[0]?.message?.content;
        if (content) return extractJsonObject(content);
      }
    } catch {
      // fall through to Gemini
    }
  }

  if (isGeminiConfigured) {
    const model = config.geminiModel || 'gemini-3.5-flash-lite';
    const key = encodeURIComponent(config.geminiApiKey);
    const url = config.geminiApiKey.startsWith('AQ.')
      ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const res = await fetchWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.15, maxOutputTokens: 1400 },
        }),
      },
      15000
    );
    if (res.ok) {
      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => p.text)
        .map((p) => p.text)
        .join(' ');
      if (text.trim()) return extractJsonObject(text);
    }
  }

  throw new Error('No AI provider returned a valid patch.');
}

/**
 * Diagnose a backend issue, create a safe `maya-fix/*` branch, commit the minimal patch,
 * open a GitHub Pull Request (NEVER pushes directly to `main`), and log a pending owner approval.
 */
export async function diagnoseAndProposeFix({
  targetFile,
  errorSummary = '',
  requestedBy = 'owner',
  fetchFn = fetch,
} = {}) {
  if (!isGitHubConfigured) {
    return {
      ok: false,
      error: 'GITHUB_TOKEN is not configured yet. Add GITHUB_TOKEN in Vercel Environment Variables first.',
    };
  }

  const cleanPath = String(targetFile || '').trim().replace(/^\/+/, '');
  if (!isAllowedSelfHealPath(cleanPath)) {
    return {
      ok: false,
      error: `Self-heal blocked by guardrail: "${cleanPath}" is outside allowed backend files (server/*.js, excluding policy/config).`,
    };
  }

  let issueText = String(errorSummary || '').trim();
  if (!issueText) {
    const logs = await fetchRecentVercelErrors({ limit: 5, fetchFn });
    if (logs.errors.length === 0) {
      return {
        ok: false,
        error: 'No errorSummary provided and no recent errors found in logs.',
      };
    }
    issueText = logs.errors.map((e) => `[${e.source}] ${e.message}`).join('\n');
  }

  const baseBranch = config.githubBaseBranch || 'main';
  const fileData = await getGitHubFile(cleanPath, baseBranch, fetchFn);
  const patch = await generateMinimalPatchWithAI({
    filePath: cleanPath,
    fileContent: fileData.content,
    errorSummary: issueText,
    fetchFn,
  });

  const findStr = String(patch.find || '');
  const replaceStr = String(patch.replace ?? '');
  if (!findStr || findStr === replaceStr) {
    return { ok: false, error: 'AI did not produce a non-empty code change.' };
  }

  const firstIdx = fileData.content.indexOf(findStr);
  const lastIdx = fileData.content.lastIndexOf(findStr);
  if (firstIdx === -1) {
    return { ok: false, error: 'AI patch target snippet did not match current file content.' };
  }
  if (firstIdx !== lastIdx) {
    return { ok: false, error: 'AI patch target snippet matched multiple places; aborted for safety.' };
  }

  const updatedContent =
    fileData.content.slice(0, firstIdx) + replaceStr + fileData.content.slice(firstIdx + findStr.length);

  // 1. Create a new branch from baseBranch HEAD
  const refData = await githubRequest(`/git/ref/heads/${encodeURIComponent(baseBranch)}`, { fetchFn });
  const baseSha = refData?.object?.sha;
  if (!baseSha) throw new Error(`Could not resolve HEAD SHA for ${baseBranch}`);

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const branchName = `maya-fix/${stamp}-${crypto.randomBytes(2).toString('hex')}`;
  await githubRequest('/git/refs', {
    method: 'POST',
    body: { ref: `refs/heads/${branchName}`, sha: baseSha },
    fetchFn,
  });

  // 2. Commit patched file onto the new branch
  const encodedPath = cleanPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const summary = String(patch.summary || `Fix issue in ${cleanPath}`).slice(0, 120);
  const diagnosis = String(patch.diagnosis || issueText).slice(0, 300);

  await githubRequest(`/contents/${encodedPath}`, {
    method: 'PUT',
    body: {
      message: `fix(maya-self-heal): ${summary}`,
      content: Buffer.from(updatedContent, 'utf8').toString('base64'),
      sha: fileData.sha,
      branch: branchName,
    },
    fetchFn,
  });

  // 3. Open GitHub Pull Request against baseBranch (Vercel automatically creates a Preview deploy)
  const pr = await githubRequest('/pulls', {
    method: 'POST',
    body: {
      title: `[MAYA Self-Heal] ${summary}`,
      head: branchName,
      base: baseBranch,
      body: [
        '### MAYA Autonomous Self-Heal Proposal',
        `**Target File:** \`${cleanPath}\``,
        `**Diagnosis:** ${diagnosis}`,
        `**Requested By:** ${requestedBy}`,
        '',
        '> Reply **MERGE PR #<number>** on WhatsApp Boss Mode after reviewing this PR / Vercel Preview to deploy live.',
      ].join('\n'),
    },
    fetchFn,
  });

  // 4. Record pending approval in Supabase `maya_approvals`
  if (supabase && pr?.number) {
    try {
      await supabase.from('maya_approvals').insert({
        id: `apr_pr_${pr.number}_${Date.now().toString(36)}`,
        tool: 'merge_github_pr',
        args_json: { prNumber: pr.number, branch: branchName, targetFile: cleanPath },
        objective: summary,
        reason: diagnosis,
        evidence_json: { prUrl: pr.html_url, errorSummary: issueText.slice(0, 500) },
        status: 'pending',
        idempotency_key: `maya_pr_${pr.number}`,
      });
    } catch {
      // non-blocking
    }
  }

  return {
    ok: true,
    prNumber: pr.number,
    prUrl: pr.html_url,
    branch: branchName,
    targetFile: cleanPath,
    diagnosis,
    summary,
  };
}

export async function listOpenSelfHealPRs({ fetchFn = fetch } = {}) {
  if (!isGitHubConfigured) {
    return { ok: false, error: 'GITHUB_TOKEN is not configured.', prs: [] };
  }
  const pulls = await githubRequest('/pulls?state=open&per_page=20', { fetchFn });
  const mayaPrs = (Array.isArray(pulls) ? pulls : [])
    .filter((p) => String(p.head?.ref || '').startsWith('maya-fix/'))
    .map((p) => ({
      number: p.number,
      title: p.title,
      url: p.html_url,
      branch: p.head?.ref,
      createdAt: p.created_at,
    }));
  return { ok: true, count: mayaPrs.length, prs: mayaPrs };
}

export async function mergeSelfHealPR(prNumber, { approvedBy = 'Pankaj Ji', fetchFn = fetch } = {}) {
  const num = Number(prNumber);
  if (!Number.isInteger(num) || num <= 0) {
    return { ok: false, error: 'Valid numeric PR number is required.' };
  }
  if (!isGitHubConfigured) {
    return { ok: false, error: 'GITHUB_TOKEN is not configured.' };
  }

  const pr = await githubRequest(`/pulls/${num}`, { fetchFn });
  if (pr.state !== 'open') {
    return { ok: false, error: `PR #${num} is not open (state: ${pr.state}).` };
  }
  if (!String(pr.head?.ref || '').startsWith('maya-fix/')) {
    return { ok: false, error: `Guardrail: PR #${num} is not a maya-fix/* self-heal branch.` };
  }

  const merged = await githubRequest(`/pulls/${num}/merge`, {
    method: 'PUT',
    body: {
      merge_method: 'squash',
      commit_title: `${pr.title} (#${num})`,
    },
    fetchFn,
  });

  if (supabase) {
    try {
      await supabase
        .from('maya_approvals')
        .update({
          status: 'executed',
          result_json: { merged: true, sha: merged.sha, approvedBy },
          updated_at: new Date().toISOString(),
        })
        .eq('idempotency_key', `maya_pr_${num}`);
    } catch {
      // non-blocking
    }
  }

  await writeMemory({
    category: 'decision',
    scope: 'business',
    text: `Merged MAYA Self-Heal PR #${num} (${pr.title}) approved by ${approvedBy}.`,
    source: approvedBy,
    importance: 85,
    verified: true,
  });

  return {
    ok: true,
    prNumber: num,
    merged: Boolean(merged.merged),
    sha: merged.sha || null,
    prUrl: pr.html_url,
    title: pr.title,
  };
}

export async function closeSelfHealPR(prNumber, { reason = 'Rejected by owner', fetchFn = fetch } = {}) {
  const num = Number(prNumber);
  if (!Number.isInteger(num) || num <= 0) {
    return { ok: false, error: 'Valid numeric PR number is required.' };
  }
  if (!isGitHubConfigured) {
    return { ok: false, error: 'GITHUB_TOKEN is not configured.' };
  }

  const pr = await githubRequest(`/pulls/${num}`, { fetchFn });
  if (!String(pr.head?.ref || '').startsWith('maya-fix/')) {
    return { ok: false, error: `Guardrail: PR #${num} is not a maya-fix/* self-heal branch.` };
  }

  await githubRequest(`/pulls/${num}`, {
    method: 'PATCH',
    body: { state: 'closed' },
    fetchFn,
  });

  if (supabase) {
    try {
      await supabase
        .from('maya_approvals')
        .update({
          status: 'rejected',
          result_json: { closed: true, reason },
          updated_at: new Date().toISOString(),
        })
        .eq('idempotency_key', `maya_pr_${num}`);
    } catch {
      // non-blocking
    }
  }

  return { ok: true, prNumber: num, status: 'closed', prUrl: pr.html_url };
}
