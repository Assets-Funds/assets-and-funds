# Frontend de Assets & Funds

Next.js (App Router) con Bun, shadcn/ui y Tailwind. La v1 es de solo lectura hacia las entidades; solo escribe datos propios de A&F: los del perfil (`PUT /profile/personal`, `PUT` y `DELETE /profile/values/{key}`) y, con el botón «Actualizar MyInvestor» del Resumen, el token web de una conexión `private-api`, que se envía al backend (`POST /connections/{id}/session`; el token no se guarda en el navegador). La ventana se cierra al enviar y un aviso (toast de shadcn) comunica el resultado; si falla, incluye el enlace «Volver a probar». El envío pasa por `POST /api/connections/{id}/token` de Next, no por una acción de servidor, para no bloquear el resto de botones mientras se lee la entidad. Trabaja con datos mock detrás de la misma interfaz que usará el backend. Plan: [`docs/fase-5-plan-frontend.md`](../docs/fase-5-plan-frontend.md).

```bash
bun install
bun run dev        # http://localhost:3000
bun run test       # Vitest
bun run lint && bun run format:check && bun run typecheck
```

Las utilidades de Tailwind de shadcn se mantienen en `src/app/globals.css`. Para añadir componentes, usa `bunx shadcn@latest add <componente>`.

En Cartera, los nombres de fondos, acciones y ETF de MyInvestor con ISIN enlazan al buscador público correspondiente de la entidad, con el ISIN y el tipo de producto precargados.

## Usuarios y sesión

El acceso lo gestiona [Better Auth](https://www.better-auth.com) (correo y contraseña, mínimo 10 caracteres). Sus tablas viven en el esquema `auth` del mismo PostgreSQL que usa el backend (las crea la migración `0006` del backend). Páginas: `/acceso` y `/registro`; el icono de usuario de la barra superior abre un menú con el perfil y "Cerrar sesión".

`/perfil` resume lo que usa la simulación y muestra sus datos (`#datos-personales`, `#ingresos` y `#gastos`, con los préstamos en `#prestamos`): las cifras efectivas (el valor manual prevalece sobre la sugerencia) y, al desplegar cada fila, la sugerencia, el periodo, la confianza, los motivos de revisión y los movimientos. Si falla la estimación de ingresos o de gastos, solo sus secciones muestran el error. En modo privacidad se ocultan importes, edad, lugar, tipos y datos del préstamo, pero no las descripciones de los movimientos. «Editar» en datos personales abre el formulario en la propia sección (edad, provincia, ciudad y tipo de deducciones en %; un campo vacío borra el dato); si no se puede guardar, lo escrito se conserva y se puede repetir. Cada ingreso, gasto, préstamo y «otros gastos» también se edita (o se añade, si está vacío): el formulario parte del valor manual, si no de la sugerencia y si no de lo detectado; en un gasto se elige además el tipo (suscripción, préstamo o recibo) y cómo se cuenta, y un préstamo admite capital pendiente, su fecha, interés y fecha de fin. Un gasto candidato permite además elegir en su fila cómo se cuenta («Recurrente», «En otros gastos» o «No se cuenta») y guardarlo; uno sin tipo se guarda como recibo, salvo que se quiera contar como recurrente, que pide elegir el tipo en «Editar». Con valor manual se ofrece «Restaurar sugerencia», o «Quitar valor manual» si no hay sugerencia ni movimientos. En modo privacidad la edición está desactivada y el navegador no recibe los valores. Bajo el título, el lápiz permite cambiar el nombre (uno vacío no se guarda) y el botón de cámara del avatar, subir la foto (se recorta en cuadrado y se guarda reducida, como data URL, en `auth.user.image`) o quitarla; el modo privacidad también desactiva ambos. El bloque «Cuenta» cierra la sesión y, con «Cerrar cuenta», abre la confirmación (pide la contraseña y borra el usuario; las claves foráneas `ON DELETE CASCADE` eliminan también sus conexiones, posiciones, movimientos, documentos e histórico).

- `src/proxy.ts`: sin cookie de sesión, redirige a `/acceso` (comprobación optimista), salvo `/acceso`, `/registro` y las páginas legales `/privacidad`, `/terminos` y `/contacto`, enlazadas desde el acceso.
- `getApiClient()` valida la sesión contra la base de datos antes de leer nada (también con `API_MODE=mock`) y, con `http`, envía su token al backend como `Authorization: Bearer`; el backend solo devuelve los datos de ese usuario.

Variables de servidor (en `frontend/.env.local`, ignorado por git; nunca se suben):

```bash
DATABASE_URL=postgres://aaf:<contraseña de secrets/db_password>@127.0.0.1:5432/aaf
BETTER_AUTH_SECRET=<openssl rand -hex 32>
BETTER_AUTH_URL=http://localhost:3000
```

El PostgreSQL de Compose publica `127.0.0.1:5432` (solo loopback; `AAF_DB_PORT` cambia el puerto) para que el frontend, que corre en el equipo, lo alcance. Aplícalo con `docker compose up -d db`.

## Datos: mock o backend real

La variable de servidor `API_MODE` elige el cliente (`mock` por defecto). Todas las peticiones salen del servidor de Next.js, así que no hace falta CORS y las respuestas no se cachean.

```bash
API_MODE=http bun run dev                      # backend en http://localhost:8000
API_MODE=http API_BASE_URL=http://host:8000 bun run dev
```

Cada respuesta se valida con los esquemas Zod generados. Si el backend no responde, devuelve `application/problem+json` o contesta algo que no cumple el contrato, la pantalla muestra un aviso con su causa y el resto de la interfaz sigue funcionando. Con `API_MODE=mock`, la cookie `scenario=down` simula un backend caído.

El mock del perfil (`src/lib/mocks/profile.ts`, datos sintéticos) guarda en memoria lo que se escribe hasta reiniciar el servidor, compartido entre usuarios. Un cambio actualiza el valor y mueve el gasto entre grupos (recurrente, ignorado u otros gastos) como el backend, pero no recalcula totales, la estimación de ingresos ni el neto anual.

Las acciones de servidor del perfil validan y convierten el texto del formulario según el idioma activo (`src/lib/estimates.ts`). `logging.serverFunctions` está desactivado en `next.config.ts` para que `next dev` no imprima sus argumentos, que son datos privados.

`postSimulation` (`POST /simulation`) no escribe nada: es un `POST` para que los supuestos y el objetivo, que son privados, viajen en el cuerpo y no en la URL. Con `http` espera hasta 75 s, por encima de los 60 s que el backend se da para calcular. El mock es solo **ilustrativo**: recorta la proyección de `simulation.json` (datos sintéticos) al horizonte pedido y toma del envío el mes del objetivo, pero ignora los supuestos, el importe y el resto del objetivo; sí rechaza, como el backend, un objetivo fuera del horizonte.

**Límite del modo `mock`:** devuelve datos de ejemplo fijos. Las estimaciones que guardas en `/perfil` se conservan hasta reiniciar el servidor, pero no cambian las cifras: ni los totales ni la simulación.

El formulario lo pide con un `fetch` a `POST /api/simulation`, no con una acción de servidor: Next ejecuta las acciones de una en una y una simulación lenta dejaría sin respuesta los botones de privacidad e idioma. La ruta solo admite peticiones del propio origen, convierte el texto según el idioma activo (`src/lib/simulation.ts`), no registra el cuerpo y responde con `Cache-Control: no-store`.

## Mock estático

`build:mock` genera en `mock-dist/site` una copia estática de la aplicación con datos ficticios, para publicarla bajo cualquier ruta (GitHub Pages usa `/assets-and-funds/`). Compila y arranca la aplicación con `API_MODE=mock`, registra un usuario ficticio (en la copia aparece siempre como `demo@example.com`), guarda cada pantalla como HTML sin los scripts de la aplicación y comprueba el resultado; las capturas de esa comprobación quedan en `mock-dist/screenshots`. `/simulacion` se guarda con un resultado: antes de capturarla, el script simula la compra de una vivienda (precio completo, el mismo que el de los datos ficticios) a 10 años y falla si faltan el encabezado, el gráfico o la tabla. Ese resultado es ilustrativo y no reacciona a los supuestos.

Necesita un PostgreSQL desechable, ya migrado, en `MOCK_DATABASE_URL`: el host debe ser local (loopback) y el nombre de la base terminar en `_mock`. El script no usa `DATABASE_URL` ni los ficheros `.env` (Next sí carga `.env.local`, y las variables con datos reales se anulan).

```bash
docker run -d --name aaf-mock-pg -e POSTGRES_PASSWORD=mock -e POSTGRES_DB=aaf_mock -p 127.0.0.1:55432:5432 postgres:18-alpine
(cd ../backend && AAF_DATABASE_URL=postgresql+asyncpg://postgres:mock@127.0.0.1:55432/aaf_mock uv run alembic upgrade head)
bunx playwright install chromium   # solo la primera vez
MOCK_DATABASE_URL=postgres://postgres:mock@127.0.0.1:55432/aaf_mock bun run build:mock
docker rm -f -v aaf-mock-pg
```

En la copia solo funcionan los enlaces, las vistas de la URL capturadas (pestañas, filtros, orden y páginas enlazadas desde cada pantalla; un enlace a una vista no capturada lleva a la más parecida, sin salir de la pestaña o del filtro), los menús de ajustes y de cuenta, el selector de tema y la pausa del fondo animado del acceso; el resto de controles (idioma, diálogos, búsqueda, modo privacidad, acceso y cierre de sesión) están desactivados. Una pantalla nueva en `src/app` debe añadirse a las rutas de `scripts/mock-lib.ts` o el script falla.

## Recorrido en navegador

`test:e2e` comprueba con Chromium el recorrido del perfil a la proyección, contra la aplicación real en dos modos: conectada a la API (`http`, con el backend y PostgreSQL) y con datos de demostración (`mock`, con la misma compilación). En cada modo recorre español e inglés, tema claro y oscuro, escritorio (1440×900) y móvil (390×844): 16 pasadas. Cada pasada:

- guarda el salario base en `/perfil`, comprueba que persiste al recargar y al final lo restaura;
- en `/perfil`, sigue los enlaces «Por revisar», cambia y repone el nombre y comprueba el foco del recuadro de «Cerrar cuenta»;
- simula en `/simulacion`, cambia la inflación, vuelve a simular y comprueba que el perfil no cambia; conectada, además, que la mediana (P50) cambia con el salario y con la inflación, y en `mock`, que se envía la inflación escrita;
- abre la tabla anual (una fila por año, más la de partida), comprueba que el gráfico tiene nombre accesible y, con teclado, que las flechas lo leen año a año;
- comprueba que no hay desplazamiento horizontal ni errores en la consola;
- con un objetivo escrito y el modo privacidad activo, comprueba que no aparecen en el texto, los nombres accesibles o los campos ni, tras recargar, en el HTML los importes mostrados antes (como se ven, como decimales con coma o punto y como etiquetas compactas del eje, «mil» o «M») ni el importe del objetivo. No comprueba el HTML antes de recargar, por la [limitación del modo privacidad](#estado). Tampoco busca importes que no se hayan mostrado antes (como los «euros de cada año», que no llega a elegir), ni los escritos sin moneda con separador de millares o sin decimales.

En español y tema claro, las pasadas de escritorio y móvil se hacen solo con teclado y comprueban que el foco se ve.

Necesita el entorno del backend (`uv sync --project backend`) y un PostgreSQL desechable, ya migrado y **sin usuarios**, en `MOCK_DATABASE_URL`, con las mismas condiciones que el del mock (host local y nombre terminado en `_mock`). El script se detiene si hay algún usuario y nunca borra la base: los datos que crea el CLI pasan al primer usuario registrado. No hereda las variables `AAF_*` ni usa los ficheros `.env` (Next sí carga `.env.local`, y las variables con datos reales se anulan), no descarga precios ni tipos de cambio y usa solo datos ficticios.

```bash
docker run -d --name aaf-e2e-pg -e POSTGRES_PASSWORD=mock -e POSTGRES_DB=aaf_e2e_mock -p 127.0.0.1:55432:5432 postgres:18-alpine
(cd ../backend && AAF_DATABASE_URL=postgresql+asyncpg://postgres:mock@127.0.0.1:55432/aaf_e2e_mock uv run alembic upgrade head)
bunx playwright install chromium   # solo la primera vez
MOCK_DATABASE_URL=postgres://postgres:mock@127.0.0.1:55432/aaf_e2e_mock bun run test:e2e
docker rm -f -v aaf-e2e-pg
```

La CI lo ejecuta en el workflow `pages`, antes de generar el mock.

## Logos de entidades

Cada entidad se muestra solo con su logo (el nombre va en su texto alternativo) si existen `public/providers/<id>.svg` (tema claro) y `public/providers/<id>-dark.svg` (tema oscuro); el `id` es el `provider_id` de la API sin guiones (`trading212` sirve para `trading-212` y `trading212`). Si no, se usa un monograma con el nombre. Un saldo cero de una entidad con problemas de conexión se muestra como «—», porque el backend no distingue un cero real de una lectura fallida. En las filas de las tablas (`ProviderLead`), donde el nombre no cabe, se muestra solo un monograma cuadrado y el nombre queda para los lectores de pantalla. Los logos (Trading 212, Santander, BBVA y MyInvestor) los aportó el propietario. Santander, Trading 212 y MyInvestor se muestran como icono (sin texto) en un lienzo 1:1 de 32 px de alto; BBVA conserva la proporción de su logotipo. El enlace a la web de cada entidad está en `src/lib/providers.ts`.

## Estado

Hitos 0 y 3 del plan, el cliente HTTP del hito 8 (lectura), el marco del hito 2 (barra lateral, cabecera, idioma, tema y modo privacidad) y la pantalla **Cartera** (`/cartera`) con filtros, pestañas por clase, búsqueda y orden por URL, y la pantalla **Operaciones** (`/operaciones?vista=ordenes|movimientos|retenciones|ganancias`) con filtros por entidad, fechas, estado y búsqueda, orden de movimientos y paginación de 25 filas, todo en la URL. **Perfil** (`/perfil`): resumen de lo que usa la simulación, datos de la cuenta y datos para la proyección, que se corrigen y restauran en la propia pantalla. **Simulación** (`/simulacion`, última entrada de los menús): desde 1024 px, una columna de 360 px con su propio desplazamiento junto al resultado (que antes de simular pide los datos); por debajo, en una columna y el formulario primero. Arriba, el punto de partida (patrimonio antes de préstamos, ahorro mensual estimado como neto anual menos gasto anual entre 12, y fecha de los datos); si falta el neto o el gasto se muestra «Sin dato» con enlace a su sección de Perfil, y una lectura fallida solo afecta a su cifra. Debajo, el formulario (plazo en un desplegable; objetivo, «El importe es» y «En precios de» en controles segmentados sin nada marcado al empezar; y, plegados, inflación y subida salarial, que parten del 2 % y se pueden restablecer). Al simular, los datos se conservan si falla y se avisa si se cambian después; el resultado abre con tres escenarios del patrimonio al final del plazo (P50 en grande, P10 y P90), en euros de hoy o de cada año, con el año final y la edad entonces (sin edad, un enlace a Perfil), y un gráfico de la mediana y el rango P10–P90 año a año, que se lee con ratón, dedo o teclado, con la tabla año a año plegada debajo; con objetivo añade la probabilidad de alcanzarlo, lo que falta y la comparación con y sin él; o dice qué datos faltan. Con objetivo, esas cifras son las del patrimonio sin él. Nada de lo escrito se guarda y cambiar de idioma reinicia el formulario; con el modo privacidad no se muestran el importe ni el nombre del objetivo, ni los importes y la edad del resultado. **Búsqueda** (`/buscar?q=` y el botón o `⌘K` / `Ctrl+K` de la cabecera): como el backend no tiene endpoint de búsqueda, combina el filtro `q` de posiciones, órdenes, movimientos y documentos, y el de cuentas (el backend busca sin distinguir mayúsculas, pero distinguiendo acentos, en el nombre de la cuenta y el id de la entidad); agrupa los resultados con enlace a su pantalla. Los movimientos pendientes se distinguen y se explican; **Documentos** (`/documentos`) lista X-Ray de Morningstar, informes fiscales y extractos con filtro por tipo y entidad, orden y paginación en la URL, y sin enlace de descarga (el `GET /documents/{id}/file` del backend aún responde siempre 404); órdenes, retenciones y ganancias muestran un estado vacío propio mientras el backend no devuelva datos. Mientras haya saldos de canal `psd2`, Resumen, Cartera y los resultados de Búsqueda muestran un aviso con la hora de la última lectura (puede diferir del banco) y un enlace «Más información» a `/ayuda/psd2`, que explica el porqué y cita la Directiva PSD2 en EUR-Lex. El menú lateral muestra solo iconos entre 1024 y 1279 px y se oculta con su botón de la cabecera (transición suave; la preferencia va en la cookie `sidebar`). En Cartera cada columna de las dos tablas se ordena desde su cabecera (texto de la A a la Z, cifras de mayor a menor; el orden de las cuentas va en `cuentas=`), hay filtro por tipo (`tipo=`: acciones, ETFs, fondos de inversión, otros) las posiciones se agrupan en secciones por tipo (acciones, ETFs, fondos de inversión, otros) con su subtotal, Resumen tiene un solo gráfico de tarta con selector (clases de activo o tipo de producto), donde el efectivo cuenta como renta fija (azul corporativo); el periodo del gráfico de evolución va en la URL (`periodo=`); en móvil los filtros de Operaciones se pliegan tras el botón «Filtros», que indica cuántos hay activos, en Cartera cada fila lleva a la izquierda el logo de su entidad (sin columna de entidad, ni en posiciones ni en cuentas de efectivo), y todas las posiciones enlazan a su ficha en la entidad cuando se puede construir (fondos de MyInvestor, por ISIN en su buscador público; valores de EE. UU. de Trading 212, por ticker) o, si no, a Yahoo Finance (por ISIN, o por ticker si no hay ISIN), en efectivo, si una entidad tiene una cuenta manual y otra PSD2 se muestra solo la manual y la columna «Retenciones» recoge lo que el saldo PSD2 supera al manual (convención acordada: PSD2 − manual; no es un dato del backend), y cada posición muestra su peso respecto a su tipo de producto (acciones, ETFs, fondos de inversión, otros), calculado sobre toda la cartera.

Con el modo privacidad activo el HTML llega sin importes ni cantidades (cookie `privacy`): en su lugar se pinta una tira fija de cinco cuadrados (`▪▪▪▪▪`, con `aria-hidden`, `select-none` y `tracking-widest`), seguida de un espacio no separable y la moneda (`▪▪▪▪▪ €`, siempre en ese orden), con la etiqueta accesible «Importe oculto» (`privacy.amountHidden`); nunca se deriva del dato real. **Limitación:** si activas el modo con importes ya en pantalla, los que renderizó el servidor siguen en los datos de Next de la página (un `<script>`) hasta que se recarga; no se ven. El idioma va en la cookie `locale` y el tema lo guarda `next-themes`: por defecto es `auto` y sigue el horario (oscuro de 20:00 a 08:00 UTC); el selector de tema de la cabecera (un control segmentado con tres iconos) permite fijar claro u oscuro o volver a `auto`.

`bun run generate` regenera `src/lib/api/generated/` desde `../backend/openapi.json`; hay que repetirlo cuando ese fichero cambie.

## Cartera: paginación y tipos de interés

- Posiciones y cuentas de efectivo muestran como máximo 15 filas por página (`?pagina=` y `?pc=`); las páginas siguen el orden agrupado.
- El backend aún no informa el tipo de las cuentas: `CASH_RATES` (`.env.local`, no se versiona) lo completa, p. ej. `CASH_RATES=trading212=4.25,myinvestor=0.3`. Solo se aplica si el backend no da un tipo mayor que 0.
- IBAN de las cuentas: el backend solo da el IBAN enmascarado (últimos 4). El completo se lee de `frontend/.env.local` o, si no está ahí, del `.env` de la raíz (ambos ignorados por git; del raíz solo se leen las variables `*_IBAN` e `IBAN_KEY`), una variable por entidad: `TRADING_212_IBAN`, `SANTANDER_IBAN`, `BBVA_IBAN`, `MYINVESTOR_IBAN`… (id de la entidad en mayúsculas, con `_` en lugar de `-`, más `_IBAN`). No lleva prefijo `NEXT_PUBLIC_`, así que nunca entra en el bundle ni en el HTML: el navegador lo pide a `/api/iban/<entidad>` solo al abrir los detalles, con sesión iniciada y sin caché; en modo privado no se pide. Para guardarlo cifrado (AES-256-GCM): `bun scripts/encrypt-iban.ts --key` da el valor de `IBAN_KEY` para `.env.local`, y `IBAN_KEY=<clave> bun scripts/encrypt-iban.ts <IBAN>` da el valor `enc:…` de la variable de la entidad. Un valor sin `enc:` se usa tal cual. `// shortcut:` un IBAN por entidad; varias cuentas de la misma entidad comparten el mismo.
- El formulario de `/contacto` abre el programa de correo del visitante (`mailto:`) hacia `CONTACT_EMAIL` (`.env.local`, no se versiona). Sin esa variable el botón de envío queda desactivado. La dirección acaba en el HTML de la página.
