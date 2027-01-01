import express from 'express';
import {
  getSkillById,
  listAllSkills,
  runCreatorCriticWorkflow,
  scanSkillSecurity,
  updateSkillAdmin,
} from '../services/skillLoader.js';
import { supabase } from '../supabaseClient.js';

const router = express.Router();

// GET /api/skills — List all modular skills + recent event-driven execution logs + agent states
router.get('/', async (_req, res) => {
  try {
    const skills = await listAllSkills();
    let logs = [];
    let agentStates = [];

    if (supabase) {
      const [logsRes, stateRes] = await Promise.all([
        supabase.from('agent_execution_logs').select('*').order('created_at', { ascending: false }).limit(25),
        supabase.from('jarvis_agent_state').select('*').order('agent_id', { ascending: true }),
      ]);
      if (!logsRes.error && Array.isArray(logsRes.data)) logs = logsRes.data;
      if (!stateRes.error && Array.isArray(stateRes.data)) agentStates = stateRes.data;
    }

    const totalTokensSaved = logs.reduce((s, r) => s + Number(r.tokens_saved_estimate || 0), 0);
    const fastPathCount = logs.filter((r) => r.used_fast_path).length;

    res.json({
      skills,
      summary: {
        total: skills.length,
        enabled: skills.filter((s) => s.enabled).length,
        disabled: skills.filter((s) => !s.enabled).length,
        verified: skills.filter((s) => s.security_status === 'verified').length,
        fastPathCount,
        totalTokensSaved,
      },
      agentStates,
      recentLogs: logs,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/skills/:id — Admin enable/disable, edit SKILL.md, spending limits & approval gates
router.patch('/:id', async (req, res) => {
  try {
    const updated = await updateSkillAdmin(req.params.id, req.body || {});
    res.json({ ok: true, skill: updated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// POST /api/skills/:id/test — Admin test runner for individual skill (Creator -> Critic -> Fast-Path)
router.post('/:id/test', async (req, res) => {
  try {
    const skill = await getSkillById(req.params.id);
    if (!skill) return res.status(404).json({ ok: false, error: 'Skill not found' });

    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) return res.status(400).json({ ok: false, error: 'Please provide a test prompt.' });

    const result = await runCreatorCriticWorkflow({
      skillId: skill.skill_id,
      prompt,
      eventSource: 'admin-skill-test',
      budgetCad: Number(req.body?.budgetCad || 0),
      dryRun: true,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/skills/scan — Security check preview before importing/editing third-party SKILL.md
router.post('/scan', (req, res) => {
  const report = scanSkillSecurity(req.body?.content_md || '');
  res.json(report);
});

// POST /api/skills/approvals/:taskId — Client approves or rejects an Awaiting Approval task
router.post('/approvals/:taskId', async (req, res) => {
  try {
    if (!supabase) return res.status(400).json({ error: 'Supabase not configured' });
    const decision = String(req.body?.decision || '').toLowerCase();
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject' });
    }
    const nextStatus = decision === 'approve' ? 'Completed' : 'Failed';
    const nextVerdict = decision === 'approve' ? 'Approved' : 'Revision Requested';
    const decisionTag = decision === 'approve' ? '[Approved by Client]' : '[Rejected by Client]';
    const { data: existingTask } = await supabase
      .from('ai_agent_tasks')
      .select('notes')
      .eq('id', req.params.taskId)
      .maybeSingle();
    const mergedNotes = [existingTask?.notes, decisionTag].filter(Boolean).join(' ');
    const { data, error } = await supabase
      .from('ai_agent_tasks')
      .update({ status: nextStatus, review_verdict: nextVerdict, notes: mergedNotes })
      .eq('id', req.params.taskId)
      .select('*')
      .single();
    if (error) throw error;
    res.json({ ok: true, task: data });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

export default router;
