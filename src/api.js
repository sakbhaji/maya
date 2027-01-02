let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : null;
}

async function request(url, options = {}) {
  const { headers, ...rest } = options;
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.authRequired && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.authRequired = Boolean(data.authRequired);
    throw err;
  }
  return data;
}

export const api = {
  authSession: () => request('/api/auth/session'),
  authLogin: (password, email = '') =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(email ? { email, password } : { password }),
    }),
  authLogout: () => request('/api/auth/logout', { method: 'POST' }),
  getStatus: () => request('/api/dashboard/status'),
  getDashboard: () => request('/api/dashboard'),
  getCommandCentre: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/dashboard/command-centre${qs ? `?${qs}` : ''}`);
  },
  updateCampaignStatus: (id, status) =>
    request(`/api/dashboard/campaigns/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  syncCommandCentreSheets: (body = {}) =>
    request('/api/dashboard/sync-sheets', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runTriggerDevTest: (message = '') =>
    request('/api/dashboard/trigger-test', {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  replyAllPendingSocial: (body = {}) =>
    request('/api/dashboard/reply-pending-social', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  syncSocialLeads: (body = {}) =>
    request('/api/dashboard/sync-social-leads', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getCommandCentreExportUrl: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return `/api/dashboard/export${qs ? `?${qs}` : ''}`;
  },

  listCampaignDrafts: () => request('/api/campaigns'),
  generateCampaignDraft: (body) =>
    request('/api/campaigns/generate', { method: 'POST', body: JSON.stringify(body) }),
  approveCampaignDraft: (id, body) =>
    request(`/api/campaigns/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getBookings: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/bookings${qs ? `?${qs}` : ''}`);
  },
  getBookingsAttribution: () => request('/api/bookings/attribution'),
  getGrowthInsights: () => request('/api/bookings/growth-insights'),
  createBooking: (body) => request('/api/bookings', { method: 'POST', body: JSON.stringify(body) }),
  updateBooking: (id, body) => request(`/api/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteBooking: (id) => request(`/api/bookings/${id}`, { method: 'DELETE' }),

  // Visas & Automated Customer Reminders
  getVisas: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/visas${qs ? `?${qs}` : ''}`);
  },
  createVisa: (body) => request('/api/visas', { method: 'POST', body: JSON.stringify(body) }),
  updateVisa: (id, body) => request(`/api/visas/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteVisa: (id) => request(`/api/visas/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getVisaTrackerLink: (id) => request(`/api/visas/${encodeURIComponent(id)}/share-link`),

  // Meta App Review & Social Moderation (System User direct, zero ManyChat)
  getMetaAdminOverview: () => request('/api/meta-admin/overview'),
  subscribeMetaPageWebhooks: (fields) =>
    request('/api/meta-admin/page/subscribe', {
      method: 'POST',
      body: JSON.stringify(fields ? { fields } : {}),
    }),
  getMetaIgMedia: () => request('/api/meta-admin/ig/media'),
  getMetaIgComments: (mediaId) =>
    request(`/api/meta-admin/ig/media/${encodeURIComponent(mediaId)}/comments`),
  replyMetaIgComment: (commentId, message) =>
    request(`/api/meta-admin/ig/comments/${encodeURIComponent(commentId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  hideMetaIgComment: (commentId, hide) =>
    request(`/api/meta-admin/ig/comments/${encodeURIComponent(commentId)}/hide`, {
      method: 'POST',
      body: JSON.stringify({ hide }),
    }),
  deleteMetaIgComment: (commentId) =>
    request(`/api/meta-admin/ig/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    }),
  getMetaFbPosts: () => request('/api/meta-admin/fb/posts'),
  replyMetaFbComment: (commentId, message) =>
    request(`/api/meta-admin/fb/comments/${encodeURIComponent(commentId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  hideMetaFbComment: (commentId, hide) =>
    request(`/api/meta-admin/fb/comments/${encodeURIComponent(commentId)}/hide`, {
      method: 'POST',
      body: JSON.stringify({ hide }),
    }),
  deleteMetaFbComment: (commentId) =>
    request(`/api/meta-admin/fb/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    }),
  getRemindersPreview: (days = 7) => request(`/api/visas/reminders/preview?days=${days}`),
  sendReminderWhatsApp: (body) =>
    request('/api/visas/reminders/send', { method: 'POST', body: JSON.stringify(body) }),
  getRecommendedReminderTemplates: () => request('/api/visas/templates/recommended'),
  submitRecommendedReminderTemplate: (name = '') =>
    request('/api/visas/templates/submit-recommended', {
      method: 'POST',
      body: JSON.stringify(name ? { name } : {}),
    }),

  // Team Accounts, Permissions, Activity Logs & Kanban Pipeline
  getTeamMe: () => request('/api/team/me'),
  getTeamPipeline: () => request('/api/team/pipeline'),
  getTeamUsers: () => request('/api/team/users'),
  createTeamUser: (body) => request('/api/team/users', { method: 'POST', body: JSON.stringify(body) }),
  updateTeamUser: (id, body) => request(`/api/team/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTeamUser: (id) => request(`/api/team/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getTeamActivity: (limit = 60) => request(`/api/team/activity?limit=${limit}`),

  // Quotes & Flight Comparison Pipeline
  searchQuoteFlights: (body) =>
    request('/api/quotes/search-flights', { method: 'POST', body: JSON.stringify(body) }),
  getQuotes: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/quotes${qs ? `?${qs}` : ''}`);
  },
  createQuote: (body) => request('/api/quotes', { method: 'POST', body: JSON.stringify(body) }),
  updateQuote: (id, body) => request(`/api/quotes/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteQuote: (id) => request(`/api/quotes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sendQuoteWhatsApp: (id, body = {}) =>
    request(`/api/quotes/${encodeURIComponent(id)}/send-whatsapp`, { method: 'POST', body: JSON.stringify(body) }),
  acceptQuoteToBooking: (id, body = {}) =>
    request(`/api/quotes/${encodeURIComponent(id)}/accept-to-booking`, { method: 'POST', body: JSON.stringify(body) }),
  getQuoteShareLinks: (id) =>
    request(`/api/quotes/${encodeURIComponent(id)}/share-links`),
  getDailyOwnerReport: (hours = 24) => request(`/api/quotes/daily-report?hours=${hours}`),
  sendDailyOwnerReport: (body = {}) =>
    request('/api/quotes/daily-report/send', { method: 'POST', body: JSON.stringify(body) }),

  getLeads: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/leads${qs ? `?${qs}` : ''}`);
  },
  getCrmStats: () => request('/api/leads/stats'),
  getLeadJourney: (id) => request(`/api/leads/${encodeURIComponent(id)}/journey`),
  addLeadJourneyNote: (id, body) =>
    request(`/api/leads/${encodeURIComponent(id)}/journey-note`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  convertLeadToBooking: (id, body = {}) =>
    request(`/api/leads/${encodeURIComponent(id)}/convert`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createLead: (body) => request('/api/leads', { method: 'POST', body: JSON.stringify(body) }),
  updateLead: (id, body) => request(`/api/leads/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteLead: (id) => request(`/api/leads/${id}`, { method: 'DELETE' }),

  getChatSessions: () => request('/api/chat/sessions'),
  getInboxConversations: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/inbox/conversations${qs ? `?${qs}` : ''}`);
  },
  sendInboxReply: (body) =>
    request('/api/inbox/reply', { method: 'POST', body: JSON.stringify(body) }),
  createChatSession: (title) => request('/api/chat/sessions', { method: 'POST', body: JSON.stringify({ title }) }),
  deleteChatSession: (id) => request(`/api/chat/sessions/${id}`, { method: 'DELETE' }),
  getChatMessages: (sessionId) => request(`/api/chat/sessions/${sessionId}/messages`),
  sendChatMessage: (sessionId, message, attachments = []) =>
    request('/api/chat/message', { method: 'POST', body: JSON.stringify({ sessionId, message, attachments }) }),

  getGoogleAuthUrl: () => request('/api/google/auth-url'),
  getGoogleAccounts: () => request('/api/google/accounts'),
  disconnectGoogleAccount: (email) =>
    request(`/api/google/accounts/${encodeURIComponent(email)}`, { method: 'DELETE' }),
  getGoogleOverview: (account = '') =>
    request(`/api/google/overview${account ? `?account=${encodeURIComponent(account)}` : ''}`),
  googleGmailAction: (body) =>
    request('/api/google/gmail/action', { method: 'POST', body: JSON.stringify(body) }),
  googleCalendarAction: (body) =>
    request('/api/google/calendar/action', { method: 'POST', body: JSON.stringify(body) }),
  googleTasksAction: (body) =>
    request('/api/google/tasks/action', { method: 'POST', body: JSON.stringify(body) }),

  listInvoices: () => request('/api/invoices'),
  generateInvoice: (body) =>
    request('/api/invoices/generate', { method: 'POST', body: JSON.stringify(body) }),
  sendInvoice: (id, body) =>
    request(`/api/invoices/${encodeURIComponent(id)}/send`, { method: 'POST', body: JSON.stringify(body) }),

  listSkills: () => request('/api/skills'),
  updateSkill: (id, body) =>
    request(`/api/skills/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  testSkill: (id, body) =>
    request(`/api/skills/${encodeURIComponent(id)}/test`, { method: 'POST', body: JSON.stringify(body) }),
  resolveApproval: (taskId, decision) =>
    request(`/api/skills/approvals/${encodeURIComponent(taskId)}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  getApps: () => request('/api/apps'),
  connectApp: (app) =>
    request('/api/apps/connect', {
      method: 'POST',
      body: JSON.stringify({ app, redirectUri: window.location.origin }),
    }),

  getFollowUps: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/followups${qs ? `?${qs}` : ''}`);
  },
  createFollowUp: (body) =>
    request('/api/followups', { method: 'POST', body: JSON.stringify(body) }),
  updateFollowUp: (id, body) =>
    request(`/api/followups/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  executeFollowUp: (id) => request(`/api/followups/${id}/execute`, { method: 'POST' }),

  transcribeAudio: async (blob) => {
    const res = await fetch('/api/voice/transcribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': blob.type || 'audio/webm' },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && data.authRequired && unauthorizedHandler) unauthorizedHandler();
      throw new Error(data.error || `Voice transcription failed (${res.status})`);
    }
    return data.transcript || '';
  },

  speakText: async (text) => {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.authRequired && unauthorizedHandler) unauthorizedHandler();
      throw new Error(data.error || `Voice synthesis failed (${res.status})`);
    }
    return res.blob();
  },

  // Secure AI Agent Integration (JARVIS / Remote MCP)
  jarvisOverview: () => request('/api/jarvis/overview'),
  jarvisListMemory: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/jarvis/memory${qs ? `?${qs}` : ''}`);
  },
  jarvisCreateMemory: (body) =>
    request('/api/jarvis/memory', { method: 'POST', body: JSON.stringify(body) }),
  jarvisUpdateMemory: (id, body) =>
    request(`/api/jarvis/memory/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  jarvisDeleteMemory: (id) =>
    request(`/api/jarvis/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  jarvisListJobs: () => request('/api/jarvis/jobs'),
  jarvisCreateJob: (body) =>
    request('/api/jarvis/jobs', { method: 'POST', body: JSON.stringify(body) }),
  jarvisUpdateJob: (id, body) =>
    request(`/api/jarvis/jobs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  jarvisRunJobNow: (id) =>
    request(`/api/jarvis/jobs/${encodeURIComponent(id)}/run`, { method: 'POST' }),

  jarvisListCreatives: (type = 'all') =>
    request(`/api/jarvis/creatives${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  jarvisGenerateCreative: (body) =>
    request('/api/jarvis/creatives/generate', { method: 'POST', body: JSON.stringify(body) }),
  jarvisInvokeTool: (name, body = {}) =>
    request(`/api/jarvis/tools/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  jarvisListApprovals: (status = 'all') =>
    request(`/api/jarvis/approvals${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  jarvisResolveApproval: (id, body) =>
    request(`/api/jarvis/approvals/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  jarvisListAuditLogs: (limit = 80) => request(`/api/jarvis/audit?limit=${limit}`),

  jarvisListAgents: () => request('/api/jarvis/agents'),
  jarvisCreateAgent: (body) =>
    request('/api/jarvis/agents', { method: 'POST', body: JSON.stringify(body) }),
  jarvisUpdateAgent: (id, body) =>
    request(`/api/jarvis/agents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  jarvisRunOpenAiRuntime: (body) =>
    request('/api/jarvis/runtime/run', { method: 'POST', body: JSON.stringify(body) }),

  // WhatsApp Template Manager & Expenses (Meta WABA API)
  jarvisListWhatsAppTemplates: (status = 'all') =>
    request(`/api/jarvis/whatsapp/templates${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  jarvisCreateWhatsAppTemplate: (body) =>
    request('/api/jarvis/whatsapp/templates', { method: 'POST', body: JSON.stringify(body) }),
  jarvisGetWhatsAppTemplateStatus: (id) =>
    request(`/api/jarvis/whatsapp/templates/${encodeURIComponent(id)}`),
  jarvisGetWhatsAppExpenses: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/jarvis/whatsapp/expenses${qs ? `?${qs}` : ''}`);
  },

  // Content Calendar (Facebook & Instagram Scheduled Posts)
  jarvisListCalendarPosts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/jarvis/calendar/posts${qs ? `?${qs}` : ''}`);
  },
  jarvisCreateCalendarPost: (body) =>
    request('/api/jarvis/calendar/posts', { method: 'POST', body: JSON.stringify(body) }),
  jarvisUpdateCalendarPost: (id, body) =>
    request(`/api/jarvis/calendar/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  jarvisApproveCalendarPost: (id, body = { schedule: true }) =>
    request(`/api/jarvis/calendar/posts/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  jarvisRejectCalendarPost: (id) =>
    request(`/api/jarvis/calendar/posts/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
  jarvisCancelCalendarPost: (id) =>
    request(`/api/jarvis/calendar/posts/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  jarvisPublishCalendarPost: (id) =>
    request(`/api/jarvis/calendar/posts/${encodeURIComponent(id)}/publish`, { method: 'POST' }),
};
