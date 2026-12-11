import React from 'react';

const TONES = {
  neutral: ['var(--foreground)', 'var(--muted)', 'var(--border)'],
  primary: ['var(--primary)', 'var(--primary-soft)', 'var(--primary)'],
  positive: ['var(--positive)', 'var(--positive-soft)', 'var(--positive)'],
  negative: ['var(--negative)', 'var(--negative-soft)', 'var(--negative)'],
  warning: ['var(--warning)', 'var(--warning-soft)', 'var(--warning)'],
};

export function Badge({ tone = 'neutral', variant = 'soft', children, style }) {
  const [fg, soft, line] = TONES[tone] || TONES.neutral;
  const solid = variant === 'solid';
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, height: 22, padding: '0 8px',
      fontFamily: 'var(--font-sans)', fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', whiteSpace: 'nowrap',
      color: solid ? 'var(--background)' : fg,
      background: solid ? fg : variant === 'outline' ? 'transparent' : soft,
      border: '1px solid ' + (variant === 'outline' ? line : 'transparent'), borderRadius: 'var(--radius)', ...style,
    }}>{children}</span>
  );
}
