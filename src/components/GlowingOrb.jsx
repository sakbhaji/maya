import React from 'react';

/**
 * Futuristic 3D-inspired Maya Voice Orb
 * Supports states: 'idle' | 'listening' | 'thinking' | 'speaking'
 */
export function GlowingOrb({ size = 'lg', thinking = false, state = null }) {
  const mode = state || (thinking ? 'thinking' : 'idle');

  const dim =
    size === 'sm'
      ? 'w-7 h-7'
      : size === 'md'
      ? 'w-12 h-12'
      : size === 'xl'
      ? 'w-28 h-28'
      : 'w-24 h-24';

  const coreDim =
    size === 'sm'
      ? 'w-3 h-3'
      : size === 'md'
      ? 'w-5 h-5'
      : size === 'xl'
      ? 'w-12 h-12'
      : 'w-10 h-10';

  const haloColor =
    mode === 'listening'
      ? 'from-pink-500/45 via-rose-500/35 to-purple-500/35'
      : mode === 'speaking'
      ? 'from-emerald-400/45 via-cyan-400/35 to-blue-500/35'
      : mode === 'thinking'
      ? 'from-violet-500/50 via-blue-500/40 to-pink-500/35'
      : 'from-violet-500/35 via-blue-500/30 to-emerald-400/30';

  const spinClass =
    mode === 'thinking'
      ? 'animate-spin'
      : mode === 'listening' || mode === 'speaking'
      ? 'animate-orb-spin'
      : 'animate-orb-spin';

  return (
    <div
      className={`relative flex items-center justify-center ${dim} select-none ${
        size === 'lg' || size === 'xl' ? 'animate-orb-float' : ''
      }`}
    >
      {/* Ambient multi-color 3D halo */}
      <div
        className={`absolute -inset-2 rounded-full bg-gradient-to-tr ${haloColor} blur-2xl transition-all duration-500 ${
          mode === 'listening' || mode === 'speaking' ? 'animate-pulse scale-110' : 'animate-orb-pulse'
        }`}
      />

      {/* Extra ripple ring when listening or speaking */}
      {(mode === 'listening' || mode === 'speaking') && (
        <div
          className={`absolute inset-0 rounded-full border-2 ${
            mode === 'listening' ? 'border-pink-400/50' : 'border-emerald-400/50'
          } animate-ping`}
        />
      )}

      {/* 3D Layered Orbital Sphere */}
      <svg viewBox="0 0 120 120" className={`relative w-full h-full ${spinClass}`}>
        <defs>
          <radialGradient id="mayaSphere3d" cx="35%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="22%" stopColor="#c084fc" stopOpacity="0.95" />
            <stop offset="52%" stopColor="#3b82f6" stopOpacity="0.92" />
            <stop offset="78%" stopColor="#ec4899" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.15" />
          </radialGradient>
          <linearGradient id="mayaArcPrimary" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#a855f7" />
            <stop offset="45%" stopColor="#3b82f6" />
            <stop offset="80%" stopColor="#ec4899" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
          <linearGradient id="mayaArcMint" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="50%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#c084fc" stopOpacity="0.2" />
          </linearGradient>
        </defs>

        <circle cx="60" cy="60" r="46" fill="url(#mayaSphere3d)" opacity="0.55" />

        <path
          d="M 60 12 A 48 48 0 1 1 18 82"
          fill="none"
          stroke="url(#mayaArcPrimary)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M 60 20 A 40 40 0 1 0 96 76"
          fill="none"
          stroke="url(#mayaArcMint)"
          strokeWidth="3.2"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M 60 28 A 32 32 0 1 1 32 48"
          fill="none"
          stroke="#f472b6"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.75"
        />
      </svg>

      {/* Luminous 3D glass core */}
      <div
        className={`absolute rounded-full bg-gradient-to-br from-violet-950/90 via-indigo-950/90 to-slate-950 border border-white/25 shadow-[inset_0_2px_14px_rgba(167,139,250,0.65),0_0_20px_rgba(59,130,246,0.45)] ${coreDim}`}
      />
    </div>
  );
}
