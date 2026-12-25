/* Utilidades compartidas: contexto de preferencias, formatos es-ES, iconos y piezas pequeñas. */
const { useState, useEffect, useMemo, useRef, useContext, createContext } = React;
const Ctx = createContext(null);
const D = window.DATA;

const NBSP = ' ';
const eurFmt = (cur) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: cur || 'EUR' });
const money = (m) => eurFmt(m.currency).format(Number(m.amount));
const signed = (m) => (Number(m.amount) > 0 ? '+' : '') + money(m);
const pct = (r, sign) => {
  const n = Number(r) * 100;
  return (sign && n > 0 ? '+' : '') + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + NBSP + '%';
};
const num = (q) => Number(q).toLocaleString('es-ES', { maximumFractionDigits: 4 });
const dateOf = (iso) => new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });
const dateTime = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

const LABELS = {
  assetClass: { cash: 'Efectivo', equity: 'Renta variable', 'fixed-income': 'Renta fija', 'money-market': 'Monetario', 'real-estate': 'Inmobiliario', mixed: 'Mixto', other: 'Otros' },
  kind: { stock: 'Acciones', etf: 'ETFs', fund: 'Fondos de inversión', other: 'Otros' },
  channel: { 'official-api': 'API oficial', psd2: 'PSD2', 'private-api': 'API privada', 'file-import': 'Fichero importado', manual: 'Manual' },
  doc: { 'morningstar-xray': 'X-Ray de Morningstar', 'tax-report': 'Informe fiscal', 'cost-report': 'Informe de costes y gastos', 'mifid-report': 'Informe MIFID', statement: 'Extracto' },
};
const CHART = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

const providerNames = {};
D.connections.items.forEach((c) => { providerNames[c.provider_id] = c.provider_name; });
const providerName = (id) => providerNames[id] || id;

function Icon({ name, size = 18, stroke = 1.5, className }) {
  // UMD icons are ['svg', defaultAttrs, children]; only the children are drawn here
  const node = window.lucide?.icons[name]?.[2] || [];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {node.map(([tag, attrs], i) => React.createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

/** Importe que se oculta con el modo incógnito. */
function Amount({ v, signedValue }) {
  const { hidden } = useContext(Ctx);
  return hidden
    ? <span key="h" className="privacy-fade" aria-label="Importe oculto">••••••</span>
    : <span key="s" className="privacy-fade">{signedValue ? signed(v) : money(v)}</span>;
}

/** Ganancia: importe con signo y porcentaje, en verde o rojo. */
function Delta({ gain, split }) {
  const { hidden } = useContext(Ctx);
  const n = Number(gain.amount.amount);
  const tone = n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted';
  return (
    <span className={tone + (split ? ' split' : ' nowrap')}>
      {hidden ? <span key="h" className="privacy-fade">••••••</span> : <span key="s" className="privacy-fade">{signed(gain.amount)}</span>}
      {' '}<span className="sm">{split ? pct(gain.percent, true) : `(${pct(gain.percent, true)})`}</span>
    </span>
  );
}

const MONO_WIDE = ['bbva'];
function Provider({ id }) {
  const key = id.replace(/-/g, '');
  const has = ['bbva', 'myinvestor', 'santander', 'trading212'].includes(key);
  const name = providerName(id);
  return (
    <span className="prov">
      {has
        ? <><img className={'l' + (MONO_WIDE.includes(key) ? ' wide' : '')} src={`providers/${key}.svg`} alt="" /><img className={'d' + (MONO_WIDE.includes(key) ? ' wide' : '')} src={`providers/${key}-dark.svg`} alt="" /></>
        : <span className="mono-mark">{name.split(/\s+/).slice(0, 2).map((w) => w[0].toUpperCase()).join('')}</span>}
      {name}
    </span>
  );
}

function StatusBadge({ status }) {
  const m = { ok: ['ok', 'Conectada'], 'needs-reauth': ['warn', 'Requiere reautenticación'], degraded: ['warn', 'Datos degradados'], error: ['bad', 'Error'] }[status];
  return <span className={'badge ' + m[0]}>{m[1]}</span>;
}

function Tabs({ label, tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => <button key={t.key} role="tab" className="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}>{t.label}</button>)}
    </div>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <div className="field"><label>{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  );
}

function Pager({ total, label }) {
  return <div className="pager"><span>{label || 'Página 1 de 1'} ({total} en total)</span></div>;
}

/** Ordenación por columna: devuelve filas ordenadas y la cabecera pulsable. */
function useSort(rows, initial, getters) {
  const [s, setS] = useState(initial);
  const sorted = useMemo(() => {
    const g = getters[s.key]; if (!g) return rows;
    return [...rows].sort((a, b) => { const x = g(a), y = g(b); return (x > y ? 1 : x < y ? -1 : 0) * (s.dir === 'asc' ? 1 : -1); });
  }, [rows, s]);
  const Th = ({ k, children, right }) => (
    <th scope="col" className={right ? 'right' : ''} aria-sort={s.key === k ? (s.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setS({ key: k, dir: s.key === k && s.dir === 'desc' ? 'asc' : 'desc' })} style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {children}{s.key === k && <Icon name={s.dir === 'asc' ? 'ArrowUp' : 'ArrowDown'} size={12} />}
      </button>
    </th>
  );
  return [sorted, Th];
}

Object.assign(window, { Ctx, D, money, signed, pct, num, dateOf, dateTime, LABELS, CHART, providerName, Icon, Amount, Delta, Provider, StatusBadge, Tabs, Select, Pager, useSort, NBSP });
