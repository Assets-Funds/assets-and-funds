/* Operaciones: órdenes, movimientos, retenciones y ganancias realizadas, con filtros. */
const SIDE = { buy: 'Compra', sell: 'Venta', 'transfer-in': 'Traspaso de entrada', 'transfer-out': 'Traspaso de salida' };
const OKIND = { market: 'A mercado', limit: 'Limitada', 'savings-plan': 'Plan de ahorro', 'fund-switch': 'Cambio de fondo' };
const OSTATUS = { completed: ['ok', 'Completada'], 'in-progress': ['warn', 'En curso'], cancelled: ['', 'Cancelada'] };
const WKIND = { dividend: 'Dividendo', interest: 'Intereses', 'capital-gain': 'Ganancia patrimonial', other: 'Otra' };
const GMETHOD = { provider: 'Según la entidad', 'computed-fifo': 'Calculada (FIFO)' };

function Operations() {
  const [view, setView] = useState('ordenes');
  const [prov, setProv] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  useEffect(() => { setQ(''); setStatus(''); }, [view]);

  const src = { ordenes: D.orders.items, movimientos: D.movements.items, retenciones: D.withholdings.items, ganancias: D.realized_gains.items }[view];
  const byProv = src.filter((r) => !prov || r.provider_id === prov);
  const rows = byProv.filter((r) => {
    if (view === 'ordenes') return (!q || norm(r.instrument.name + (r.instrument.isin || '')).includes(norm(q))) && (!status || r.status === status);
    if (view === 'movimientos') return (!q || norm(r.concept + (r.counterparty || '')).includes(norm(q))) && (!status || r.status === status);
    return true;
  });
  const dateKey = { ordenes: 'executed_at', movimientos: 'booking_date', retenciones: 'date', ganancias: 'date' }[view];
  const sorted = [...rows].sort((a, b) => (a[dateKey] < b[dateKey] ? 1 : -1));
  const provs = [...new Set(src.map((r) => r.provider_id))];

  return (
    <main id="main" className="page">
      <div><h1>Operaciones</h1><p className="muted sm">{sorted.length === 1 ? '1 resultado' : sorted.length + ' resultados'}</p></div>
      <Tabs label="Tipo de operación" value={view} onChange={setView} tabs={[{ key: 'ordenes', label: 'Órdenes' }, { key: 'movimientos', label: 'Movimientos' }, { key: 'retenciones', label: 'Retenciones' }, { key: 'ganancias', label: 'Ganancias realizadas' }]} />
      <form className="filters" onSubmit={(e) => e.preventDefault()}>
        {(view === 'ordenes' || view === 'movimientos') && <div className="field" style={{ flex: 1, minWidth: 240 }}><label>{view === 'ordenes' ? 'Buscar por instrumento o ISIN' : 'Buscar por concepto'}</label><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={view === 'ordenes' ? 'p. ej. MSCI o IE00BYX5MD61' : 'p. ej. nómina'} /></div>}
        <Select label="Entidad" value={prov} onChange={setProv} options={[['', 'Todas las entidades'], ...provs.map((p) => [p, providerName(p)])]} />
        {view === 'ordenes' && <Select label="Estado" value={status} onChange={setStatus} options={[['', 'Todos los estados'], ['completed', 'Completada'], ['in-progress', 'En curso'], ['cancelled', 'Cancelada']]} />}
        {view === 'movimientos' && <Select label="Estado" value={status} onChange={setStatus} options={[['', 'Todos los estados'], ['pending', 'Pendiente'], ['booked', 'Contabilizado']]} />}
        {(q || prov || status) && <button type="button" className="btn ghost" onClick={() => { setQ(''); setProv(''); setStatus(''); }}>Quitar filtros</button>}
      </form>

      {view === 'ordenes' && rows.some((r) => r.status === 'in-progress') && <p className="muted sm"><Icon name="Info" size={14} /> Orden en curso, aún no está liquidada: su precio y su importe pueden cambiar.</p>}
      {view === 'movimientos' && rows.some((r) => r.status === 'pending') && <p className="muted sm"><Icon name="Info" size={14} /> Los movimientos pendientes son retenciones y operaciones que su banco aún no ha contabilizado. Su importe o su fecha pueden cambiar, o pueden desaparecer.</p>}
      {view === 'ganancias' && <p className="muted sm"><Icon name="Info" size={14} /> Una ganancia incompleta indica que el historial de órdenes no llega hasta la compra, por lo que su coste puede faltar y el resultado no es fiable.</p>}

      <div className="card"><div className="table-wrap">
        {view === 'ordenes' && <table style={{ minWidth: 860 }}>
          <thead><tr><th>Fecha</th><th>Instrumento</th><th>Entidad</th><th>Tipo</th><th>Estado</th><th className="right">Cantidad</th><th className="right">Precio</th><th className="right">Comisiones</th><th className="right">Importe neto</th></tr></thead>
          <tbody>{sorted.map((o) => <tr key={o.id}>
            <td className="nowrap">{dateOf(o.executed_at)}</td>
            <td style={{ maxWidth: 320 }}><div style={{ fontWeight: 500, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{o.instrument.name}</div><div className="muted xs mono">{o.instrument.isin || 'Sin ISIN'}</div></td>
            <td><Provider id={o.provider_id} /></td>
            <td><div>{SIDE[o.side]}</div><div className="muted xs">{OKIND[o.kind]}</div></td>
            <td><span className={'badge ' + OSTATUS[o.status][0]}>{OSTATUS[o.status][1]}</span></td>
            <td className="right">{num(o.quantity)}</td><td className="right nowrap">{o.price ? money(o.price) : '—'}</td><td className="right nowrap">{money(o.fees)}</td>
            <td className="right nowrap" style={{ fontWeight: 600 }}><Amount v={o.net} /></td></tr>)}</tbody></table>}
        {view === 'movimientos' && <table style={{ minWidth: 760 }}>
          <thead><tr><th>Fecha</th><th>Concepto</th><th>Entidad</th><th className="right">Importe</th></tr></thead>
          <tbody>{sorted.map((m) => <tr key={m.id}>
            <td className="nowrap">{dateOf(m.booking_date)}</td>
            <td style={{ maxWidth: 420 }}><div>{m.concept} {m.status === 'pending' && <span className="badge warn">Pendiente</span>}</div>{m.counterparty && <div className="muted xs">{m.counterparty}</div>}</td>
            <td><Provider id={m.provider_id} /></td>
            <td className={'right nowrap ' + (Number(m.amount.amount) > 0 ? 'pos' : '')} style={{ fontWeight: 600 }}><Amount v={m.amount} signedValue /></td></tr>)}</tbody></table>}
        {view === 'retenciones' && <table style={{ minWidth: 700 }}>
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Entidad</th><th>País</th><th className="right">Tipo</th><th className="right">Bruto</th><th className="right">Retenido</th></tr></thead>
          <tbody>{sorted.map((w) => <tr key={w.id}><td className="nowrap">{dateOf(w.date)}</td><td>{WKIND[w.kind]}</td><td><Provider id={w.provider_id} /></td><td>{w.country}</td><td className="right">{pct(w.rate)}</td><td className="right nowrap"><Amount v={w.gross} /></td><td className="right nowrap" style={{ fontWeight: 600 }}><Amount v={w.withheld} /></td></tr>)}
            {D.withholdings.totals_by_year.map((t) => <tr key={t.year} className="total"><td colSpan="5">Totales {t.year}</td><td className="right"><Amount v={t.gross} /></td><td className="right"><Amount v={t.withheld} /></td></tr>)}</tbody></table>}
        {view === 'ganancias' && <table style={{ minWidth: 700 }}>
          <thead><tr><th>Fecha</th><th>Instrumento</th><th>Entidad</th><th>Método</th><th className="right">Ganancia</th></tr></thead>
          <tbody>{sorted.map((g) => <tr key={g.id}><td className="nowrap">{dateOf(g.date)}</td>
            <td><div style={{ fontWeight: 500 }}>{g.instrument.name}</div><div className="muted xs mono">{g.instrument.isin || 'Sin ISIN'}</div></td><td><Provider id={g.provider_id} /></td>
            <td>{GMETHOD[g.method]} {g.incomplete && <span className="badge warn">Incompleta</span>}</td>
            <td className={'right nowrap ' + (Number(g.gain.amount) >= 0 ? 'pos' : 'neg')} style={{ fontWeight: 600 }}><Amount v={g.gain} signedValue /></td></tr>)}
            {D.realized_gains.totals_by_year.map((t) => <tr key={t.year} className="total"><td colSpan="4">Totales {t.year}{t.incomplete && <span className="badge warn" style={{ marginLeft: 8 }}>Incompleta</span>}</td><td className="right"><Amount v={t.gain} signedValue /></td></tr>)}</tbody></table>}
        {!sorted.length && <p className="muted" style={{ padding: 24 }}>No hay resultados con estos filtros.</p>}
      </div></div>
    </main>
  );
}
window.Operations = Operations;
