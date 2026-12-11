import React from 'react';

export function Card({ eyebrow, title, action, footer, children, padding = 24, variant = 'default', style }) {
  const bg = variant === 'sunken' ? 'var(--muted)' : variant === 'inverse' ? 'var(--primary-deep)' : 'var(--card)';
  const fg = variant === 'inverse' ? 'var(--primary-deep-foreground)' : 'var(--card-foreground)';
  const bd = variant === 'default' ? '1px solid var(--border)' : '1px solid transparent';
  const sub = variant === 'inverse' ? 'oklch(0.85 0.02 240)' : 'var(--muted-foreground)';
  const hasHeader = eyebrow || title || action;
  return (
    <section style={{ background: bg, color: fg, border: bd, borderRadius: 'var(--radius)', display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-sans)', ...style }}>
      {hasHeader && (
        <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, padding: padding + 'px ' + padding + 'px 0' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            {eyebrow && <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.14em', textTransform: 'uppercase', color: sub }}>{eyebrow}</span>}
            {title && <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 22, lineHeight: 1.2, letterSpacing: '-0.01em' }}>{title}</h3>}
          </div>
          {action && <div style={{ flexShrink: 0 }}>{action}</div>}
        </header>
      )}
      <div style={{ padding: padding, flex: 1 }}>{children}</div>
      {footer && <footer style={{ borderTop: '1px solid ' + (variant === 'inverse' ? 'oklch(1 0 0 / 14%)' : 'var(--border)'), padding: '14px ' + padding + 'px' }}>{footer}</footer>}
    </section>
  );
}
