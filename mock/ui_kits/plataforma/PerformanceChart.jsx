function PerformanceChart({ series, height = 240 }) {
  const W = 800, H = height;
  const min = Math.min(...series), max = Math.max(...series);
  const pts = series.map((v, i) => [(i / (series.length - 1)) * W, H - 12 - ((v - min) / (max - min)) * (H - 36)]);
  const line = 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
  const area = line + ' L' + W + ' ' + H + ' L0 ' + H + ' Z';
  const last = pts[pts.length - 1];
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={'0 0 ' + W + ' ' + H} preserveAspectRatio="none" style={{ width: '100%', height: H, display: 'block' }}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="var(--border)" vectorEffect="non-scaling-stroke" />)}
        <path d={area} fill="var(--primary)" opacity="0.06" />
        <path d={line} fill="none" stroke="var(--primary)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--border-strong)" vectorEffect="non-scaling-stroke" />
      </svg>
      <span style={{ position: 'absolute', right: 0, top: last[1] - 4, width: 8, height: 8, background: 'var(--primary)', transform: 'translate(50%,0)' }} />
    </div>
  );
}

function AllocationBar({ items }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', height: 10, gap: 2 }}>
        {items.map((a) => <div key={a.label} style={{ flex: a.pct, background: a.color }} />)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {items.map((a) => (
          <div key={a.label} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ width: 10, height: 10, background: a.color }} />
            <span style={{ flex: 1 }}>{a.label}</span>
            <span style={{ color: 'var(--muted-foreground)' }}>{window.fmtEUR(window.DATA.total * a.pct / 100, 0)}</span>
            <span style={{ width: 56, textAlign: 'right', fontWeight: 500 }}>{a.pct.toLocaleString('es-ES', { minimumFractionDigits: 1 })} %</span>
          </div>
        ))}
      </div>
    </div>
  );
}
Object.assign(window, { PerformanceChart, AllocationBar });
