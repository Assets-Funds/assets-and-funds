/* Resumen: cifras clave, rendimiento, clases de activo, tipos de producto y entidades. */
const sumN = (a) => a.reduce((s, x) => s + Number(x), 0);
const topItems = (rows, total) => {
  const sorted = [...rows].sort((a, b) => Number(b.value_eur.amount) - Number(a.value_eur.amount));
  return {
    items: sorted.slice(0, 5).map((p) => ({ key: p.instrument.name, label: p.instrument.name, weight: Number(p.value_eur.amount) / total, value: <Amount v={p.value_eur} /> })),
    more: sorted.length > 5 ? `y ${sorted.length - 5} más` : undefined,
  };
};
const plural = (n) => `${n} ${n === 1 ? 'posición' : 'posiciones'}`;

function Overview() {
  const S = D.summary, held = D.positions.items;
  const cash = Number(S.cash_total.amount);
  const sev = { ok: 0, degraded: 1, 'needs-reauth': 2, error: 3 };
  const statusOf = (id) => D.connections.items.filter((c) => c.provider_id === id).map((c) => c.status).reduce((a, b) => (sev[b] > sev[a] ? b : a), 'ok');
  const warned = Object.fromEntries(S.warnings.map((w) => [w.provider_id, w]));
  const warnText = { 'stale-data': 'Datos antiguos', 'needs-reauth': 'Requiere reautenticación', error: 'Error de conexión', 'missing-data': 'Sin datos' };

  // efectivo se muestra dentro de renta fija
  const cls = {};
  S.allocation.forEach((r) => { const k = r.asset_class === 'cash' ? 'fixed-income' : r.asset_class; cls[k] = cls[k] || { value: 0, weight: 0 }; cls[k].value += Number(r.value.amount); cls[k].weight += Number(r.weight); });
  const classes = Object.entries(cls).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.weight - a.weight);
  const classesTotal = sumN(classes.map((c) => c.value));
  const classSlices = classes.map((c) => {
    const rows = held.filter((p) => p.instrument.asset_class === c.key), top = topItems(rows, classesTotal);
    const cashItem = { key: 'cash', label: 'Efectivo', weight: cash / classesTotal, value: <Amount v={S.cash_total} /> };
    return { key: c.key, label: LABELS.assetClass[c.key], weight: c.weight, meta: plural(rows.length), value: <Amount v={{ amount: c.value, currency: 'EUR' }} />,
      items: c.key === 'fixed-income' ? [...top.items, cashItem] : top.items, more: top.more };
  });
  const kindTotal = sumN(held.map((p) => p.value_eur.amount)) + cash;
  const kindKeys = [...new Set(held.map((p) => p.instrument.kind))];
  const kinds = [...kindKeys.map((k) => ({ key: k, value: sumN(held.filter((p) => p.instrument.kind === k).map((p) => p.value_eur.amount)) })), { key: 'cash', value: cash }].sort((a, b) => b.value - a.value);
  const kindSlices = kinds.map((k) => {
    const rows = held.filter((p) => p.instrument.kind === k.key), isCash = k.key === 'cash', top = topItems(rows, kindTotal);
    return { key: k.key, label: isCash ? 'Efectivo' : LABELS.kind[k.key], weight: k.value / kindTotal, meta: isCash ? '' : plural(rows.length), value: <Amount v={{ amount: k.value, currency: 'EUR' }} />,
      items: isCash ? [{ key: 'cash', label: 'Efectivo', weight: cash / kindTotal, value: <Amount v={S.cash_total} /> }] : top.items, more: top.more };
  });

  return (
    <main id="main" className="page">
      <div>
        <h1>Resumen</h1>
        <p className="muted sm">Datos a {dateTime(S.as_of)}</p>
      </div>
      <div className="alert" role="status"><Icon name="TriangleAlert" size={16} />El total incluye datos antiguos o incompletos de {S.warnings.map((w) => providerName(w.provider_id)).join(', ')}.</div>
      <section className="grid g4" aria-label="Resumen">
        <div className="card kpi"><span className="overline">Patrimonio total</span><span className="big"><Amount v={S.total_value} /></span></div>
        <div className="card kpi"><span className="overline">Plusvalía latente</span><span className="mid"><Delta gain={S.unrealized_gain} split /></span></div>
        <div className="card kpi"><span className="overline">Variación en el año</span><span className="mid"><Delta gain={S.change_ytd} split /></span><span className="muted xs">Incluye aportaciones y retiradas; no es rentabilidad.</span></div>
        <div className="card kpi"><span className="overline">Liquidez</span><span className="mid"><Amount v={S.cash_total} /></span><span className="muted xs">{pct(S.cash_weight)} del patrimonio</span></div>
      </section>
      <PerformanceChart points={D.series} />
      <div className="grid g2">
        <div className="card"><div className="card-h"><h2 className="card-t">Clases de activo</h2></div><div className="card-b"><InteractivePie label="Clases de activo" slices={classSlices} /></div></div>
        <div className="card"><div className="card-h"><h2 className="card-t">Reparto por tipo de producto</h2></div><div className="card-b"><InteractivePie label="Reparto por tipo de producto" slices={kindSlices} /></div></div>
      </div>
      <div className="card">
        <div className="card-h"><h2 className="card-t">Entidades</h2></div>
        <div className="card-b"><ul className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', listStyle: 'none', margin: 0, padding: 0, gap: 12 }}>
          {S.by_provider.map((p) => { const w = warned[p.provider_id], st = statusOf(p.provider_id); return (
            <li key={p.provider_id} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, background: 'color-mix(in oklab, var(--muted) 40%, transparent)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 32, fontSize: 16, fontWeight: 500 }}><Provider id={p.provider_id} /><StatusBadge status={st} /></div>
              <p style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><span style={{ fontSize: 20, fontWeight: 600 }}><Amount v={p.value} /></span><span className="muted">{pct(p.weight)}</span></p>
              <span aria-hidden style={{ display: 'block', height: 6, background: 'var(--muted)' }}><span style={{ display: 'block', height: '100%', width: Math.round(Number(p.weight) * 100) + '%', background: 'var(--primary)' }} /></span>
              {D.connections.items.some((c) => c.provider_id === p.provider_id && c.channel === 'private-api') && <button className={'btn ' + (st === 'needs-reauth' ? '' : 'outline')} style={{ height: 32, fontSize: 13 }}>Actualizar {providerName(p.provider_id)}</button>}
              {w && <span className="muted sm">{warnText[w.code]} (último dato: {dateOf(w.as_of)})</span>}
            </li>); })}
        </ul></div>
      </div>
    </main>
  );
}
window.Overview = Overview;
