function TradeDialog({ open, preset, onClose, onDone }) {
  const { Dialog, Tabs, Select, Input, Checkbox, Button, RiskScale } = window.DS;
  const D = window.DATA;
  const [side, setSide] = React.useState('Suscribir');
  const [fund, setFund] = React.useState(D.holdings[0].isin);
  const [amount, setAmount] = React.useState('25.000,00');
  const [kid, setKid] = React.useState(false);
  React.useEffect(() => { if (open) { setFund(preset ? preset.isin : D.holdings[0].isin); setKid(false); } }, [open, preset]);
  const f = D.holdings.find((h) => h.isin === fund);
  return (
    <Dialog open={open} onClose={onClose} width={520} title="Nueva operación" description="Las órdenes recibidas antes de las 14:00 se tramitan con el valor liquidativo del día."
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button disabled={!kid} onClick={() => onDone(side, f, amount)}>{side === 'Suscribir' ? 'Confirmar suscripción' : 'Confirmar reembolso'}</Button></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Tabs variant="segmented" value={side} onChange={setSide} items={['Suscribir', 'Reembolsar']} />
        <Select label="Fondo" value={fund} onChange={(e) => setFund(e.target.value)} options={D.holdings.map((h) => ({ value: h.isin, label: h.name }))} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.5 }}>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{f.isin}</div>
            Valor liquidativo {window.fmtEUR(f.nav)}
          </div>
          <RiskScale level={f.risk} size="sm" showLabels={false} />
        </div>
        <Input label="Importe" suffix="€" value={amount} onChange={(e) => setAmount(e.target.value)} hint={side === 'Suscribir' ? 'Se cargará en su cuenta de efectivo · Disponible ' + window.fmtEUR(D.cash) : 'Máximo ' + window.fmtEUR(f.value)} />
        <Checkbox checked={kid} onChange={setKid} label="He leído el documento de datos fundamentales (KID)" description="Disponible en Documentos · versión de noviembre 2026" />
      </div>
    </Dialog>
  );
}
Object.assign(window, { TradeDialog });
