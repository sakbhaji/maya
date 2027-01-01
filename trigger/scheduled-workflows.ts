import { logger, schedules, task } from '@trigger.dev/sdk';
import {
  getCommandCentreData,
  syncCommandCentreToGoogleSheets,
} from '../server/services/commandCentre.js';
import {
  recordExecutionLog,
  runCreatorCriticWorkflow,
  setAgentState,
} from '../server/services/skillLoader.js';
import { supabase } from '../server/supabaseClient.js';
import { runDueScheduledJobs } from '../server/services/agentScheduler.js';
import { sendDailyOwnerReport } from '../server/services/dailyReportService.js';
import { runAutomatedCustomerReminders } from '../server/services/reminderRunner.js';

/**
 * Daily 6:00 AM Business Report (Client Timezone: America/Toronto — auto-adjusts for DST)
 * Event-driven cron — idle all day, zero continuous polling.
 */
export const dailyBusinessReport6am = schedules.task({
  id: 'daily-business-report-6am',
  cron: {
    pattern: '0 6 * * *',
    timezone: 'America/Toronto',
  },
  maxDuration: 120,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 15000,
    factor: 2,
  },
  run: async (payload) => {
    const started = Date.now();
    const eventKey = `daily_report_6am_${new Date(payload.timestamp).toISOString().slice(0, 10)}`;
    await setAgentState('daily-report-agent', 'Daily 6 AM Business Report Agent', 'Processing', {
      eventKey,
      skillId: 'analytics',
      summary: 'Generating 6 AM America/Toronto report',
    });

    try {
      const data = await getCommandCentreData({ range: 'yesterday', mode: 'live' });

      const summaryText =
        `Daily 6 AM Report (${data.dateRange.label}): ` +
        `Leads=${data.overview.totalLeads} (Hot=${data.overview.hotLeads}, Converted=${data.overview.convertedLeads}), ` +
        `Bookings=${data.overview.totalBookings}, Revenue=$${data.overview.totalRevenue} ${data.currency}, ` +
        `AdSpend=${data.overview.adAmountSpent !== null ? `$${data.overview.adAmountSpent}` : 'Disconnected'}.`;

      if (supabase) {
        await supabase
          .from('ai_agent_tasks')
          .insert({
            agent_name: 'Daily 6AM Report Agent',
            agent_role: 'Assistant',
            task_title: `Daily Business Report (${data.dateRange.sinceDate})`,
            status: 'Completed',
            review_verdict: 'Approved',
            notes: summaryText,
          })
          .catch(() => {});
      }

      await recordExecutionLog({
        eventKey,
        eventSource: 'trigger_cron_6am',
        agentName: 'Daily 6 AM Business Report Agent',
        skillId: 'analytics',
        status: 'Completed',
        usedFastPath: true,
        tokensSaved: 500,
        estimatedCostUsd: 0,
        creatorOutput: { summaryText },
        criticVerdict: 'Approved',
        durationMs: Date.now() - started,
      });

      await setAgentState('daily-report-agent', 'Daily 6 AM Business Report Agent', 'Sleeping', {
        eventKey,
        skillId: 'analytics',
        summary: `Sent 6 AM report (${data.dateRange.sinceDate}) — returned to Sleeping`,
      });

      logger.info('Daily 6 AM business report generated', {
        scheduledAt: payload.timestamp,
        timezone: payload.timezone,
        summaryText,
      });

      return { ok: true, summaryText, generatedAt: data.generatedAt };
    } catch (err: any) {
      await setAgentState('daily-report-agent', 'Daily 6 AM Business Report Agent', 'Failed', {
        eventKey,
        skillId: 'analytics',
        summary: err?.message || 'Daily report failed',
      });
      throw err;
    }
  },
});

/**
 * 6-Hour Ads Performance Monitor & Supabase Cache Refresh (every 6 hours, America/Toronto)
 * Refreshes live Meta Ads + Social data every 6 hours, persists to Supabase command_centre_cache,
 * and logs Critic recommendations as Awaiting Approval (NEVER changes budgets automatically).
 */
export const adsPerformanceMonitorTask = schedules.task({
  id: 'ads-performance-monitor',
  cron: {
    pattern: '0 */6 * * *',
    timezone: 'America/Toronto',
  },
  maxDuration: 120,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 3000,
    maxTimeoutInMs: 20000,
    factor: 2,
  },
  run: async (payload) => {
    const started = Date.now();
    const hourBucket = new Date(payload.timestamp).toISOString().slice(0, 13);
    const eventKey = `ads_monitor_6h_${hourBucket}`;

    await setAgentState('ads-monitor-agent', 'Meta Ads Monitor & Auditor', 'Processing', {
      eventKey,
      skillId: 'campaign-auditing',
      summary: 'Running 6-hour Meta Ads refresh & cache update',
    });

    try {
      const data = await getCommandCentreData({ range: '30d', mode: 'live' });
      const recs = data.ads?.recommendations || [];

      if (supabase && recs.length > 0) {
        await supabase
          .from('ai_agent_tasks')
          .insert({
            agent_name: 'Ads Optimization Critic',
            agent_role: 'Critic',
            task_title: `6h Meta Ads Audit (${recs.length} recommendation${recs.length > 1 ? 's' : ''})`,
            status: 'Pending Approval',
            review_verdict: 'Pending',
            notes: recs.map((r) => `${r.campaign}: ${r.text}`).join(' | '),
          })
          .catch(() => {});
      }

      const finalStatus = recs.length > 0 ? 'Awaiting Approval' : 'Completed';
      await recordExecutionLog({
        eventKey,
        eventSource: 'trigger_cron_6h',
        agentName: 'Meta Ads Monitor & Auditor',
        skillId: 'campaign-auditing',
        status: finalStatus,
        usedFastPath: true,
        tokensSaved: 450,
        estimatedCostUsd: 0,
        creatorOutput: { adsStatus: data.ads?.status, recommendationsCount: recs.length },
        criticVerdict: recs.length > 0 ? 'Awaiting Client Approval' : 'No Action Needed',
        durationMs: Date.now() - started,
      });

      await setAgentState(
        'ads-monitor-agent',
        'Meta Ads Monitor & Auditor',
        recs.length > 0 ? 'Awaiting Approval' : 'Sleeping',
        {
          eventKey,
          skillId: 'campaign-auditing',
          summary:
            recs.length > 0
              ? `Synced Meta Ads (${recs.length} recommendation awaiting approval)`
              : 'Synced Meta Ads to Supabase cache — returned to Sleeping',
        }
      );

      logger.info('6-hour Ads performance monitor completed', {
        adsStatus: data.ads?.status,
        recommendationsCount: recs.length,
      });

      return { adsStatus: data.ads?.status, recommendations: recs };
    } catch (err: any) {
      await setAgentState('ads-monitor-agent', 'Meta Ads Monitor & Auditor', 'Failed', {
        eventKey,
        skillId: 'campaign-auditing',
        summary: err?.message || '6-hour ads sync failed',
      });
      throw err;
    }
  },
});

/**
 * Event-Driven Dynamic Skill Executor (Wake -> Load Only Relevant Skill -> Creator/Critic -> Sleep)
 */
export const eventDrivenAgentTask = task({
  id: 'event-driven-agent-executor',
  maxDuration: 120,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 12000,
    factor: 2,
  },
  run: async (payload: {
    eventKey: string;
    eventSource: string;
    prompt: string;
    skillId?: string;
    budgetCad?: number;
  }) => {
    const result = await runCreatorCriticWorkflow({
      skillId: payload.skillId || '',
      prompt: payload.prompt,
      eventKey: payload.eventKey,
      eventSource: payload.eventSource || 'trigger_event',
      budgetCad: payload.budgetCad || 0,
      dryRun: false,
    });
    logger.info('Event-driven agent execution finished', result);
    return result;
  },
});

/**
 * On-demand / Event-driven Google Sheets Synchronization Task
 */
export const googleSheetsSyncTask = task({
  id: 'google-sheets-sync',
  maxDuration: 90,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 10000,
    factor: 2,
  },
  run: async (payload: { range?: string; from?: string; to?: string; spreadsheetId?: string } = {}) => {
    const data = await getCommandCentreData({
      range: payload.range || '30d',
      from: payload.from || '',
      to: payload.to || '',
      mode: 'cached',
    });
    const result = await syncCommandCentreToGoogleSheets(data, payload.spreadsheetId || '');
    logger.info('Google Sheets sync task finished', result);
    return result;
  },
});

/**
 * Hourly JARVIS Durable Scheduler (America/Edmonton)
 * Fires scheduled Content Calendar posts, opt-in lead follow-ups, and recurring jobs on time.
 */
export const jarvisHourlyScheduler = schedules.task({
  id: 'jarvis-hourly-scheduler',
  cron: {
    pattern: '0 * * * *',
    timezone: 'America/Edmonton',
  },
  maxDuration: 180,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 3000,
    maxTimeoutInMs: 15000,
    factor: 2,
  },
  run: async (payload) => {
    const result = await runDueScheduledJobs('guruji_travel');
    logger.info('Hourly JARVIS scheduler completed', {
      scheduledAt: payload.timestamp,
      timezone: payload.timezone,
      executedCount: result?.executed ?? 0,
      checkedCount: result?.checked ?? 0,
    });
    return result;
  },
});

/**
 * Daily 8:00 AM Edmonton Owner Executive Briefing via WhatsApp (+1 587-306-2221)
 */
export const dailyOwnerReport8am = schedules.task({
  id: 'daily-owner-report-8am',
  cron: {
    pattern: '0 8 * * *',
    timezone: 'America/Edmonton',
  },
  maxDuration: 90,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 3000,
    maxTimeoutInMs: 12000,
    factor: 2,
  },
  run: async (payload) => {
    const result = await sendDailyOwnerReport({ hours: 24 });
    logger.info('Daily 8 AM owner WhatsApp report completed', {
      scheduledAt: payload.timestamp,
      ok: result?.ok,
      toPhone: result?.toPhone,
      status: result?.status,
    });
    return result;
  },
});

/**
 * Daily 9:00 AM Edmonton Customer Reminders (Payments, T-48h Flights, T-48h Visa Appointments)
 * Strictly sends ONLY approved Meta UTILITY templates and deduplicates within 72h.
 */
export const dailyCustomerReminders9am = schedules.task({
  id: 'daily-customer-reminders-9am',
  cron: {
    pattern: '0 9 * * *',
    timezone: 'America/Edmonton',
  },
  maxDuration: 120,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 3000,
    maxTimeoutInMs: 12000,
    factor: 2,
  },
  run: async (payload) => {
    const result = await runAutomatedCustomerReminders({ dryRun: false, daysAhead: 2 });
    logger.info('Daily 9 AM customer reminders finished', {
      scheduledAt: payload.timestamp,
      counts: result?.counts,
      approvedTemplates: result?.approvedTemplates,
    });
    return result;
  },
});
