# Fase 4 — Plan de backend

> **Alcance:** plan de implementación del backend de la v1 (uso personal, solo lectura hacia los proveedores). Aplica las decisiones de la [fase 3](fase-3-arquitectura.md) a los canales de la [fase 1](fase-1-fuentes-de-datos-principales.md) y los datos de la [fase 2](fase-2-datos-secundarios.md). Es un plan: todavía no hay código. El plan del frontend, que puede avanzar en paralelo, es la [fase 5](fase-5-plan-frontend.md).
> **Fecha:** diciembre de 2026. Lo marcado con ⚠️ es una hipótesis que hay que comprobar antes de depender de ella.

---

## 1. Resumen

- **Primero el contrato.** El hito 1 publica `backend/openapi.json` completo con respuestas vacías. Mientras tanto, el frontend hace sus hitos 0 a 2, que no necesitan datos; después genera sus tipos desde ese fichero.
- **Después, una rebanada vertical** con Trading 212: del proveedor a la pantalla Resumen. Es el canal oficial y de menor riesgo, y valida todas las capas antes de repetirlas.
- **La importación de ficheros va antes que las API privadas**, porque es el respaldo del que dependen todos los proveedores cuando su canal falla.
- **Los datos derivados** (ganancias, retenciones, radiografía) van al final: necesitan el historial de órdenes y la composición de los fondos.
- **La mayoría de los hitos necesita algo suyo** (una clave, un consentimiento o un fichero real). La lista está en §8.

```text
H0 base ─► H1 contrato ─► H2 persistencia ─► H3 Trading 212 ─┬─► H4 ficheros y precios ─┬─► H6 Trade Republic ─┐
              │                                              │                          └─► H9 radiografía ────┤
              └─► frontend (fase 5)                          └─► H5 PSD2 ─► H7 MyInvestor ─► H8 derivados ─────┴─► H10 documentos ─► H13 GCP ─► H14 monolito ─► H12 dominio ─► H15 operación (cierra H11)
```

---

## 2. Dependencias elegidas

Se añaden en el hito que las usa, no todas al principio. ⚠️ Licencias y versiones se confirman al añadirlas (`uv add`).

| Necesidad | Elección | Motivo |
|---|---|---|
| API y esquemas | FastAPI, Pydantic v2, `pydantic-settings`, Uvicorn | Ya decidido. |
| Base de datos | SQLAlchemy 2.0 asíncrono, Alembic, **`asyncpg`** | `asyncpg` es Apache-2.0; `psycopg` es LGPL y queda fuera de la regla de licencias. |
| HTTP | `httpx` | En los tests se simula con `httpx.MockTransport`, sin otra dependencia. |
| Planificador | APScheduler 3.x | La 4 no era estable la última vez que se consultó ⚠️. |
| CLI | Typer | Reutiliza las anotaciones de tipo. |
| Ficheros | `csv` (estándar), `openpyxl` para XLSX, `pdfplumber` solo si un banco no da otra cosa | Sustituye a `pandas`, propuesto en la fase 1: para leer filas no hace falta, y convierte importes a `float` si no se vigila. |
| Cifrado de secretos | `cryptography` | Ver §5. |
| Telemetría | `structlog` y OpenTelemetry SDK | Ya decidido. |
| PDF | WeasyPrint | Parte del mismo HTML y CSS que la pantalla. Necesita librerías del sistema en la imagen Docker. |
| Trade Republic | `pytr` con versión fijada | MIT; se aísla dentro de su adaptador. |

**Python:** se fija en H0 la versión más reciente para la que todas las dependencias publiquen binarios. ⚠️ La máquina tiene 3.15; no se ha comprobado que `asyncpg`, WeasyPrint y `pytr` la admitan.

---

## 3. Contrato de la API (v1)

Todo es `GET`. Reglas comunes:

- **Sesión:** salvo `/health` y `/callbacks/psd2`, cada ruta exige `Authorization: Bearer <token de sesión de Better Auth>` (lo reenvía el servidor de Next.js). El backend busca el token en `auth.session` (mismo PostgreSQL) y filtra todo por su `user_id`; sin sesión válida responde `401` con `code: "unauthenticated"`. Los datos sin dueño (anteriores a los usuarios o añadidos por la CLI) pasan al primer usuario registrado.

- **Importes:** `{"amount": "1234.56", "currency": "EUR"}`, con el decimal como **cadena** para no perder precisión en JavaScript. Los porcentajes son fracciones decimales (`"0.0325"`), también como cadena.
- **Fechas:** ISO 8601 en UTC. Cada bloque lleva `as_of`.
- **Procedencia:** cada dato lleva `source` (`provider` y `channel`).
- **Idioma:** la API devuelve códigos, nunca textos de interfaz. El frontend los traduce.
- **Listados:** filtros comunes `provider`, `account`, `from`, `to`, `q` (texto), `sort`, `page` y `page_size`; la respuesta es `{"items": [...], "page": 1, "page_size": 50, "total": 123}`. Con un solo usuario, paginar por número de página es suficiente y permite enlazar una página concreta.
- **Errores:** `application/problem+json` con un `code` estable (`not-found`, `invalid-filter`…).
- **Datos parciales:** si un proveedor falla, la respuesta sigue siendo `200` con el último dato bueno, su `as_of` y las conexiones afectadas en `warnings`. Un proveedor caído nunca vacía la pantalla.

| Endpoint | Pantalla | Devuelve |
|---|---|---|
| `GET /summary` | Resumen | Patrimonio neto, plusvalía latente, variación en el año, efectivo, reparto por clase de activo y por proveedor, `warnings` |
| `GET /net-worth/history` | Resumen | Serie del patrimonio entre `from` y `to`, con su variación; los días sin *snapshot* no aparecen |
| `GET /positions` | Cartera, búsqueda | Posiciones: instrumento, cantidad, coste medio, precio y su fecha, valor, plusvalía latente, peso, riesgo; además, número y subtotal por clase de activo y total del filtro |
| `GET /accounts` | Resumen, Cartera | Cuentas de efectivo con saldo y remuneración (configurada y efectiva) |
| `GET /movements` | Operaciones, Resumen, búsqueda | `CashMovement` con filtros |
| `GET /orders` | Operaciones, búsqueda | `Order` con filtros, incluidas las que están en curso |
| `GET /withholdings` | Operaciones | `TaxWithholding` y totales por año |
| `GET /realized-gains` | Operaciones | `RealizedGain` y totales por año, con la marca `incomplete` |
| `GET /xray` | Radiografía | `PortfolioXRay` con su cobertura |
| `GET /xray/report` | Radiografía | El informe en PDF generado por A&F; admite `locale` y `privacy` |
| `GET /documents` | Documentos, búsqueda | Lista de documentos de terceros; la pantalla pide solo los X-Ray de Morningstar |
| `GET /documents/{id}/file` | Documentos | El fichero original, sin modificar |
| `GET /connections` | Notificaciones, Resumen | Estado, última lectura, caducidad del consentimiento y formatos de fichero aceptados |
| `GET /notifications` | Notificaciones | Avisos **calculados** a partir del estado (reautenticar, dato antiguo, descuadre) |
| `GET /callbacks/psd2` | — | Reservado para el retorno del banco; hoy rechaza toda petición (§5) |
| `GET /health` | — | Estado del proceso y de la base de datos |

Los campos exactos que necesita cada pantalla están en la [fase 5, §6](fase-5-plan-frontend.md#6-capa-de-datos). No hay endpoint de búsqueda: el buscador usa el filtro `q` de los listados.

**Consecuencia de la lista cerrada de escrituras** ([fase 3, §7](fase-3-arquitectura.md#7-la-v1-como-solo-lectura-qué-pasa-con-las-escrituras-propias))**:** A&F no puede guardar desde la web qué notificaciones se han leído. En la v1 el navegador recuerda la fecha de la última visita. Por eso el `created_at` de cada aviso es el momento en que **cambió el estado**, no el de la consulta: si no, todos parecerían siempre nuevos.

---

## 4. CLI de administración

Un comando, `aaf`, que llama a los mismos servicios que la API. Con Docker se ejecuta como `docker compose exec backend aaf …`.

| Comando | Qué hace |
|---|---|
| `aaf connections add \| list \| reauth \| disable` | Alta, estado, renovación (2FA o consentimiento) y desactivación. Las credenciales se piden sin eco, nunca como argumento, para que no queden en el historial de la terminal. |
| `aaf sync [--connection ID]` | Lectura bajo demanda, respetando los límites de cada proveedor |
| `aaf import RUTA --connection ID` | Importa un fichero y enseña altas, duplicados y errores. Con `--dry-run` no guarda nada. |
| `aaf accounts set-rate` | Tipo de interés, límite remunerado y fecha de inicio. La fase 1, §5, lo situaba en la interfaz; en la v1 va aquí. |
| `aaf positions set` | Entrada manual de una posición o un saldo |
| `aaf instruments classify` | Corrige a mano la clasificación de un instrumento (fase 2, §7.2) |
| `aaf openapi export` | Regenera `backend/openapi.json` |

**Ficheros dentro de Docker:** el contenedor no ve el disco del usuario. Se monta `data/inbox/` en solo lectura, y `aaf import` lee de ahí. `data/` va en `.gitignore`.

**Movimientos de MyInvestor:** el CSV de la cuenta remunerada se importa con `aaf import` en una conexión `myinvestor` de fichero o en la conexión activa `private-api`, que ya debe tener exactamente una cuenta con la misma divisa. Solo este formato se acepta en la API privada. Se leen fechas `dd/mm/aaaa` e importes españoles y se aplica el clasificador común de movimientos. La importación conserva saldos, posiciones y el estado de sincronización de la API; los movimientos indican su origen `file-import`. La deduplicación del fichero se limita a su conexión, por lo que un CSV importado anteriormente en la conexión de respaldo desactivada se puede volver a importar en la activa. Los movimientos se deduplican por contenido y número de ocurrencia, de modo que filas idénticas se conservan. Como el CSV no incluye identificadores, dos exportaciones parciales que contengan cantidades distintas de movimientos idénticos no permiten distinguirlos con certeza. Si la API privada empieza a aportar movimientos, habrá que reconciliar sus claves con las del CSV. La importación guarda movimientos, pero no reconstruye automáticamente las instantáneas históricas. El CSV de órdenes de fondos no indica compra o venta y aún no se importa.

---

## 5. Puntos delicados

1. **Secretos en Docker.** La fase 3 (§8) los sitúa en el llavero del sistema, pero un contenedor **no puede leer el llavero de macOS**. Se concreta así: los secretos se guardan cifrados en PostgreSQL y solo la **clave maestra** vive fuera, en el llavero en local y en el gestor de secretos en el servidor. Se entrega al contenedor al arrancar como *secret* de Compose. El código es el mismo en las dos etapas. Perder la clave maestra obliga a reconectar las cuentas, pero no pierde datos.
2. **El portátil estará apagado a las 00:00 UTC.** Al arrancar, si falta el *snapshot* del día, se hace en ese momento y se guarda la hora real en `captured_at`. Los días perdidos quedan como hueco: no se inventan.
3. **Dos sincronizaciones a la vez** (planificador y CLI): un *advisory lock* de PostgreSQL por conexión. La segunda avisa y termina.
4. **Un solo proceso de Uvicorn**, porque el planificador vive dentro. Con varios, el *snapshot* se ejecutaría varias veces.
5. **API sin autenticación en `localhost`.** Cualquier web abierta en el navegador puede intentar llamarla. Solo la llama el servidor de Next.js, así que CORS queda **desactivado** (ningún origen web puede leer las respuestas) y se añade una lista de `Host` permitidos (`TrustedHostMiddleware`). El puerto se publica solo en `127.0.0.1`; el consentimiento de PSD2 no necesita que el backend reciba el retorno del banco.
6. **El callback de PSD2 no cambia estado.** `GET /callbacks/psd2` existe, pero hoy rechaza toda petición con `400 invalid-state`. El consentimiento lo completa `aaf psd2 link`: el usuario pega en la CLI la URL de retorno del banco y la CLI comprueba el `state` (aleatorio, de un solo uso y con caducidad) antes de abrir la sesión. Así ninguna petición web puede alterar el estado. Si algún día el retorno llega al backend, el `state` seguirá siendo obligatorio. Ver el [flujo de consentimiento](fase-3-arquitectura.md#64-consentimiento-psd2).
7. **Límites de los proveedores.** PSD2 permite 4 consultas al día por cuenta sin el usuario presente, y Trading 212 limita por endpoint. El límite se declara en el adaptador y se aplica también a `aaf sync`.
8. **Contraseñas.** MyInvestor parece exigir guardar la contraseña para entrar cada día (fase 1, §3.4). Es la credencial más sensible: su conexión se activa aparte y se puede borrar con `aaf connections disable`.

---

## 6. Hitos

Tamaño relativo: **S**, **M** o **L**. Cada línea de «Commits» es un commit atómico con sus tests. Un hito está terminado cuando se cumple su criterio y pasa `pre-commit`.

### H0 — Base del proyecto (S)
- **Hace:** `backend/` con `uv`, Ruff, mypy estricto y Pytest; `GET /health`; configuración; formato de log con OpenTelemetry; `Dockerfile` y `docker-compose.yml` con puertos solo en `127.0.0.1`.
- **Ojo:** los hooks de Python nunca se han ejecutado, porque no había código. En concreto, el de mypy se lanza desde la raíz y puede no encontrar la configuración de `backend/pyproject.toml`.
- **Commits:** `chore(backend): scaffold project with uv, ruff, mypy and pytest` · `feat(telemetry): add structured log line format` · `chore(docker): add compose file for backend and postgres`
- **Terminado cuando:** `docker compose up` responde en `/health` y un error de tipos puesto a propósito hace fallar el commit.

### H1 — Contrato de la API (M)
- **Hace:** todos los esquemas Pydantic de §3, los routers con respuestas vacías válidas, `aaf openapi export` y el hook que comprueba que `openapi.json` está al día. Revisión conjunta con la fase 5 antes de darlo por bueno.
- **Commits:** `feat(schemas): add money, source and pagination models` · `feat(api): add read-only routes for every screen` · `chore(openapi): export contract and check it in pre-commit`
- **Terminado cuando:** el frontend genera su cliente desde el fichero, y un test comprueba que no hay rutas distintas de `GET`.

### H2 — Persistencia y secretos (M)
- **Hace:** modelos ORM y primera migración (`Provider`, `Connection`, `Account`, `Instrument`, `Position`, `Snapshot`, `SyncRun`, `ImportFile`), repositorios, cifrado de secretos, errores propios y base de la CLI. Las tablas de datos secundarios llegan con el hito que las llena.
- **Commits:** `feat(models): add core tables and initial migration` · `feat(secrets): encrypt credentials at rest` · `feat(cli): add connection commands`
- **Terminado cuando:** los importes van y vuelven de PostgreSQL sin perder decimales y ningún secreto aparece en `repr`, logs ni excepciones (con test).

### H3 — Trading 212, de extremo a extremo (L)
- **Hace:** registro de adaptadores con su manifiesto, adaptador de Trading 212 (efectivo, posiciones, metadatos), tipos de cambio del BCE, servicios `sync`, `merge` y `valuation`, *snapshot* diario con recuperación al arrancar, y datos reales en `/summary`, `/net-worth/history`, `/positions`, `/accounts` y `/connections`.
- **Commits:** `feat(adapters): add registry and read allowlist` · `feat(trading212): read cash and positions` · `feat(reference): load ecb exchange rates` · `feat(sync): create daily snapshot with catch-up` · `feat(api): serve summary and positions from snapshots`
- **Terminado cuando:** el total coincide con el de la app de Trading 212 al mismo instante, con un margen que se fija al medirlo, y cortar la red deja el último dato bueno con su aviso.
- **Medido (2026-12-13):** el total del backend, 3.631,43 €, coincide con el de la app de Trading 212 según la comprobación manual del usuario; no se midió un margen numérico (una posición en USD, con tipo del BCE del día). Cortar la red a Trading 212 y al BCE mantuvo el total y añadió el aviso `error`; al restaurarla volvió a `ok`.

### H4 — Ficheros, entrada manual y precios (L)
- **Hace:** servicio `import` (detección de formato, validación, deduplicación, referencia al fichero), CSV de Trade Republic, extracto de Revolut, posición global de BBVA, Santander y Abanca según los ficheros disponibles, entrada manual, y precios y valores liquidativos por ISIN.
- **Commits:** `feat(import): add idempotent file pipeline` · `feat(reference): load daily prices by isin` · un `feat(<provider>): parse …` por formato · `feat(cli): add manual position entry`
- **Terminado cuando:** importar dos veces el mismo fichero no cambia nada, un fichero con una columna inesperada se rechaza entero con un error claro, y las posiciones reconstruidas coinciden con la app.
- **Alcance real (2026-12-13):** el usuario tiene cuenta en Trading 212 (hecho en H3), MyInvestor, BBVA y Santander. Revolut, Abanca y Trade Republic quedan aplazados hasta que haya cuenta con la que verificarlos (el usuario podría abrir Revolut o Trade Republic en unos meses). BBVA y Santander solo tienen efectivo, que llega por PSD2 (H5); mientras, se puede dar con `aaf accounts set`. Así, el único parser de H4 es el de MyInvestor (saldo, fondos, acciones y ETF).
- **Avance (2026-12-13):** hecho el servicio `import` (formatos genéricos `aaf-positions` y `aaf-cash`, rechazo del fichero entero con línea y columna, idempotencia por hash, `--dry-run`) y la entrada manual. El fichero original se guarda en PostgreSQL (`import_file.content`) y no en disco: sin volumen que permisionar y una sola copia de seguridad. Faltan los formatos de Trade Republic, Revolut y bancos (necesitan ficheros reales) y los precios por ISIN (necesitan decidir proveedor).

- **Cerrado (2026-12-13):** funcionan el importador, la entrada manual, el formato `aaf-valued` y los precios diarios por ISIN con Yahoo Finance (símbolos fijados con `aaf prices map`). Con los datos reales de MyInvestor (7 posiciones, 18.792,99 €) el total del resumen cuadra con la app. Sin verificar: la revalorización a medianoche, y los parsers de Revolut, Trade Republic y Abanca, aplazados.

### H5 — PSD2 con Enable Banking (L)
- **Hace:** consentimiento desde la CLI (el usuario pega la URL de retorno del banco); saldos y movimientos de BBVA, Santander, Abanca, MyInvestor, Revolut y Trade Republic ⚠️ (según cobertura); normalización por banco; sustitución de pendientes por contabilizados; avisos de caducidad; `/movements` y `/notifications`.
- **Commits:** `feat(psd2): add consent flow` · `feat(psd2): read balances and transactions` · `feat(movements): normalize and deduplicate bank movements` · `feat(notifications): derive alerts from connection state`
- **Terminado cuando:** al menos dos bancos reales cuadran con su app y un consentimiento caducado pasa la conexión a `needs-reauth` sin perder datos.
- **Alias:** `aaf psd2 alias` permite asignar un nombre visible a las cuentas PSD2 de un usuario; el nombre recibido del banco se conserva y el alias no se sobrescribe al sincronizar. Las cuentas nuevas requieren volver a ejecutar el comando.
- **Conciliación:** se conserva el saldo posterior al movimiento si el banco lo envía, junto con su divisa. Si los dos últimos movimientos contabilizados tienen fechas de contabilización facilitadas por el banco y distintas, un solo movimiento por fecha y saldos en la divisa de la cuenta, se comparan los dos saldos con el importe del último movimiento. Una diferencia mayor de un céntimo genera un aviso de posible diferencia: las retenciones o movimientos no facilitados también pueden explicarla. Sin datos comparables no se genera aviso. El campo es opcional y puede ser saldo disponible; no se toma como saldo contable. No se puede verificar el saldo reconstruyendo el histórico desde el mismo saldo actual.
- **Seguimiento de la PR #102 (23 dic 2026):** en la instalación local se creó una copia cifrada, se aplicó la migración `0012` y se asignó el alias «Cuenta corriente» a las cuentas PSD2 existentes. Tras una lectura normal satisfactoria de BBVA y Santander, ambos alias se conservan. Los movimientos guardados no contienen saldos posteriores facilitados por los bancos, por lo que no se puede evaluar la conciliación con esos datos. La ausencia de saldos posteriores o de fechas comparables no demuestra un error ni debe producir un aviso. Seguimiento: [#103](https://github.com/Assets-Funds/assets-and-funds/issues/103).
- **Estado y decisiones (14 dic 2026):** BBVA cuadra con su app; Santander cuadra salvo las retenciones, que Redsys ya no devuelve (la app muestra el saldo contabilizado, el banco el disponible; el aviso de PSD2 lo cubre). La caducidad está probada con un banco simulado (`test_expired_consent_needs_reauth_and_keeps_the_last_data`): un 401/403 pasa la conexión a `needs-reauth`, conserva saldos y movimientos y genera el aviso crítico. Decisiones:
  - El consentimiento se hace pegando en la CLI la URL a la que redirige el banco (`aaf psd2 link`); la aplicación está registrada con la redirección en assets-and-funds.com.
  - `ConsentClient` (alta y consulta de bancos) es independiente de `ReadOnlyClient`, que sigue siendo solo GET con rutas permitidas.
  - Un banco no se lee más de una vez cada 12 h (el límite de Redsys son 4 lecturas al día sin el usuario delante).
  - Saldo: primero los contabilizados (`CLBD`, `ITBD`, `OPBD`, `XPCD`) y solo si no hay, los disponibles; el disponible mostrado es contabilizado + pendientes.
  - Redsys permite una sesión por usuario y aplicación: volver a enlazar el mismo banco cancela la anterior.
  - Pendiente: no se ha visto caducar un consentimiento real (el estado exacto que devuelve Enable Banking se supone 401/403); se comprobará con el primero que venza.

### H6 — Trade Republic con `pytr` (M)
- **Aplazado (2026-12-13):** el usuario no tiene cuenta de Trade Republic, así que no hay forma de verificar ni el CSV de H4 ni el adaptador. Se retoma si abre una; ningún otro hito depende de él.
- **Hace:** adaptador con lista blanca de suscripciones, 2FA desde la CLI, posiciones y línea de tiempo, y paso a `degraded` con el CSV de H4 cuando falla.
- **Commits:** `feat(traderepublic): read portfolio through pytr` · `feat(traderepublic): fall back to csv when degraded`
- **Terminado cuando:** un test demuestra que ninguna suscripción de escritura se puede construir y, sin sesión válida, la cartera sigue visible desde el CSV.

### H7 — MyInvestor por API privada (L)
- **Hace:** implementación propia (sin copiar `myinvestor-cli`, que no tiene licencia) de posiciones, órdenes, plusvalías, remuneración y descarga del X-Ray y del informe fiscal.
- **Commits:** `feat(myinvestor): add session login` · `feat(myinvestor): read positions and orders` · `feat(myinvestor): download documents`
- **Terminado cuando:** las posiciones coinciden con la web y el efectivo no se cuenta dos veces con PSD2.
- **Estado y decisiones (14 dic 2026):** hecho `private-api` de solo lectura: efectivo disponible (retenciones fuera), fondos, acciones y ETF con el valor liquidativo del propio banco. El inicio de sesión de MyInvestor exige un reCAPTCHA que solo genera su web, así que A&F no puede iniciar sesión ni renovar la sesión: **el token (15 min; renovación 30 min) lo pega el usuario** con `aaf myinvestor refresh` o con `POST /connections/{id}/session`, que lee al instante. No se guarda la contraseña. Escribe solo estado de A&F y nunca llega a un proveedor ([fase 3, §7](fase-3-arquitectura.md#7-la-v1-como-solo-lectura-qué-pasa-con-las-escrituras-propias)). La conexión de ficheros queda desactivada para no contar doble; los CSV siguen como respaldo. El X-Ray de Morningstar (`GET /cperf-server/api/v2/documents/securities/{id}/x-ray`, PDF) se descarga en cada lectura correcta y se guarda tal cual en la tabla `document` (uno por día y conexión; los bytes van en PostgreSQL), y se sirve con `/documents` y `/documents/{id}/file`. Los informes fiscales anuales (`GET …/customers/self/documents/fiscal` da la lista y `…/documents/signedes/{uuid}` el PDF) se guardan igual, con el año como periodo y tipo `tax-report`. Los informes de costes y gastos y los MIFID (listado en `…/cash-accounts/self/documents`, mismo PDF `signedes/{uuid}`) se guardan con los tipos `cost-report` y `mifid-report` y el año como periodo. El adaptador lee las órdenes de fondos (`GET /cperf-server/api/v3/securities-accounts/{id}/orders`: suscripción, reembolso y traspaso, con estado y participaciones) como `OrderRead`; la sincronización las guarda en `broker_order` (una por conexión y referencia, el estado se actualiza al releer) y `/orders` las sirve. Sin comisiones ni impuestos (el banco no los da): bruto y neto son el importe de la orden. También las de acciones y ETF (`GET /broker/v2/stock-orders?isin=…&stockAccountId=…&type=ALL`, solo se puede pedir por ISIN, así que no salen las posiciones ya vendidas; el importe viene a 0 en compras ejecutadas y no hay precio; los derechos de suscripción se descartan; `REJECTED` cuenta como cancelada). La remuneración se lee de `cash-accounts/{id}/remuneration` (último registro mensual): `remunerationPercentage` (en %, 0,3 = 0,3 %) pasa a `interest_configured` como fracción, y `calculateTaeAverage` a `interest_effective` salvo que sea 0 (sin saldo remunerado). Pendiente: retenciones de efectivo (`account/api/v3/account/{accountUuid}/holds`; el UUID es el campo `accountUuid` de `cash-accounts/self`), cuya forma no se conoce porque la lista vino vacía; esperan a H8.

### H8 — Órdenes, retenciones y ganancias (L)
- **Hace:** órdenes de Trading 212 y Trade Republic, servicio `reconciliation`, clasificador de movimientos, TAE efectiva, retenciones y servicio `gains` (FIFO).
- **Commits:** `feat(orders): load provider orders` · `feat(reconciliation): link orders and cash movements` · `feat(withholdings): extract withheld taxes` · `feat(gains): compute fifo realized gains`
- **Terminado cuando:** el FIFO propio reproduce las plusvalías de MyInvestor en un caso real anonimizado, o la diferencia queda explicada, y un historial incompleto se marca `incomplete`. La regla de los dos meses solo se avisa, no se aplica (fase 2, §6.2).

- **Estado (14 dic 2026):** el tipo de movimiento se deduce del concepto (`services/classifier.py`, palabras clave en español sin verificar contra un banco real; lo que el adaptador ya marca no se toca) y la conexión guarda `status_since`, desde cuándo tiene su estado. `change_ytd` ya existía como variación del patrimonio con aportaciones, no rentabilidad ponderada por tiempo. Las órdenes de MyInvestor se guardan y se sirven en `/orders`. `/realized-gains` calcula el FIFO (`services/gains.py`) sobre las órdenes guardadas, por conexión e ISIN: una venta sale `incomplete` si las compras no llegan a su cantidad, si una compra no tiene coste (las de acciones traen importe 0) o si llegó por traspaso (no se conoce el coste que arrastra); las ventas por traspaso no realizan nada. El FIFO valora cada orden como participaciones por precio, porque el importe de la orden de MyInvestor no es fiable (una venta de 212,78 € traía 221,93 €). El coste de cada fondo en cartera sale de `investment-summary/funds/{isin}/added-values` (suma de los lotes con su coste original, traspasos incluidos): con él, la rentabilidad de los tres fondos de la cuenta cuadra con la web (3,41 %). Sin la regla de los dos meses. Pendiente: `/withholdings`, que no tiene fuente de datos (ningún adaptador lee dividendos ni retenciones).

### H9 — Radiografía A&F, nivel 1 (M)
- **Hace:** composición de fondos y acciones, taxonomía única, corrección manual y `/xray` con reparto por activo, región, sector, divisa, entidad, costes y concentración. El nivel 2 (valores compartidos y solapamiento) queda para la v2.
- **Commits:** `feat(reference): load instrument breakdowns` · `feat(xray): compute weighted exposures with coverage`
- **Terminado cuando:** cada dimensión suma exactamente 1 incluyendo «Sin clasificar», y la cobertura se ha medido con la cartera real.
- **Cobertura:** el cálculo usa la valoración actual en euros, no los snapshots históricos. El efectivo se clasifica como efectivo y por su divisa; solo las acciones directas se clasifican automáticamente como renta variable. La divisa de cotización no se toma por exposición subyacente. El resto requiere repartos fechados por usuario importados con la CLI; un reparto parcial conserva el resto sin clasificar. Las fechas posteriores al cálculo no se aplican. El índice de concentración agrupa las posiciones por instrumento y el efectivo en una sola categoría, sin transparencia de fondos. El coste y las posiciones subyacentes quedan desconocidos hasta disponer de una fuente contrastada. Las posiciones y saldos negativos no se pueden ponderar: se excluyen de los pesos y del total y se genera un aviso `missing-data`. Las divisas sin cambio disponible siguen el comportamiento de valoración: se excluyen y se genera un aviso de datos incompletos.
- **Alcance de cuenta:** una cuenta de efectivo selecciona esa cuenta; el identificador de conexión empleado por `/positions` selecciona las posiciones y cuentas de dicha conexión. Los repartos son privados y se eliminan al borrar el usuario.

### H10 — Documentos (M)
- **Hace:** almacén de documentos de terceros sin modificar, plantilla única HTML y CSS con los *tokens* del mock, informe de la radiografía en PDF (es/en y modo privacidad), `/documents` y `/xray/report`.
- **Commits:** `feat(documents): store third-party files` · `feat(documents): render x-ray report from shared template`
- **Terminado cuando:** el PDF con privacidad no contiene importes **tampoco en el texto extraído**, no solo a la vista.

### H11 — Copias cifradas (M)
- **Hace:** copia diaria cifrada de la base de datos y los ficheros. El servidor pasa a H13–H15 (17 dic 2026): H11 se cierra cuando H15 restaure una copia en una VM vacía.
- **Commits:** `feat(backup): add encrypted daily backup` · `docs(deploy): document server setup`
- **Terminado cuando:** se ha **restaurado** una copia en un entorno vacío y los totales coinciden. Este hito puede adelantarse: la copia local conviene desde que haya datos que no se puedan volver a descargar.
- **Estado (15 dic 2026):** hecho `aaf backup create | restore | verify` (`services/backup.py`): `pg_dump` desde el contenedor `db`, cifrado con la clave maestra (Fernet), fichero `0600` en `data/backups/` y retención de 14 copias. `verify` restaura en una base temporal y compara las filas de cada tabla con la viva; probado con la base real (todas coinciden). `just backup` y `just backup-verify` lo lanzan. El servidor es el propio Mac del usuario (decisión del 15 dic 2026): `deploy/backup.sh` y un agente de `launchd` (`just backup-schedule`, 03:00) y `deploy/README.md` con la copia fuera del Mac y la restauración en un Mac vacío. El agente de `launchd` (`com.assets-and-funds.backup`) está instalado y corre a las 03:00 solo si el Mac está despierto; si está dormido, no hace la copia esa noche. No se prevé mantenerlo despierto por ahora, así que la copia diaria depende del traslado a un servidor (GCP, epic nuevo). Pendiente: probar la restauración en un Mac vacío.

- **Correcciones de la [PR #62](https://github.com/Assets-Funds/assets-and-funds/pull/62).**
  Las recetas de restauración y verificación interpretan las rutas desde la raíz y cargan la
  clave del llavero. La creación rechaza una retención inferior a una copia antes de tocar los
  ficheros. La [guía de recuperación](../deploy/README.md#restaurar-en-un-mac-vacío) documenta
  la inicialización de PostgreSQL y el cambio a la base restaurada.

### Despliegue en Google Cloud (H12–H15)

La aplicación pasa a una VM de Google Cloud siempre encendida, como monolito y accesible solo
por VPN en `assets-and-funds.com` ([arquitectura, §9.1](fase-3-arquitectura.md#91-despliegue-en-google-cloud)).
Orden previsto: H13, H14, H12 y H15.

### H12 — Dominio y TLS sobre la VPN (S) · [#82](https://github.com/Assets-Funds/assets-and-funds/issues/82)
- **Hace:** zona de Cloud DNS delegada desde el registrador, certificado de Let's Encrypt por reto DNS-01 en Caddy (solo en `wg0`), `BETTER_AUTH_URL` y URL de retorno de PSD2 en el nuevo dominio. Antes de `aaf psd2 link` hay que abrir sesión en la aplicación en el mismo navegador: sin sesión, el proxy redirige a `/acceso` y se pierde la URL que hay que pegar.
- **Commits:** `feat(deploy): serve the app on the private domain`
- **Terminado cuando:** desde fuera de la VPN solo responde UDP 51820, y dentro `https://app.assets-and-funds.com` abre la aplicación con un certificado válido.

### H13 — Infraestructura en GCP (M) · [#83](https://github.com/Assets-Funds/assets-and-funds/issues/83)
- **Hace:** Terraform en `deploy/gcp/`: proyecto, presupuesto de 30 €/mes, VPC y cortafuegos, IP estática, VM e2-small en `europe-southwest1`, disco con instantáneas, cuenta de servicio, Secret Manager, bucket de copias, Ops Agent y alertas. WireGuard en la VM (`wg0`, 10.8.0.1) y perfiles de cliente, que hasta H12 usan la IP estática como `Endpoint`; el bucket borra las copias a los 30 días con una regla de ciclo de vida.
- **Commits:** `feat(deploy): define gcp infrastructure with terraform` · `feat(deploy): add wireguard access`
- **Terminado cuando:** `terraform apply` crea todo desde cero, la VM solo admite SSH por IAP y WireGuard, el portátil y el móvil establecen el túnel, y el bucket rechaza borrados desde la VM.

### H14 — Monolito en producción (M) · [#84](https://github.com/Assets-Funds/assets-and-funds/issues/84)
- **Hace:** imagen del frontend y Caddy en Compose (escucha en `wg0`, creada en H13), con una imagen propia de Caddy (`xcaddy` y el módulo `googleclouddns`), `docker-compose.prod.yml` (frontend con `API_MODE=http` y `API_BASE_URL=http://backend:8000`), secretos leídos de Secret Manager en ficheros 0400 del UID de `aaf`, regla del host que impide a `frontend` y `db` llegar al servidor de metadatos (`169.254.169.254`), `aaf-compose.service` y `docker.service` con `After=` y `Requires=wg-quick@wg0.service`, imágenes construidas en GitHub Actions y publicadas en Artifact Registry con Workload Identity Federation, `just deploy`.
- **Commits:** `feat(deploy): add production compose` · `chore(ci): publish images to artifact registry`
- **Terminado cuando:** la aplicación muestra los datos del backend, no los de ejemplo; tras reiniciar la VM vuelve sola, y `just deploy` actualiza a una imagen nueva sin pasos manuales.

### H15 — Copias y operación en GCP (M) · [#85](https://github.com/Assets-Funds/assets-and-funds/issues/85)
- **Hace:** `aaf backup` dentro del contenedor `backend` (`pg_dump`, `pg_restore`, `psql`, `createdb` y `dropdb` 18 por la red de Compose, sin `docker compose exec`; la forma de invocarlos es configurable para que `just backup`, `backup-verify` y `backup-restore` sigan funcionando en el Mac), con un volumen escribible para `data/backups`, con la clave de Secret Manager y subida al bucket, `aaf-backup.timer` a las 03:00, migración de la base del Mac con su clave maestra actual cargada en Secret Manager (no se genera otra), actualizaciones automáticas, alertas de copia fallida y retirada del agente de `launchd`.
- **Commits:** `feat(backup): upload encrypted backups to cloud storage` · `docs(deploy): document the gcp runbook`
- **Terminado cuando:** los totales coinciden tras migrar desde el Mac y tras restaurar en una VM vacía una copia del bucket, descargada por el operador, enviada por IAP y dejada en `data/inbox` (cierra H11); después, `aaf sync` descifra las credenciales migradas.

**Después de la v1:** criptomonedas (fase 2, §8), radiografía de nivel 2, segunda tanda de proveedores y escritura desde la web.

---

## 7. Tests

| Tipo | Qué cubre | Cómo |
|---|---|---|
| Unitarios | Dinero, FIFO, fusión, conciliación, radiografía | Sin red ni base de datos |
| De contrato | Cada adaptador frente a respuestas grabadas y anonimizadas | `httpx.MockTransport` o ficheros; si el formato cambia, falla |
| De repositorio | Consultas, migraciones, idempotencia | PostgreSQL real del `docker compose`, en una base aparte |
| De API | Esquemas, filtros, errores, solo las escrituras de la [fase 3, §7](fase-3-arquitectura.md#7-la-v1-como-solo-lectura-qué-pasa-con-las-escrituras-propias) | Cliente de pruebas de FastAPI |
| De cuadre | Totales frente a la app del proveedor | Manual, con datos reales, al cerrar cada hito de proveedor |

**Anonimizar las respuestas grabadas** es un requisito de seguridad: se sustituyen nombres, IBAN, números de cuenta e importes antes de guardarlas. Gitleaks detecta claves, pero **no** datos personales, así que cada fixture se revisa a mano.

---

## 8. Qué hace falta de usted

| Antes de | Necesario | Si no llega |
|---|---|---|
| H3 | Clave de Trading 212 solo con ámbitos de lectura | Se avanza con la documentación, sin poder cerrar el hito |
| H4 | CSV de Trade Republic, extracto de Revolut y posición global de cada banco con inversiones | Ese proveedor queda en entrada manual |
| H4 | Elegir proveedor de precios (EODHD es de pago) | Las posiciones importadas se quedan con el valor del fichero |
| H5 | Alta en Enable Banking y consentimiento en cada banco | El efectivo se importa por fichero |
| H6 | Aceptar el riesgo de usar `pytr` (fase 1, §3.2) y hacer el 2FA | Solo CSV |
| H7 | Aceptar que se guarde la contraseña de MyInvestor cifrada | Solo PSD2 y ficheros |
| H9 | Plan de EODHD con *Fundamentals*, tras medir su cobertura | Clasificación manual de los fondos principales |
| H13 | Proyecto de GCP con facturación y el dominio `assets-and-funds.com` registrado | La aplicación sigue en el Mac, sin copia diaria fiable |

Las claves y contraseñas las introduce usted en la CLI. No deben pegarse en el chat ni en un fichero del repositorio.

---

## 9. Riesgos

| Riesgo | Efecto | Respuesta |
|---|---|---|
| Una API privada cambia o bloquea la cuenta | Se pierde un canal, o el acceso a la cuenta | Respaldo por fichero (H4) antes de activarla; desactivable por conexión |
| Enable Banking no cubre un banco | Falta su efectivo | Importación del extracto; medirlo al empezar H5 |
| Posición contada dos veces al combinar canales | Patrimonio inflado | Fusión por cuenta e ISIN, con test por cada proveedor que use dos canales |
| Historial de órdenes incompleto | Ganancias erróneas | Marca `incomplete`; no se presenta como cierre |
| El contrato cambia durante el desarrollo | Retrabajo en el frontend | Revisión conjunta en H1 y regeneración en el mismo commit |

---

## 10. Preguntas abiertas

- [ ] Proveedor de precios y composición: ¿se contrata EODHD? Bloquea parte de H4 y H9.
- [ ] MyInvestor: ¿se acepta guardar la contraseña cifrada, o se queda en PSD2 y ficheros?
- [ ] Criptomonedas: este plan las deja para después de la v1. ¿Es correcto?
