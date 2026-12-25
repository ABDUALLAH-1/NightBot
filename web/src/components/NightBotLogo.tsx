import React, { useId } from 'react';
import { tx } from '../i18n/tx.js';

type MarkVariant = 'color' | 'white' | 'black';

// Traced from the NightBot brand files (2000px art, 1932-unit grid).
const MARK_COLORS: Record<MarkVariant, { disc: string; glyph: string }> = {
  color: { disc: '#F8FDFF', glyph: 'gradient' },
  white: { disc: '#000000', glyph: '#FFFFFF' },
  black: { disc: '#FFFFFF', glyph: '#000000' },
};

export function NightBotMark({
  size = 28,
  variant = 'color',
  className = '',
}: {
  size?: number;
  variant?: MarkVariant;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = `nb-disc-${uid}`;
  const gradId = `nb-grad-${uid}`;
  const { disc, glyph } = MARK_COLORS[variant];
  const glyphFill = glyph === 'gradient' ? `url(#${gradId})` : glyph;

  return (
    <svg width={size} height={size} viewBox="0 0 1932 1932" aria-hidden="true" className={`shrink-0 ${className}`}>
      <defs>
        <clipPath id={clipId}>
          <circle cx="966" cy="966" r="966" />
        </clipPath>
        {glyph === 'gradient' && (
          <linearGradient id={gradId} x1="0" y1="0" x2="1490" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#0767F2" />
            <stop offset="1" stopColor="#82C1FC" />
          </linearGradient>
        )}
      </defs>
      <circle cx="966" cy="966" r="966" fill={disc} />
      <g clipPath={`url(#${clipId})`}>
        <circle cx="445" cy="1500" r="642" fill={glyphFill} />
      </g>
      <line x1="1304" y1="618" x2="760" y2="1162" stroke={glyphFill} strokeWidth="94" />
      <circle cx="1304" cy="618" r="186" fill={glyphFill} />
      <circle cx="331" cy="1135" r="128" fill={disc} />
      <circle cx="813" cy="1610" r="128" fill={disc} />
    </svg>
  );
}

export function NightBotLogo({
  size = 28,
  showText = false,
  variant = 'color',
  className = '',
}: {
  size?: number;
  showText?: boolean;
  variant?: MarkVariant;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <NightBotMark size={size} variant={variant} />
      {showText && <span className="font-semibold tracking-tight text-lg text-foreground">NightBot</span>}
    </span>
  );
}

const BRAND_FONT = '"Montserrat", "Inter", ui-sans-serif, system-ui, sans-serif';

/** Full wordmark: mark, stacked "Night™ / Bot" and the "All In One Discord Bot" tagline. */
export function NightBotLockup({ height = 56, variant = 'white' }: { height?: number; variant?: MarkVariant }) {
  const word = height * 0.46;
  return (
    <span
      dir="ltr"
      role="img"
      aria-label={tx('NightBot, All In One Discord Bot')}
      className="inline-flex items-center select-none text-foreground"
      style={{ gap: height * 0.22, fontFamily: BRAND_FONT }}
    >
      <NightBotMark size={height} variant={variant} />
      <span
        aria-hidden="true"
        style={{ display: 'grid', gridTemplateColumns: 'auto auto', alignItems: 'end', columnGap: word * 0.3 }}
      >
        <span
          style={{
            gridColumn: '1 / span 2',
            fontSize: word,
            fontWeight: 700,
            lineHeight: 0.92,
            letterSpacing: '-0.01em',
          }}
        >
          Night
          <sup style={{ fontSize: word * 0.28, fontWeight: 600, verticalAlign: 'top', marginInlineStart: 2 }}>TM</sup>
        </span>
        <span style={{ fontSize: word, fontWeight: 700, lineHeight: 0.92, letterSpacing: '-0.01em' }}>Bot</span>
        <span style={{ fontSize: word * 0.27, fontWeight: 300, lineHeight: 1.1, paddingBottom: word * 0.06 }}>
          All In One
          <br />
          Discord Bot
        </span>
      </span>
    </span>
  );
}
