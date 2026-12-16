# Assets & Funds

Tu patrimonio de bancos, neobancos y brókers en un solo sitio. Aplicación de **solo lectura**: agrega posiciones y movimientos, nunca opera ni mueve dinero.

## Qué hace

- **Resumen y cartera**: patrimonio total, evolución, posiciones por proveedor y gráfico de precios con el detalle de cada activo.
- **Operaciones y documentos**: movimientos, órdenes y documentos de terceros guardados tal cual.
- **Varias fuentes**: API oficial (Trading 212), PSD2 (bancos), API privada (MyInvestor) e importación de ficheros.
- **Modo privacidad**: oculta importes y precios con un clic.
- **Interfaz bilingüe** (castellano e inglés) y tema claro/oscuro automático.
- **Cuentas de usuario** con correo y contraseña; cada usuario solo ve sus datos.
- **Credenciales cifradas**: la clave maestra vive en el llavero de macOS, no en el repositorio.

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

## Desarrollo

```bash
pre-commit install   # una vez: lint, formato, secretos y tests en cada commit
just format          # Ruff y Prettier
just test            # pytest y vitest
```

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
- [Guía de diseño](mock/readme.md): tono, color, tipografía e iconos.
- [Mock publicado](https://assets-funds.github.io/assets-and-funds/): réplica navegable de la aplicación con datos ficticios, desplegada desde `mock/ui_kits/plataforma`.

Los datos del mock y las cifras de ejemplo son ficticios.
