/* Documentos: informes y extractos de terceros tal como se reciben. */
function Documents() {
  const [kind, setKind] = useState('');
  const [prov, setProv] = useState('');
  const all = D.documents.items;
  const rows = all.filter((d) => (!kind || d.kind === kind) && (!prov || d.provider_id === prov));
  const [sorted, Th] = useSort(rows, { key: 'added', dir: 'desc' }, { added: (d) => d.created_at, kind: (d) => d.kind, prov: (d) => providerName(d.provider_id), period: (d) => d.period || '', size: (d) => d.size_bytes });
  const size = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' KB' : (b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB';
  return (
    <main id="main" className="page">
      <div><h1>Documentos</h1><p className="muted sm" style={{ maxWidth: 640 }}>Documentos de terceros tal como los recibimos, sin modificar: informes X-Ray de Morningstar, informes fiscales y extractos.</p></div>
      <form className="filters" onSubmit={(e) => e.preventDefault()}>
        <Select label="Tipo" value={kind} onChange={setKind} options={[['', 'Todos los tipos'], ...Object.entries(LABELS.doc)]} />
        <Select label="Entidad" value={prov} onChange={setProv} options={[['', 'Todas las entidades'], ...[...new Set(all.map((d) => d.provider_id))].map((p) => [p, providerName(p)])]} />
        {(kind || prov) && <button type="button" className="btn ghost" onClick={() => { setKind(''); setProv(''); }}>Quitar filtros</button>}
      </form>
      <div className="card">
        <div className="card-h"><h2 className="card-t">Documentos</h2><p className="muted sm">{rows.length === 1 ? '1 documento' : rows.length + ' documentos'}</p></div>
        <div className="card-b table-wrap" style={{ paddingTop: 12 }}>
          <table style={{ minWidth: 680 }}>
            <thead><tr><Th k="added">Añadido</Th><Th k="kind">Tipo</Th><Th k="prov">Entidad</Th><Th k="period">Periodo</Th><th>Formato</th><Th k="size" right>Tamaño</Th></tr></thead>
            <tbody>{sorted.map((d) => <tr key={d.id}>
              <td className="nowrap">{dateOf(d.created_at)}</td><td style={{ fontWeight: 500 }}>{LABELS.doc[d.kind]}</td><td><Provider id={d.provider_id} /></td>
              <td>{d.period || <span className="muted">—</span>}</td><td className="mono xs">{d.media_type === 'application/pdf' ? 'PDF' : 'CSV'}</td><td className="right nowrap">{size(d.size_bytes)}</td></tr>)}
              {!rows.length && <tr><td colSpan="6" className="muted">No hay documentos con estos filtros.</td></tr>}</tbody>
          </table>
        </div>
        <p className="muted xs" style={{ padding: '0 20px 16px' }}>La descarga del fichero original todavía no está disponible en esta versión.</p>
      </div>
    </main>
  );
}
window.Documents = Documents;
