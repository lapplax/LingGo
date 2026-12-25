'use client';

import React from 'react';

const G_FLOW_DOTS: ReadonlyArray<{ cx: number; cy: number; r: number; isCore?: boolean }> = [
  { cx: 20.5, cy: 7, r: 1.75 },
  { cx: 16, cy: 7, r: 1.75 },
  { cx: 11.5, cy: 7, r: 1.75 },
  { cx: 7, cy: 11.5, r: 1.75 },
  { cx: 7, cy: 16, r: 1.75 },
  { cx: 7, cy: 20.5, r: 1.75 },
  { cx: 11.5, cy: 25, r: 1.75 },
  { cx: 16, cy: 25, r: 1.75 },
  { cx: 20.5, cy: 25, r: 1.75 },
  { cx: 25, cy: 20.5, r: 1.75 },
  { cx: 25, cy: 16, r: 1.75 },
  { cx: 20.5, cy: 16, r: 1.75 },
  { cx: 16, cy: 16, r: 2.1, isCore: true },
];

export default function LingGoMark({
  className = 'h-[18px] w-[18px]',
  framed = false,
  tone = 'auto',
}: {
  className?: string;
  framed?: boolean;
  tone?: 'auto' | 'current';
}) {
  const useCurrent = tone === 'current' && !framed;
  const litFill = framed
    ? '#f5f5f3'
    : useCurrent
      ? 'currentColor'
      : 'var(--bbg-text, #171716)';
  const unlitFill = framed
    ? '#3a3a36'
    : useCurrent
      ? 'currentColor'
      : 'var(--bbg-border-strong, #d4d4d1)';

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {framed && (
        <rect
          x="1"
          y="1"
          width="30"
          height="30"
          rx="7"
          fill="#141413"
          stroke="#2e2e2b"
          strokeWidth="1.5"
        />
      )}

      <g fill={unlitFill} style={useCurrent ? { opacity: 0.25 } : undefined}>
        <circle cx="7" cy="7" r="1" />
        <circle cx="25" cy="7" r="1" />

        <circle cx="11.5" cy="11.5" r="1" />
        <circle cx="16" cy="11.5" r="1" />
        <circle cx="20.5" cy="11.5" r="1" />
        <circle cx="25" cy="11.5" r="1" />

        <circle cx="11.5" cy="16" r="1" />

        <circle cx="11.5" cy="20.5" r="1" />
        <circle cx="16" cy="20.5" r="1" />
        <circle cx="20.5" cy="20.5" r="1" />

        <circle cx="7" cy="25" r="1" />
        <circle cx="25" cy="25" r="1" />
      </g>

      {G_FLOW_DOTS.map((dot, idx) => (
        <circle
          key={`${dot.cx}-${dot.cy}`}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill={dot.isCore && !framed ? 'currentColor' : litFill}
          className={`bbg-linggo-dot ${dot.isCore ? 'bbg-linggo-core' : ''}`}
          style={{ '--dot-i': idx } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}
