import React from 'react';

export function DataTable({ columns = [], rows = [], rowKey, dense, onRowClick, footer, style }) {
  const [hover, setHover] = React.useState(null);
  const py = dense ? 10 : 14;
  const cell = (c, i) => ({
    textAlign: c.align || 'left', padding: py + 'px ' + (i === columns.length - 1 ? 0 : 16) + 'px ' + py + 'px ' + (i === 0 ? 0 : 16) + 'px',
    whiteSpace: c.wrap ? 'normal' : 'nowrap', width: c.width,
  });
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--foreground)', fontVariantNumeric: 'tabular-nums', ...style }}>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={c.key} style={{ ...cell(c, i), paddingTop: 0, paddingBottom: 10, fontSize: 11, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--muted-foreground)', borderBottom: '1px solid var(--border-strong)' }}>{c.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => {
          const k = rowKey ? r[rowKey] : ri;
          return (
            <tr key={k} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} onClick={onRowClick ? () => onRowClick(r) : undefined}
              style={{ background: onRowClick && hover === k ? 'var(--muted)' : 'transparent', cursor: onRowClick ? 'pointer' : 'default', transition: 'background var(--duration-fast)' }}>
              {columns.map((c, i) => (
                <td key={c.key} style={{ ...cell(c, i), borderBottom: '1px solid var(--border)' }}>{c.render ? c.render(r[c.key], r) : r[c.key]}</td>
              ))}
            </tr>
          );
        })}
      </tbody>
      {footer && (
        <tfoot>
          <tr>
            {columns.map((c, i) => (
              <td key={c.key} style={{ ...cell(c, i), fontWeight: 500, borderTop: '1px solid var(--border-strong)' }}>{footer[c.key]}</td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}
