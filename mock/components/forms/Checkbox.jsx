import React from 'react';
import { Icon } from '../core/Icon.jsx';

export function Checkbox({ checked = false, onChange, label, description, disabled, style }) {
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, fontFamily: 'var(--font-sans)', ...style }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange && onChange(e.target.checked)} style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }} />
      <span style={{
        width: 16, height: 16, marginTop: 2, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: '1px solid ' + (checked ? 'var(--primary)' : 'var(--muted-foreground)'), background: checked ? 'var(--primary)' : 'var(--background)',
        color: 'var(--primary-foreground)', borderRadius: 'var(--radius)', transition: 'background var(--duration-fast)',
      }}>
        {checked && <Icon name="Check" size={12} strokeWidth={2.5} />}
      </span>
      {(label || description) && (
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {label && <span style={{ fontSize: 14, color: 'var(--foreground)', lineHeight: 1.4 }}>{label}</span>}
          {description && <span style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.45 }}>{description}</span>}
        </span>
      )}
    </label>
  );
}
