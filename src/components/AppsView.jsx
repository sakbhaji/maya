import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Plug, RefreshCw } from 'lucide-react';
import { api } from '../api';

export function AppsView() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [connectingSlug, setConnectingSlug] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getApps();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleConnect = async (app) => {
    setConnectingSlug(app.slug);
    setError('');
    setMessage('');
    try {
      const res = await api.connectApp(app.slug);
      if (res?.redirectUrl) {
        window.open(res.redirectUrl, '_blank', 'noopener,noreferrer');
        setMessage(
          `${app.name} OAuth window opened! Complete Sign-in & Allow, then click Refresh Status.`
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setConnectingSlug('');
    }
  };

  const apps = data?.apps || [];

  return (
    <div className="glass-panel rounded-[26px] p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Connected Apps (1-Click OAuth)</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Connect Gmail, Google Calendar, Sheets, Facebook Ads, Slack, or Notion directly via OAuth.
          </p>
        </div>

        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-lime-300 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {message && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200">
          {message}
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {apps.map((app) => {
          const isBusy = connectingSlug === app.slug;
          return (
            <div
              key={app.slug}
              className="glass-card glass-card-hover rounded-[20px] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-lime-300">
                    <Plug className="w-4 h-4" />
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                      app.connected
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                        : 'bg-white/[0.04] text-zinc-400 border-white/[0.1]'
                    }`}
                  >
                    {app.connected && <CheckCircle2 className="w-3 h-3" />}
                    {app.status}
                  </span>
                </div>

                <div>
                  <h2 className="font-display font-semibold text-sm text-white">{app.name}</h2>
                  <div className="text-[11px] text-emerald-400/80">{app.category}</div>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{app.description}</p>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleConnect(app)}
                className={`inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  app.connected
                    ? 'bg-white/[0.04] hover:bg-emerald-500/15 border border-white/[0.1] hover:border-emerald-400/40 text-zinc-200'
                    : 'bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 shadow-[0_0_20px_rgba(74,222,128,0.28)] hover:brightness-110'
                }`}
              >
                {isBusy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Opening OAuth...
                  </>
                ) : (
                  <>
                    <span>{app.connected ? `Reconnect ${app.name}` : `Connect ${app.name}`}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
