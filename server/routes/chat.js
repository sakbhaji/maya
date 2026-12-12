import express from 'express';
import { db } from '../supabaseClient.js';
import { runAIAssistant } from '../aiAgent.js';

const router = express.Router();

router.get('/sessions', async (req, res) => {
  try {
    const sessions = await db.listChatSessions();
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sessions', async (req, res) => {
  try {
    const session = await db.createChatSession(req.body?.title || 'New Chat');
    res.status(201).json(session);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/sessions/:id', async (req, res) => {
  try {
    await db.deleteChatSession(req.params.id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sessions/:id/messages', async (req, res) => {
  try {
    const messages = await db.getChatMessages(req.params.id);
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/message', async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }

    let activeSessionId = sessionId;
    let isNewSession = false;

    if (!activeSessionId) {
      const title = message.trim().slice(0, 48) + (message.trim().length > 48 ? '...' : '');
      const created = await db.createChatSession(title);
      activeSessionId = created.id;
      isNewSession = true;
    }

    const history = await db.getChatMessages(activeSessionId);
    if (!isNewSession && history.length === 0) {
      const title = message.trim().slice(0, 48) + (message.trim().length > 48 ? '...' : '');
      await db.updateChatSessionTitle(activeSessionId, title);
    }

    const userMsg = await db.saveChatMessage(activeSessionId, 'user', message.trim(), []);
    const aiResult = await runAIAssistant(history, message.trim());
    const assistantMsg = await db.saveChatMessage(
      activeSessionId,
      'assistant',
      aiResult.reply,
      aiResult.actions || []
    );

    res.json({
      sessionId: activeSessionId,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      mutated: aiResult.mutated,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
