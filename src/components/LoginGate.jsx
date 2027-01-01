import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { api } from '../api';

export function LoginGate({ onAuthenticated }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      await api.authLogin(password, email.trim());
      onAuthenticated();
    } catch (err) {
      setError(err.message || 'Invalid credentials');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen mac-canvas flex items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-7 shadow-xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#1D1D1F] dark:bg-white flex items-center justify-center text-white dark:text-[#1D1D1F]">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-semibold text-[var(--text-primary)]">
              Guruji Travel JARVIS
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Owner &amp; Team Workspace
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Staff Email <span className="text-[var(--text-muted)] font-normal">(blank for Owner)</span>
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="agent@gurujitravel.ca (optional)"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={email.trim() ? 'Enter staff password' : 'Enter owner password'}
              autoFocus
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[var(--accent)] text-white py-2.5 text-sm font-semibold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Unlock Dashboard'}
          </button>
        </form>

        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-hairline)]">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
          <span>Signed HttpOnly session · API &amp; MCP RBAC enforced server-side</span>
        </div>
      </div>
    </div>
  );
}
