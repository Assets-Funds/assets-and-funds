# Fase 5 — Plan del frontend con datos mock

> **Alcance:** plan de implementación de la interfaz de Assets & Funds (A&F) para la v1, con datos ficticios detrás de la misma interfaz que usará el backend. Parte del mock ([`mock/`](../mock/)), de la [fase 2](fase-2-datos-secundarios.md) (datos y Radiografía A&F) y de la [fase 3](fase-3-arquitectura.md) (arquitectura). Las reglas de código están en la skill `typescript-conventions`.
> **Fecha:** diciembre de 2026. Este documento es solo un plan: no existe todavía `frontend/`. Lo marcado con ⚠️ no está verificado.

---

## 1. Objetivo y alcance

**Objetivo:** una aplicación Next.js navegable, en dos idiomas, con las cuatro pantallas del encargo funcionando sobre datos mock, de forma que conectar el backend consista en **cambiar una implementación**, no las pantallas.

| Entra en la v1 | Queda fuera |
|---|---|
| **Resumen**, **Cartera** (con la Radiografía A&F), **Operaciones** y **Documentos** | Operar: «Nueva operación», «Operar» y `TradeDialog` del mock (la v1 es de solo lectura) |
| **Búsqueda** y **notificaciones** | Login: en la v1 no hay autenticación propia (fase 3, §11) |
| **Modo claro y oscuro**, **modo privacidad** y **botón de idioma** (`es-ES` y `en-GB`) | Mensajes, asesor, perfil de inversor y web pública (`mock/ui_kits/sitio/`) |
| Estado de cada conexión y frescura de cada dato | Subir ficheros o conectar cuentas desde la web: se hace por CLI (fase 3, §7) |
| Estados de carga, vacío, parcial y error | Observabilidad del frontend |

---

## 2. Qué aporta el mock y qué falta

El mock es una buena base visual, pero describe otro producto: **una gestora con un cliente que da órdenes**, no un agregador de varias entidades. Solo Resumen y Cartera están diseñadas.

| Tema | Qué hay en el mock | Qué hacemos |
|---|---|---|
| Resumen | `Overview.jsx`: KPI, evolución, clases de activo, últimos movimientos y perfil | Se conserva la composición. La tarjeta de perfil se sustituye por **Entidades** (valor y estado de cada conexión) |
| Cartera | `Holdings.jsx`: tabla con filtro por clase de activo | Se añaden **entidad**, coste y plusvalía latente, y las **cuentas de efectivo** con su remuneración |
| Operaciones y Documentos | Marcador vacío: «no forma parte de este kit» (`index.html`) | **Se diseñan aquí** (§3), con `DataTable`, `Tabs` y `Badge` |
| Búsqueda | Icono en `Topbar` y campo en Cartera, ambos **sin función** | Se implementan |
| Notificaciones | Campana con punto siempre encendido, sin panel | Panel propio; el punto solo aparece si hay avisos nuevos |
| Modo oscuro | *Tokens* `.dark` completos, **sin botón** | Botón en la cabecera |
| Privacidad e idioma | **No existen** (`es-ES` está escrito en `Delta.jsx` y `data.js`) | Se añaden |
| Acciones de escritura | `TradeDialog.jsx`, «Operar», y pulsar una fila abre una orden | Se eliminan |
| Sección «Mensajes», asesor y login | `AppShell.jsx`, `Login.jsx` | Se eliminan |
| Móvil | Lateral fijo de 248 px, sin alternativa | Barra de pestañas inferior por debajo de 1024 px, raíl de iconos entre 1024 y 1279 px y lateral completo desde 1280 px |
| Estados no felices | Ninguno | §7 |
| Marca | «Gestora», nombre provisional | «Assets & Funds» |
| Rentabilidad | «Rentabilidad año» y «Desde el inicio», netas de comisiones | La rentabilidad ponderada es de la **v2** (fase 2, §7.2). La v1 muestra **plusvalía latente** y **variación del patrimonio**, y avisa de que incluye aportaciones y retiradas |

**Los datos de `data.js` no se reutilizan tal cual**, porque no cuadran entre sí:
- La distribución dice 38,4 % de renta variable, pero las posiciones suman el 55,9 %; y hay un 11,5 % de inmobiliario sin ninguna posición inmobiliaria.
- Participaciones × valor liquidativo no da el valor (p. ej., 8412,33 × 121,76 = 1.024.285,30 €, no 1.024.310,55 €).
- «1A» y «5A» dibujan la misma serie. Además, el 8 de diciembre de 2026 es martes, no lunes, y el «cierre del 5 de diciembre» cae en sábado.

---

## 3. Pantallas y rutas

Las rutas van en castellano y **no cambian con el idioma**. Los filtros, pestañas, orden y página viven en la URL: así se pueden enlazar, funcionan con Server Components y no hace falta estado en el cliente.

| Ruta | Contenido |
|---|---|
| `/` | **Resumen:** patrimonio total, plusvalía latente, variación en el año y liquidez; evolución (1M, 3M, 6M, 1A, todo); clases de activo; entidades con su estado; últimos movimientos |
| `/cartera` | **Cartera:** posiciones con pestañas por clase de activo, filtro por entidad y búsqueda por nombre o ISIN; bloque de cuentas de efectivo con su tipo de interés |
| `/cartera/radiografia` | **Radiografía A&F:** activos, regiones, sectores, divisas, entidades y custodia, costes y concentración, cada uno con su **cobertura** y el bloque «Sin clasificar». Botón para descargar el informe en PDF, que genera el backend en el idioma activo y respeta el modo privacidad |
| `/operaciones?vista=` | **Operaciones:** pestañas `ordenes` (por defecto), `movimientos`, `retenciones` y `ganancias`, con filtros por entidad, fechas y estado, y paginación |
| `/documentos` | **Documentos:** solo los X-Ray de Morningstar, por entidad y fecha, con descarga del PDF original. Enlaza a la Radiografía A&F |
| `/documentos/[id]/fichero` | *Route handler* `GET` que sirve el PDF desde el backend |
| `/buscar?q=` | Resultados agrupados: posiciones, órdenes, movimientos y documentos |
| `/perfil` | **Perfil:** resumen de lo que usa la simulación (ingresos netos, gastos y ahorro estimado, con las filas por revisar), en una columna de 300 px a la derecha desde 1024 px y bajo la cabecera por debajo; datos de la cuenta, y datos para la proyección (datos personales, ingresos y gastos, préstamos incluidos) con cada estimación y su evidencia plegadas; sesión y cierre de cuenta |
| `/simulacion` | **Simulación:** punto de partida (patrimonio antes de préstamos, ahorro mensual estimado y fecha de los datos) y formulario de plazo, objetivo y supuestos de inflación y subida salarial, en una columna de 360 px junto al resultado desde 1024 px (encima de él por debajo); muestra tres escenarios del patrimonio al final del plazo (P10, P50 y P90), un gráfico, la tabla año a año y, con objetivo, la comparación con y sin él. No cambia el Perfil |

**Cabecera (en todas):** buscar (`⌘K` o `Ctrl K`), notificaciones, privacidad, tema e idioma.

- **Búsqueda:** un diálogo con un campo que lleva a `/buscar?q=`. Sin resultados en vivo: evita peticiones desde el navegador y un endpoint propio, porque reutiliza el filtro `q` de los listados.
- **Notificaciones:** conexiones caducadas o con error, datos antiguos, historial incompleto y diferencias con el informe fiscal. «Leído» se guarda **en el navegador** (fecha de la última visita), porque la API es de solo lectura.
- **Qué hacer ante un problema:** como la v1 no escribe desde la web, el aviso explica la causa y muestra el **comando de la CLI** que lo resuelve, con un botón para copiarlo. Los comandos son los de la [fase 4, §4](fase-4-plan-backend.md#4-cli-de-administración) (p. ej., `aaf connections reauth`).

---

## 4. Estructura de carpetas

```text
frontend/
├── package.json · bun.lock · tsconfig.json · components.json · next.config.ts
├── messages/es.json · en.json
├── scripts/                      # mock estático y recorrido en navegador (Playwright)
└── src/
    ├── app/
    │   ├── layout.tsx            # fuentes, tema, idioma, lateral y cabecera
    │   ├── globals.css           # único CSS: tokens del mock y tema de Tailwind
    │   ├── page.tsx              # Resumen
    │   ├── cartera/ · operaciones/ · documentos/ · buscar/
    │   ├── error.tsx · not-found.tsx · loading.tsx
    ├── components/
    │   ├── ui/                   # shadcn, generado por su CLI
    │   ├── layout/               # sidebar, topbar, botones de cabecera
    │   └── finance/              # Amount, Delta, Stat, DataTable, RiskScale, SourceBadge, gráficos
    ├── i18n/request.ts           # idioma desde la cookie
    └── lib/
        ├── api/
        │   ├── client.ts         # tipo ApiClient y elección mock o http
        │   ├── http.ts           # implementación real (hito 8)
        │   └── generated/        # cliente y Zod generados (hito 3)
        ├── mocks/                # implementación mock y fixtures
        └── format.ts             # importes, porcentajes y fechas
```

Los tests van junto al fichero que prueban (`format.test.ts`).

---

## 5. Diseño: del mock a shadcn y Tailwind

### 5.1 Componentes

| Mock | En A&F | Nota |
|---|---|---|
| `Button`, `IconButton` | shadcn `button` | Variantes `inverse` y `link` del mock; botón de icono con `aria-label` obligatorio |
| `Input`, `Select` | `input`, `select`, `field` | Variante en la que el filtro se envía por URL |
| `Checkbox`, `Radio`, `Switch` | **No se añaden** | Solo los usaban el login y `TradeDialog` |
| `Card` | `card` | Antetítulo en versalitas y título serif |
| `Dialog`, `Tooltip` | `dialog`, `tooltip` | Aportan el foco atrapado que falta en el mock |
| `Tabs` (subrayada) | **Enlaces** con `aria-current` | Las secciones cambian la URL: son navegación, no pestañas ARIA |
| `Tabs` (segmentada) | Enlaces con el mismo estilo segmentado | Periodo del gráfico |
| `Badge` | `badge` | Tonos `positive`, `warning`, `negative` y `neutral` |
| `Toast` | `sonner` | Solo para «comando copiado» |
| `Icon` (Lucide por CDN) | `lucide-react` | Sin CDN |
| `DataTable` | **Propio**, sobre `table` | Orden por URL; sin TanStack Table hasta que haga falta |
| `Stat`, `Delta`, `RiskScale` | **Propios** | Reciben el idioma y respetan la privacidad. `RiskScale` solo en fondos y ETF: las acciones no tienen SRI |
| `PerformanceChart` y `ProjectionChart` | **Propios**, en SVG | Ejes, valores, *tooltip* y teclado, sin biblioteca de gráficos; comparten las ayudas de `lib/performance.ts` |
| `AllocationBar` | **Propio** (HTML y CSS) | Se reutiliza en la Radiografía |
| `Sidebar`, `Topbar` | **Propios**, con `sheet` en móvil | El `sidebar` de shadcn trae mucho más de lo necesario |
| — | `popover`, `skeleton`, `alert`, `dropdown-menu` | Notificaciones, carga, avisos y tema |

### 5.2 *Tokens* → tema de Tailwind

Los *tokens* viven en `globals.css` (`:root` y `.dark`), se exponen con `@theme inline` y son la fuente: [`mock/tokens/colors.css`](../mock/tokens/colors.css) replica los colores compartidos y un test del frontend lo comprueba. La primera copia partió del mock y **copiarlos sin revisar rompía cosas**:

| Problema | Solución |
|---|---|
| `--accent` es el azul principal. shadcn usa `accent` como **fondo al pasar el ratón** en menús y botones *ghost*, y el mock pide que ese fondo sea `--muted` | `--accent: var(--muted)` y `--accent-foreground: var(--foreground)` |
| `--radius: 0` sin unidad invalida los `calc(var(--radius) - 2px)` de shadcn | `--radius: 0rem` |
| `--text-sm`, `--text-xs`, `--shadow-sm`, `--tracking-tight`, `--leading-tight`, `--leading-snug` y `--font-*` se llaman igual que las variables del tema de Tailwind v4 | Se definen **a propósito** dentro de `@theme`: `text-sm` pasa a ser 13 px y `text-xs`, 11 px |
| `--space-*` duplica la escala de Tailwind (múltiplos de 4 px) | No se copia: `--space-5` es `p-6` |
| Los alias de `semantic.css` (`--surface-card`…) duplican los nombres de shadcn | No se copian |

Las fuentes (Newsreader, IBM Plex Sans e IBM Plex Mono) se cargan con `next/font`, que las sirve desde la propia aplicación. El mock las pide a Google en cada visita.

### 5.3 Contraste: correcciones necesarias

Medido sobre los *tokens* actuales (WCAG AA: 4,5:1 en texto y 3:1 en gráficos y controles):

| Par | Contraste | Corrección |
|---|---|---|
| Texto `--warning` sobre `--warning-soft` (claro) | 3,68 | Oscurecer `--warning` en claro |
| `--muted-foreground` sobre `--muted` (claro) | 4,15 | Usar `--foreground` sobre fondos hundidos |
| `--ring` sobre fondo (claro) | 2,44 | Foco con borde de tinta, como ya indica `mock/readme.md` |
| Línea del gráfico con `--primary` sobre tarjeta (oscuro) | 2,31 | Usar `--link` en oscuro para la línea |
| `--chart-5` y `--chart-4` sobre tarjeta (oscuro); `--chart-1` (claro) | 1,97 · 2,55 · 1,81 | Escala propia para el modo oscuro. Mientras, valor y etiqueta **siempre escritos** junto al color |

La escala azul tiene 5 tonos: con más de 5 categorías (11 sectores) se usan **barras de un solo color ordenadas**, no un color por categoría.

---

## 5b. Usuarios y sesión

Better Auth (correo y contraseña) en `src/lib/auth/`, montado en `/api/auth/[...all]`. `src/proxy.ts` redirige a `/acceso` sin cookie de sesión; `requireSession()` valida la sesión contra la base de datos y `getApiClient()` la exige y reenvía su token al backend (`Authorization: Bearer`). Sin sesión el layout no pinta navegación ni lee datos. Textos en el espacio `auth` de `messages/`.

## 6. Capa de datos

```ts
export type ApiClient = {
  getSummary(): Promise<Summary>;
  getNetWorthHistory(query: HistoryQuery): Promise<NetWorthHistory>;
  getAccounts(query: AccountQuery): Promise<AccountList>;
  getPositions(query: PositionQuery): Promise<PositionPage>;
  // … un método por endpoint GET
  postSimulation(input: SimulationRequest): Promise<SimulationResult>; // calcula, no escribe
};
```

1. **Las pantallas solo conocen `ApiClient`.** `client.ts` devuelve la implementación según `API_MODE` (`mock` o `http`), leída en el servidor.
2. **Todas las peticiones salen del servidor de Next.js.** El navegador nunca llama a FastAPI: no hace falta CORS y el backend no se expone. `API_BASE_URL` es una variable de servidor, sin `NEXT_PUBLIC_`.
3. **Los tipos se generan desde `backend/openapi.json` ya en el hito 3.** El hito H1 del backend ([fase 4, §6](fase-4-plan-backend.md#6-hitos)) publica el contrato completo con respuestas vacías, así que los mocks se escriben contra los tipos reales.
   - **Plan B, solo si H1 se retrasa:** esquemas Zod provisionales en un único fichero, `contract.ts`, calcados de la fase 1 (§8) y la fase 2 (§2 y §7.2). Es una excepción temporal a la regla de no escribir tipos de la API a mano, y el fichero se borra al llegar el contrato.
4. **Importes como texto decimal** (`"1024310.55"`) con su divisa. El frontend **no hace cálculos con dinero**: totales, subtotales, pesos y conversiones a euros vienen del backend. `Intl.NumberFormat` acepta cadenas decimales sin perder precisión (comprobado en Bun 1.4.4 y Node).
5. **La API devuelve códigos, no textos** (`needs-reauth`, `savings-plan`); el frontend los traduce.
6. **Validación:** las respuestas se validan con Zod en la frontera, también las del mock.

### Qué necesita cada pantalla

| Endpoint | Lo usa | Campos que la interfaz necesita |
|---|---|---|
| `GET /summary` | Resumen | `as_of`, `total_value`, `cash_total` y `cash_weight`, `unrealized_gain` (importe y %), `change_ytd` (importe y %), `allocation[]` (`asset_class`, `value`, `weight`), `by_provider[]` (`provider_id`, `value`, `weight`), `warnings[]` (conexiones con datos antiguos o ausentes) |
| `GET /net-worth/history` | Resumen | `points[]` (`date`, `value`), `change` (importe y %); filtros `from` y `to` |
| `GET /accounts` | Cartera | `id`, `provider_id`, `name`, IBAN **enmascarado**, `balance`, `balance_eur`, `interest_rate`, `as_of`, `source` |
| `GET /positions` | Cartera, búsqueda | `instrument` (`isin` o `symbol`, `name`, `kind`, `asset_class`, `sri`), `provider_id`, `account_id`, `quantity`, `average_cost`, `price`, `price_date`, `value`, `value_eur`, `weight`, `unrealized_gain` (importe y %), `as_of`, `source`; además, número y **subtotal por clase** y total del filtro |
| `GET /orders`, `/movements`, `/withholdings`, `/realized-gains` | Operaciones, Resumen, búsqueda | Los modelos de la fase 2, §2, con `provider_id`, nombre del instrumento e `incomplete` en ganancias; paginación con `total` |
| `GET /documents` y `GET /documents/{id}/file` | Documentos, búsqueda | `id`, `provider_id`, `kind`, `period`, `created_at`, tamaño y tipo; el fichero, en *streaming* |
| `GET /xray` | Radiografía | `PortfolioXRay`: `exposures`, `coverage` por dimensión, `top_holdings`, índice de concentración, `costs` y el `as_of` **más antiguo** por dimensión |
| `GET /xray/report` | Radiografía | El PDF, en *streaming*; parámetros `locale` y `privacy` |
| `GET /connections` | Resumen, filtros, notificaciones | `provider_id`, nombre, `channel`, `status`, `reason` (código), `last_success_at`, `consent_expires_at`, `file_formats` |
| `GET /profile`, `GET /profile/income` y `GET /profile/expenses` | Perfil | Datos personales, sugerencias y valores manuales; fuentes de ingresos y neto anual; gastos por grupo, préstamos y sus movimientos |
| `GET /notifications` | Cabecera | `id`, `code`, `severity`, `provider_id`, `created_at`, `params` |
| `POST /simulation` | Simulación | `as_of`, `horizon`, `coverage`, `model`, `issues[]` y `projection` (P10, P50 y P90 por año, nominales y en euros de hoy, y el objetivo); no escribe nada |

Los listados comparten los filtros `provider`, `account`, `from`, `to`, `q`, `sort`, `page` y `page_size`.

---

## 7. Datos mock

Una cartera **ficticia y coherente** (los totales cuadran, y un test lo comprueba), con ISIN y nombres inventados o públicos y ningún dato real del usuario. Los fixtures son JSON que se validan contra los mismos esquemas.

**El escenario por defecto ya incluye problemas**, porque es lo que se verá a diario:

| Entidad | Estado | Para probar |
|---|---|---|
| Trading 212 | `ok` (`official-api`) | Acciones y ETF, varias divisas, historial de órdenes incompleto → ganancias `incomplete` |
| Trade Republic | `needs-reauth` | Datos antiguos con su fecha y comando para renovar la sesión |
| MyInvestor | `ok` (`psd2` y `private-api`) | Fondos, cuenta remunerada, X-Ray de Morningstar y una orden `in-progress` |
| Revolut | `degraded` (`file-import`) | Fuente y fecha del fichero importado |
| BBVA | `error` | Último dato válido y causa |
| Santander | `ok` (`psd2`) | Solo efectivo; movimiento `pending` |
| Abanca | `ok`, consentimiento a punto de caducar | Aviso preventivo |

**Aviso obligatorio en los saldos de canal `psd2`.** El banco limita las lecturas automáticas a unas 4 al día por cuenta y el backend lee cada conexión como máximo cada 12 horas (cada lectura gasta dos peticiones: saldos y movimientos). Por eso el saldo puede ir desfasado respecto al de la app del banco: una lectura manual por la tarde hace que la de la noche se salte. Además, el banco da el saldo contable; el backend le suma los movimientos `pending` para aproximar el disponible. El frontend debe mostrar, junto a cada saldo `psd2`, la hora de la última lectura (`as_of`) y una advertencia visible de que puede diferir del valor que muestra el banco. Los fixtures deben incluir un caso así.

**Casos dentro de los datos:** nombre de fondo muy largo, instrumento sin ISIN, acción sin SRI, plusvalía negativa, plusvalía cero, saldo cero, concepto del banco sin normalizar y patrimonio de 7 cifras. En la Radiografía, **cobertura parcial** (p. ej., 100 % en activos y 72 % en sectores) con una composición antigua.

**Otros dos escenarios**, elegidos con una cookie que solo se lee con `API_MODE=mock`:
- `empty`: sin conexiones ni *snapshots* (primer arranque). Explica cómo conectar la primera entidad.
- `down`: la API no responde. Comprueba los errores por bloque.

El [mock publicado](https://assets-funds.github.io/assets-and-funds/) muestra en Simulación un resultado ya calculado. Es ilustrativo: no reacciona a la inflación, a la subida salarial ni a los demás campos.

**Cómo se muestra cada estado:** un bloque que falla no tumba la pantalla; los demás se ven. Los datos antiguos **nunca se ocultan**: se muestran con su fecha. Si el total incluye datos antiguos o le falta una entidad, se indica junto a la cifra.

---

## 8. Idioma, formatos, tema y privacidad

- **Idioma:** `next-intl` **sin** prefijo en la ruta. `es-ES` por defecto y `en-GB`; el botón guarda una cookie y refresca. `<html lang>` sigue al idioma. Un test compara las claves de `es.json` y `en.json`.
- **Formatos**, todos en `format.ts`, con dos detalles que `Intl` no resuelve por defecto:
  - En castellano, `Intl` escribe `1234,50 €`, sin punto en los millares de cuatro cifras. Se fija `useGrouping: "always"` para alinear las columnas (`1.234,50 €`).
  - `Intl` usa guion (`-6,84 %`) y `mock/readme.md` pide el signo menos tipográfico (`−6,84 %`): se sustituye con `formatToParts`.
- **Fechas:** se muestran en `Europe/Madrid`, en los dos idiomas. Las fechas contables (sin hora) no se convierten de zona, para que no cambien de día.
- **Tema:** claro, oscuro o el del sistema, con `next-themes` (la opción que documenta shadcn), que evita el destello al cargar.
- **Privacidad:** una cookie leída en el servidor, de modo que con el modo activo el HTML **ya llega sin importes**. Oculta importes, cantidades y saldos (`••••`), también en *tooltips*, ejes de gráficos y `aria-label`; **mantiene** porcentajes, pesos y nombres. Todo importe pasa por `<Amount>`. Los PDF de terceros no se pueden ocultar: se avisa antes de abrirlos.

---

## 9. Accesibilidad, rendimiento y tests

**Accesibilidad (WCAG 2.2 AA)**
- Todo se usa con teclado. En el mock, las filas de la tabla solo responden al ratón y el diálogo no retiene el foco.
- El signo, el icono y el texto acompañan siempre al color en ganancias, pérdidas y estados.
- Tablas con `<th scope>` y `<caption>`; gráficos con resumen en texto.
- Botones de cabecera con nombre y estado (`aria-pressed`); enlace para saltar al contenido; `prefers-reduced-motion` respetado.

**Rendimiento**
- Server Components por defecto. Solo son de cliente el gráfico, los botones de cabecera, la búsqueda, las notificaciones y el botón de copiar.
- Peticiones en paralelo y cada bloque con su `<Suspense>` y su esqueleto del mismo tamaño.
- Gráficos en SVG propio, sin biblioteca de gráficos.
- Listados paginados en el backend; sin virtualización.
- Las respuestas con datos financieros no se guardan en la caché de Next.js.

**Tests**

| Nivel | Qué cubre | Cuándo |
|---|---|---|
| **Vitest** (`bun run test`) | `format.ts` en los dos idiomas, `<Amount>` con privacidad, claves de traducción, esquemas y coherencia de los fixtures, filtros de la URL | A mano y en la CI, en cada PR |
| **Vitest y Testing Library** | `DataTable`, `Delta`, avisos por estado de conexión | A mano y en la CI, en cada PR |
| **Playwright** (`bun run test:e2e`) | [Recorrido del perfil a la simulación](../frontend/README.md#recorrido-en-navegador), conectado y en mock, en los dos idiomas, claro y oscuro, escritorio y móvil; con privacidad activa, ningún importe de los mostrados antes en `/perfil` ni en `/simulacion` | A mano y en la CI (workflow `pages`); no en *pre-commit*, por lento |

Las páginas asíncronas no se prueban con Vitest, que no las admite bien ⚠️: se mantienen finas. Playwright recorre hoy `/perfil` y `/simulacion`; el resto de rutas solo se comprueba que se renderizan al generar el mock.

**Pendiente:** la comprobación automática de accesibilidad con axe, y el resto de rutas y escenarios en el recorrido.

**Hipótesis de usabilidad de la simulación, sin probar** con usuarios. Las personas:

- entienden P10, P50 y P90 como escenarios, no como previsiones;
- distinguen los euros de hoy de los euros de cada año;
- entienden que cambiar los supuestos no cambia el Perfil;
- encuentran la tabla anual como alternativa al gráfico;
- se dan cuenta de que un resultado está desactualizado.

---

## 10. Hitos

Cada hito termina con `pre-commit`, `bunx tsc --noEmit` y la aplicación arrancando. Un commit por línea.

| # | Hito | Depende de | Hecho cuando… |
|---|---|---|---|
| 0 | Andamiaje | — | `bun run dev` abre una página y los tres hooks del frontend se ejecutan de verdad |
| 1 | Sistema de diseño | 0 | Una página interna de muestra enseña los componentes en claro y oscuro, sin fallos de axe |
| 2 | Marco de la aplicación | 1 | Se navega entre las rutas y el idioma, el tema y la privacidad sobreviven a recargar |
| 3 | Capa de datos y mocks | 0 y H1 del backend | Los fixtures validan y cuadran; los tres escenarios responden |
| 4 | Cartera | 2, 3 | Filtros y búsqueda funcionan por URL; cada dato muestra fuente y fecha |
| 5 | Resumen | 4 | Con `down`, falla cada bloque por separado; con `empty`, se ve la guía inicial |
| 6 | Operaciones, Documentos, búsqueda y notificaciones | 4 | Las cuatro pestañas paginan, el PDF se descarga y cada estado de conexión genera su aviso |
| 7 | Radiografía A&F | 4 | La cobertura parcial y «Sin clasificar» se ven en todas las dimensiones |
| 8 | Conexión con el backend | 4 y H3 del backend | `API_MODE=http` pasa las pruebas de Playwright que no dependen de los escenarios mock. Cada pantalla se conecta cuando su endpoint tiene datos |

**Commits previstos**

- **Hito 0**
  - `chore(frontend): scaffold next.js app with bun and strict typescript`
  - `chore(frontend): add format, lint and test scripts`
- **Hito 1**
  - `style(theme): map mock tokens to tailwind theme`
  - `feat(ui): add shadcn base components`
  - `feat(format): add locale-aware money, percent and date formatting`
  - `feat(finance): add amount, delta, stat, table and risk scale`
- **Hito 2**
  - `feat(layout): add sidebar and topbar`
  - `feat(i18n): add spanish and english with switch button`
  - `feat(theme): add light and dark toggle`
  - `feat(privacy-mode): hide amounts from server render`
- **Hito 3**
  - `feat(api): generate client and zod schemas from openapi.json`
  - `feat(api): add client interface`
  - `feat(mocks): add coherent portfolio fixtures and scenarios`
- **Hito 4**
  - `feat(portfolio): add positions table with url filters`
  - `feat(portfolio): add cash accounts with interest rate`
- **Hito 5**
  - `feat(overview): add key figures and allocation`
  - `feat(overview): add net worth chart`
  - `feat(overview): add providers status and latest movements`
- **Hito 6**
  - `feat(operations): add orders, movements, withholdings and gains`
  - `feat(documents): list and download morningstar reports`
  - `feat(search): add search dialog and results page`
  - `feat(notifications): add connection and data alerts`
- **Hito 7**
  - `feat(xray): add exposures with explicit coverage`
  - `feat(xray): add costs and concentration`
- **Hito 8**
  - `feat(api): add http client`
  - `feat(xray): add pdf report download`
  - `chore(frontend): add dockerfile`

Los hitos 5, 6 y 7 son independientes entre sí. El README se actualiza en el hito 0 (cómo arrancar el frontend) y en el 8 (cómo conectarlo).

---

## 11. Riesgos

| Riesgo | Mitigación |
|---|---|
| El contrato del backend se retrasa | Los hitos 0 a 2 no lo necesitan; después, el plan B de §6 |
| Se toma la variación del patrimonio por rentabilidad | Etiqueta explícita y sin la palabra «rentabilidad» hasta la v2 |
| Un importe se escapa del modo privacidad | Componente único y prueba de Playwright sobre el HTML |
| El generador no produce bien los decimales en texto o los esquemas Zod ⚠️ | Prueba corta con `@hey-api/openapi-ts` al empezar el hito 3; `orval` es la alternativa |
| Hooks de *pre-commit* del frontend sin estrenar | Se comprueban en el hito 0, introduciendo un fallo a propósito. `bun run --cwd` ya está comprobado |

---

## 12. Preguntas abiertas

- [ ] **Radiografía A&F:** ¿dentro de Cartera, como se propone, o en Documentos? El encargo pide en Documentos «solo el resumen de Morningstar».
- [ ] **Privacidad:** ¿ocultar solo importes y cantidades, como se propone, o también los porcentajes?
- [ ] **Mismo valor en varias entidades:** ¿una fila por entidad, como se propone, o agrupado por ISIN con desglose?
- [ ] **Marca:** ¿«Assets & Funds» en el lugar de «Gestora»?
- [ ] **Colores:** ¿se aceptan los ajustes de contraste de §5.3 sobre la paleta original?
