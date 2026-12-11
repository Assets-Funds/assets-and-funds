import React from 'react';

export function Tooltip({ content, side = 'top', children }) {
  const [show, setShow] = React.useState(false);
  const pos = side === 'bottom' ? { top: '100%', marginTop: 8 } : { bottom: '100%', marginBottom: 8 };
  return (
    <span onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onFocus={() => setShow(true)} onBlur={() => setShow(false)}
      style={{ position: 'relative', display: 'inline-flex' }}>
      {children}
      {show && (
        <span role="tooltip" style={{
          position: 'absolute', left: '50%', transform: 'translateX(-50%)', ...pos, zIndex: 50, whiteSpace: 'nowrap',
          background: 'var(--foreground)', color: 'var(--background)', fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.3,
          padding: '6px 10px', borderRadius: 'var(--radius)', pointerEvents: 'none',
        }}>{content}</span>
      )}
    </span>
  );
}
