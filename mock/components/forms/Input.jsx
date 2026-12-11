import React from 'react';

const H = { sm: 32, md: 40, lg: 48 };

export function Input({ label, hint, error, prefix, suffix, size = 'md', id, style, inputStyle, onFocus, onBlur, disabled, ...rest }) {
  const [focus, setFocus] = React.useState(false);
  const autoId = React.useId();
  const iid = id || autoId;
  const bd = error ? 'var(--destructive)' : focus ? 'var(--foreground)' : 'var(--input)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontFamily: 'var(--font-sans)', ...style }}>
      {label && <label htmlFor={iid} style={{fontSize:13,fontWeight:500,color:'var(--foreground)'}}>{label}</label>}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, height: H[size] || 40, padding: '0 12px',
        background: disabled ? 'var(--muted)' : 'var(--background)', border: '1px solid ' + bd, borderRadius: 'var(--radius)',
        boxShadow: focus ? '0 0 0 3px ' + (error ? 'var(--negative-soft)' : 'var(--ring-soft)') : 'none',
        transition: 'border-color var(--duration-fast), box-shadow var(--duration-fast)',
      }}>
        {prefix && <span style={{ color: 'var(--muted-foreground)', fontSize: 14, display: 'inline-flex' }}>{prefix}</span>}
        <input
          id={iid} disabled={disabled}
          onFocus={(e) => { setFocus(true); onFocus && onFocus(e); }}
          onBlur={(e) => { setFocus(false); onBlur && onBlur(e); }}
          style={{ flex: 1, minWidth: 0, border: 0, outline: 0, background: 'transparent', fontFamily: 'inherit', fontSize: 14, color: 'var(--foreground)', fontVariantNumeric: 'tabular-nums', ...inputStyle }}
          {...rest}
        />
        {suffix && <span style={{ color: 'var(--muted-foreground)', fontSize: 14, display: 'inline-flex' }}>{suffix}</span>}
      </div>
      {(error || hint) && <span style={{ fontSize: 12, color: error ? 'var(--destructive)' : 'var(--muted-foreground)' }}>{error || hint}</span>}
    </div>
  );
}
