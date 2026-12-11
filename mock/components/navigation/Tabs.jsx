import React from 'react';

export function Tabs({ items = [], value, onChange, variant = 'underline', size = 'md', style }) {
  const list = items.map((i) => (typeof i === 'string' ? { id: i, label: i } : i));
  if (variant === 'segmented') {
    return (
      <div role="tablist" style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 'var(--radius)', fontFamily: 'var(--font-sans)', ...style }}>
        {list.map((it, i) => {
          const active = it.id === value;
          return (
            <button key={it.id} role="tab" aria-selected={active} type="button" onClick={() => onChange && onChange(it.id)} style={{
              height: size === 'sm' ? 28 : 34, padding: '0 ' + (size === 'sm' ? 10 : 14) + 'px', border: 0,
              borderLeft: i ? '1px solid var(--border)' : 0, cursor: 'pointer',
              fontFamily: 'inherit', fontSize: size === 'sm' ? 12 : 13, fontWeight: 500, fontVariantNumeric: 'tabular-nums',
              background: active ? 'var(--foreground)' : 'transparent', color: active ? 'var(--background)' : 'var(--muted-foreground)',
              transition: 'background var(--duration-fast), color var(--duration-fast)',
            }}>{it.label}</button>
          );
        })}
      </div>
    );
  }
  return (
    <div role="tablist" style={{ display: 'flex', gap: 28, borderBottom: '1px solid var(--border)', fontFamily: 'var(--font-sans)', ...style }}>
      {list.map((it) => {
        const active = it.id === value;
        return (
          <button key={it.id} role="tab" aria-selected={active} type="button" onClick={() => onChange && onChange(it.id)} style={{
            position: 'relative', background: 'none', border: 0, padding: '0 0 12px', marginBottom: -1, cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 14, fontWeight: 500, color: active ? 'var(--foreground)' : 'var(--muted-foreground)',
            borderBottom: '2px solid ' + (active ? 'var(--foreground)' : 'transparent'), display: 'inline-flex', gap: 8, alignItems: 'center',
          }}>
            {it.label}
            {it.count != null && <span style={{ fontSize: 12, color: 'var(--muted-foreground)', fontVariantNumeric: 'tabular-nums' }}>{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
