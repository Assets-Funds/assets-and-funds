const { Icon, IconButton, Button } = window.DS;

function NavItem({ icon, label, active, onClick }) {
  const [h, setH] = React.useState(false);
  return (
    <button onClick={onClick} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)} style={{
      display: 'flex', alignItems: 'center', gap: 12, width: '100%', height: 40, padding: '0 14px', border: 0, cursor: 'pointer',
      fontFamily: 'var(--font-sans)', fontSize: 14, fontWeight: active ? 500 : 400, textAlign: 'left',
      background: active ? 'var(--sidebar-accent)' : h ? 'var(--muted)' : 'transparent',
      color: active ? 'var(--sidebar-accent-foreground)' : 'var(--muted-foreground)',
      boxShadow: active ? 'inset 2px 0 0 var(--foreground)' : 'none',
    }}>
      <Icon name={icon} size={18} />{label}
    </button>
  );
}

function Sidebar({ page, onNavigate, onLogout }) {
  const items = [
    ['resumen', 'LayoutDashboard', 'Resumen'], ['cartera', 'Briefcase', 'Cartera'], ['operaciones', 'ArrowLeftRight', 'Operaciones'],
    ['documentos', 'FileText', 'Documentos'], ['mensajes', 'Mail', 'Mensajes'],
  ];
  const c = window.DATA.client;
  return (
    <aside style={{ width: 'var(--sidebar-width)', flexShrink: 0, background: 'var(--sidebar)', borderRight: '1px solid var(--sidebar-border)', display: 'flex', flexDirection: 'column', height: '100vh', position: 'sticky', top: 0 }}>
      <div style={{ height: 72, display: 'flex', alignItems: 'center', padding: '0 24px', borderBottom: '1px solid var(--sidebar-border)' }}>
        <span style={{ fontFamily: 'var(--font-serif)', fontSize: 24, letterSpacing: '0.01em' }}>Gestora</span>
      </div>
      <nav style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '20px 12px', flex: 1 }}>
        <span style={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 500, padding: '0 14px 10px' }}>Área de cliente</span>
        {items.map(([id, icon, label]) => <NavItem key={id} icon={icon} label={label} active={page === id} onClick={() => onNavigate(id)} />)}
      </nav>
      <div style={{ padding: 20, borderTop: '1px solid var(--sidebar-border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span style={{ fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 500 }}>Su asesor</span>
        <span style={{ fontSize: 14 }}>{c.advisor}</span>
        <Button variant="outline" size="sm" iconLeft="Phone">Contactar</Button>
      </div>
      <div style={{ padding: '14px 20px', borderTop: '1px solid var(--sidebar-border)', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 32, height: 32, background: 'var(--primary-deep)', color: 'var(--primary-deep-foreground)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 500 }}>{c.initials}</span>
        <span style={{ flex: 1, fontSize: 13, lineHeight: 1.3 }}>{c.name}<br /><span style={{ color: 'var(--muted-foreground)' }}>Perfil {c.profile.toLowerCase()}</span></span>
        <IconButton icon="LogOut" label="Cerrar sesión" size="sm" onClick={onLogout} />
      </div>
    </aside>
  );
}

function Topbar({ title, subtitle, actions }) {
  return (
    <header style={{ height: 72, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, padding: '0 40px', borderBottom: '1px solid var(--border)', background: 'var(--background)', position: 'sticky', top: 0, zIndex: 5 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 26, letterSpacing: '-0.01em' }}>{title}</h1>
        {subtitle && <span style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>{subtitle}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {actions}
        <IconButton icon="Search" label="Buscar" />
        <IconButton icon="Bell" label="Avisos" badge />
      </div>
    </header>
  );
}

Object.assign(window, { Sidebar, Topbar });
