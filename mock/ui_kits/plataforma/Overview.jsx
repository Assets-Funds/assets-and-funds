function Overview({ onNavigate, onTrade }) {
  const { Card, Stat, Tabs, Button, DataTable, Badge, RiskScale } = window.DS;
  const D = window.DATA;
  const [period, setPeriod] = React.useState('1A');
  const n = { '1M': 22, '3M': 65, '6M': 130, '1A': 260, '5A': 260 }[period];
  const series = D.series.slice(-n);
  const chg = (series[series.length - 1] / series[0] - 1) * 100;
  return (
    <div style={{ padding: 40, display: 'flex', flexDirection: 'column', gap: 32, maxWidth: 1240 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
        <div>
          <span style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>Lunes, 8 de diciembre de 2026 · Datos a cierre del 5 de diciembre</span>
          <h2 style={{ margin: '6px 0 0', fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 40, lineHeight: 1.1, letterSpacing: '-0.015em' }}>Buenos días, {D.client.first}.</h2>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="outline" iconLeft="Download">Informe mensual</Button>
          <Button iconLeft="Plus" onClick={onTrade}>Nueva operación</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', columnGap: 32, borderTop: '1px solid var(--border-strong)', borderBottom: '1px solid var(--border)' }}>
        {[
          <Stat size="lg" label="Patrimonio total" value={window.fmtEUR(D.total)} delta={D.ytd} caption="en el año" />,
          <Stat label="Rentabilidad año" value={'+' + D.ytd.toLocaleString('es-ES') + ' %'} caption="neta de comisiones" />,
          <Stat label="Desde el inicio" value={'+' + D.sinceInception.toLocaleString('es-ES') + ' %'} caption="marzo 2019" />,
          <Stat label="Liquidez" value={window.fmtEUR(D.cash, 0)} caption="3,4 % de la cartera" />,
        ].map((s, i) => <div key={i} style={{ padding: '24px 0', minWidth: 0, gridColumn: i === 0 ? '1 / -1' : 'auto', borderBottom: i === 0 ? '1px solid var(--border)' : 0 }}>{s}</div>)}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
        <Card eyebrow="Evolución" title="Valor de la cartera" action={<Tabs variant="segmented" size="sm" value={period} onChange={setPeriod} items={['1M', '3M', '6M', '1A', '5A']} />}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', marginBottom: 16, fontSize: 13, color: 'var(--muted-foreground)' }}>
            Variación en el periodo <window.DS.Delta value={chg} />
          </div>
          <PerformanceChart series={series} />
        </Card>
        <Card eyebrow="Distribución" title="Clases de activo" footer={<Button variant="link" size="sm" iconRight="ArrowRight" onClick={() => onNavigate('cartera')}>Ver cartera</Button>}>
          <AllocationBar items={D.allocation} />
        </Card>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 24 }}>
        <Card eyebrow="Actividad" title="Últimos movimientos">
          <div style={{ overflowX: 'auto' }}><DataTable dense rowKey="id" columns={[
            { key: 'date', label: 'Fecha', width: 120 },
            { key: 'concept', label: 'Concepto' },
            { key: 'status', label: 'Estado', render: (v) => <Badge tone={v === 'Liquidada' ? 'positive' : 'warning'}>{v}</Badge> },
            { key: 'amount', label: 'Importe', align: 'right', render: (v) => <span style={{ color: v < 0 ? 'var(--negative)' : 'var(--foreground)' }}>{(v > 0 ? '+' : '\u2212') + window.fmtEUR(Math.abs(v))}</span> },
          ]} rows={D.movements} /></div>
        </Card>
        <Card variant="inverse" eyebrow="Su perfil" title={'Inversor ' + D.client.profile.toLowerCase()}>
          <p style={{ margin: '0 0 20px', fontSize: 14, lineHeight: 1.6, color: 'oklch(0.86 0.02 240)' }}>Su cartera se mantiene dentro de los límites de riesgo acordados. Próxima revisión con su asesor: 14 de enero.</p>
          <div className="dark" style={{ background: 'transparent' }}><RiskScale level={4} size="sm" /></div>
        </Card>
      </div>
    </div>
  );
}
Object.assign(window, { Overview });
