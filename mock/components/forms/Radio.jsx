import React from 'react';

export function Radio({ checked = false, onChange, name, value, label, description, disabled, style }) {
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, fontFamily: 'var(--font-sans)', ...style }}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onChange && onChange(value)} style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }} />
      <span style={{
        width: 16, height: 16, marginTop: 2, flexShrink: 0, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: '1px solid ' + (checked ? 'var(--primary)' : 'var(--muted-foreground)'), background: 'var(--background)',
      }}>
        {checked && <span style={{ width: 8, height: 8, borderRadius: 999, background: 'var(--primary)' }} />}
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
