import { logger, schedules, task } from '@trigger.dev/sdk/v3';
import { getGoogleWorkspaceOverview } from '../server/services/googleWorkspace.js';
import { getCommandCentreData } from '../server/services/commandCentre.js';

// Event-driven Google Workspace cache refresh (keeps agents idle when no work is required)
export const googleWorkspaceSyncTask = task({
  id: 'google-workspace-sync',
  retry: { maxAttempts: 3, minTimeoutInMs: 2000, maxTimeoutInMs: 15000, factor: 2 },
  run: async (payload: { accountEmail?: string }) => {
    logger.info('Refreshing Google Workspace cache snapshot', { accountEmail: payload.accountEmail || 'primary' });
    const overview = await getGoogleWorkspaceOverview(payload.accountEmail || '');
    return {
      status: overview.status,
      account: overview.activeAccount?.email || null,
      importantEmails: overview.services?.gmail?.importantCount ?? 0,
      promoCleanupCount: overview.services?.gmail?.promotionalCleanupCount ?? 0,
      todayMeetings: overview.services?.calendar?.todayCount ?? 0,
      overdueTasks: overview.services?.tasks?.overdueCount ?? 0,
    };
  },
});

// 6 AM America/Toronto combined Google Workspace + Business Command Centre Briefing
export const googleExecutiveBriefing6Am = schedules.task({
  id: 'google-executive-briefing-6am',
  cron: {
    pattern: '0 6 * * *',
    timezone: 'America/Toronto',
  },
  run: async () => {
    logger.info('Generating 6 AM America/Toronto JARVIS Executive Briefing');
    const [google, command] = await Promise.all([
      getGoogleWorkspaceOverview(),
      getCommandCentreData({ range: 'yesterday' }),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      googleStatus: google.status,
      gmailCalmSummary: google.services?.gmail?.calmSummary || 'Google account not connected',
      todayMeetings: google.services?.calendar?.todayCount ?? 0,
      overdueTasks: google.services?.tasks?.overdueCount ?? 0,
      yesterdayLeads: command.overview.totalLeads,
      yesterdayBookings: command.overview.totalBookings,
      yesterdayRevenueCad: command.overview.totalRevenue,
    };
  },
});
