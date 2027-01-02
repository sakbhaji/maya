import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  config,
  isComposioConfigured,
  isDeepgramConfigured,
  isElevenLabsConfigured,
  isGeminiConfigured,
  isGoogleOAuthConfigured,
  isMetaAIConfigured,
  isPlivoConfigured,
  isSupabaseConfigured,
  isWhatsAppConfigured,
} from './config.js';
import dashboardRoutes from './routes/dashboard.js';
import bookingsRoutes from './routes/bookings.js';
import leadsRoutes from './routes/leads.js';
import quotesRoutes from './routes/quotes.js';
import visasRoutes from './routes/visas.js';
import teamRoutes from './routes/team.js';
import chatRoutes from './routes/chat.js';
import voiceRoutes from './routes/voice.js';
import appsRoutes from './routes/apps.js';
import callsRoutes from './routes/calls.js';
import whatsappRoutes from './routes/whatsapp.js';
import followupsRoutes from './routes/followups.js';
import sainikCallsRoutes from './routes/sainikCalls.js';
import metaWebhookRoutes from './routes/metaWebhook.js';
import metaAdminRoutes from './routes/metaAdmin.js';
import campaignsRoutes from './routes/campaigns.js';
import googleWorkspaceRoutes from './routes/googleWorkspace.js';
import invoicesRoutes from './routes/invoices.js';
import skillsRoutes from './routes/skills.js';
import manychatRoutes from './routes/manychat.js';
import mayaBrainRoutes from './routes/mayaBrain.js';
import inboxRoutes from './routes/inbox.js';
import postersRoutes from './routes/posters.js';
import mcpRoutes, {
  buildOAuthProtectedResourceMetadata,
  buildOAuthServerMetadata,
} from './routes/mcp.js';
import jarvisIntegrationRoutes from './routes/jarvisIntegration.js';
import { authRouter, requireApiAuth } from './middleware/authGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');
const publicPath = path.resolve(__dirname, '../public');

const app = express();
app.use(cors());
app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// OAuth 2.0 Discovery Metadata for Remote MCP (RFC 9728 & RFC 8414)
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json(buildOAuthProtectedResourceMetadata(req));
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.json(buildOAuthServerMetadata(req));
});

// Password Auth & Global API Security Middleware
app.use('/api/auth', authRouter);
app.use(requireApiAuth);

// API Routes
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/quotes', quotesRoutes);
app.use('/api/visas', visasRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/apps', appsRoutes);
app.use('/api/calls', callsRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/followups', followupsRoutes);
app.use('/api/sainik-calls', sainikCallsRoutes);
app.use('/api/webhooks/meta', metaWebhookRoutes);
app.use('/api/meta-admin', metaAdminRoutes);
app.use('/api/webhooks/manychat', manychatRoutes);
app.use('/api/maya', mayaBrainRoutes);
app.use('/api/inbox', inboxRoutes);
app.use('/api/campaigns', campaignsRoutes);
app.use('/api/google', googleWorkspaceRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/skills', skillsRoutes);
app.use('/api/posters', postersRoutes);
app.use('/api/mcp', mcpRoutes);
app.use('/api/jarvis', jarvisIntegrationRoutes);

// Public legal pages (no authentication required, works in both Vercel and standalone Node)
const legalPages = {
  '/privacy-policy': 'privacy-policy.html',
  '/terms': 'terms.html',
  '/data-deletion': 'data-deletion.html',
};
for (const [routePath, fileName] of Object.entries(legalPages)) {
  app.get([routePath, `${routePath}/`], (_req, res) => {
    const distFile = path.join(distPath, fileName);
    const pubFile = path.join(publicPath, fileName);
    const target = fs.existsSync(distFile) ? distFile : pubFile;
    if (fs.existsSync(target)) {
      return res.status(200).sendFile(target);
    }
    return res.status(404).send('Page not found');
  });
}

// Serve built React frontend in production (Hostinger Cloud Startup single-app mode)
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Global Express error handler (prevents raw stack traces & unhandled JSON parse errors)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err?.status || err?.statusCode || 500;
  console.error('[Express Error]', req.method, req.originalUrl, err?.message || err);
  if (res.headersSent) return;
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? 'Internal server error' : err?.message || 'Request failed',
  });
});

if (!process.env.VERCEL) {
  app.listen(config.port, () => {
    console.log(`\n✨ Guruji Travel MAYA Server running on http://localhost:${config.port}`);
    console.log(`   Supabase   : ${isSupabaseConfigured ? 'CONNECTED (Live)' : 'DEMO MODE'}`);
    console.log(`   Meta AI    : ${isMetaAIConfigured ? `CONNECTED (${config.metaAiModel})` : 'NOT SET'}`);
    console.log(`   Gemini     : ${isGeminiConfigured ? `FALLBACK READY (${config.geminiModel})` : 'NOT SET'}`);
    console.log(`   Deepgram   : ${isDeepgramConfigured ? 'VOICE INPUT READY' : 'NOT SET'}`);
    console.log(`   ElevenLabs : ${isElevenLabsConfigured ? 'VOICE OUTPUT READY' : 'NOT SET'}`);
    console.log(`   Composio   : ${isComposioConfigured ? 'MULTI-APP HUB READY' : 'NOT SET'}`);
    console.log(`   Plivo      : ${isPlivoConfigured ? `CALLING READY (${config.plivoPhoneNumber})` : 'NOT SET'}`);
    console.log(`   WhatsApp   : ${isWhatsAppConfigured ? 'CLOUD API READY' : 'NOT SET'}\n`);
  });
}

export default app;
