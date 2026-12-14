# Assets & Funds (A&F) - Gestión de Activos Financieros

Aplicación para la gestión de activos y patrimonio: web pública institucional y área privada de clientes.

En esta fase el repositorio contiene un **mock de frontend** (sistema de diseño + prototipos navegables) en [`mock/`](mock/). Todos los datos, nombres y cifras son ficticios.

## Documentación

- [Fase 1 — Fuentes de datos principales por proveedor](docs/fase-1-fuentes-de-datos-principales.md): canales de lectura (API oficial, PSD2, API privada, importación) para efectivo, fondos, ETF y acciones de cada banco, bróker y plataforma.
- [Fase 2 — Datos secundarios](docs/fase-2-datos-secundarios.md): movimientos, órdenes, retenciones, ganancias y pérdidas, y resumen Morningstar.
- [Fase 3 — Arquitectura](docs/fase-3-arquitectura.md): diagramas de contexto, contenedores, componentes, modelo de datos, flujos, seguridad y despliegue.
- [Fase 4 — Plan de backend](docs/fase-4-plan-backend.md): contrato de la API, CLI, hitos, tests y lo que hace falta de cada proveedor.
- [Fase 5 — Plan de frontend](docs/fase-5-plan-frontend.md): pantallas, paso del mock a shadcn y Tailwind, capa de datos mock e hitos.

## Estructura

```
docs/                   # Investigación y diseño (fases del plan)
backend/                # API de solo lectura (FastAPI, uv); ver docs/fase-4-plan-backend.md
docker-compose.yml      # Backend y PostgreSQL, puertos solo en 127.0.0.1
mock/
├── styles.css          # Punto de entrada de estilos (solo @import de tokens/)
├── tokens/             # Colores, tipografía, espaciado, base
├── components/         # Primitivas React (Button, Input, Card, DataTable, RiskScale…)
├── guidelines/         # Tarjetas de fundamentos (color, tipo, espaciado, marca)
├── ui_kits/
│   ├── plataforma/     # Área de cliente: login, resumen, cartera, operar
│   └── sitio/          # Web pública (inicio)
├── ds-loader.js        # Compila components/ en el navegador
├── _runtime/           # Shim para abrir las páginas directamente desde disco (file://)
├── readme.md           # Guía del sistema de diseño (tono, color, tipografía, iconos)
└── SKILL.md            # Uso como Agent Skill
```

## Desarrollo

Herramientas fijadas: Python con `uv`, Ruff y Pytest (FastAPI); frontend con Bun, shadcn/ui y Tailwind. Los hooks de `pre-commit` (YAML/JSON, secretos, lint, formato y tests) se instalan una vez:

```bash
pre-commit install
```

## Comandos (`just`)

Atajos con `uv` y `bun` en el [`justfile`](justfile) (`brew install just`, versión 1.42 o superior); `just` los lista. Los servicios locales leen `secrets/db_password` y la clave maestra del llavero (ver más abajo) y necesitan `frontend/.env.local` (ver [`frontend/README.md`](frontend/README.md)).

| Comando | Qué hace |
|---|---|
| `just backend` | Levanta la BD (Docker), migra y arranca la API con `uv` en `:8100` (`BACKEND_PORT=… just backend`) |
| `just frontend` | Next.js con `bun` en `:3000` (`FRONTEND_PORT=…`); `just frontend http <url>` lo conecta a un backend; crea antes las variables de Better Auth en `.env.local` si faltan (`just env`) |
| `just auth` | Acceso y registro: BD + frontend con datos mock (Better Auth vive en el frontend y guarda usuarios en la BD) |
| `just auth-backend` | Auth + backend: BD, API con `uv` y frontend sobre datos reales, juntos |
| `just all` | Todos los servicios: BD y API en Docker (`--build`) y el frontend apuntando a ella |
| `just stop` | Para los servicios de Docker (los datos se conservan) |
| `just format` | `ruff check --fix`, `ruff format` y `prettier --write` |
| `just test` | `pytest` (con `AAF_TEST_DATABASE_URL` incluye los tests de BD) y `vitest` |

Si el puerto 3000 o 8000 está ocupado, cambia el puerto con las variables anteriores.

## Ejecutar el backend

```bash
mkdir -p secrets && openssl rand -hex 24 > secrets/db_password   # solo la primera vez
docker compose up --build
```

La clave maestra que cifra las credenciales vive en el llavero de macOS, no en el repositorio ni en la base de datos. Se crea una vez y se pasa a Compose al arrancar:

```bash
security add-generic-password -a aaf -s aaf-master-key -w "$(cd backend && uv run aaf secrets generate-key)"
AAF_MASTER_KEY="$(security find-generic-password -a aaf -s aaf-master-key -w)" docker compose up --build
curl http://127.0.0.1:8000/health   # AAF_PORT=8100 … si el 8000 está ocupado
```

Las conexiones se gestionan con la CLI (las credenciales se piden sin eco):

```bash
docker compose exec backend aaf connections add trading212 --channel official-api --field api_key
docker compose exec backend aaf connections list
```

Bancos por PSD2 (Enable Banking): el consentimiento dura lo que permite cada banco y se renueva a mano. Al caducar, la conexión pasa a `needs-reauth` y se siguen mostrando los últimos datos con un aviso.

```bash
docker compose exec backend aaf psd2 banks --app-id … --key-file …           # nombres exactos de los bancos
docker compose exec backend aaf psd2 link bbva --bank BBVA --app-id … --key-file … --redirect-url …
```

Abra la página que imprime, entre en el banco y pegue la URL a la que le redirige. Enlazar de nuevo el mismo banco cancela el consentimiento anterior.

Sin Docker: `cd backend && uv run uvicorn assets_and_funds.main:app`.

Los usuarios los gestiona Better Auth desde el frontend, en el esquema `auth` del mismo PostgreSQL (lo crea la migración `0006`). El backend exige `Authorization: Bearer <token de sesión>` en todo salvo `/health` y la devolución PSD2, y solo devuelve los datos del usuario de esa sesión. Lo que ya existía sin dueño (y lo que añada la CLI) lo hereda el primer usuario que se registre.

El contrato de la API es `backend/openapi.json`. Tras cambiar rutas o esquemas se regenera con `cd backend && uv run aaf openapi export`; un hook de `pre-commit` falla si está desactualizado.

### Datos reales: Trading 212

Crea en la app de Trading 212 una clave de API solo con los permisos `account`, `portfolio` y `metadata` (nunca de órdenes) y regístrala; se pide con entrada oculta:

```bash
cd backend && uv run aaf connections add trading212 --channel official-api
```

Al arrancar, y cada día a las 00:00 UTC, el backend descarga los tipos de cambio del BCE, lee cada conexión y guarda la foto diaria (`snapshot`). Si el portátil estaba apagado a las 00:00, la foto se toma al arrancar con su hora real; los días sin foto no se inventan. Para leer ahora mismo, sin esperar a medianoche ni reiniciar: `docker compose exec backend aaf sync` (o `--connection <id>`). Si una lectura falla, se conservan los últimos datos buenos y `/summary` añade un aviso (`warnings`).

`change_ytd` es la variación del patrimonio desde el último snapshot del año anterior, **aportaciones incluidas**; no es rentabilidad.

### Importar ficheros

Los proveedores sin API (o cuando falla su canal) se alimentan con ficheros. Crea la conexión con canal `file-import` y deja el fichero en `data/inbox/` (carpeta ignorada por git, montada solo lectura):

```bash
mkdir -p data/inbox
docker compose exec backend aaf connections add myinvestor --channel file-import
docker compose exec backend aaf import /data/inbox/posiciones.csv --connection <id> --dry-run
docker compose exec backend aaf import /data/inbox/posiciones.csv --connection <id>
```

Importar dos veces el mismo contenido no cambia nada. Si una fila o una columna no es válida, se rechaza el fichero entero y el error indica la línea y la columna. Un fichero de posiciones sustituye todas las posiciones de la conexión; uno de efectivo actualiza las cuentas que nombra. Formatos genéricos de v1: `aaf-positions` (`isin,symbol,name,kind,asset_class,currency,quantity,average_cost,price,price_date`) `aaf-valued` (como lo muestran las apps, con valor y plusvalía en vez de precios: `isin,symbol,name,kind,asset_class,currency,quantity,market_value,unrealized_gain,value_date`; precio = valor/cantidad y coste medio = (valor − plusvalía)/cantidad) y `aaf-cash` (`account,name,currency,balance,balance_date`). El fichero original se guarda en la base de datos.

### Precios diarios por ISIN

Las posiciones de ficheros y de entrada manual se revalorizan solas cada día con el último cierre de Yahoo Finance (gratuito y no oficial: puede cambiar o negarse sin aviso). Cada ISIN necesita su símbolo, que se elige una vez porque el buscador no sabe cuál es la cotización correcta (para Nvidia devuelve la de EE. UU. en dólares, y la de MyInvestor es la de Xetra en euros):

```bash
docker compose exec backend aaf prices find IE000N4ZYX28            # lista cotizaciones con precio y divisa
docker compose exec backend aaf prices map IE000N4ZYX28 0P0001XF42.F  # fija la elegida
docker compose exec backend aaf prices refresh                       # reprecia ahora
```

Elige la cotización cuya divisa coincide con la de tu posición: si no coincide, el precio se ignora. El precio de Yahoo sustituye al del fichero; las cantidades y el coste medio no cambian.

Entrada manual (inmuebles, cuentas sin acceso, un valor puntual), en una conexión de canal `manual`:

```bash
docker compose exec backend aaf positions set --connection <id> --symbol PISO --asset-class real-estate "Piso compartido" 1 52000
docker compose exec backend aaf accounts set --connection <id> efectivo "Efectivo" 250
```

## Ejecutar el mock

Sin build: React, Babel y Lucide se cargan desde CDN y los `.jsx` se compilan en el navegador.

```bash
cd mock && python3 -m http.server 8000
```

Después abra:

- Área de cliente: <http://localhost:8000/ui_kits/plataforma/>
- Web pública: <http://localhost:8000/ui_kits/sitio/>

> Abrir los `.html` con doble clic también funciona gracias a `_runtime/`, pero usa copias de los ficheros del momento de la exportación: tras editar código, use siempre el servidor local.

## Guía de diseño

Consulte [`mock/readme.md`](mock/readme.md) para las pautas de contenido (español de España, tratamiento de usted, formato `es-ES`), fundamentos visuales e iconografía.

La interfaz es **bilingüe**: castellano (`es-ES`, por defecto) e inglés (`en-GB`), con un botón para cambiar de idioma. Las pautas de [`mock/readme.md`](mock/readme.md) rigen el castellano; el inglés sigue el mismo tono y los formatos de su locale.

Todos los documentos que genere la aplicación (informes, radiografía de la cartera, exportaciones en PDF o HTML) siguen este mismo diseño unificado, inspirado en el mock: mismos *tokens* (`mock/tokens/`), componentes y pautas de contenido. Los documentos de terceros se guardan tal cual.
