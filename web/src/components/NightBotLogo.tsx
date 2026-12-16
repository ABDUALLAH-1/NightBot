import React from 'react';

export function NightBotLogo({
  size = 28,
  showText = false,
  className = '',
}: {
  size?: number;
  showText?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_0_12px_rgba(0,111,238,0.45)]"
      >
        <defs>
          <linearGradient id="nbMoonGrad" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#006FEE" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="#070B14" stroke="#1D3358" strokeWidth="2" />
        <path
          d="M39.5 14C28.7 14 20 22.7 20 33.5C20 44.3 28.7 53 39.5 53C44.1 53 48.3 51.4 51.6 48.7C42.9 47.4 36.2 39.9 36.2 30.8C36.2 23.8 40.2 17.7 46 14.7C44 14.2 41.8 14 39.5 14Z"
          fill="url(#nbMoonGrad)"
        />
        <circle cx="45" cy="22" r="4" fill="#38BDF8" />
      </svg>
      {showText && (
        <span className="font-bold tracking-tight text-lg text-foreground">
          Night<span className="text-[#3B82F6]">Bot</span>
        </span>
      )}
    </span>
  );
}
