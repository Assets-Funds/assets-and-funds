import React from 'react';
import { Icon } from '../core/Icon.jsx';

const ICONS = { info: ['Info', 'var(--chart-1)'], positive: ['CircleCheck', 'var(--positive)'], negative: ['CircleAlert', 'var(--negative)'] };

export function Toast({ tone = 'info', title, description, action, onClose, style }) {
  const [icon, color] = ICONS[tone] || ICONS.info;
  return (
    <div role="status" className="dark" style={{
      display: 'flex', gap: 12, alignItems: 'flex-start', width: 380, maxWidth: '100%', padding: 16,
      background: 'var(--card)', color: 'var(--foreground)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-pop)',
      borderRadius: 'var(--radius)', fontFamily: 'var(--font-sans)', ...style,
    }}>
      <Icon name={icon} size={18} color={tone === 'info' ? 'currentColor' : undefined} style={{ marginTop: 1, color: color }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        {title && <span style={{ fontSize: 14, fontWeight: 500 }}>{title}</span>}
        {description && <span style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--muted-foreground)' }}>{description}</span>}
        {action && <div style={{ marginTop: 6 }}>{action}</div>}
      </div>
      {onClose && (
        <button type="button" aria-label="Cerrar" onClick={onClose} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--muted-foreground)', display: 'inline-flex' }}>
          <Icon name="X" size={16} />
        </button>
      )}
    </div>
  );
}
