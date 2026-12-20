/* Shell de la aplicación: barra lateral, cabecera (búsqueda, avisos, ajustes, cuenta), aviso PSD2 y pie. */
const NAV = [
  { to: '/', icon: 'LayoutDashboard', label: 'Resumen' },
  { to: '/cartera', icon: 'PieChart', label: 'Cartera', subs: [['desglose', 'Reparto'], ['posiciones', 'Posiciones'], ['efectivo', 'Efectivo']] },
  { to: '/operaciones', icon: 'ArrowLeftRight', label: 'Operaciones' },
  { to: '/documentos', icon: 'FileText', label: 'Documentos' },
];

function Brand({ className }) {
  return <a className={className || 'brand'} href="#/"><img className="logo light" src="brand/logo-light.svg" alt="" /><img className="logo dark" src="brand/logo-dark.svg" alt="" />Assets &amp; Funds</a>;
}

function Sidebar({ route }) {
  return (
    <aside className="sidebar" id="sidebar">
      <Brand />
      <nav className="nav" aria-label="Navegación principal">
        {NAV.map((n) => (
          <React.Fragment key={n.to}>
            <a href={'#' + n.to} className={route.page === n.to ? 'active' : ''}><Icon name={n.icon} />{n.label}</a>
            {n.subs && n.subs.map(([id, l]) => <a key={id} className="sub" href={`#${n.to}/${id}`}>{l}</a>)}
          </React.Fragment>
        ))}
      </nav>
    </aside>
  );
}

function BottomNav({ route }) {
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      {NAV.map((n) => <a key={n.to} href={'#' + n.to} className={route.page === n.to ? 'active' : ''}><Icon name={n.icon} />{n.label}</a>)}
    </nav>
  );
}

/** Menú desplegable que se cierra al pulsar fuera. */
function Popover({ icon, label, children, badge, iconClass, wide }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const off = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, []);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="icon-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {typeof icon === 'string' ? <Icon name={icon} size={20} className={iconClass} /> : icon}{badge && <span className="dot" />}
      </button>
      {open && <div className={'menu' + (wide ? ' wide' : '')} onClick={(e) => { if (e.target.closest('[data-close]')) setOpen(false); }}>{children}</div>}
    </div>
  );
}

const SEV = { critical: 'var(--negative)', warning: 'var(--warning)', info: 'var(--primary)' };
function noticeText(n) {
  const p = providerName(n.provider_id);
  const by = {
    'needs-reauth': () => [`${p}: requiere reautenticación`, 'La sesión ha caducado y los datos no se actualizan. Renuévela desde la terminal.'],
    'consent-expiring': () => [`${p}: el consentimiento caduca pronto`, `El consentimiento bancario caduca el ${dateOf(n.params.expires_at)}. Renuévelo antes para no perder la lectura de saldos.`],
    'stale-data': () => [`${p}: datos antiguos`, `La última lectura correcta fue el ${dateOf(n.params.last_success_at)}. Se muestran los últimos datos válidos.`],
    'connection-error': () => [`${p}: error de conexión`, 'No se ha podido leer la entidad. Compruebe el estado de la conexión desde la terminal.'],
  };
  return by[n.code]();
}

function Notifications() {
  const items = D.notifications.items;
  return (
    <Popover icon="Bell" iconClass="bell" label="Notificaciones" badge wide>
      <div className="head"><strong>Notificaciones</strong><span className="muted xs">{items.length} sin leer</span></div>
      {items.map((n) => { const [t, d] = noticeText(n); return (
        <div className="notice" key={n.id}>
          <span className="sev" style={{ background: SEV[n.severity] }} />
          <div><div style={{ fontWeight: 500 }}>{t}</div><div className="muted sm">{d}</div></div>
        </div>); })}
    </Popover>
  );
}

function SearchDialog() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => {
    const k = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, []);
  const n = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const term = n(q.trim());
  const hits = term ? [
    ['Posiciones', D.positions.items.filter((p) => n(p.instrument.name + (p.instrument.isin || '')).includes(term)).map((p) => [p.instrument.name, p.instrument.isin || 'Sin ISIN', '/cartera/posiciones'])],
    ['Cuentas', D.accounts.items.filter((a) => n(a.name + providerName(a.provider_id)).includes(term)).map((a) => [a.name, providerName(a.provider_id), '/cartera/efectivo'])],
    ['Órdenes', D.orders.items.filter((o) => n(o.instrument.name + (o.instrument.isin || '')).includes(term)).map((o) => [o.instrument.name, providerName(o.provider_id), '/operaciones'])],
    ['Movimientos', D.movements.items.filter((m) => n(m.concept + (m.counterparty || '')).includes(term)).map((m) => [m.concept, dateOf(m.booking_date), '/operaciones'])],
    ['Documentos', D.documents.items.filter((d) => n(LABELS.doc[d.kind] + providerName(d.provider_id)).includes(term)).map((d) => [LABELS.doc[d.kind], providerName(d.provider_id), '/documentos'])],
  ].filter((g) => g[1].length) : [];
  return (
    <>
      <button className="icon-btn" aria-label="Buscar" onClick={() => setOpen(true)}><Icon name="Search" size={20} /></button>
      {open && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'var(--overlay)', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: 96 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-label="Búsqueda" className="card" style={{ width: 'min(640px, 92vw)', maxHeight: '70vh', overflow: 'auto', boxShadow: '0 16px 48px rgb(0 0 0 / 30%)' }}>
            <div style={{ padding: 16, display: 'flex', gap: 8 }}>
              <input autoFocus className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Posiciones, cuentas, órdenes… p. ej. «MSCI», un ISIN o «dividendo»" />
              <button className="btn outline" onClick={() => setOpen(false)}>Cerrar</button>
            </div>
            {!term && <p className="muted sm" style={{ padding: '0 16px 16px' }}>Escriba un nombre, un ISIN o parte de un concepto para buscar en posiciones, cuentas, órdenes, movimientos y documentos.</p>}
            {term && !hits.length && <p className="muted sm" style={{ padding: '0 16px 16px' }}>No se ha encontrado nada para «{q}».</p>}
            {hits.map(([g, rows]) => (
              <div key={g} style={{ borderTop: '1px solid var(--border)', padding: '12px 16px' }}>
                <div className="overline" style={{ marginBottom: 6 }}>{g}</div>
                {rows.slice(0, 4).map(([a, b, to], i) => <a key={i} href={'#' + to} onClick={() => setOpen(false)} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '6px 0', textDecoration: 'none' }}><span>{a}</span><span className="muted sm mono">{b}</span></a>)}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function Topbar({ collapsed, toggleSidebar }) {
  const { hidden, setHidden, theme, setTheme, signOut } = useContext(Ctx);
  return (
    <header className="topbar">
      <button className="icon-btn toggle" aria-label={collapsed ? 'Mostrar el menú lateral' : 'Ocultar el menú lateral'} onClick={toggleSidebar}><Icon name="PanelLeft" size={20} /></button>
      <Brand className="title" />
      <div className="spacer">
        <SearchDialog />
        <Notifications />
        <Popover icon="Settings" label="Ajustes">
          <button className="item" data-close onClick={() => setHidden(!hidden)}><Icon name={hidden ? 'Eye' : 'EyeOff'} />{hidden ? 'Ver valores' : 'Incógnito'}</button>
          <button className="item" data-close disabled style={{ opacity: 0.6 }}><Icon name="Languages" />Inglés</button>
          <div className="theme-row">
            <span aria-hidden="true">Tema</span>
            <div role="group" aria-label="Tema" className="segmented">
              {[['light', 'Sun', 'Modo claro'], ['dark', 'Moon', 'Modo oscuro'], ['auto', 'Clock', 'Automático']].map(([v, icon, label]) => (
                <button key={v} data-close aria-label={label} title={label} aria-pressed={theme === v} onClick={() => setTheme(v)}><Icon name={icon} /></button>
              ))}
            </div>
          </div>
        </Popover>
        <Popover icon={<span className="avatar">EM</span>} label="Cuenta">
          <div className="head"><strong className="sm">Elena Marín</strong><span className="muted xs">elena@ejemplo.com</span></div>
          <button className="item" data-close><Icon name="UserRound" />Perfil</button>
          <button className="item" onClick={signOut}><Icon name="LogOut" />Cerrar sesión</button>
        </Popover>
      </div>
    </header>
  );
}

function Psd2Notice({ show }) {
  const [open, setOpen] = useState(true);
  if (!open || !show) return null;
  return (
    <div className="psd2" role="note"><Icon name="Info" size={16} />
      <span style={{ flex: 1 }}>Lectura PSD2 de {dateTime('2026-12-12T20:15:00Z')}. Este saldo puede diferir del que muestra tu banco.</span>
      <button className="icon-btn" style={{ width: 28, height: 28 }} aria-label="Cerrar aviso" onClick={() => setOpen(false)}><Icon name="X" size={16} /></button>
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <span>Todos los derechos reservados - Copyright 2026 - Andrés Herencia</span>
      <span>Mock con datos ficticios · Política de privacidad · Términos y condiciones · Contacto</span>
    </footer>
  );
}

Object.assign(window, { Sidebar, BottomNav, Topbar, Psd2Notice, Footer, Brand });
