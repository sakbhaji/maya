import { logger, schedules, task } from '@trigger.dev/sdk';
import {
  getCommandCentreData,
  syncCommandCentreToGoogleSheets,
} from '../server/services/commandCentre.js';
import { supabase } from '../server/supabaseClient.js';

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
  run: async (payload) => {
    const data = await getCommandCentreData({ range: 'yesterday' });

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

    logger.info('Daily 6 AM business report generated', {
      scheduledAt: payload.timestamp,
      timezone: payload.timezone,
      summaryText,
    });

    return { ok: true, summaryText, generatedAt: data.generatedAt };
  },
});

/**
 * Daily Ads Performance Monitor & Optimization Recommendations (9:00 AM America/Toronto)
 * Recommends actions only — NEVER changes budgets or publishes ads without client approval.
 */
export const adsPerformanceMonitorTask = schedules.task({
  id: 'ads-performance-monitor',
  cron: {
    pattern: '0 9 * * *',
    timezone: 'America/Toronto',
  },
  maxDuration: 120,
  run: async () => {
    const data = await getCommandCentreData({ range: '7d' });
    const recs = data.ads?.recommendations || [];

    if (supabase && recs.length > 0) {
      await supabase
        .from('ai_agent_tasks')
        .insert({
          agent_name: 'Ads Optimization Critic',
          agent_role: 'Critic',
          task_title: `Meta Ads Review (${recs.length} recommendation${recs.length > 1 ? 's' : ''})`,
          status: 'Pending Approval',
          review_verdict: 'Pending',
          notes: recs.map((r) => `${r.campaign}: ${r.text}`).join(' | '),
        })
        .catch(() => {});
    }

    logger.info('Ads performance monitor completed', {
      adsStatus: data.ads?.status,
      recommendationsCount: recs.length,
    });

    return { adsStatus: data.ads?.status, recommendations: recs };
  },
});

/**
 * On-demand / Event-driven Google Sheets Synchronization Task
 */
export const googleSheetsSyncTask = task({
  id: 'google-sheets-sync',
  maxDuration: 90,
  run: async (payload: { range?: string; from?: string; to?: string; spreadsheetId?: string } = {}) => {
    const data = await getCommandCentreData({
      range: payload.range || '30d',
      from: payload.from || '',
      to: payload.to || '',
    });
    const result = await syncCommandCentreToGoogleSheets(data, payload.spreadsheetId || '');
    logger.info('Google Sheets sync task finished', result);
    return result;
  },
});
