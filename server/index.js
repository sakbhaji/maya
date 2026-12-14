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
  isMetaAIConfigured,
  isPlivoConfigured,
  isSupabaseConfigured,
  isWhatsAppConfigured,
} from './config.js';
import dashboardRoutes from './routes/dashboard.js';
import bookingsRoutes from './routes/bookings.js';
import leadsRoutes from './routes/leads.js';
import chatRoutes from './routes/chat.js';
import voiceRoutes from './routes/voice.js';
import appsRoutes from './routes/apps.js';
import callsRoutes from './routes/calls.js';
import whatsappRoutes from './routes/whatsapp.js';
import followupsRoutes from './routes/followups.js';
import sainikCallsRoutes from './routes/sainikCalls.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// API Routes
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/apps', appsRoutes);
app.use('/api/calls', callsRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/followups', followupsRoutes);
app.use('/api/sainik-calls', sainikCallsRoutes);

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
