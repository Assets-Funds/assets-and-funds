import React from 'react';
import { Icon } from '../core/Icon.jsx';

const SIZES = { sm: [32, 16], md: [40, 18], lg: [48, 20] };

export function IconButton({ icon, label, variant = 'ghost', size = 'md', disabled, badge, style, ...rest }) {
  const [hover, setHover] = React.useState(false);
  const [box, ic] = SIZES[size] || SIZES.md;
  const on = hover && !disabled;
  const styles = {
    ghost: { bg: on ? 'var(--muted)' : 'transparent', bd: 'transparent', fg: 'var(--foreground)' },
    outline: { bg: on ? 'var(--muted)' : 'transparent', bd: 'var(--border)', fg: 'var(--foreground)' },
    primary: { bg: on ? 'var(--primary-hover)' : 'var(--primary)', bd: 'transparent', fg: 'var(--primary-foreground)' },
  }[variant] || {};
  return (
    <button
      type="button" aria-label={label} title={label} disabled={disabled}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{
        position: 'relative', width: box, height: box, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: styles.bg, color: styles.fg, border: '1px solid ' + styles.bd, borderRadius: 'var(--radius)',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1, padding: 0,
        transition: 'background var(--duration-fast) var(--ease-standard)', ...style,
      }}
      {...rest}
    >
      <Icon name={icon} size={ic} />
      {badge && <span style={{ position: 'absolute', top: 8, right: 8, width: 6, height: 6, background: 'var(--primary)', borderRadius: 999 }} />}
    </button>
  );
}
