# Assets & Funds

Tu patrimonio de bancos, neobancos y brókers en un solo sitio. Aplicación de **solo lectura**: agrega posiciones y movimientos, nunca opera ni mueve dinero.

## Qué hace

- **Resumen y cartera**: patrimonio total, evolución, posiciones por proveedor y gráfico de precios con el detalle de cada activo.
- **Simulación** (`/simulacion`): proyecta tu patrimonio a un plazo elegido, con un objetivo opcional (vivienda, coche, ahorro u otro) que se elige con un toque, y supuestos de inflación y subida salarial. En pantallas anchas el formulario queda a la izquierda del resultado. El resultado muestra tres escenarios, un gráfico, la tabla año a año, la comparación del objetivo y los supuestos y límites con los que se calculó.
- **Operaciones y documentos**: movimientos, órdenes y documentos de terceros guardados tal cual.
- **Varias fuentes**: API oficial (Trading 212), PSD2 (bancos), API privada (MyInvestor) e importación de ficheros. Los CSV de movimientos de MyInvestor complementan su conexión activa sin duplicar saldos.
- **Modo privacidad**: oculta importes y precios con un clic.
- **Interfaz bilingüe** (castellano e inglés) y tema claro/oscuro automático.
- **Navegación adaptable**: menú lateral en pantallas anchas, solo con iconos en las medianas y barra inferior en las estrechas.
- **Cuentas de usuario** con correo y contraseña; cada usuario solo ve sus datos.
- **Datos privados del perfil** (se consultan, corrigen y restauran en Perfil): edad, lugar de residencia, ingresos y gastos recurrentes, con valores manuales que prevalecen sobre las sugerencias. Los ingresos se estiman a partir de los movimientos, con su evidencia y el neto proyectado, y los gastos se desglosan en recurrentes (préstamos incluidos) y resto, con su evidencia plegada y la proyección anual.
- **Credenciales cifradas**: la clave maestra vive en el llavero de macOS, no en el repositorio.

## Cómo se calcula la simulación

- **Método:** Monte Carlo con 10.000 trayectorias. Cada mes simulado repite al azar un mes del histórico de tu cartera actual y después suma tus ingresos, resta tus gastos y las cuotas de tus préstamos y, si hay un objetivo de compra, lo paga en las trayectorias donde el dinero alcanza; un objetivo de ahorro solo se comprueba, sin retirar dinero. P10, P50 y P90 son escenarios calculados año a año, no trayectorias concretas.
- **Qué no predice:** ni la rentabilidad ni los precios futuros. Supone que la media pasada se mantiene, sortea meses independientes (sin rachas ni crisis encadenadas), no aplica comisiones ni impuestos y no prevé cambios en tu vida.
- **Detalle:** datos de entrada, cobertura, validación y límites en la [arquitectura](docs/fase-3-arquitectura.md).

## Estructura

| Carpeta | Contenido |
|---|---|
| `frontend/` | Next.js, Bun, shadcn/ui y Tailwind |
| `backend/` | API FastAPI con `uv`, más una CLI (`aaf`) |
| `docker-compose.yml` | PostgreSQL y backend, puertos solo en `127.0.0.1` |
| `docs/` | Investigación y diseño por fases |
| `mock/` | Sistema de diseño y prototipos navegables |

## Requisitos

[Bun](https://bun.sh), [uv](https://docs.astral.sh/uv/), Docker y [just](https://github.com/casey/just) (`brew install just`). La clave maestra usa el llavero de macOS.

## Ejecutar

La primera vez, crea la contraseña de la base de datos y la clave maestra, e instala dependencias:

```bash
mkdir -p secrets && openssl rand -hex 24 > secrets/db_password
security add-generic-password -a aaf -s aaf-master-key -w "$(cd backend && uv run aaf secrets generate-key)"
(cd frontend && bun install)
```

Después, según lo que necesites:

| Comando | Qué arranca |
|---|---|
| `just auth` | Base de datos y frontend con datos de ejemplo (acceso y registro incluidos) |
| `just auth-backend` | Base de datos, API en `:8100` y frontend con datos reales |
| `just all` | Todo en Docker (BD y API) más el frontend |
| `just stop` | Para los servicios de Docker (los datos se conservan) |

El frontend queda en <http://localhost:3000>. Crea tu usuario en `/registro`.

## Copias de seguridad

Todo lo que guarda la app (movimientos, posiciones, documentos y ficheros importados) está en PostgreSQL, así que una copia de la base de datos lo cubre. `just backup` la vuelca desde el contenedor `db`, la cifra con la clave maestra y la guarda en `data/backups/` (se conservan las 14 últimas). Sin la clave maestra no se puede abrir: guárdala también fuera de este equipo.

```bash
just backup                                  # copia ahora
just backup-verify data/backups/<fichero>    # restaura en una base temporal y compara los totales
just backup-restore data/backups/<fichero> aaf_restore
```

Para que sea diaria, `just backup-schedule` instala un agente de `launchd` (03:00); los detalles y cómo guardar una copia fuera del Mac están en [deploy/README.md](deploy/README.md). Una copia solo vale si se ha restaurado: `backup-verify` falla si alguna tabla no tiene las mismas filas que la base viva (si una sincronización escribe entre la copia y la prueba, repite la prueba con una copia nueva).

## Desarrollo

```bash
pre-commit install   # una vez: lint, formato, tipos y secretos en cada commit
just format          # Ruff y Prettier
just test            # pytest y vitest; a mano, la CI los ejecuta en cada PR
```

Las pruebas de base de datos necesitan `AAF_TEST_DATABASE_URL` (`postgresql+asyncpg://…`), que
apunte a una base desechable: cada una rehace su esquema. Sin ella se omiten. La
[CI](.github/workflows/ci.yaml) las ejecuta en cada PR contra un PostgreSQL propio.

El [changelog](CHANGELOG.md) no se edita a mano: el workflow
[`release`](.github/workflows/release.yaml) lo genera a partir de los mensajes de commit y
etiqueta cada cambio fusionado en `main` ([detalles](AGENTS.md#changelog-y-versiones)).

`just clean` elimina cachés del proyecto (incluidas las de Python, Next.js y Vite), logs,
archivos temporales y otros artefactos regenerables. Conserva `tmp/`, `data/`, las credenciales
y las dependencias instaladas.

`just delete-data` muestra qué rutas de `data/` se borrarían, incluidos los ficheros de entrada
y las copias locales. Para borrarlas, ejecuta `just delete-data apply`. Verás de nuevo la lista
y tendrás que escribir `DELETE` en una terminal. La receta conserva el directorio `data/` y
el volumen de PostgreSQL.

## Más información

- [Frontend](frontend/README.md): variables de entorno, usuarios y modo mock o backend real.
- [Documentación por fases](docs/): fuentes de datos, arquitectura, plan de backend y de frontend.
- [Agentes de Claude Code y Codex](AGENTS.md#agentes-de-claude-code-y-codex): planner, builder y explorer, con sus límites.
- [Guía de diseño](mock/readme.md): tono, color, tipografía e iconos.
- [Mock publicado](https://assets-funds.github.io/assets-and-funds/): réplica navegable de la aplicación con datos ficticios, generada desde `frontend/` por el workflow [`pages`](.github/workflows/pages.yaml) en cada cambio en `main`.

Los datos del mock y las cifras de ejemplo son ficticios.

### Alias de cuentas PSD2

Para asignar el mismo alias a las cuentas PSD2 existentes de un usuario, ejecuta
`uv run --project backend aaf psd2 alias <id-de-usuario> "Cuenta corriente"`. El alias
se conserva al sincronizar y no modifica el nombre recibido del banco. Repite el comando
si añades cuentas nuevas.

### Composición para la radiografía

`GET /xray` calcula los pesos sobre la cartera valorada en euros e indica la cobertura
de cada dimensión. El efectivo se clasifica por activo y divisa, y las acciones directas
como renta variable; no se supone la composición de fondos ni la divisa de sus subyacentes.
Las asignaciones que faltan aparecen como `unclassified`. La concentración mide las
posiciones directas, con todo el efectivo agrupado; no incluye el interior de los fondos.
Los pesos se redondean a cuatro decimales y una parte desconocida positiva se muestra
con al menos `0.0001`, para que el redondeo no aparente una cobertura completa.

Para completar o corregir una composición, crea un fichero JSON local y ejecútalo para
el usuario propietario: `uv run --project backend aaf xray import-breakdowns <id-de-usuario>
<fichero.json>`. Una nueva entrada sustituye la anterior para el mismo instrumento y
dimensión. El instrumento debe estar en una conexión activa del usuario y tener ISIN: las
posiciones identificadas solo por símbolo no admiten reparto y quedan sin clasificar.
Las posiciones y saldos negativos quedan fuera de los pesos y del total, con un aviso
`missing-data`. Ejemplo ficticio:

```json
[
  {
    "isin": "US0000000001",
    "dimension": "sector",
    "as_of": "2026-01-01T00:00:00Z",
    "source": "Ficha de la gestora",
    "buckets": {"information-technology": "0.60", "financials": "0.25"}
  }
]
```

Los pesos son fracciones positivas cuya suma no puede superar 1; el resto queda sin
clasificar. Las dimensiones son `asset-class`, `region`, `country`, `sector` y `currency`.
Los códigos de país y divisa deben ser ISO 3166-1 alfa-2 y ISO 4217. Los
códigos de clase, región y sector están definidos en `schemas/xray.py`. La fecha y la
fuente identifican la composición aportada; no se descargan automáticamente ni se supone
su actualidad. Las categorías de regiones y sectores sin datos quedan sin clasificar.
