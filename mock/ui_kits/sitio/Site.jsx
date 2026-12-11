const SB = window.DS;
const ov = { fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--muted-foreground)', fontWeight: 500 };
const wrap = { maxWidth: 'var(--container-max)', margin: '0 auto', padding: '0 40px' };

function Placeholder({ label, h }) {
  return <div style={{ height: h, border: '1px solid var(--border)', background: 'repeating-linear-gradient(135deg, var(--muted) 0 1px, transparent 1px 9px)', display: 'flex', alignItems: 'flex-end', padding: 12 }}>
    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted-foreground)' }}>{label}</span>
  </div>;
}

function NavLink({ href, children }) {
  const [h, setH] = React.useState(false);
  return <a href={href} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)} style={{ fontSize: 14, color: 'var(--foreground)', textDecoration: h ? 'underline' : 'none', textUnderlineOffset: 6 }}>{children}</a>;
}

function SiteHeader({ onClientAccess }) {
  return (
    <header style={{ borderBottom: '1px solid var(--border)', background: 'var(--background)', position: 'sticky', top: 0, zIndex: 10 }}>
      <div style={{ ...wrap, height: 80, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24 }}>
        <span style={{ fontFamily: 'var(--font-serif)', fontSize: 28, letterSpacing: '0.01em' }}>Gestora</span>
        <nav style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
          <NavLink href="#estrategias">Estrategias</NavLink><NavLink href="#enfoque">Enfoque</NavLink><NavLink href="#informes">Informes</NavLink><NavLink href="#contacto">Contacto</NavLink>
        </nav>
        <SB.Button variant="outline" size="sm" iconLeft="Lock" onClick={onClientAccess}>Acceso clientes</SB.Button>
      </div>
    </header>
  );
}

function Hero({ onContact }) {
  return (
    <section style={{ ...wrap, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 64, padding: '96px 40px 88px', alignItems: 'end' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <span style={ov}>Gestión patrimonial independiente</span>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 'clamp(40px, 5vw, 68px)', lineHeight: 1.04, letterSpacing: '-0.02em', textWrap: 'balance' }}>Preservar y hacer crecer su patrimonio, <em>con criterio</em>.</h1>
        <p style={{ margin: 0, fontSize: 18, lineHeight: 1.6, color: 'var(--muted-foreground)', maxWidth: 520, textWrap: 'pretty' }}>Carteras diseñadas para cada cliente, gestionadas con disciplina y con total transparencia en costes y resultados.</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <SB.Button size="lg" iconRight="ArrowRight" onClick={onContact}>Hablar con un asesor</SB.Button>
          <SB.Button size="lg" variant="outline">Nuestras estrategias</SB.Button>
        </div>
      </div>
      <Placeholder label="fotografía · arquitectura sobria, luz natural" h={440} />
    </section>
  );
}

function Facts() {
  const f = [['000 M€', 'Patrimonio bajo gestión'], ['00', 'Años de trayectoria'], ['0.000', 'Familias e instituciones'], ['100 %', 'Independiente']];
  return (
    <section style={{ borderTop: '1px solid var(--border-strong)', borderBottom: '1px solid var(--border)' }}>
      <div style={{ ...wrap, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', columnGap: 32 }}>
        {f.map(([n, l], i) => (
          <div key={l} style={{ padding: '32px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontFamily: 'var(--font-serif)', fontSize: 40, lineHeight: 1, fontVariantNumeric: 'lining-nums' }}>{n}</span>
            <span style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>{l}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Strategies() {
  const list = [
    { n: 'Conservadora', d: 'Prioriza la preservación del capital con predominio de renta fija de alta calidad.', r: 2, y: 2.84 },
    { n: 'Equilibrada', d: 'Combina renta fija y variable global para un crecimiento estable a medio plazo.', r: 4, y: 5.12 },
    { n: 'Crecimiento', d: 'Mayor exposición a renta variable para horizontes superiores a siete años.', r: 5, y: 7.46 },
  ];
  return (
    <section id="estrategias" style={{ ...wrap, padding: '112px 40px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 24, marginBottom: 56 }}>
        <span style={ov}>Estrategias</span>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 44, lineHeight: 1.12, letterSpacing: '-0.015em', textWrap: 'balance' }}>Tres perfiles de inversión, un mismo método.</h2>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', borderTop: '1px solid var(--border-strong)' }}>
        {list.map((s, i) => (
          <article key={s.n} style={{ padding: '32px 32px 36px 0', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 20 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--muted-foreground)' }}>0{i + 1}</span>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 30 }}>{s.n}</h3>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: 'var(--muted-foreground)', minHeight: 72 }}>{s.d}</p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={ov}>Rent. anualizada 5 años</span><SB.Delta value={s.y} /></div>
              <SB.RiskScale level={s.r} size="sm" showLabels={false} />
            </div>
            <SB.Button variant="link" iconRight="ArrowRight" style={{ alignSelf: 'flex-start' }}>Ver estrategia</SB.Button>
          </article>
        ))}
      </div>
      <p style={{ margin: '24px 0 0', fontSize: 12, color: 'var(--muted-foreground)' }}>Rentabilidades netas de comisiones. Rentabilidades pasadas no garantizan rentabilidades futuras.</p>
    </section>
  );
}

function Approach() {
  return (
    <section id="enfoque" style={{ background: 'var(--primary-deep)', color: 'var(--primary-deep-foreground)' }}>
      <div style={{ ...wrap, padding: '112px 40px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 64 }}>
        <blockquote style={{ margin: 0, fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 40, lineHeight: 1.25, letterSpacing: '-0.01em' }}>«No intentamos adivinar el mercado. Construimos carteras que resisten cuando el mercado se equivoca.»</blockquote>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {[['Disciplina', 'Rebalanceo sistemático y límites de riesgo acordados por escrito.'], ['Transparencia', 'Costes totales visibles y un informe claro cada trimestre.'], ['Alineación', 'Sin productos propios que colocar: solo su interés.']].map(([t, d]) => (
            <div key={t} style={{ borderTop: '1px solid oklch(1 0 0 / 18%)', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>{t}</span>
              <span style={{ fontSize: 15, lineHeight: 1.6, color: 'oklch(0.85 0.02 240)' }}>{d}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Reports() {
  const r = [['Perspectivas 2027', 'Informe anual', '02 dic 2026'], ['Tipos de interés: ¿el fin del ciclo?', 'Análisis', '18 nov 2026'], ['Carta trimestral · T3 2026', 'Carta a clientes', '15 oct 2026']];
  return (
    <section id="informes" style={{ ...wrap, padding: '112px 40px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 16, marginBottom: 32 }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 44, letterSpacing: '-0.015em' }}>Informes y análisis</h2>
        <SB.Button variant="link" iconRight="ArrowRight">Ver todos</SB.Button>
      </div>
      <div style={{ borderTop: '1px solid var(--border-strong)' }}>
        {r.map(([t, k, d]) => (
          <a key={t} href="#" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,160px) minmax(0,1fr) auto 24px', alignItems: 'center', gap: 24, padding: '24px 0', borderBottom: '1px solid var(--border)', color: 'var(--foreground)', textDecoration: 'none' }}>
            <span style={ov}>{k}</span>
            <span style={{ fontFamily: 'var(--font-serif)', fontSize: 24 }}>{t}</span>
            <span style={{ fontSize: 13, color: 'var(--muted-foreground)', textAlign: 'right' }}>{d}</span>
            <SB.Icon name="ArrowUpRight" size={18} />
          </a>
        ))}
      </div>
    </section>
  );
}

function Contact() {
  const [sent, setSent] = React.useState(false);
  return (
    <section id="contacto" style={{ background: 'var(--muted)' }}>
      <div style={{ ...wrap, padding: '96px 40px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 56 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <span style={ov}>Contacto</span>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontWeight: 400, fontSize: 44, lineHeight: 1.12, letterSpacing: '-0.015em' }}>Conversemos sobre sus objetivos.</h2>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: 'var(--muted-foreground)', maxWidth: 420 }}>Un asesor se pondrá en contacto con usted en un plazo de 24 horas laborables.</p>
        </div>
        {sent ? <div style={{ alignSelf: 'center', fontFamily: 'var(--font-serif)', fontSize: 26 }}>Gracias. Le llamaremos en breve.</div> : (
          <form onSubmit={(e) => { e.preventDefault(); setSent(true); }} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <SB.Input label="Nombre" placeholder="Nombre y apellidos" />
            <SB.Input label="Teléfono" placeholder="+34" />
            <SB.Input label="Correo electrónico" placeholder="nombre@correo.com" style={{ gridColumn: '1/-1' }} />
            <SB.Select label="Patrimonio aproximado" style={{ gridColumn: '1/-1' }} options={['Menos de 250.000 €', '250.000 – 1.000.000 €', 'Más de 1.000.000 €']} />
            <SB.Checkbox label="Acepto la política de privacidad" checked style={{ gridColumn: '1/-1' }} />
            <SB.Button type="submit" size="lg" style={{ gridColumn: '1/-1', justifySelf: 'start' }}>Solicitar llamada</SB.Button>
          </form>
        )}
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer style={{ background: 'var(--primary-deep)', color: 'oklch(0.85 0.02 240)' }}>
      <div style={{ ...wrap, padding: '56px 40px 40px', display: 'flex', flexDirection: 'column', gap: 40 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 40, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: 'var(--font-serif)', fontSize: 28, color: 'var(--primary-deep-foreground)' }}>Gestora</span>
          <div style={{ display: 'flex', gap: 48, fontSize: 14, flexWrap: 'wrap' }}>
            {[['Firma', ['Enfoque', 'Equipo', 'Carreras']], ['Clientes', ['Acceso clientes', 'Documentación', 'Tarifas']], ['Legal', ['Aviso legal', 'Privacidad', 'Cookies']]].map(([h, l]) => (
              <div key={h} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span style={{ ...ov, color: 'oklch(0.75 0.02 240)' }}>{h}</span>
                {l.map((x) => <a key={x} href="#" style={{ color: 'var(--primary-deep-foreground)', textDecoration: 'none' }}>{x}</a>)}
              </div>
            ))}
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, borderTop: '1px solid oklch(1 0 0 / 14%)', paddingTop: 24 }}>Entidad inscrita en el registro de la CNMV con el n.º 000 (dato provisional). La inversión en instrumentos financieros conlleva riesgos, incluida la posible pérdida del capital invertido.</p>
      </div>
    </footer>
  );
}

Object.assign(window, { SiteHeader, Hero, Facts, Strategies, Approach, Reports, Contact, SiteFooter });
