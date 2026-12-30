import React from 'react';

/**
 * Refined, quiet Apple-Intelligence-inspired Maya Orb.
 * States: 'idle' | 'listening' | 'thinking' | 'speaking'
 */
export function GlowingOrb({ size = 'lg', thinking = false, state = null }) {
  const mode = state || (thinking ? 'thinking' : 'idle');

  const dim =
    size === 'sm'
      ? 'w-6 h-6'
      : size === 'md'
      ? 'w-10 h-10'
      : size === 'xl'
      ? 'w-20 h-20'
      : 'w-16 h-16';

  const ringClass =
    mode === 'thinking' ? 'mac-orb-rotate-fast' : 'mac-orb-rotate';

  const auraGradient =
    mode === 'listening'
      ? 'from-rose-400/35 via-pink-400/25 to-indigo-400/25'
      : mode === 'speaking'
      ? 'from-sky-400/35 via-blue-500/25 to-emerald-400/25'
      : mode === 'thinking'
      ? 'from-blue-500/35 via-indigo-500/30 to-violet-400/25'
      : 'from-blue-400/25 via-indigo-400/20 to-sky-300/20';

  return (
    <div className={`relative inline-flex items-center justify-center ${dim} select-none`}>
      {/* Soft ambient bloom — never harsh neon */}
      <div
        className={`absolute -inset-2 rounded-full bg-gradient-to-tr ${auraGradient} blur-xl transition-all duration-500 ${
          mode === 'listening' || mode === 'speaking' ? 'animate-pulse' : 'mac-orb-breathe'
        }`}
      />

      {/* Precision frosted glass sphere */}
      <div
        className={`relative w-full h-full rounded-full overflow-hidden shadow-[0_8px_24px_-6px_rgba(0,113,227,0.32),inset_0_1px_2px_rgba(255,255,255,0.85)] border border-white/60 ${
          mode === 'listening' ? 'ring-4 ring-rose-400/25' : mode === 'speaking' ? 'ring-4 ring-blue-400/25' : ''
        }`}
      >
        <div
          className={`absolute -inset-3 bg-[conic-gradient(from_0deg,#0071e3,#5e5ce6,#bf5af2,#30d158,#0071e3)] opacity-90 blur-[6px] ${ringClass}`}
        />
        {/* Soft pearlescent specular highlight */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_26%,rgba(255,255,255,0.88)_0%,rgba(255,255,255,0.22)_38%,rgba(15,23,42,0.12)_100%)]" />
      </div>
    </div>
  );
}
