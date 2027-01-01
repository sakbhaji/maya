import { runAIAssistant } from '../aiAgent.js';
import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { getCommandCentreData, updateMetaCampaignStatus } from './commandCentre.js';
import { extractIataPairFromRoute, searchCheapestFlights } from './flightSearch.js';
import { listMemories, writeMemory } from './mayaMemory.js';
import { checkPolicy, evaluateAdEvidence, isEmergencyStopped, setEmergencyStop } from './mayaPolicy.js';
import {
  closeSelfHealPR,
  diagnoseAndProposeFix,
  fetchRecentVercelErrors,
  listOpenSelfHealPRs,
  mergeSelfHealPR,
} from './mayaSelfHeal.js';
import { formatRouteWithIata } from './socialLeadCapture.js';
import { initiateOutboundPlivoCall } from './plivoCallService.js';

const KNOWN_OWNER_PROFILES = [
  { tail10: '7802632221', name: 'Pankaj Ji', role: 'Official Office WhatsApp (Guruji Travel)', phone: '+17802632221' },
  { tail10: '4168274163', name: 'Pankaj Ji', role: 'Primary Business Owner (Guruji Travel)', phone: '+14168274163' },
  { tail10: '5873062221', name: 'Pankaj Ji', role: 'Secondary Office WhatsApp (Guruji Travel)', phone: '+15873062221' },
  { tail10: '8878933778', name: 'Avadh Ji', role: 'Co-Owner / Admin (Guruji Travel)', phone: '+918878933778' },
];

export function getOwnerProfile(phoneDigits = '') {
  const cleanFrom = String(phoneDigits || '').replace(/\D/g, '').slice(-10);
  if (!cleanFrom || cleanFrom.length < 10) return null;

  const known = KNOWN_OWNER_PROFILES.find((p) => p.tail10 === cleanFrom);
  if (known) return known;

  const configuredList = Array.isArray(config.ownerWhatsAppNumbers)
    ? config.ownerWhatsAppNumbers
    : [config.ownerWhatsAppNumber];

  for (const num of configuredList) {
    const tail = String(num || '').replace(/\D/g, '').slice(-10);
    if (tail && tail === cleanFrom) {
      return {
        tail10: cleanFrom,
        name: 'Pankaj Ji',
        role: 'Owner (Guruji Travel)',
        phone: num,
      };
    }
  }
  return null;
}

export function isOwnerWhatsApp(phoneDigits = '') {
  return Boolean(getOwnerProfile(phoneDigits));
}

/**
 * WhatsApp-First MAYA Owner / Boss Mode for:
 * - Pankaj Ji (+1 416-827-4163)
 * - Avadh Ji (+91 8878933778)
 *
 * Fast deterministic shortcuts run instantly; all natural conversational messages
 * route directly to full MAYA / JARVIS AI (never the customer travel bot).
 */
export async function handleOwnerWhatsAppCommand(rawText = '', context = {}) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const owner = getOwnerProfile(context.fromPhone) || KNOWN_OWNER_PROFILES[0];
  const actorLabel = `${owner.name} (WhatsApp)`;
  const history = Array.isArray(context.history) ? context.history : [];

  // 1. Emergency Stop / Resume
  if (/^(stop\s*all|emergency\s*stop|pause\s*maya)$/i.test(text)) {
    await setEmergencyStop(true, actorLabel, 'Owner WhatsApp STOP ALL');
    return `🛑 *Emergency Stop ACTIVATED* (${owner.name}). All automated outbound actions and ad mutations are frozen until you reply *RESUME ALL*.`;
  }
  if (/^(resume\s*all|start\s*maya|unpause\s*maya)$/i.test(text)) {
    await setEmergencyStop(false, actorLabel, 'Owner WhatsApp RESUME ALL');
    return `✅ *MAYA Resumed* (${owner.name}). Normal autonomous operations and alerts are active again.`;
  }

  // 2. Save Verified Owner Rule ("REMEMBER: ..." or "RULE: ...")
  const rememberMatch = text.match(/^(?:remember|rule|yaad\s*rakho)\s*[:\-]\s*(.+)$/i);
  if (rememberMatch && rememberMatch[1]) {
    const ruleText = rememberMatch[1].trim();
    await writeMemory({
      category: 'procedural',
      scope: 'owner_rule',
      text: ruleText,
      source: actorLabel,
      importance: 95,
      verified: true,
    });
    return `🧠 *Verified Rule Saved:*\n"${ruleText}"\n\nI will follow this across all future client chats and decisions, ${owner.name}.`;
  }

  // 3. View Learned Chat Lessons & Owner Rules
  if (/^(lessons|memory|rules|self\s*check)$/i.test(text)) {
    const [rules, lessons] = await Promise.all([
      listMemories({ scope: 'owner_rule', limit: 5 }),
      listMemories({ scope: 'chat_lesson', limit: 5 }),
    ]);
    const parts = ['🧠 *MAYA Brain — Active Rules & Self-Learned Lessons*'];
    if (rules.length > 0) {
      parts.push('\n*Owner Rules:*');
      rules.forEach((r, i) => parts.push(`${i + 1}. ${r.text}`));
    }
    if (lessons.length > 0) {
      parts.push('\n*Self-Critique Chat Improvements:*');
      lessons.forEach((l, i) => parts.push(`${i + 1}. ${l.text}`));
    }
    if (rules.length === 0 && lessons.length === 0) {
      parts.push('\nNo custom rules or chat mistakes logged yet. Reply *REMEMBER: <rule>* anytime to teach me.');
    }
    return parts.join('\n');
  }

  // 4. Live Cheapest Flight Search via SearchApi / SerpApi Google Flights
  const flightCmd = text.match(/^(?:flight|flights|fare|check\s+flight)\s+(.+)$/i);
  if (flightCmd && flightCmd[1]) {
    const body = flightCmd[1].trim();
    const dates = body.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
    const tokens = body.replace(/\b\d{4}-\d{2}-\d{2}\b/g, '').trim();
    let pair = extractIataPairFromRoute(tokens);
    if (!pair) {
      const words = tokens.split(/[\s,->→]+/).filter(Boolean);
      if (words.length >= 2) {
        pair = { departure: words[0], arrival: words[1] };
      }
    }
    if (!pair) {
      return '✈️ Format: *FLIGHT YVR DEL 2027-02-15* (optional return date: *FLIGHT YVR DEL 2027-02-15 2027-03-01*)';
    }
    const res = await searchCheapestFlights({
      departure: pair.departure,
      arrival: pair.arrival,
      outboundDate: dates[0] || '',
      returnDate: dates[1] || '',
    });
    if (!res.ok) {
      return `⚠️ Flight search failed: ${res.error}`;
    }
    const lines = [
      `✈️ *${res.route}* (${res.tripType} | ${res.outboundDate}${res.returnDate ? ` → ${res.returnDate}` : ''})${res.cached ? ' [Cached]' : ''}`,
    ];
    if (res.options.length === 0) {
      lines.push('No live fares found for these exact dates.');
    } else {
      res.options.slice(0, 3).forEach((o, i) => {
        lines.push(`${i + 1}. *${o.airline}* — ~${o.currency} $${o.price} (${o.stopsLabel}, ${o.duration}) on ${o.platform}`);
      });
    }
    if (res.priceLevel) lines.push(`Price trend: *${res.priceLevel}*`);
    return lines.join('\n');
  }

  // 5. Quick Leads Shortcut
  if (/^(leads|hot\s*leads|enquiries|brief|status)$/i.test(text)) {
    if (!supabase) return '⚠️ Supabase CRM is not connected.';
    const { data: leads } = await supabase
      .from('leads')
      .select('client_name, source, route_or_destination, travel_month, phone, status, created_at')
      .order('created_at', { ascending: false })
      .limit(8);
    const stop = await isEmergencyStopped();
    const lines = [`📊 *MAYA Executive Brief (${owner.name})* ${stop.on ? '🛑 (PAUSED)' : '🟢 (LIVE)'}`];
    if (!leads || leads.length === 0) {
      lines.push('No recent leads found.');
    } else {
      lines.push('\n*Latest Enquiries (IATA):*');
      leads.forEach((l, i) => {
        const route = l.route_or_destination ? formatRouteWithIata(l.route_or_destination) : 'Route TBD';
        const month = l.travel_month ? ` | ${l.travel_month}` : '';
        const contact = l.phone ? ` | ${l.phone}` : '';
        lines.push(`${i + 1}. *${l.client_name}* (${l.source}) — ${route}${month}${contact} [${l.status}]`);
      });
    }
    return lines.join('\n');
  }

  // 6. Meta Ads Audit Shortcut
  if (/^(ads|meta\s*ads|campaigns|ad\s*status)$/i.test(text)) {
    const data = await getCommandCentreData({ range: '7d', mode: 'cached' });
    const campaigns = data?.ads?.campaigns || [];
    if (campaigns.length === 0) {
      return '📢 No Meta Ads data synced yet. Reply *SYNC DASHBOARD* to refresh live Meta Ads.';
    }
    const lines = [
      `📢 *Meta Ads Audit (Last 7d)* — Spent: *$${data.ads.summary?.amountSpent ?? 0}* | Leads: *${data.ads.summary?.leads ?? 0}*`,
    ];
    campaigns.slice(0, 5).forEach((c) => {
      const ev = evaluateAdEvidence({
        spend: c.spend,
        clicks: c.clicks,
        leads: c.leads,
        status: c.effectiveStatus,
        ageHours: 96,
      });
      const flag = ev.shouldPause ? '⚠️ Recommend PAUSE' : '✅ OK';
      lines.push(`• *${c.name}* (${c.effectiveStatus}) — $${c.spend}, ${c.leads} leads | ${flag} [ID: ${c.id}]`);
    });
    lines.push('\nTo pause any campaign, reply: *PAUSE AD <campaign_id>*');
    return lines.join('\n');
  }

  // 7. Pause Meta Ad Campaign (Owner-approved execution)
  const pauseMatch = text.match(/^pause\s+ad\s+(\d+)$/i);
  if (pauseMatch && pauseMatch[1]) {
    const campaignId = pauseMatch[1];
    const policy = await checkPolicy('pause_ad', { ad: { id: campaignId } }, { approved: true });
    if (policy.decision === 'deny') {
      return `⛔ Action blocked by policy: ${policy.reason}`;
    }
    try {
      await updateMetaCampaignStatus(campaignId, 'PAUSED');
      await writeMemory({
        category: 'decision',
        scope: 'business',
        text: `Paused Meta campaign ${campaignId} per ${actorLabel} instruction.`,
        source: actorLabel,
        importance: 80,
        verified: true,
      });
      return `✅ Meta campaign *${campaignId}* has been *PAUSED*.`;
    } catch (err) {
      return `⚠️ Could not pause campaign ${campaignId}: ${err.message}`;
    }
  }

  // 8. Quick CRM Status Update & Sync
  const convertMatch = text.match(/^(?:mark|set|convert)\s+(.+?)\s+(?:as\s+)?(converted|quoted|contacted|lost|new)$/i);
  if (convertMatch && supabase) {
    const nameQuery = convertMatch[1].trim();
    const nextStatus = convertMatch[2].charAt(0).toUpperCase() + convertMatch[2].slice(1).toLowerCase();
    const { data: found } = await supabase
      .from('leads')
      .select('id, client_name')
      .ilike('client_name', `%${nameQuery}%`)
      .order('created_at', { ascending: false })
      .limit(1);
    if (!found || found.length === 0) {
      return `⚠️ No lead matching "${nameQuery}" found in CRM.`;
    }
    await supabase.from('leads').update({ status: nextStatus }).eq('id', found[0].id);
    return `✅ Dashboard & CRM updated: *${found[0].client_name}* is now marked *${nextStatus}*.`;
  }

  if (/^(sync\s*dashboard|refresh\s*dashboard|clear\s*failed)$/i.test(text)) {
    if (/clear\s*failed/i.test(text) && supabase) {
      await supabase.from('meta_reply_logs').delete().eq('status', 'failed');
      return '✅ Cleared historical failed task logs from dashboard.';
    }
    await getCommandCentreData({ range: '30d', mode: 'live' });
    return '✅ Dashboard synced live with Meta Ads & Social channels.';
  }

  // 9. Self-Healing: Vercel/Supabase Error Logs, Open PRs, Propose Fix PR, Merge/Close PR
  if (/^(errors|logs|vercel\s*logs|health\s*check)$/i.test(text)) {
    const data = await fetchRecentVercelErrors({ limit: 5 });
    const lines = ['🩺 *MAYA Self-Heal — Recent Errors*'];
    if (data.latestDeployment) {
      lines.push(`Deploy: *${data.latestDeployment.state}* (${data.latestDeployment.commit || 'latest'})`);
    }
    if (data.errors.length === 0) {
      lines.push('✅ No recent errors found in logs.');
    } else {
      data.errors.forEach((e, i) => lines.push(`${i + 1}. [${e.source}] ${e.message.slice(0, 140)}`));
    }
    if (data.vercelWarning) lines.push(`ℹ️ ${data.vercelWarning}`);
    lines.push('\nTo propose a code fix PR: *HEAL server/services/<file>.js <issue>*');
    return lines.join('\n');
  }

  if (/^(prs|open\s*prs|approvals)$/i.test(text)) {
    const res = await listOpenSelfHealPRs();
    if (!res.ok) return `⚠️ ${res.error}`;
    if (res.prs.length === 0) return '✅ No pending MAYA self-heal Pull Requests.';
    const lines = ['🛠️ *Pending MAYA Self-Heal PRs (Awaiting Approval):*'];
    res.prs.forEach((p) => lines.push(`• *PR #${p.number}* — ${p.title}\n  ${p.url}`));
    lines.push('\nReply *MERGE PR <number>* to deploy live, or *CLOSE PR <number>* to reject.');
    return lines.join('\n');
  }

  const healMatch = text.match(/^(?:heal|fix)\s+(server\/[^\s]+\.js)(?:\s+([\s\S]+))?$/i);
  if (healMatch && healMatch[1]) {
    const targetFile = healMatch[1].trim();
    const issue = (healMatch[2] || '').trim();
    const res = await diagnoseAndProposeFix({
      targetFile,
      errorSummary: issue,
      requestedBy: actorLabel,
    });
    if (!res.ok) return `⚠️ Self-heal failed: ${res.error}`;
    return [
      `🛠️ *MAYA Self-Heal PR #${res.prNumber} Opened!*`,
      `*File:* ${res.targetFile}`,
      `*Diagnosis:* ${res.diagnosis}`,
      `*Fix:* ${res.summary}`,
      `*Review PR:* ${res.prUrl}`,
      '',
      `Reply *MERGE PR ${res.prNumber}* to deploy live, or *CLOSE PR ${res.prNumber}* to discard.`,
    ].join('\n');
  }

  const mergeMatch = text.match(/^merge\s+pr\s+#?(\d+)$/i);
  if (mergeMatch && mergeMatch[1]) {
    const res = await mergeSelfHealPR(Number(mergeMatch[1]), { approvedBy: actorLabel });
    if (!res.ok) return `⚠️ Could not merge PR #${mergeMatch[1]}: ${res.error}`;
    return `🚀 *PR #${res.prNumber} Merged into main!* Vercel is auto-deploying your live fix now.\n${res.prUrl}`;
  }

  const closeMatch = text.match(/^(?:close|reject)\s+pr\s+#?(\d+)$/i);
  if (closeMatch && closeMatch[1]) {
    const res = await closeSelfHealPR(Number(closeMatch[1]), { reason: `Rejected by ${actorLabel}` });
    if (!res.ok) return `⚠️ Could not close PR #${closeMatch[1]}: ${res.error}`;
    return `🗑️ *PR #${res.prNumber} Closed.* No changes were deployed.`;
  }

  // 9b. Instant Phone Call Shortcut ("CALL ME" / "MUJHE CALL KARO")
  if (/^(call\s*me|mujhe\s*call\s*karo|phone\s*karo)$/i.test(text)) {
    const callRes = await initiateOutboundPlivoCall({ toPhone: owner.phone });
    if (callRes.ok) {
      return `📞 *Calling you now, ${owner.name}!*\nPhone: ${owner.phone} (from MAYA ${callRes.from}). Pick up to talk directly with me!`;
    }
    return `📞 ${owner.name}, abhi direct phone call connect nahi ho paaya (${callRes.error}).\n\nTab tak aap mujhse 2 tarike se voice par baat kar sakte hain:\n1. Yahin WhatsApp par **Voice Note** bhej dein — main sun kar turant reply karoongi.\n2. **https://www.gurujitravel.online** par **Maya** tab mein Mic button dabakar live voice baat karein.`;
  }

  // 10. Explicit Commands Menu Shortcut
  if (/^(help|commands|menu)$/i.test(text)) {
    return [
      `👋 *MAYA Owner Mode — ${owner.name}*`,
      'You can chat with me naturally like JARVIS, or use quick shortcuts:',
      '• *LEADS* — Latest enquiries with IATA codes',
      '• *FLIGHT YVR DEL 2027-02-15* — Live cheapest airline & fare',
      '• *ADS* — Meta Ads audit & pause recommendations',
      '• *MARK <Name> CONVERTED* — Update CRM live',
      '• *REMEMBER: <rule>* — Save permanent business rule',
      '• *ERRORS* / *PRS* / *HEAL* — Self-healing logs & PRs',
      '• *STOP ALL* / *RESUME ALL* — Emergency kill-switch',
    ].join('\n');
  }

  // 11. Full Conversational MAYA / JARVIS Owner Chat (NEVER treats owner like a customer!)
  try {
    const ownerPrompt = `[OWNER WHATSAPP DIRECT CHAT — Speaking with ${owner.name} (${owner.role}, ${owner.phone}). Reply as MAYA, their personal JARVIS business assistant — crisp, warm, respectful, WhatsApp-friendly (no markdown links or walls of text). NEVER treat ${owner.name} like a travel customer.]\n\n${text}`;
    const aiRes = await runAIAssistant(history, ownerPrompt, []);
    if (aiRes?.reply) {
      return String(aiRes.reply).trim().slice(0, 3800);
    }
  } catch (err) {
    console.warn('[Owner WhatsApp MAYA AI fallback]', err.message);
  }

  return `Namaste ${owner.name}! Main MAYA bol rahi hoon. Bataiye aaj business mein kya check karna hai — leads, Meta Ads, flight fares, ya follow-ups? (Shortcuts ke liye *HELP* bhejein.)`;
}
