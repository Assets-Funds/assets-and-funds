import React from 'react';
import { Icon } from '../core/Icon.jsx';

const H = { sm: 32, md: 40, lg: 48 };

export function Select({ label, hint, error, options = [], placeholder, size = 'md', id, style, disabled, ...rest }) {
  const [focus, setFocus] = React.useState(false);
  const autoId = React.useId();
  const iid = id || autoId;
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontFamily: 'var(--font-sans)', ...style }}>
      {label && <label htmlFor={iid} style={{fontSize:13,fontWeight:500,color:'var(--foreground)'}}>{label}</label>}
      <div style={{ position: 'relative' }}>
        <select
          id={iid} disabled={disabled}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          style={{
            appearance: 'none', WebkitAppearance: 'none', width: '100%', height: H[size] || 40, padding: '0 36px 0 12px',
            fontFamily: 'inherit', fontSize: 14, color: 'var(--foreground)',
            background: disabled ? 'var(--muted)' : 'var(--background)',
            border: '1px solid ' + (error ? 'var(--destructive)' : focus ? 'var(--foreground)' : 'var(--input)'),
            borderRadius: 'var(--radius)', outline: 0, cursor: disabled ? 'not-allowed' : 'pointer',
            boxShadow: focus ? '0 0 0 3px var(--ring-soft)' : 'none',
          }}
          {...rest}
        >
          {placeholder && <option value="" disabled>{placeholder}</option>}
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <Icon name="ChevronDown" size={16} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--muted-foreground)' }} />
      </div>
      {(error || hint) && <span style={{ fontSize: 12, color: error ? 'var(--destructive)' : 'var(--muted-foreground)' }}>{error || hint}</span>}
    </div>
  );
}
