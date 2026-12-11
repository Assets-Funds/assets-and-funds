import React from 'react';

export function Switch({ checked = false, onChange, label, disabled, style }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--foreground)', ...style }}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange && onChange(e.target.checked)} style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }} />
      <span style={{
        position: 'relative', width: 36, height: 20, flexShrink: 0, borderRadius: 'var(--radius)',
        background: checked ? 'var(--primary)' : 'var(--border)', transition: 'background var(--duration-base) var(--ease-standard)',
      }}>
        <span style={{
          position: 'absolute', top: 3, left: checked ? 19 : 3, width: 14, height: 14, background: 'var(--background)',
          boxShadow: 'var(--shadow-sm)', transition: 'left var(--duration-base) var(--ease-standard)',
        }} />
      </span>
      {label}
    </label>
  );
}
