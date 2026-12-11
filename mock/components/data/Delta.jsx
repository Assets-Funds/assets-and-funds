import React from 'react';
import { Icon } from '../core/Icon.jsx';

export function Delta({ value = 0, suffix = ' %', decimals = 2, showIcon = true, variant = 'text', size = 'md', style }) {
  const abs = Math.abs(value).toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const sign = value > 0 ? '+' : value < 0 ? '\u2212' : '';
  const color = value > 0 ? 'var(--positive)' : value < 0 ? 'var(--negative)' : 'var(--muted-foreground)';
  const bg = value > 0 ? 'var(--positive-soft)' : value < 0 ? 'var(--negative-soft)' : 'var(--muted)';
  const icon = value > 0 ? 'ArrowUpRight' : value < 0 ? 'ArrowDownRight' : 'Minus';
  const fs = size === 'sm' ? 12 : 13;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 2, color: color, fontFamily: 'var(--font-sans)', fontSize: fs, fontWeight: 500,
      fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
      ...(variant === 'badge' ? { background: bg, padding: '2px 6px' } : {}), ...style,
    }}>
      {showIcon && <Icon name={icon} size={fs + 1} strokeWidth={2} />}
      {sign + abs + suffix}
    </span>
  );
}
