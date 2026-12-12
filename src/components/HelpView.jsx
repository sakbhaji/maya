import React from 'react';
import { CheckCircle2, Database, KeyRound, Server, ShieldCheck } from 'lucide-react';

export function HelpView({ status }) {
  const steps = [
    {
      icon: Database,
      title: '1. Run Supabase SQL Schema',
      done: status?.supabaseConnected,
      desc: 'Open your Supabase project → SQL Editor → paste and run supabase/schema.sql. This creates leads, bookings, chat_sessions, and chat_messages tables with sample Canada-India data.',
    },
    {
      icon: KeyRound,
      title: '2. Add Keys to .env',
      done: status?.supabaseConnected && status?.metaAiConnected,
      desc: 'Copy .env.example to .env and paste SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and META_AI_API_KEY. Keys stay 100% server-side in Express.',
    },
    {
      icon: Server,
      title: '3. Deploy to Hostinger Cloud Startup',
      done: false,
      desc: 'In Hostinger hPanel → Websites → Add Node.js Web App (or upload zip via File Manager / Git), set Build Command to "npm run build", Start Command to "npm start", and add the .env variables in hPanel.',
    },
    {
      icon: ShieldCheck,
      title: '4. Strict Supabase-Only AI Guardrail',
      done: true,
      desc: 'Guruji AI has zero external webhooks or system access. It can ONLY read and write your Supabase bookings and leads tables based on your chat instructions.',
    },
  ];

  return (
    <div className="glass-panel rounded-[26px] p-6 sm:p-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Setup & Hostinger Deployment</h1>
        <p className="text-xs text-zinc-400 mt-1">
          Everything you need to run locally and upload to your Hostinger Cloud Startup plan.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div key={step.title} className="glass-card rounded-[20px] p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-lime-300">
                  <Icon className="w-4 h-4" />
                </div>
                {step.done && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 bg-emerald-500/15 px-2.5 py-0.5 rounded-full border border-emerald-400/25">
                    <CheckCircle2 className="w-3 h-3" /> Active
                  </span>
                )}
              </div>
              <h2 className="font-display font-semibold text-sm text-white">{step.title}</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">{step.desc}</p>
            </div>
          );
        })}
      </div>

      <div className="glass-card rounded-[20px] p-5">
        <div className="text-xs font-semibold text-emerald-300 mb-2">Local Quick Commands</div>
        <pre className="text-xs text-zinc-300 bg-[#060B08] rounded-xl p-4 overflow-x-auto border border-white/[0.06]">
{`cp .env.example .env
npm install
npm run dev          # Local dev (Frontend :5173 + Express API :3000)

# For Hostinger Cloud Startup Production:
npm run build        # Builds React app into dist/
npm start            # Express serves both /api/* and dist/ on PORT`}
        </pre>
      </div>
    </div>
  );
}
