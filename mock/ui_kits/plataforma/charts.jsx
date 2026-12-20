/* Gráficos: evolución del patrimonio e interactive pie (clases de activo / tipos de producto). */
const RANGES = [['1w', '1S', 7], ['1m', '1M', 30], ['3m', '3M', 91], ['6m', '6M', 182], ['1y', '1A', 365], ['all', 'Todo', 9999]];

function PerformanceChart({ points, title = 'Rendimiento', seriesLabel = 'Valor de la cartera', sample }) {
  const { hidden } = useContext(Ctx);
  const [range, setRange] = useState('1y');
  const [hover, setHover] = useState(null);
  const n = RANGES.find((r) => r[0] === range)[2];
  const pts = points.slice(-n);
  const W = 800, H = 260, PAD = 14;
  const vals = pts.map((p) => p.value), min = Math.min(...vals), max = Math.max(...vals);
  const x = (i) => (i / (pts.length - 1)) * W;
  const y = (v) => PAD + (1 - (v - min) / (max - min || 1)) * (H - PAD * 2);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.value).toFixed(1)).join(' ');
  const change = pts[pts.length - 1].value / pts[0].value - 1;
  const up = change >= 0;
  const color = up ? 'var(--chart-up, var(--positive))' : 'var(--chart-down, var(--negative))';
  const h = hover != null ? pts[hover] : null;
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))));
  };
  const fmt = (v) => hidden ? '••••••' : money({ amount: v, currency: 'EUR' });
  return (
    <div className="card">
      <div className="card-h" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="card-t">{title}</h2>
          <p className={'sm ' + (up ? 'pos' : 'neg')}>{(up ? '+' : '') + pct(change)} <span className="muted">· {seriesLabel}</span></p>
        </div>
        <div className="seg" role="group" aria-label="Periodo">
          {RANGES.map(([k, l]) => <button key={k} aria-pressed={range === k} onClick={() => { setRange(k); setHover(null); }}>{l}</button>)}
        </div>
      </div>
      <div className="card-b" style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: H, display: 'block', touchAction: 'none' }} role="img"
          aria-label={`${seriesLabel}: variación ${pct(change, true)}.`} onMouseMove={move} onMouseLeave={() => setHover(null)}>
          {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="var(--border)" vectorEffect="non-scaling-stroke" />)}
          <path d={line + ` L${W} ${H} L0 ${H} Z`} fill={color} opacity="0.08" />
          <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {h && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--muted-foreground)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
        </svg>
        {h && <div className="chart-tip" style={{ left: `clamp(8px, calc(${(hover / (pts.length - 1)) * 100}% - 60px), calc(100% - 170px))`, top: 4 }}><div className="muted xs">{dateOf(h.date)}</div><strong>{fmt(h.value)}</strong></div>}
        <div className="muted xs" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}><span>{dateOf(pts[0].date)}</span><span>{dateOf(pts[pts.length - 1].date)}</span></div>
        {sample && <p className="muted xs" style={{ marginTop: 8 }}>{sample}</p>}
      </div>
    </div>
  );
}

/** slices: [{key,label,weight,value(node),meta,items:[{key,label,weight,value}],more}] */
function InteractivePie({ slices, label, hint, onFilter }) {
  const [sel, setSel] = useState(null);
  const R = 90, C = 100, SW = 36;
  let acc = 0;
  const arcs = slices.map((s, i) => {
    const a0 = acc * 2 * Math.PI - Math.PI / 2; acc += s.weight; const a1 = acc * 2 * Math.PI - Math.PI / 2;
    const big = a1 - a0 > Math.PI ? 1 : 0, full = s.weight > 0.999;
    const p = (a) => [C + R * Math.cos(a), C + R * Math.sin(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(full ? a0 + 0.001 : a1);
    return { s, i, d: `M${x0} ${y0} A${R} ${R} 0 ${big} 1 ${x1} ${y1}` };
  });
  const cur = slices.find((s) => s.key === sel);
  return (
    <div className="pie-wrap">
      <svg viewBox="0 0 200 200" role="img" aria-label={label} style={{ width: '100%', maxWidth: 200, justifySelf: 'center' }}>
        {arcs.map(({ s, i, d }) => (
          <path key={s.key} d={d} fill="none" stroke={CHART[i % 5]} strokeWidth={sel === s.key ? SW + 6 : SW} opacity={sel && sel !== s.key ? 0.3 : 1}
            className="pie-slice" style={{ transformOrigin: '100px 100px' }} onMouseEnter={() => setSel(s.key)} onMouseLeave={() => setSel(null)} />
        ))}
        <text x="100" y="104" textAnchor="middle" style={{ font: '400 20px var(--font-serif)', fill: 'var(--foreground)' }}>{cur ? pct(cur.weight) : ''}</text>
      </svg>
      <div>
        <div className="legend" role="group" aria-label={label}>
          {slices.map((s, i) => (
            <button key={s.key} aria-pressed={sel === s.key} onMouseEnter={() => setSel(s.key)} onMouseLeave={() => setSel(null)} onFocus={() => setSel(s.key)} onBlur={() => setSel(null)}>
              <span className="swatch" style={{ background: CHART[i % 5] }} />
              <span style={{ flex: 1 }}>{s.label}{s.meta && <span className="muted sm"> · {s.meta}</span>}</span>
              <span className="muted">{s.value}</span>
              <span style={{ width: 64, textAlign: 'right', fontWeight: 500 }}>{pct(s.weight)}</span>
            </button>
          ))}
        </div>
        <div style={{ minHeight: 60, marginTop: 12 }} aria-live="polite">
          {!cur ? <p className="muted sm">{hint || 'Pase el cursor o pulse un elemento de la leyenda para ver los activos que lo forman.'}</p> : (
            <>
              <div className="overline" style={{ marginBottom: 4 }}>Mayores posiciones</div>
              {cur.items.map((it) => <div key={it.key} className="sm" style={{ display: 'flex', gap: 12, padding: '3px 0' }}><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span><span className="muted">{it.value}</span><span style={{ width: 56, textAlign: 'right' }}>{pct(it.weight)}</span></div>)}
              {cur.more && <div className="muted xs">{cur.more}</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { PerformanceChart, InteractivePie });
