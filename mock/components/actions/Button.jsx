import React from 'react';
import { Icon } from '../core/Icon.jsx';

const SIZES = { sm: { h: 32, px: 12, fs: 13, ic: 14 }, md: { h: 40, px: 18, fs: 14, ic: 16 }, lg: { h: 48, px: 24, fs: 15, ic: 18 } };
const VARIANTS = {
  primary: { bg: 'var(--primary)', fg: 'var(--primary-foreground)', bd: 'var(--primary)', hbg: 'var(--primary-hover)', hbd: 'var(--primary-hover)' },
  secondary: { bg: 'var(--secondary)', fg: 'var(--secondary-foreground)', bd: 'var(--secondary)', hbg: 'var(--muted-hover)', hbd: 'var(--muted-hover)' },
  outline: { bg: 'transparent', fg: 'var(--foreground)', bd: 'var(--border-strong)', hbg: 'var(--muted)', hbd: 'var(--border-strong)' },
  ghost: { bg: 'transparent', fg: 'var(--foreground)', bd: 'transparent', hbg: 'var(--muted)', hbd: 'transparent' },
  inverse: { bg: 'var(--primary-deep-foreground)', fg: 'var(--primary-deep)', bd: 'var(--primary-deep-foreground)', hbg: 'var(--primary-soft)', hbd: 'var(--primary-soft)' },
  destructive: { bg: 'var(--destructive)', fg: 'oklch(0.985 0 0)', bd: 'var(--destructive)', hbg: 'var(--destructive-hover)', hbd: 'var(--destructive-hover)' },
  link: { bg: 'transparent', fg: 'var(--link)', bd: 'transparent', hbg: 'transparent', hbd: 'transparent' },
};

export function Button({ variant = 'primary', size = 'md', iconLeft, iconRight, fullWidth, disabled, type = 'button', children, style, ...rest }) {
  const [hover, setHover] = React.useState(false);
  const v = VARIANTS[variant] || VARIANTS.primary;
  const s = SIZES[size] || SIZES.md;
  const isLink = variant === 'link';
  const on = hover && !disabled;
  return (
    <button
      type={type}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: fullWidth ? 'flex' : 'inline-flex', width: fullWidth ? '100%' : undefined,
        alignItems: 'center', justifyContent: 'center', gap: 8,
        height: isLink ? 'auto' : s.h, padding: isLink ? 0 : '0 ' + s.px + 'px',
        fontFamily: 'var(--font-sans)', fontSize: s.fs, fontWeight: 500, letterSpacing: '0.01em', lineHeight: 1,
        color: v.fg, background: on ? v.hbg : v.bg,
        border: '1px solid ' + (on ? v.hbd : v.bd), borderRadius: 'var(--radius)',
        textDecoration: isLink ? (on ? 'underline' : 'none') : 'none', textUnderlineOffset: 3,
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1,
        transition: 'background var(--duration-fast) var(--ease-standard), border-color var(--duration-fast) var(--ease-standard)',
        whiteSpace: 'nowrap', outlineOffset: 2,
        ...style,
      }}
      {...rest}
    >
      {iconLeft && <Icon name={iconLeft} size={s.ic} />}
      {children}
      {iconRight && <Icon name={iconRight} size={s.ic} />}
    </button>
  );
}
