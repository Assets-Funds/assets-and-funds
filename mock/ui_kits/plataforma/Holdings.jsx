function Holdings({ onTrade }) {
  const { Tabs, DataTable, Delta, Button, RiskScale, Input } = window.DS;
  const D = window.DATA;
  const [tab, setTab] = React.useState('todos');
  const count = (c) => D.holdings.filter((h) => h.cls === c).length;
  const rows = D.holdings.filter((h) => tab === 'todos' || h.cls === tab);
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <div style={{ padding: 40, display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 1240 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
        <div>
          <span style={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 500 }}>Valor de las posiciones</span>
          <div style={{ fontFamily: 'var(--font-serif)', fontSize: 40, letterSpacing: '-0.015em', marginTop: 6, fontVariantNumeric: 'lining-nums tabular-nums' }}>{window.fmtEUR(total)}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Input size="md" placeholder="Buscar por nombre o ISIN" style={{ width: 260 }} />
          <Button iconLeft="ArrowLeftRight" onClick={() => onTrade()}>Operar</Button>
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'todos', label: 'Todas', count: D.holdings.length }, { id: 'rv', label: 'Renta variable', count: count('rv') },
        { id: 'rf', label: 'Renta fija', count: count('rf') }, { id: 'alt', label: 'Alternativos', count: count('alt') }, { id: 'liq', label: 'Liquidez', count: count('liq') },
      ]} />
      <div style={{ overflowX: 'auto' }}><DataTable rowKey="isin" onRowClick={(r) => onTrade(r)} columns={[
        { key: 'name', label: 'Posición', render: (v, r) => <div><div style={{ fontWeight: 500 }}>{v}</div><div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>{r.isin} · {r.type}</div></div> },
        { key: 'risk', label: 'Riesgo', render: (v) => <RiskScale level={v} size="sm" showLabels={false} /> },
        { key: 'units', label: 'Participaciones', align: 'right', render: (v) => v.toLocaleString('es-ES', { minimumFractionDigits: 2 }) },
        { key: 'nav', label: 'Valor liquidativo', align: 'right', render: (v) => window.fmtEUR(v) },
        { key: 'value', label: 'Valor', align: 'right', render: (v) => <span style={{ fontWeight: 500 }}>{window.fmtEUR(v)}</span> },
        { key: 'w', label: 'Peso', align: 'right', render: (v, r) => (r.value / D.total * 100).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %' },
        { key: 'ytd', label: 'Rent. año', align: 'right', render: (v) => <Delta value={v} /> },
      ]} rows={rows} footer={{ name: 'Total', value: window.fmtEUR(total) }} /></div>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-foreground)', maxWidth: 720, lineHeight: 1.6 }}>Valores liquidativos a cierre del 5 de diciembre de 2026. Las rentabilidades pasadas no garantizan rentabilidades futuras. Pulse una posición para suscribir o reembolsar.</p>
    </div>
  );
}
Object.assign(window, { Holdings });
