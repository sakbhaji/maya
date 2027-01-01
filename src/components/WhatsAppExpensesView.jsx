import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { api } from '../api';

function isoDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function WhatsAppExpensesView() {
  const [startDate, setStartDate] = useState(isoDaysAgo(29));
  const [endDate, setEndDate] = useState(isoDaysAgo(0));
  const [granularity, setGranularity] = useState('DAILY');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.jarvisGetWhatsAppExpenses({
        start_date: startDate,
        end_date: endDate,
        granularity,
      });
      setData(res);
      if (!res.ok && res.error) setError(res.error);
    } catch (err) {
      setError(err.message || 'Failed to fetch WhatsApp pricing analytics.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, granularity]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const currency = data?.currency || 'USD';
  const totals = data?.totals || { total_spend: 0, total_volume: 0, billable_volume: 0, free_volume: 0 };
  const byCategory = data?.by_category || [];
  const series = data?.series || [];
  const maxPeriodVol = Math.max(1, ...series.map((s) => s.volume || 0));

  const fmtMoney = (val) =>
    new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(Number(val || 0));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              WhatsApp Expenses
            </h1>
          </div>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Meta WABA <code className="text-xs">pricing_analytics</code> billing data — strictly separated from Meta Ads spend
          </p>
        </div>
        <button
          onClick={loadExpenses}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Billing
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Granularity</label>
          <select
            value={granularity}
            onChange={(e) => setGranularity(e.target.value)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="DAILY">Daily</option>
            <option value="MONTHLY">Monthly</option>
          </select>
        </div>
        <div className="flex gap-1.5 ml-auto">
          {[
            { label: '7D', days: 6 },
            { label: '30D', days: 29 },
            { label: '90D', days: 89 },
          ].map((p) => (
            <button
              key={p.label}
              onClick={() => {
                setStartDate(isoDaysAgo(p.days));
                setEndDate(isoDaysAgo(0));
              }}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Total WhatsApp Spend ({currency})</div>
          <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1">{fmtMoney(totals.total_spend)}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Separate from Meta Ads spend</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Total Message Volume</div>
          <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1">{Number(totals.total_volume || 0).toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Reported by Meta WABA</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Billable Messages</div>
          <div className="text-2xl font-semibold text-amber-600 dark:text-amber-400 mt-1">{Number(totals.billable_volume || 0).toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Templates & paid categories</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Free Service Window</div>
          <div className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400 mt-1">{Number(totals.free_volume || 0).toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Zero-cost 24h replies</div>
        </div>
      </div>

      {/* Category Breakdown & Daily/Monthly Volume */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[var(--accent)]" /> Cost by Message Category
          </h3>
          {byCategory.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-6 text-center">
              No billable WhatsApp category activity recorded by Meta in this date range.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-2 font-semibold">Category</th>
                  <th className="py-2 font-semibold text-right">Volume</th>
                  <th className="py-2 font-semibold text-right">Billable</th>
                  <th className="py-2 font-semibold text-right">Cost ({currency})</th>
                </tr>
              </thead>
              <tbody>
                {byCategory.map((c) => (
                  <tr key={c.category} className="border-b border-[var(--border-hairline)] last:border-0">
                    <td className="py-2.5 font-medium text-[var(--text-primary)]">{c.category}</td>
                    <td className="py-2.5 text-right text-[var(--text-secondary)]">{c.volume}</td>
                    <td className="py-2.5 text-right text-[var(--text-secondary)]">{c.billable_volume}</td>
                    <td className="py-2.5 text-right font-semibold text-[var(--text-primary)]">{fmtMoney(c.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--accent)]" /> {granularity === 'MONTHLY' ? 'Monthly' : 'Daily'} Volume & Spend
          </h3>
          {series.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-6 text-center">
              No time-series data points returned for this range.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {series.map((row) => (
                <div key={row.period} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-[var(--text-secondary)]">{row.period}</span>
                    <span className="text-[var(--text-primary)] font-medium">
                      {row.volume} msgs · {fmtMoney(row.cost)}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${Math.max(4, Math.round((row.volume / maxPeriodVol) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Reconciliation Strip */}
      {data?.reconciliation && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>
              <strong>Meta Billing Reconciliation:</strong> Meta reported{' '}
              <strong>{data.reconciliation.meta_reported_volume ?? 0}</strong> messages vs{' '}
              <strong>{data.reconciliation.local_outbound_logged ?? 0}</strong> outbound messages logged in Supabase CRM.
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-muted)]">
            {data.reconciliation.status}
          </span>
        </div>
      )}
    </div>
  );
}
