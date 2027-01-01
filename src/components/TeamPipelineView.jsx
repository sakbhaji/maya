import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Kanban,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';

const STAGES = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];

const STAGE_ACCENT = {
  New: 'border-t-blue-500',
  Contacted: 'border-t-amber-500',
  Quoted: 'border-t-purple-500',
  Converted: 'border-t-emerald-500',
  Lost: 'border-t-zinc-400',
};

const ROLE_OPTIONS = [
  { id: 'owner', label: 'Owner (Full Access)', perms: 'All tabs, team management, approvals, ads, self-heal' },
  { id: 'sales_agent', label: 'Sales Agent', perms: 'CRM, Quotes, Bookings, Follow-ups, Inbox, WhatsApp, Invoices' },
  { id: 'visa_specialist', label: 'Visa Specialist', perms: 'Visas & Reminders, CRM, Bookings, Follow-ups, Inbox' },
  { id: 'marketing', label: 'Marketing', perms: 'Content Calendar, Posters, WA Templates, Campaigns' },
];

export function TeamPipelineView({ onDataMutated, onNavigate, onBuildQuote }) {
  const [subTab, setSubTab] = useState('pipeline');
  const [pipeline, setPipeline] = useState({ stages: STAGES, columns: {}, counts: {} });
  const [users, setUsers] = useState([]);
  const [activity, setActivity] = useState([]);
  const [tableReady, setTableReady] = useState(true);
  const [migrationHint, setMigrationHint] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [showAddUser, setShowAddUser] = useState(false);

  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    role: 'sales_agent',
    password: '',
  });

  const flash = (type, text) => {
    setNotice({ type, text });
    if (text) setTimeout(() => setNotice({ type: '', text: '' }), 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, uRes, aRes] = await Promise.allSettled([
        api.getTeamPipeline(),
        api.getTeamUsers(),
        api.getTeamActivity(60),
      ]);
      if (pRes.status === 'fulfilled' && pRes.value?.ok) setPipeline(pRes.value);
      if (uRes.status === 'fulfilled' && uRes.value?.ok) {
        setUsers(uRes.value.users || []);
        setTableReady(uRes.value.tableReady !== false);
        setMigrationHint(uRes.value.migrationRequired || '');
      }
      if (aRes.status === 'fulfilled' && aRes.value?.ok) setActivity(aRes.value.logs || []);
    } catch (err) {
      flash('err', err.message || 'Could not load pipeline & team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const moveLeadStage = async (leadId, status) => {
    setBusyId(leadId);
    try {
      await api.updateLead(leadId, { status });
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message || 'Could not update lead stage.');
    } finally {
      setBusyId('');
    }
  };

  const assignLead = async (leadId, assigned_to) => {
    setBusyId(leadId);
    try {
      await api.updateLead(leadId, { assigned_to: assigned_to || null });
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not assign lead.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setBusyId('create-user');
    try {
      await api.createTeamUser(newUser);
      flash('ok', `Created ${newUser.role} account for ${newUser.name}.`);
      setNewUser({ name: '', email: '', role: 'sales_agent', password: '' });
      setShowAddUser(false);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not create team member.');
    } finally {
      setBusyId('');
    }
  };

  const handleUpdateUser = async (id, patch) => {
    setBusyId(id);
    try {
      await api.updateTeamUser(id, patch);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not update team member.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`Remove team member ${u.name} (${u.email})?`)) return;
    setBusyId(u.id);
    try {
      await api.deleteTeamUser(u.id);
      flash('ok', `Removed ${u.name}.`);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not delete team member.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Pipeline & Team
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Visual CRM Kanban board, staff accounts with role-based permissions, and team activity logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {[
              { id: 'pipeline', label: 'Pipeline', icon: Kanban },
              { id: 'team', label: 'Team & Roles', icon: Users },
              { id: 'activity', label: 'Activity', icon: Activity },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id)}
                  className={`px-3 py-1 rounded-[7px] text-[12px] font-medium cursor-pointer flex items-center gap-1.5 ${
                    subTab === t.id
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
          {subTab === 'team' && (
            <button
              onClick={() => setShowAddUser((v) => !v)}
              className="mac-btn-primary px-3.5 py-2 rounded-[10px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Member
            </button>
          )}
          <button onClick={loadAll} className="mac-btn-secondary p-2 rounded-[10px] cursor-pointer" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!tableReady && migrationHint && subTab !== 'pipeline' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[12px] text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{migrationHint} (Temporary in-memory mode active until SQL migration is applied.)</span>
        </div>
      )}

      {notice.text && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-[12.5px] flex items-center justify-between ${
            notice.type === 'err'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice({ type: '', text: '' })} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Kanban CRM Pipeline */}
      {subTab === 'pipeline' && (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 items-start">
          {STAGES.map((stage) => {
            const items = pipeline.columns?.[stage] || [];
            return (
              <div
                key={stage}
                className={`mac-surface rounded-[14px] border-t-4 ${STAGE_ACCENT[stage]} p-3 space-y-2.5 min-h-[260px]`}
              >
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{stage}</span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] tabular-nums">
                    {items.length}
                  </span>
                </div>
                <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-0.5">
                  {items.length === 0 ? (
                    <div className="text-[11.5px] text-[var(--text-muted)] text-center py-6">No leads</div>
                  ) : (
                    items.map((l) => (
                      <div
                        key={l.id}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                            {l.client_name}
                          </div>
                          {l.temperature === 'Hot' && (
                            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0">
                              HOT
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {l.route_or_destination || l.service_interest || 'Travel enquiry'}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)] flex items-center justify-between">
                          <span>{l.source}</span>
                          {l.quoteCount > 0 && (
                            <span className="text-[var(--accent)] font-medium">{l.quoteCount} quote{l.quoteCount === 1 ? '' : 's'}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 pt-1">
                          <select
                            disabled={busyId === l.id}
                            value={l.status || stage}
                            onChange={(e) => moveLeadStage(l.id, e.target.value)}
                            className="mac-input flex-1 px-1.5 py-1 rounded text-[10.5px]"
                          >
                            {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          {users.length > 0 && (
                            <select
                              disabled={busyId === l.id}
                              value={l.assigned_to || ''}
                              onChange={(e) => assignLead(l.id, e.target.value)}
                              className="mac-input w-20 px-1 py-1 rounded text-[10.5px]"
                            >
                              <option value="">Unassigned</option>
                              {users.map((u) => (
                                <option key={u.id} value={u.email}>{u.name.split(' ')[0]}</option>
                              ))}
                            </select>
                          )}
                        </div>
                        {(onBuildQuote || onNavigate) && stage !== 'Converted' && (
                          <button
                            onClick={() => (onBuildQuote ? onBuildQuote(l.id) : onNavigate?.('quotes'))}
                            className="w-full text-[10.5px] font-medium text-[var(--accent)] hover:underline text-left pt-0.5 cursor-pointer"
                          >
                            + Build quote →
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Team Members & Role Permissions */}
      {subTab === 'team' && (
        <div className="space-y-4">
          {showAddUser && (
            <form onSubmit={handleCreateUser} className="mac-surface rounded-[16px] p-5 space-y-3">
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Add Team Member</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  required
                  value={newUser.name}
                  onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                  placeholder="Full Name *"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  required
                  type="email"
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                  placeholder="Email *"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                >
                  {ROLE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  placeholder="Password (8+ chars) *"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddUser(false)} className="mac-btn-secondary px-3.5 py-2 rounded-[9px] text-[12px] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === 'create-user'} className="mac-btn-primary px-4 py-2 rounded-[9px] text-[12px] font-medium cursor-pointer">
                  {busyId === 'create-user' ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          )}

          {/* Role Permissions Matrix */}
          <div className="mac-surface rounded-[16px] p-4 space-y-2.5">
            <div className="text-[13px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--accent)]" /> Role Permissions Matrix
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {ROLE_OPTIONS.map((r) => (
                <div key={r.id} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[12px] font-semibold text-[var(--text-primary)]">{r.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">{r.perms}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Staff Table */}
          <div className="mac-surface rounded-[16px] p-4">
            {users.length === 0 ? (
              <div className="text-[12.5px] text-[var(--text-muted)] py-6 text-center">
                No individual staff accounts yet — click <strong>Add Member</strong> to invite sales agents, visa specialists, or marketing staff. (Master Owner password login always remains active.)
              </div>
            ) : (
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {u.name} <span className="text-[11.5px] font-normal text-[var(--text-muted)]">· {u.email}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        Status: <strong>{u.status}</strong> · Assigned Leads: <strong>{u.assignedLeads || 0}</strong> · Converted: <strong>{u.convertedLeads || 0}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={u.role}
                        onChange={(e) => handleUpdateUser(u.id, { role: e.target.value })}
                        className="mac-input px-2.5 py-1 rounded-lg text-[11.5px]"
                      >
                        {ROLE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                      </select>
                      <button
                        onClick={() => handleUpdateUser(u.id, { status: u.status === 'active' ? 'paused' : 'active' })}
                        className="mac-btn-secondary p-1.5 rounded-lg cursor-pointer"
                        title={u.status === 'active' ? 'Pause account' : 'Activate account'}
                      >
                        {u.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => handleDeleteUser(u)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        title="Delete user"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Activity Logs */}
      {subTab === 'activity' && (
        <div className="mac-surface rounded-[16px] p-4 space-y-2">
          {activity.length === 0 ? (
            <div className="text-[12.5px] text-[var(--text-muted)] py-6 text-center">No staff activity logged yet.</div>
          ) : (
            activity.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
              >
                <div>
                  <span className="font-semibold text-[var(--text-primary)]">{log.actor_name}</span>{' '}
                  <span className="text-[var(--text-muted)]">({log.actor_role})</span> — {log.summary || log.action}
                </div>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {log.created_at ? new Date(log.created_at).toLocaleString('en-CA') : ''}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
