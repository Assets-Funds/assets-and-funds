import React from 'react';
import { IconButton } from '../actions/IconButton.jsx';

export function Dialog({ open, onClose, title, description, children, footer, width = 480 }) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} style={{
        width: '100%', maxWidth: width, maxHeight: '90vh', overflow: 'auto', background: 'var(--popover)', color: 'var(--popover-foreground)',
        border: '1px solid var(--border)', boxShadow: 'var(--shadow-pop)', borderRadius: 'var(--radius)', fontFamily: 'var(--font-sans)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, padding: '24px 24px 0' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {title && <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 26, lineHeight: 1.15, letterSpacing: '-0.01em' }}>{title}</h2>}
            {description && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--muted-foreground)' }}>{description}</p>}
          </div>
          {onClose && <IconButton icon="X" label="Cerrar" size="sm" onClick={onClose} style={{ marginTop: -4, marginRight: -8 }} />}
        </div>
        <div style={{ padding: 24 }}>{children}</div>
        {footer && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '16px 24px', borderTop: '1px solid var(--border)', background: 'var(--sidebar)' }}>{footer}</div>}
      </div>
    </div>
  );
}
