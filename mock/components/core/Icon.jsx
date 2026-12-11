import React from 'react';

export function Icon({ name, size = 16, strokeWidth = 1.5, color = 'currentColor', style, ...rest }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = '';
    const L = typeof window !== 'undefined' ? window.lucide : null;
    if (!L || !L.icons || !L.icons[name]) return;
    const svg = L.createElement(L.icons[name]);
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('stroke-width', strokeWidth);
    svg.setAttribute('stroke', color);
    el.appendChild(svg);
  }, [name, size, strokeWidth, color]);
  return <span ref={ref} aria-hidden="true" style={{ display: 'inline-flex', width: size, height: size, flexShrink: 0, ...style }} {...rest} />;
}
