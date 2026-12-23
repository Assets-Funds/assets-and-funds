/* Acceso: formulario a la izquierda; a la derecha, lema, cartera de ejemplo y funciones principales. */
const FEATURES = [
  ['LayoutDashboard', 'Todo tu patrimonio, consolidado', 'Cuentas, fondos y brókers de distintos proveedores en una sola vista, con su valor total y su evolución.'],
  ['Layers', 'Cartera y operaciones', 'Cada posición y cada movimiento, con filtros para encontrar lo que buscas en segundos.'],
  ['EyeOff', 'Privacidad cuando la necesitas', 'El modo incógnito oculta los importes con un clic, para consultar en público sin enseñar tus cifras.'],
];
const SAMPLE = (function () {
  let seed = 5; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280; let v = 1;
  return Array.from({ length: 180 }, (_, i) => { v *= 1 + (rnd() - 0.44) * 0.012; return { date: new Date(Date.UTC(2026, 5, 15 + i)).toISOString().slice(0, 10), value: v * 52000 }; });
})();

function SignIn({ onLogin }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => (x + 1) % 3), 5000); return () => clearInterval(t); }, []);
  const f = FEATURES[i];
  return (
    <main id="main" className="auth">
      <div style={{ display: 'flex', flexDirection: 'column', paddingBlock: 40 }}>
        <div className="main-content">
        <Brand />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <form onSubmit={(e) => { e.preventDefault(); onLogin(); }} style={{ display: 'flex', width: '100%', maxWidth: 384, paddingInline: 16, flexDirection: 'column', gap: 20 }}>
            <header style={{ textAlign: 'center' }}><h1 style={{ fontSize: 24, fontWeight: 500 }}>Acceso</h1><p className="muted sm">Entra para ver tu patrimonio.</p></header>
            <div className="field"><label htmlFor="em">Correo electrónico</label><input id="em" className="input" type="email" defaultValue="elena@ejemplo.com" required /></div>
            <div className="field"><label htmlFor="pw">Contraseña</label><input id="pw" className="input" type="password" defaultValue="contraseña-de-ejemplo" required /></div>
            <button className="btn" type="submit">Entrar</button>
            <p className="muted sm" style={{ textAlign: 'center' }}>¿No tienes cuenta? <a href="#/" onClick={(e) => { e.preventDefault(); onLogin(); }}>Créala</a></p>
            <p className="muted xs" style={{ textAlign: 'center' }}>Mock con datos ficticios: cualquier acceso funciona.</p>
          </form>
        </div>
        <nav className="muted xs" style={{ display: 'flex', justifyContent: 'center', gap: 20, flexWrap: 'wrap' }}><span>Política de privacidad</span><span>Términos y condiciones</span><span>Contacto</span></nav>
        </div>
      </div>
      <aside className="side">
        <div className="side-content">
          <p className="serif" style={{ fontSize: 34, lineHeight: 1.15, letterSpacing: '-0.01em' }}>Gestión eficaz de patrimonio. Todo desde un solo sitio.</p>
          <div style={{ background: 'var(--card)', color: 'var(--foreground)' }}><PerformanceChart points={SAMPLE} title="Cartera de ejemplo" seriesLabel="Cartera de ejemplo" sample="Datos inventados, solo ilustrativos." /></div>
          <div className="card-s" role="group" aria-label="Funciones principales">
            <div style={{ display: 'flex', gap: 12 }}><Icon name={f[0]} size={22} /><div><strong>{f[1]}</strong><p className="sm" style={{ opacity: 0.8 }}>{f[2]}</p></div></div>
            <div className="dots" style={{ marginTop: 12 }}>{FEATURES.map((_, k) => <button key={k} aria-label={'Función ' + (k + 1)} aria-current={k === i} onClick={() => setI(k)} />)}</div>
          </div>
        </div>
      </aside>
    </main>
  );
}
window.SignIn = SignIn;
