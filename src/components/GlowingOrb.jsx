import React from 'react';

export function GlowingOrb({ size = 'lg', thinking = false }) {
  const dim = size === 'sm' ? 'w-7 h-7' : size === 'md' ? 'w-11 h-11' : 'w-20 h-20';
  const innerDim = size === 'sm' ? 'w-3 h-3' : size === 'md' ? 'w-5 h-5' : 'w-9 h-9';

  return (
    <div className={`relative flex items-center justify-center ${dim} select-none`}>
      {/* Ambient outer halo */}
      <div
        className={`absolute inset-0 rounded-full bg-emerald-400/25 blur-xl ${
          thinking ? 'animate-ping' : 'animate-orb-pulse'
        }`}
      />
      {/* Rotating vortex rings */}
      <svg
        viewBox="0 0 100 100"
        className={`relative w-full h-full ${thinking ? 'animate-spin' : 'animate-orb-spin'}`}
      >
        <defs>
          <radialGradient id="orbGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#050806" />
            <stop offset="55%" stopColor="#16a34a" stopOpacity="0.9" />
            <stop offset="85%" stopColor="#84cc16" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="vortexArc" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#bef264" />
            <stop offset="50%" stopColor="#22c55e" />
            <stop offset="100%" stopColor="#064e3b" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="44" fill="url(#orbGlow)" opacity="0.55" />
        <path
          d="M 50 10 A 40 40 0 1 1 14 68"
          fill="none"
          stroke="url(#vortexArc)"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M 50 17 A 33 33 0 1 0 80 64"
          fill="none"
          stroke="#4ade80"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="M 50 24 A 26 26 0 1 1 26 42"
          fill="none"
          stroke="#bef264"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
      {/* Deep dark center core */}
      <div
        className={`absolute rounded-full bg-[#040805] border border-emerald-400/35 shadow-[inset_0_0_12px_rgba(74,222,128,0.5)] ${innerDim}`}
      />
    </div>
  );
}
