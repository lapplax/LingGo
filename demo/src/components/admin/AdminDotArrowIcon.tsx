import React from 'react';

const LEFT_DOTS: ReadonlyArray<{ cx: number; cy: number; d: number }> = [
  { cx: 3, cy: 9, d: 0 },
  { cx: 6, cy: 6, d: 1 },
  { cx: 6, cy: 12, d: 2 },
  { cx: 9, cy: 3, d: 3 },
  { cx: 9, cy: 15, d: 4 },
  { cx: 6, cy: 9, d: 5 },
  { cx: 9, cy: 9, d: 6 },
  { cx: 12, cy: 9, d: 7 },
  { cx: 15, cy: 9, d: 8 },
];

export default function AdminDotArrowIcon({
  direction = 'left',
  className = '',
}: {
  direction?: 'left' | 'right';
  className?: string;
}) {
  const isRight = direction === 'right';
  return (
    <svg
      className={`bbg-dot-arrow-ico ${isRight ? 'bbg-dot-arrow-ico--right' : 'bbg-dot-arrow-ico--left'} ${className}`.trim()}
      viewBox="0 0 18 18"
      aria-hidden="true"
    >
      {LEFT_DOTS.map((dot) => (
        <circle
          key={dot.d}
          cx={isRight ? 18 - dot.cx : dot.cx}
          cy={dot.cy}
          r="1.05"
          style={{ '--d': dot.d } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}
