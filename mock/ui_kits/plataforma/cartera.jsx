/* Cartera: reparto, posiciones agrupadas por entidad y cuentas de efectivo. */
function Portfolio({ section }) {
  const [tab, setTab] = useState('all');
  const [prov, setProv] = useState('');
  const [q, setQ] = useState('');
  const [res, setRes] = useState('');
  const [open, setOpen] = useState({});
  useEffect(() => { if (section) setTimeout(() => { const el = document.getElementById(section); el && el.scrollIntoView({ behavior: 'smooth' }); }, 50); }, [section]);

  const all = D.positions.items;
  const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const filtered = all.filter((p) => (tab === 'all' || p.instrument.kind === tab) && (!prov || p.provider_id === prov) && (!q || norm(p.instrument.name + (p.instrument.isin || '')).includes(norm(q)))
    && (!res || (res === 'gains' ? Number(p.unrealized_gain.amount.amount) > 0 : Number(p.unrealized_gain.amount.amount) < 0)));
  const tabs = [{ key: 'all', label: `Todas (${all.length})` }, ...['stock', 'etf', 'fund'].map((k) => ({ key: k, label: `${LABELS.kind[k]} (${all.filter((p) => p.instrument.kind === k).length})` }))];
  const provs = [...new Set(all.map((p) => p.provider_id))];
  const [rows, Th] = useSort(filtered, { key: 'value', dir: 'desc' }, {
    name: (p) => p.instrument.name, qty: (p) => Number(p.quantity), price: (p) => Number(p.price.amount), value: (p) => Number(p.value_eur.amount), weight: (p) => Number(p.weight), gain: (p) => Number(p.unrealized_gain.amount.percent),
  });
  const total = sumN(filtered.map((p) => p.value_eur.amount));

  const total_all = sumN(all.map((p) => p.value_eur.amount));
  const kinds = [...new Set(all.map((p) => p.instrument.kind))].map((k) => ({ key: k, value: sumN(all.filter((p) => p.instrument.kind === k).map((p) => p.value_eur.amount)) })).sort((a, b) => b.value - a.value);
  const slices = kinds.map((k) => { const r = all.filter((p) => p.instrument.kind === k.key), t = topItems(r, total_all);
    return { key: k.key, label: LABELS.kind[k.key], weight: k.value / total_all, meta: plural(r.length), value: <Amount v={{ amount: k.value, currency: 'EUR' }} />, items: t.items, more: t.more }; });

  const cash = D.accounts.items;
  const cashEur = sumN(cash.map((a) => a.balance_eur.amount));
  const interest = cash.filter((a) => Number(a.interest_rate.effective || 0) > 0);
  const interestEur = sumN(interest.map((a) => a.balance_eur.amount));
  const avgRate = interestEur ? sumN(interest.map((a) => Number(a.balance_eur.amount) * Number(a.interest_rate.effective))) / interestEur : 0;

  return (
    <main id="main" className="page">
      <div><h1>Cartera</h1><p className="muted sm">Datos a {dateTime(D.summary.as_of)}</p></div>
      <form className="filters" onSubmit={(e) => e.preventDefault()}>
        <div className="field" style={{ flex: 1, minWidth: 240 }}><label>Buscar por nombre o ISIN</label><input className="input" placeholder="Nombre o ISIN, p. ej. MSCI" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select label="Entidad" value={prov} onChange={setProv} options={[['', 'Todas las entidades'], ...provs.map((p) => [p, providerName(p)])]} />
        <Select label="Resultado" value={res} onChange={setRes} options={[['', 'Todos los resultados'], ['gains', 'Solo ganancias'], ['losses', 'Solo pérdidas']]} />
        {(q || prov || res || tab !== 'all') && <button type="button" className="btn ghost" onClick={() => { setQ(''); setProv(''); setRes(''); setTab('all'); }}>Quitar filtros</button>}
      </form>
      <Tabs label="Filtrar por tipo" tabs={tabs} value={tab} onChange={setTab} />

      <div className="card" id="desglose" style={{ scrollMarginTop: 80 }}><div className="card-h"><h2 className="card-t">Reparto por tipo de producto</h2></div><div className="card-b"><InteractivePie label="Reparto por tipo de producto" slices={slices} /></div></div>

      <div className="card" id="posiciones" style={{ scrollMarginTop: 80 }}>
        <div className="card-h"><h2 className="card-t">Posiciones</h2>{filtered.length !== all.length && <p className="muted sm">Mostrando {filtered.length} de {all.length} posiciones (filtro activo)</p>}</div>
        <div className="card-b table-wrap" style={{ paddingTop: 12 }}>
          <table style={{ minWidth: 768 }}>
            <thead><tr><Th k="name">Instrumento</Th><Th k="qty" right>Cantidad</Th><Th k="price" right>Precio</Th><Th k="value" right>Valor</Th><Th k="weight" right>Peso</Th><Th k="gain" right>Rentabilidad</Th></tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan="6">No hay posiciones que mostrar.</td></tr>}
              {provs.filter((id) => rows.some((p) => p.provider_id === id)).map((id) => {
                const mine = rows.filter((p) => p.provider_id === id);
                return (
                  <React.Fragment key={id}>
                    <tr className="group"><th scope="rowgroup" colSpan="3" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13 }}><Provider id={id} /></th>
                      <td className="right"><strong><Amount v={{ amount: sumN(mine.map((p) => p.value_eur.amount)), currency: 'EUR' }} /></strong></td><td className="right muted">{pct(sumN(mine.map((p) => p.weight)))}</td><td /></tr>
                    {mine.map((p) => { const k = id + p.instrument.name, g = p.unrealized_gain; return (
                      <React.Fragment key={k}>
                        <tr>
                          <td style={{ maxWidth: 360 }}>
                            <div style={{ fontWeight: 500 }}>{p.instrument.name}</div>
                            <div className="muted xs" style={{ marginTop: 2 }}><span className="mono">{p.instrument.isin || 'Sin ISIN'}</span> · {LABELS.kind[p.instrument.kind]} · {p.instrument.sri ? 'SRI ' + p.instrument.sri : 'Sin SRI'}</div>
                            <button className="muted xs" style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', marginTop: 2 }} onClick={() => setOpen({ ...open, [k]: !open[k] })}>{open[k] ? 'Ocultar detalles' : 'Ver detalles'}</button>
                          </td>
                          <td className="right">{num(p.quantity)}</td>
                          <td className="right nowrap">{money(p.price)}</td>
                          <td className="right nowrap" style={{ fontWeight: 700, fontSize: 15 }}><Amount v={p.value_eur} /></td>
                          <td className="right muted">{pct(p.weight)}</td>
                          <td className="right"><Delta gain={g} /></td>
                        </tr>
                        {open[k] && <tr><td colSpan="6" style={{ background: 'var(--muted)' }}><div className="sm" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 32px' }}>
                          <span><span className="muted">Coste medio </span>{money(p.average_cost)}</span><span><span className="muted">Divisa </span>{p.instrument.currency}</span>
                          <span><span className="muted">Dato de </span>{dateTime(p.as_of)}</span><span><span className="muted">Fuente </span>{LABELS.channel[p.source.channel]}</span></div></td></tr>}
                      </React.Fragment>); })}
                  </React.Fragment>);
              })}
              <tr className="total"><td colSpan="3">Total de posiciones</td><td className="right"><Amount v={{ amount: total, currency: 'EUR' }} /></td><td className="right muted">{pct(total / total_all)}</td><td /></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" id="efectivo" style={{ scrollMarginTop: 80 }}>
        <div className="card-h"><h2 className="card-t">Cuentas de efectivo</h2></div>
        <div className="card-b" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="grid g4">
            {[['Efectivo total', <Amount v={{ amount: cashEur, currency: 'EUR' }} />, ''], ['Remunerado', <Amount v={{ amount: interestEur, currency: 'EUR' }} />, 'Rentabilidad media ' + pct(avgRate)], ['Sin remunerar', <Amount v={{ amount: cashEur - interestEur, currency: 'EUR' }} />, '']].map(([l, v, n]) =>
              <div key={l} style={{ padding: 16, background: 'color-mix(in oklab, var(--muted) 40%, transparent)' }}><div className="overline">{l}</div><div style={{ fontSize: 20, fontWeight: 600 }}>{v}</div>{n && <div className="muted xs">{n}</div>}</div>)}
          </div>
          <div className="table-wrap"><table style={{ minWidth: 768 }}>
            <thead><tr><th>Cuenta</th><th>Entidad</th><th className="right">Saldo</th><th className="right">Interés</th><th>Dato de</th></tr></thead>
            <tbody>{[...cash].sort((a, b) => Number(b.balance_eur.amount) - Number(a.balance_eur.amount)).map((a) => (
              <tr key={a.id}>
                <td><div style={{ fontWeight: 500 }}>{a.name}</div>{a.iban_masked && <div className="muted xs mono">{a.iban_masked}</div>}</td>
                <td><Provider id={a.provider_id} /></td>
                <td className="right nowrap"><div style={{ fontWeight: 700, fontSize: 15 }}><Amount v={a.balance_eur} /></div>{a.balance.currency !== 'EUR' && <div className="muted xs">{money(a.balance)}</div>}</td>
                <td className="right">{a.interest_rate.configured && Number(a.interest_rate.configured) > 0 ? pct(a.interest_rate.configured) + ' nominal' : <span className="muted">Sin remuneración</span>}</td>
                <td className="muted nowrap">{dateOf(a.as_of)}</td>
              </tr>))}</tbody>
          </table></div>
        </div>
      </div>
    </main>
  );
}
window.Portfolio = Portfolio;
