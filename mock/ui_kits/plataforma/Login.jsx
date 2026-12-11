function Login({ onLogin }) {
  const { Input, Button, Checkbox } = window.DS;
  const [remember, setRemember] = React.useState(true);
  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))' }}>
      <div style={{ background: 'var(--primary-deep)', color: 'var(--primary-deep-foreground)', padding: 56, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: 'var(--font-serif)', fontSize: 28 }}>Gestora</span>
        <div style={{ maxWidth: 460 }}>
          <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 34, lineHeight: 1.25, margin: 0, letterSpacing: '-0.01em' }}>«Invertir bien es, sobre todo, una cuestión de paciencia y de método.»</p>
        </div>
        <span style={{ fontSize: 12, color: 'oklch(0.8 0.02 240)' }}>Entidad registrada en la CNMV con el n.º 000 · Información provisional</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 56 }}>
        <form onSubmit={(e) => { e.preventDefault(); onLogin(); }} style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <span style={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 500 }}>Área de cliente</span>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 40, lineHeight: 1.1, letterSpacing: '-0.015em' }}>Acceda a su cuenta</h1>
          <Input label="Usuario o DNI" defaultValue="12345678Z" />
          <Input label="Contraseña" type="password" defaultValue="contraseña" />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Checkbox checked={remember} onChange={setRemember} label="Recordar usuario" />
            <a href="#" style={{ fontSize: 13 }}>¿Ha olvidado su contraseña?</a>
          </div>
          <Button type="submit" size="lg" fullWidth iconRight="ArrowRight">Entrar</Button>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-foreground)', display: 'flex', gap: 6, alignItems: 'center' }}>Conexión cifrada · Le pediremos un código de verificación en su móvil.</p>
        </form>
      </div>
    </div>
  );
}
Object.assign(window, { Login });
