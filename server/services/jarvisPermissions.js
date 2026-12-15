// Authorized permissions & operating rules loaded by MAYA / JARVIS

export const JARVIS_PERMISSIONS = {
  googleServices: {
    gmail: {
      read: true,
      summarize: true,
      draft: true,
      reply: true,
      archive: true,
      delete: 'approval_required',
      bulkCleanupPromotions: 'approval_required',
      calmDisplayRule:
        'Only surface important emails requiring attention. Summarize promotional/unnecessary emails as a count and ask client approval before deleting.',
    },
    calendar: { read: true, schedule: true, reschedule: true, cancel: 'approval_required' },
    contacts: { read: true, search: true, add: true, edit: true, merge: 'approval_required' },
    drive: { read: true, search: true, summarize: true, organize: true, delete: 'approval_required' },
    sheets: { read: true, sync: true, appendReports: true },
    tasks: { read: true, create: true, complete: true, suggestPriorities: true },
    googleAds: { read: true, recommend: true, publishOrChangeBudget: 'approval_required' },
    googleAnalytics: { read: true, reportTrends: true },
  },
  meta: {
    socialAutoReply: true,
    adsReadAndDemographics: true,
    campaignCreationInMayaChat: true,
    publishOrChangeBudget: 'approval_required',
  },
  attachments: {
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/csv', 'text/plain', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  invoices: {
    generateBasicPdf: true,
    supportCustomTemplate: true,
    sendViaEmail: true,
    sendViaWhatsApp: true,
  },
};
