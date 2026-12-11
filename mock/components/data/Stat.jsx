import React from 'react';
import { Delta } from './Delta.jsx';

export function Stat({ label, value, delta, deltaSuffix = ' %', caption, size = 'md', style }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontFamily: 'var(--font-sans)', minWidth: 0, ...style }}>
      {label && <span style={{fontSize:11,fontWeight:500,letterSpacing:'0.14em',textTransform:'uppercase',color:'var(--muted-foreground)'}}>{label}</span>}
      <span style={{ fontFamily: 'var(--font-serif)', fontSize: size === 'lg' ? 48 : size === 'sm' ? 24 : 32, lineHeight: 1.05, letterSpacing: '-0.015em', color: 'var(--foreground)', fontVariantNumeric: 'lining-nums tabular-nums', whiteSpace: 'nowrap' }}>{value}</span>
      {(delta != null || caption) && (
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--muted-foreground)' }}>
          {delta != null && <Delta value={delta} suffix={deltaSuffix} />}
          {caption}
        </span>
      )}
    </div>
  );
}
