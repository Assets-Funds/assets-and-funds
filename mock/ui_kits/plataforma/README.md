# Plataforma de clientes (mock de la aplicación)

Simula la aplicación actual (`frontend/`) con datos ficticios: mismas pantallas, mismo diseño y las mismas fixtures que usa la app con `API_MODE=mock`. Se publica en GitHub Pages tras cada merge en `main` (`.github/workflows/pages.yaml`).

- `index.html` — punto de entrada: rutas por hash (`#/`, `#/cartera/efectivo`, `#/operaciones`, `#/documentos`), sesión, incógnito, tema y menú lateral guardados en `localStorage`.
- `app.css` — tokens claro/oscuro de `frontend/src/app/globals.css` y maquetación.
- `common.jsx` — formatos es-ES, iconos Lucide, importes ocultables, ordenación.
- `shell.jsx` — barra lateral, cabecera (búsqueda con `Ctrl/⌘ K`, notificaciones, ajustes, cuenta), aviso PSD2 y pie.
- `charts.jsx` — rendimiento del patrimonio e *interactive pie*.
- `resumen.jsx`, `cartera.jsx`, `operaciones.jsx`, `documentos.jsx`, `acceso.jsx` — pantallas.
- `data.js` — datos ficticios (copia de `frontend/src/lib/mocks/fixtures/` más la serie de patrimonio).
- `brand/`, `providers/` — logotipos de la app.

Para verlo en local: `python3 -m http.server --directory mock/ui_kits/plataforma` y abrir <http://localhost:8000>.

Datos, nombres y cifras son ficticios. Si cambian las fixtures de la app, regenerar `data.js`.
