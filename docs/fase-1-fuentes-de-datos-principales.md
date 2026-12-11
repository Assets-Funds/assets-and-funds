# Fase 1 — Fuentes de datos principales por proveedor

> **Objetivo de la fase:** identificar, para cada banco, neobanco, bróker y plataforma, **cómo obtener en modo lectura** los datos principales de A&F:
>
> 1. Efectivo o saldo disponible (y su remuneración, si existe)
> 2. Posiciones en fondos de inversión
> 3. Posiciones en ETF
> 4. Posiciones en acciones
>
> Los datos secundarios (movimientos, retenciones, órdenes, plusvalías, Morningstar) son la fase 2. Aquí solo se anticipa si el mismo canal los cubre.
>
> **Stack decidido:** backend en **Python + FastAPI**, con **Pydantic v2** para los esquemas (validación, serialización y contrato OpenAPI) y la arquitectura Controlador-Repositorio-Servicio. El frontend es Next.js + TypeScript, con cliente y esquemas Zod **generados** desde la OpenAPI del backend (ver §8).
>
> Fecha de la investigación: diciembre de 2026. Las APIs no oficiales cambian sin aviso: todo lo marcado con ⚠️ debe validarse con una prueba técnica (*spike*) antes de implementarlo.

---

## 1. Resumen ejecutivo

- **No existe un canal único.** PSD2 (*open banking*) solo obliga a abrir **cuentas de pago**: da saldo y movimientos de cuentas y tarjetas, pero **nunca fondos, ETF ni acciones**. Las inversiones hay que leerlas proveedor a proveedor.
- **Para el efectivo de los bancos** (BBVA, Santander, Abanca, MyInvestor, Revolut, Unicaja, Cajamar, ING, B100…), la vía recomendada es **PSD2 a través de un agregador**. **Enable Banking** ofrece un modo de producción restringido **gratuito para cuentas propias del desarrollador**, que encaja con la v1 (solo mi usuario).
- **Para las inversiones** hay cuatro situaciones:
  - **API oficial con clave personal:** Trading 212, Interactive Brokers (Flex), Indexa Capital y Freedom24. Es la mejor opción: estable y con permitido explícito.
  - **API privada de la web o app (no oficial):** Trade Republic (`pytr`), MyInvestor, DEGIRO y la banca online de BBVA, Santander y Abanca. Funciona, pero es frágil, exige 2FA y puede infringir los términos de uso.
  - **Importación de ficheros (CSV, XLSX o PDF):** Trade Republic (CSV oficial de transacciones desde 2026, como respaldo de `pytr`), Revolut (inversión), Mintos, crowdfunding (Urbanitae, Wecity, SEGO), Crescenta y la vía de respaldo de todos los demás.
  - **Entrada manual:** último recurso para activos ilíquidos sin exportación.
- **La remuneración del efectivo casi nunca se expone como dato.** Se modela como configuración de la cuenta (TIN o TAE vigente) y se **contrasta** con los abonos de intereses que aparecen en los movimientos.
- **Criptomonedas (§4 bis):** casi ningún banco da API ni fichero (BBVA y Openbank las ofrecen, sin canal de lectura conocido), así que el canal es la **subida manual**. Los *exchanges* (Binance, Kraken, Coinbase, Bit2Me…) ofrecen API con claves de solo lectura, y se unifican con `ccxt`; las carteras propias se leen on-chain con direcciones o xpub.
- **Valoración:** cuando el proveedor solo da participaciones o títulos, sin valor de mercado, hace falta una **fuente de precios** externa: VL de fondos por ISIN y cotizaciones de ETF y acciones (ver §6).

### Matriz de la primera fase

| Proveedor | Efectivo | Fondos | ETF | Acciones | Canal recomendado | Riesgo |
|---|---|---|---|---|---|---|
| **Trading 212** | ✅ API | n/a¹ | ✅ API | ✅ API | API pública oficial (clave + secreto) | 🟢 Bajo |
| **Trade Republic** | ✅ PSD2 ⚠️ | n/a¹ | ✅ `pytr` · 📄 CSV | ✅ `pytr` · 📄 CSV | `pytr` (posiciones) + PSD2 (efectivo); CSV oficial como respaldo | 🟠 Medio-alto |
| **Revolut** | ✅ PSD2 | ⚠️ fondos monetarios² | 📄 Extracto | 📄 Extracto | PSD2 (efectivo) + importación de extractos (inversión) | 🟡 Medio |
| **MyInvestor** | ✅ PSD2 (Redsys) | ✅ API privada | ✅ API privada | ✅ API privada | PSD2 (efectivo) + API privada de la web (inversiones, con referencia en `myinvestor-cli`); PDF/Excel como respaldo | 🟠 Medio |
| **BBVA** | ✅ PSD2 | 🌐/📄 | 🌐/📄 | 🌐/📄 | PSD2 + importación (o API privada de la banca online) | 🟠 Medio-alto |
| **Santander** | ✅ PSD2 | 🌐/📄 | 🌐/📄 | 🌐/📄 | PSD2 + importación (o API privada de la banca online) | 🟠 Medio-alto |
| **Abanca** | ✅ PSD2 ⚠️ | 🌐/📄 | 🌐/📄 | 🌐/📄 | PSD2 + importación (o API privada de la banca online) | 🟠 Medio-alto |

Leyenda: ✅ disponible · 🌐 solo por API privada de la web · 📄 solo por exportación de ficheros · ⚠️ pendiente de validar · n/a el proveedor no ofrece el producto.
¹ Trading 212 y Trade Republic no comercializan fondos de inversión tradicionales en España (Trade Republic sí ofrece algunos fondos monetarios y bonos; se modelan como ETF o renta fija).
² Las «cuentas remuneradas flexibles» de Revolut invierten en fondos monetarios; hay que comprobar si PSD2 las expone como cuenta o si solo aparecen en el extracto.

---

## 2. Taxonomía de canales de acceso

Cada adaptador del backend implementará uno o varios de estos canales. Se ordenan de mayor a menor preferencia.

### 2.1 API oficial con credencial personal (`official-api`)
El proveedor publica una API documentada y el usuario genera una clave o token desde su cuenta.
- **Pros:** estable, documentada y permitida por los términos; normalmente admite claves de solo lectura.
- **Contras:** pocos proveedores la ofrecen; límites de peticiones estrictos (p. ej., Trading 212: 1 petición/s en posiciones).
- **Proveedores:** Trading 212, Interactive Brokers (Flex Web Service), Indexa Capital, Freedom24 (Tradernet).

### 2.2 PSD2 / Open Banking AIS (`psd2`)
API regulada de información de cuentas (AIS). En España casi todos los bancos la exponen a través del **hub de Redsys**, que usa el estándar Berlin Group NextGenPSD2.
- **Datos:** cuentas, saldos (`closingBooked`, `interimAvailable`…), movimientos y tarjetas. **Sin inversiones.**
- **Acceso directo:** exige ser TPP registrado (licencia AISP del Banco de España o pasaporte UE) y certificados eIDAS (QWAC/QSealC). No es viable para una persona física.
- **Acceso a través de agregador (recomendado):**

| Agregador | Encaje para A&F | Notas |
|---|---|---|
| **Enable Banking** | ✅ **Recomendado para la v1** | AISP regulado por la FIN-FSA finlandesa. Modo de producción restringido **gratuito** solo para cuentas que vincula el propio desarrollador. Cobertura amplia de España vía Redsys. Para multiusuario hace falta contrato de pago. |
| GoCardless Bank Account Data (antes Nordigen) | ❌ | Las altas nuevas se cerraron en 2025 según varias fuentes. No contar con él. |
| Tink (Visa) | 🟡 Multiusuario | Sin plan gratuito en producción; cobertura española limitada (~30 bancos según trackers). |
| Salt Edge, Kontomatik, Yapily | 🟡 Multiusuario | De pago; valorar al escalar. Salt Edge también ofrece categorización de movimientos. |

- **Consentimiento y SCA:** el usuario autoriza en la web de su banco. Desde julio de 2023 el consentimiento dura hasta **180 días** sin repetir la SCA, pero algunos bancos lo siguen limitando a 90. Los bancos de Redsys solo admiten **una sesión activa por usuario y TPP**. Sin el usuario presente, el límite es de **4 consultas al día por cuenta**, lo que basta para un histórico diario.

### 2.3 API privada (no oficial) de la web o app (`private-api`)
Se usa la misma API interna que consume la web o la app del proveedor, con las credenciales del usuario y su 2FA.
- **Pros:** acceso completo (posiciones, órdenes, documentos), casi siempre en JSON.
- **Contras:**
  - Sin documentación; puede romperse con cada versión de la app.
  - Puede infringir los términos de uso y provocar el bloqueo de la cuenta.
  - Obliga a **custodiar credenciales o tokens de sesión** del usuario.
  - El 2FA (SMS, push o dispositivo) impide automatizar del todo. Lo habitual es renovar la sesión a mano cada X días y reutilizar los tokens de refresco mientras sean válidos.
- **Cómo se descubre:** en el navegador propio, con sesión iniciada, se graba un HAR en DevTools y se identifican los endpoints de posiciones y saldos. **Nunca** se publican credenciales ni HAR en el repositorio.
- **Proveedores:** Trade Republic (`pytr`), MyInvestor, DEGIRO y la banca online de BBVA, Santander y Abanca.
- **Nota técnica:** buena parte de las librerías de la comunidad están en Python (`pytr`, `degiro-connector`, `ibflex`). Como el backend es Python, las que tienen licencia compatible se usan **directamente como dependencia** dentro del adaptador. Las respuestas siempre se validan con esquemas Pydantic propios antes de llegar al servicio.

#### 2.3.1 Viabilidad de la API privada por proveedor

Técnicamente es posible en casi todos los casos, pero no conviene en todos. Tres factores deciden la dificultad:

1. **Cliente web o solo app.** Con web, los endpoints se descubren con DevTools en la sesión propia. Si solo hay app móvil, hay que interceptar su tráfico, lo que suele chocar con el *certificate pinning* y la atestación de la app (Play Integrity, App Attest). Es mucho más costoso.
2. **Autenticación.** Influyen el 2FA o SCA y su frecuencia, la vinculación al dispositivo y los captchas o WAF. Esto determina si la lectura puede ser desatendida o exige intervenir cada pocos días.
3. **Riesgo contractual y regulatorio.** Casi todos los términos de uso lo prohíben. Para uso personal, el riesgo es el bloqueo de la cuenta. Para un tercero que accede con las credenciales del usuario, el RTS de SCA de PSD2 lo veta si el banco ya ofrece una interfaz dedicada. Por eso no es una opción para la fase multiusuario.

> Evaluación por criterio técnico, sin pruebas por proveedor: cada caso requiere su *spike*.

| Proveedor | ¿Es viable? | Dificultad | ¿Conviene? |
|---|---|---|---|
| Trading 212, Indexa, IBKR, Freedom24 | Sí (tienen web) | Media | **No**: ya tienen API oficial |
| Trade Republic | Sí (librerías de la comunidad) | Alta: 2FA, AWS-WAF desde 2025, una sola sesión activa | **Sí**, con `pytr` para posiciones; PSD2 para efectivo y CSV oficial como respaldo (§3.2) |
| Revolut | En principio (web app) | Alta: el login se aprueba desde la app móvil; probablemente la web no muestre toda la cartera de inversión | Poco; mejor PSD2 + extracto |
| MyInvestor | Sí (web, ya observada por la comunidad) | Media: SMS o aprobación en la app en dispositivos nuevos; WAF (Imperva); re-login diario que obliga a guardar la contraseña | **Sí** para fondos, ETF y acciones: es la vía más directa y la mejor documentada (§3.4) |
| BBVA, Santander, Abanca | Sí (web) | Alta: WAF fuerte, SCA frecuente, dispositivo de confianza | Solo para inversiones y si la importación de extractos se queda corta; el efectivo, siempre por PSD2 |
| Unicaja, Cajamar, ING, B100 | Sí (web) | Media-alta, igual que los bancos | Igual que los bancos |
| DEGIRO | Sí (`degiro-connector`) | Media: TOTP, automatizable si se guarda la semilla | Sí, razonable |
| Mintos | Sí (web) | Media: captcha y 2FA en el login | Opcional; aporta lo que el CSV no exporta (impagos y pérdidas) |
| Urbanitae, Wecity, SEGO | Probablemente: sus paneles web cargan datos en JSON | Baja-media | **Sí**: es la única vía automática |
| Crescenta | Sí (portal web) | Baja | No merece la pena: su valoración es trimestral |
| Tricount | Sí (ya está hecha por ingeniería inversa) | Baja | Sí, limitando el adaptador a lectura |
| Cobee (Pluxee) | Solo app → interceptar el tráfico del móvil | Alta | No, salvo que sea imprescindible |

**Criterio adoptado:** usar API privada solo donde aporta algo que no dan las vías oficiales:
- MyInvestor, para las inversiones;
- DEGIRO;
- el crowdfunding (Urbanitae, Wecity, SEGO);
- opcionalmente Mintos y Tricount.

El efectivo de los bancos va siempre por PSD2. En la fase multiusuario, las APIs privadas se desactivan por defecto: o quedan fuera, o se ofrecen como opción que cada usuario activa bajo su responsabilidad, tras una revisión legal.

### 2.4 Importación de ficheros (`file-import`)
El usuario descarga un extracto (CSV, XLSX, PDF o Norma 43/AEB) y A&F lo procesa.
- **Pros:** siempre disponible, sin riesgo de bloqueo ni credenciales que custodiar; los informes de cartera y fiscales traen posiciones y precio medio.
- **Contras:** no es en tiempo real; requiere acción manual o reenvío por correo, y cada proveedor tiene su formato. Los PDF necesitan extracción de texto o tablas.
- **Uso:** canal principal para Revolut (inversión), Mintos y crowdfunding, y **respaldo universal**.
- **Principio de diseño:** **todo proveedor del que exista un fichero exportable (CSV, XLSX o PDF) admite también la subida manual**, aunque su canal principal sea automático. La subida manual:
  - sirve de respaldo cuando el canal automático falla (conexión `degraded`);
  - carga el histórico anterior a la conexión;
  - permite usar A&F con un proveedor sin ningún canal automático.
- **Un parser por proveedor y formato**, todos devolviendo los mismos modelos que el resto de canales. Cada subida registra proveedor, formato, fecha del fichero y periodo cubierto, y es **idempotente**: volver a subir el mismo fichero (o uno solapado) no duplica movimientos ni posiciones.

### 2.5 Librerías y paquetes existentes (TypeScript y Python)

> Actividad: último *push* en GitHub consultado el 11/12/2026. Que haya actividad reciente **no garantiza** que la integración siga funcionando: hay que probarla en el *spike*.

#### Proyecto de referencia: Finanze

[**finanze/finanze**](https://github.com/finanze/finanze) es un gestor de patrimonio autoalojado (Python 3.14 + Electron) que ya integra la mayoría de los proveedores de A&F. También integra Enable Banking y GoCardless para bancos sin conector propio vía PSD2. Tiene licencia **AGPL-3.0** y su último *push* es del 11/12/2026.

| Entidad | Cuentas | Fondos | Acciones y ETF | Transacciones |
|---|---|---|---|---|
| MyInvestor | ✅ | ✅ | ✅ | ✅ |
| Trade Republic | ✅ | ✅ | ✅ | ✅ |
| Trading 212 (beta) | ✅ | — | ✅ | ✅ |
| Indexa Capital | ✅ | ✅ | — | ✅ |
| DEGIRO | ✅ | ✅ | ✅ | ✅ |
| Interactive Brokers | ✅ | ❌ | ✅ (acciones) | ✅ ⚠️ |
| Freedom24 | ✅ | — | ✅ | ✅ |
| ING | ✅ | ✅ | ✅ | ✅ |
| Unicaja, Grupo Cajamar | ✅ | ❌ | ❌ | ❌ |
| B100 | ✅ | — | — | Solo intereses |
| Urbanitae, Wecity, SEGO | ✅ | — | — | ✅ |
| Mintos | ✅ | — | Parcial | Parcial |
| Crescenta | — | ✅ | — | ✅ |

No integra BBVA, Santander, Abanca, Revolut, Tricount ni Cobee de forma nativa. Los bancos los cubre vía PSD2. Según su README, Trade Republic, ING e IBKR solo funcionan desde la app de escritorio, porque el login exige interacción del usuario, y Mintos necesita Selenium para el reCAPTCHA.

**Cómo aprovecharlo sin heredar la AGPL:**
- **No copiar su código en A&F.** Si A&F se sirve por red, la AGPL obligaría a publicar A&F con la misma licencia.
- **Usarlo como documentación de protocolos:** qué endpoints existen, cómo es el login y qué campos llegan. Después se implementa por separado en el backend. Que A&F también sea Python **no cambia nada**: sigue sin poder copiarse código.
- **Alternativa:** ejecutarlo sin modificar como servicio aparte y leer sus datos. Tiene un servidor MCP de solo lectura; ⚠️ falta comprobar si expone también una API HTTP utilizable. Esto añade una dependencia pesada (Electron, Python 3.14) y no encaja en la fase multiusuario.

#### Paquetes por proveedor

| Proveedor | TypeScript / npm (referencia) | Python | Licencia · actividad | Notas |
|---|---|---|---|---|
| **Trading 212** | [`trading212-api`](https://github.com/bennycode/trading212-api) (bennycode) · `t212-sdk` | [`python-trading212`](https://pypi.org/project/python-trading212/) | MIT · dic. 2026 | La API oficial es sencilla: cliente propio con `httpx` + modelos Pydantic generados desde su OpenAPI. `python-trading212` como alternativa. |
| **Trade Republic** | [`trade-republic-sdk`](https://npmjs.com/package/trade-republic-sdk) (incompleto) | [**`pytr`**](https://github.com/pytr-org/pytr) (837 ⭐), `traderepublic-sync`, [`traderepublic-portfolio-downloader`](https://github.com/dhojayev/traderepublic-portfolio-downloader) (Go) | pytr: MIT · nov. 2026 | pytr es la referencia; con la vía recomendada (CSV + PSD2, §3.2) no hace falta. |
| **Revolut** | — | [`revolut-py`](https://github.com/laur89/revolut-py) (cuenta personal, token de dispositivo); `revolut` (tducret, **archivado**) | Antiguo, sin garantías | Solo efectivo y transacciones, no inversiones. **No usar**: PSD2 cubre lo mismo de forma estable. `pyrevolut` es solo para Revolut Business. |
| **MyInvestor** | — | [**`myinvestor-cli`**](https://github.com/jenarvaezg/myinvestor-cli): cliente y CLI **de solo lectura** (cartera, remuneración, planes de pensiones, aportaciones periódicas, `GET` genérico) | **Sin licencia** (todos los derechos reservados) · nov. 2026 | Cubre posición, órdenes, plusvalías, movimientos, X-Ray y más (ver §3.4). **No se puede copiar** su código: hay que reimplementarlo (o pedir al autor una licencia MIT). También Finanze. |
| **BBVA, Santander, Abanca** | — | `bbva2pandas` (parser de los PDF mensuales de BBVA) | — | Solo hay gemas Ruby antiguas ([`bankscrap`](https://github.com/bankscrap/bankscrap), `bankscrap-bbva`, [`javiercr/bbva`](https://github.com/javiercr/bbva)). Nada para fondos y valores. Confirma la vía PSD2 + importación. |
| **Enable Banking** (agregador PSD2) | Sin SDK npm oficial; [muestras en JS](https://github.com/enablebanking/enablebanking-api-samples) | `enablebanking-api` (generado con Swagger), `enablebanking-cli` | Apache-2.0 | API REST sencilla (JWT firmado con la clave de la aplicación): cliente propio con `httpx` + modelos Pydantic (o `enablebanking-api` si su licencia y mantenimiento lo permiten). |
| **Indexa Capital** | — | — | — | No hay paquetes, pero la API oficial es REST simple con token: cliente propio de pocas líneas. Finanze la integra. |
| **Interactive Brokers** | — | [**`ibflex`**](https://github.com/csingley/ibflex) (parser de Flex XML + cliente del Flex Web Service), `ibflex2`, `pyflexweb` | MIT · nov. 2026 | **Dependencia directa** (Flex Web Service + parser). |
| **Freedom24** | — | [`tradernet-sdk`](https://pypi.org/project/tradernet-sdk/) (claves pública y privada; WebSocket) | MIT | No consta que sea oficial. Ojo: también tiene métodos de compra; nuestro adaptador solo usaría los de lectura. |
| **DEGIRO** | [**`degiro-api`**](https://github.com/icastillejogomez/degiro-api) (TypeScript, tipado) | [**`degiro-connector`**](https://github.com/chavithra/degiro-connector) (297 ⭐), `degiroapi`, `degiropy` | degiro-api: MIT · may. 2026 · degiro-connector: BSD-3 · nov. 2026 | **degiro-connector** es la más mantenida: dependencia directa. |
| **Mintos** | — | [`mintospy`](https://pypi.org/project/mintospy/) (navegador headless + reCAPTCHA + 2FA) · [`Mintos.API`](https://github.com/GetoXs/Mintos.API) (.NET) | — | Frágil (Cloudflare) y los términos de Mintos lo prohíben expresamente. Preferir el CSV. |
| **Urbanitae, Wecity, SEGO, Crescenta** | — | Solo dentro de Finanze | AGPL | Sin paquetes independientes. Referencia de protocolo en Finanze e implementación propia. |
| **Tricount** | — | [`tricount-api`](https://pypi.org/project/tricount-api/) (lectura y escritura), [`tricount-extractor`](https://github.com/wenceslas-sanchez/tricount-extractor) | extractor: GPL-3.0 · dic. 2026 | Usar como referencia; implementación propia de solo lectura. |
| **Cobee** | — | — | — | Nada publicado. |
| **Unicaja, Cajamar, ING, B100** | — | Solo dentro de Finanze | AGPL | Efectivo por PSD2; las inversiones de ING, vía la referencia de Finanze. |

#### Conclusiones para la implementación

1. **El ecosistema es casi todo Python**, y por eso el backend se hace en **Python + FastAPI + Pydantic**.
2. **Dependencias directas** (licencia compatible), envueltas en su adaptador:
   - `degiro-connector` (BSD-3) para DEGIRO;
   - `ibflex` (MIT) para IBKR Flex;
   - `tradernet-sdk` (MIT) para Freedom24, usando solo métodos de lectura;
   - `pytr` (MIT) para las posiciones de Trade Republic.

   Se fijan las versiones y su salida se mapea siempre a esquemas Pydantic propios: nunca se exponen sus tipos hacia el servicio.
3. **Las APIs oficiales sin librería fiable** (Trading 212, Indexa, Enable Banking) se implementan con un cliente HTTP propio (`httpx`) y modelos Pydantic de respuesta. Si el proveedor publica OpenAPI, los modelos se pueden generar con `datamodel-code-generator`.
4. **APIs privadas sin librería reutilizable** (MyInvestor, crowdfunding, Tricount): implementación propia con `httpx`. `myinvestor-cli` (sin licencia), Finanze (AGPL) y `tricount-extractor` (GPL) sirven **solo como documentación**; la implementación se escribe en sala limpia (*clean-room*).
5. **Importación de ficheros:** `pandas` para CSV y XLSX; `pdfplumber` o `camelot` para tablas en PDF.
6. **Licencias:** antes de añadir cualquier dependencia, comprobar que la licencia es compatible (MIT, BSD o Apache: sí; GPL o AGPL: no, si A&F no va a ser software libre).

### 2.6 Entrada manual (`manual`)
Formulario para registrar una posición o un saldo a una fecha. Sirve para activos ilíquidos (Crescenta, préstamos participativos) o para corregir datos.

---

## 3. Fichas de la primera fase

### 3.1 Trading 212 — 🟢 API oficial

| Aspecto | Detalle |
|---|---|
| Canal | API pública oficial (`v0`, todavía en beta) — <https://docs.trading212.com> |
| Autenticación | Clave de API generada en *Ajustes → API* (más un secreto en las versiones recientes), con **permisos por ámbito**: se activan solo `account`, `portfolio` e `history`, nunca `orders:execute`. Admite restringir por IP. Entornos `live` y `demo` separados. |
| Cuentas compatibles | Invest y Stocks ISA. **No** CFD. |
| Efectivo | Endpoint de efectivo de la cuenta (libre, invertido, resultado, total; límite de 1 petición cada 2 s). |
| Remuneración | El tipo de interés del efectivo no se expone como dato. Se configura en la cuenta y se contrasta con los abonos de intereses del historial. |
| ETF y acciones | Endpoint de posiciones abiertas: ticker, cantidad, precio medio, precio actual y P/L (1 petición/s). El ISIN y el tipo de instrumento salen del endpoint de metadatos de instrumentos. |
| Fondos | n/a |
| Secundarios (anticipo) | Historial de órdenes, dividendos, transacciones (ingresos y retiradas) e intereses; exportación CSV vía API. |
| Riesgos | API en `v0`: puede cambiar. Límites estrictos: hay que cachear y no sondear en bucle. |

### 3.2 Trade Republic — 🟡 `pytr` + PSD2, con CSV como respaldo

**Decisión:** las posiciones se leen con **`pytr`** (API privada por WebSocket), el efectivo con **PSD2**, y el **CSV oficial** de transacciones queda como respaldo y como vía para el histórico completo. Trade Republic no tiene API pública de inversión.

| # | Vía | Qué da | Automatización | Estabilidad | Papel |
|---|---|---|---|---|---|
| **1** | **`pytr`** ([`pytr-org/pytr`](https://github.com/pytr-org/pytr), MIT, 837 ⭐, activo en nov. 2026) | Posiciones (ISIN, participaciones, coste medio), efectivo, precios, planes de inversión, movimientos y documentos | Semiautomática: el 2FA hay que repetirlo cuando caduca la sesión | 🔴 Baja: API privada, protección AWS-WAF desde finales de 2025, nombres de eventos cambiantes | ✅ **Principal para posiciones** |
| **2** | **PSD2 (AIS)**: Trade Republic Bank GmbH publica su *TPP API Guide* | Saldo y movimientos de la cuenta de efectivo (IBAN) | Automática y diaria, con consentimiento renovable | 🟢 Alta | ✅ **Principal para efectivo** (⚠️ confirmar que el agregador lo cubre) |
| **3** | **CSV oficial «Exportar transacciones»** (abril de 2026) | Todas las transacciones de valores y efectivo (compras, ventas, planes, dividendos, intereses, tarjeta, cripto) desde el inicio | Manual: se descarga desde la app móvil y se sube a A&F | 🟢 Alta: formato oficial | ✅ **Respaldo y carga del histórico** |
| 4 | Precios de mercado por ISIN (§6) | Valor diario de las posiciones del CSV | Automática | 🟢 | Complemento de 3 |
| 5 | Agregador de terceros (Parqet, Finary, Outbank) | Cartera completa dentro de su app | Automática | 🟡 | ❌ No se ha encontrado API o exportación utilizable |

**Cómo funciona la combinación:**

1. **Efectivo:** PSD2 a diario, sin custodiar credenciales. Es el canal estable.
2. **Posiciones:** `pytr` en cada sincronización. Si la sesión ha caducado, la conexión pasa a `needs-reauth` y el panel de notificaciones pide al usuario repetir el 2FA.
3. **Respaldo automático:** si `pytr` falla (cambio de protocolo, WAF, sesión caducada), la conexión pasa a `degraded` y las posiciones se **reconstruyen con el último CSV** subido (reproduciendo las transacciones para obtener ISIN, participaciones y coste medio), valoradas con precios de mercado. Así el histórico diario no se interrumpe.
4. **Carga inicial e histórico:** al conectar, se sube el CSV «desde el principio» para tener el coste medio real y el historial de operaciones completos; `pytr` solo da lo vigente.
5. **Control cruzado:** comparar el total de `pytr` con el reconstruido desde el CSV y avisar si la diferencia supera un umbral (eventos corporativos no reconocidos, CSV desactualizado).

**Implicaciones de usar `pytr`:**
- Se guarda **teléfono, PIN y tokens de sesión** (cifrados en reposo). El PIN solo se necesita si se quiere renovar la sesión sin intervención; ⚠️ comprobar si basta con los tokens.
- **Una sola sesión activa:** iniciar sesión desde A&F puede cerrar la del móvil o la web.
- Los términos de uso de Trade Republic no permiten el acceso automatizado: puede bloquearse la cuenta. Se asume como decisión consciente del titular (v1, solo uso personal) y debe poder desactivarse en un clic para volver a PSD2 + CSV.
- **No se reutiliza como servicio de terceros:** en la fase multiusuario esta vía queda desactivada por defecto (§2.3.1).
- `pytr` se usa como **dependencia directa** dentro del adaptador, fijando la versión y mapeando su salida a esquemas Pydantic propios.

| Aspecto | Detalle |
|---|---|
| Efectivo | PSD2 (vía 2). Respaldo: el saldo acumulado del CSV. |
| Remuneración | Interés variable ligado al BCE: configuración de la cuenta + contraste con los abonos mensuales de intereses (PSD2, `pytr` y CSV). |
| ETF y acciones | `pytr` (vía 1). Respaldo: reconstrucción desde el CSV (vía 3) + precios (vía 4). |
| Fondos | n/a (los fondos monetarios o bonos se tratan como renta fija o ETF). |
| Secundarios (anticipo) | `pytr` (línea de tiempo y documentos) y CSV (transacciones, dividendos con divisa original, intereses y tarjeta). |
| Pendiente ⚠️ | CSV real para fijar columnas y tipos; Trade Republic en la lista de ASPSP del agregador; duración real de la sesión de `pytr` y si se puede renovar sin 2FA. |
| Riesgos | Medios-altos en la vía 1 (cuenta, términos, fragilidad); bajos en las vías 2 y 3, que mantienen el servicio si la 1 falla. |

#### Descubrimiento y compartición de rutas de la API privada de TR

No existe documentación oficial: la API es un WebSocket privado (`wss://api.traderepublic.com`) más unos pocos endpoints REST de login y sesión (`/api/v1/auth/web/login`, `/api/v1/auth/web/session`). Las «rutas» son **tipos de suscripción** (`{"type": "portfolio"}`, etc.). Dónde están documentadas por la comunidad:

| Recurso | Qué aporta | Licencia |
|---|---|---|
| [`pytr`](https://github.com/pytr-org/pytr) (`pytr/api.py`) | Es la **referencia de facto**: lista todos los tipos de suscripción y el flujo de login | MIT |
| [`cdamken/tr-api`](https://github.com/cdamken/tr-api) (`docs/websocket-topics.md`) | Documento de *topics* del WebSocket (incluye `timelineTransactions` y `timelineActivityLog`); aprendido de `pytr` | ⚠️ sin determinar |
| [`Nils-Fischer/trade-republic-sdk`](https://github.com/Nils-Fischer/trade-republic-sdk), [`openinstruments-xyz/handelsrepublik`](https://github.com/openinstruments-xyz/handelsrepublik) | Clientes alternativos (basados en tráfico observado de la web) | MIT / ⚠️ por comprobar |

**Suscripciones de solo lectura que interesan a A&F** (todas en `pytr/api.py`): `portfolio`, `compactPortfolioByType`, `cash`, `availableCash`, `accountPairs`, `orders`, `savingsPlans`, `timeline` / `timelineDetail`, `timelineTransactions`, `timelineActivityLog`, `instrument`, `ticker`, `performance`, `aggregateHistory`, `portfolioAggregateHistory`, `stockDetails`, `watchlist`.

**Suscripciones que el adaptador debe bloquear** (escriben o modifican): `simpleCreateOrder`, `cancelOrder`, `createSavingsPlan`, `changeSavingsPlan`, `cancelSavingsPlan`, `createPriceAlarm`, `cancelPriceAlarm`, `addToWatchlist`, `removeFromWatchlist`, `subscribeNews`, `unsubscribeNews`, y los endpoints REST de `payout`. Como v1 es de solo lectura, el adaptador usa una **lista blanca** de tipos de suscripción, no una lista negra.

**Cómo descubrir rutas nuevas o cambiadas:** (1) abrir la web de TR con las herramientas de desarrollo del navegador y filtrar *WS* para ver los mensajes `sub` y su `type`; (2) seguir el *changelog* y los *issues* de `pytr`, que suele arreglar los cambios en días; (3) tests de contrato en A&F que fallen y marquen la conexión como `degraded` cuando cambie el formato. Compartir rutas con la comunidad se hace vía *issues* y PR a `pytr` (que es MIT) en lugar de mantener un fork propio.

### 3.3 Revolut — 🟡 PSD2 + importación

| Aspecto | Detalle |
|---|---|
| Canal efectivo | **PSD2** (Revolut Bank UAB, sucursal en España con IBAN ES) a través del agregador. La Open Banking API propia de Revolut solo está disponible para socios regulados, así que se usa el agregador. |
| Efectivo | Saldos por divisa (cada *pocket* de divisa aparece como cuenta o sub-cuenta). ⚠️ Validar si las «huchas» y las cuentas remuneradas aparecen en PSD2. |
| Remuneración | Las cuentas remuneradas flexibles son participaciones en **fondos monetarios**: se modelan como posición en fondo (participaciones × VL) si el extracto lo permite, o como efectivo remunerado con su TAE configurada. |
| ETF y acciones | **No hay API.** Revolut no expone las inversiones por PSD2 ni por su API. Vía: **extracto de trading** (CSV o PDF de cuenta de valores, informe de P/L) descargado desde la app. |
| Fondos | Igual que la remuneración: fondos monetarios vía extracto. |
| Secundarios (anticipo) | Movimientos de efectivo por PSD2; operaciones de inversión por extracto CSV. |
| Riesgos | Medio: el formato del CSV puede cambiar; la inversión no es en tiempo real (se compensa revalorizando con precios de mercado, §6). |

**Open Banking API de Revolut ([documentación](https://developer.revolut.com/docs/api/open-banking))**

- **Qué es:** una API estilo Open Banking del Reino Unido (v3.1.0) con cuentas, saldos, transacciones, beneficiarios, domiciliaciones y órdenes permanentes, además de pagos (que la v1 no usaría).
- **Para quién:** solo terceros regulados (*regulated third party provider*). En producción exige un **certificado de transporte OBIE o eIDAS** de una autoridad regulada, que solo se obtiene con licencia: **un particular no puede usarla directamente**.
- **Sandbox:** accesible para probar el formato, pero no devuelve datos reales.
- **Alcance:** solo efectivo, igual que PSD2; no cubre inversiones ni cripto.
- ⚠️ **Cobertura del EEE sin confirmar:** los ejemplos de la documentación son cuentas del Reino Unido en libras.
- **Decisión:** no se integra directamente. Se llega a esa misma API a través del agregador con licencia (Enable Banking), que usa su propio certificado. Su documentación sirve de referencia del modelo de datos.
- **Revolut Business API:** existe aparte, con clave propia, pero es para cuentas de empresa y no aplica a cuentas personales (⚠️ no verificado).

### 3.4 MyInvestor — 🟠 PSD2 + API privada (bien documentada por la comunidad)

MyInvestor no tiene API pública ni SDK, y no consta que ningún agregador de consumo (Fintonic, Finary, Cobee) sincronice su cartera de fondos. Las vías, de más a menos recomendable:

| # | Vía | Qué da | Automatización | Estabilidad | Recomendación |
|---|---|---|---|---|---|
| **A** | **PSD2 vía Redsys** (MyInvestor Banco, antes Andbank España; publica su normativa y un sandbox) | Saldo y movimientos de las cuentas de efectivo | Automática, con consentimiento renovable | 🟢 Alta | ✅ **Efectivo** (⚠️ confirmar en la lista de Enable Banking) |
| **B** | **API privada de la web** (`newapp.myinvestor.es`) | Posición completa: efectivo, fondos, ETF, acciones, planes de pensiones, carteras del *roboadvisor*, aportaciones periódicas, órdenes, plusvalías, movimientos con saldo, remuneración y VL históricos | Desatendida tras un primer login (ver abajo) | 🟠 Media: no documentada, detrás de un WAF (Imperva) | ✅ **Inversiones** |
| **C** | **Documentos en PDF y Excel** de la propia web o app: informe fiscal anual, extracto de cuenta (PDF + Excel de movimientos), posición de valores | Informes y cierres; el fiscal trae rendimientos, ganancias y retenciones | Manual, o por la vía B (`documents`, que descarga los PDF) | 🟢 Alta | ✅ **Respaldo y fase 2** |
| **D** | Agregadores de consumo (Fintonic, Finary) | — | — | — | ❌ No consta soporte para MyInvestor; solo si aparece en su lista de entidades |
| **E** | Entrada manual | Saldos y posiciones a una fecha | Manual | 🟢 | Último recurso |

**Vía B en detalle — [`myinvestor-cli`](https://github.com/jenarvaezg/myinvestor-cli).** Cliente Python **de solo lectura** (ninguna compra, venta, traspaso ni movimiento), mantenido activamente (nov. 2026) y apoyado en la web `newapp.myinvestor.es` v3.134.0. Es la referencia más completa que hay de cualquier proveedor del documento:

- **Cubre todo lo que necesita A&F**, incluidos los datos secundarios:
  - posición y efectivo (con fecha valor de cada producto);
  - cuentas, con TAE y retenciones (`holds`);
  - fondos, ETF y acciones (participaciones, coste, VL, valor, rentabilidad y peso) y planes de pensiones;
  - órdenes, lotes (FIFO) y plusvalías realizadas;
  - traspasos de fondos;
  - movimientos con saldo y fecha, e intereses, dividendos, retenciones y comisiones;
  - histórico de VL de cualquier fondo del catálogo;
  - carteras del *roboadvisor*, comparadas con la composición objetivo;
  - una foto diaria (`snapshot`) con deltas.
- **Morningstar:** el catálogo de fondos y planes trae categoría Morningstar y estrellas, y el comando `xray` descarga la **radiografía en PDF** que genera la web (X-Ray de Morningstar) por cuenta, por plan o por fondo. Eso cubre el requisito de «Documentos».
- **Autenticación (Keycloak):** usuario + contraseña, sin reCAPTCHA desde un dispositivo ya conocido (comprobado el 3/11/2026). El access token dura 15 min y el refresh token 30 min, así que una tarea diaria **siempre** tiene que volver a entrar sola: el CLI lo hace guardando la contraseña (`--remember`). Un dispositivo nuevo puede pedir **código SMS** o **aprobación en la app**, y la lectura de más de unos 90 días de movimientos exige firma (segundo factor).
- **Protección del WAF:** va detrás de Imperva, así que usa las mismas cabeceras que la web, reintenta con *backoff* solo las lecturas (`GET`), y un bloqueo de IP (típico de datacenters) se trata como error reintentable.
- **Limitaciones conocidas:**
  - las transferencias recibidas de otros bancos no traen ordenante;
  - la cartera del *roboadvisor* se ha visto solo vacía;
  - el coste fiscal tras traspasos de planes se reconstruye con solo un año de histórico.
- **Licencia: ninguna.** Sin fichero de licencia, el código es de su autor y no se puede copiar ni incluir como dependencia. Se usa como **documentación de la API observada** (endpoints, cabeceras, flujos de login y firma, formato de `operationRef`) y se **reimplementa** en A&F. La alternativa es pedir al autor que añada una licencia permisiva (MIT), tras lo cual se podría usar como dependencia.

**Finanze** (AGPL) también integra MyInvestor (cuentas, tarjetas, fondos, acciones y ETF, depósitos, carteras, créditos y aportaciones periódicas), pero como el CLI es más completo y está mejor documentado, solo sirve de contraste.

**Combinación recomendada para la v1:**

1. **Efectivo y movimientos de cuentas:** PSD2 (A), diario y sin custodiar contraseña. Si MyInvestor no aparece en Enable Banking, el efectivo se lee también por la vía B (`position`, `accounts`, `movements`).
2. **Inversiones, órdenes y plusvalías:** API privada (B), con un adaptador propio de solo `GET`, reimplementado a partir del CLI y la observación de tu propia sesión. Una ejecución diaria bastaría para el *snapshot*.
3. **Documentos:** el X-Ray de Morningstar y el informe fiscal por la vía B (descarga PDF) o a mano desde *Mi Perfil → Documentación y extractos → Informes fiscales*.
4. **Si la API privada se rompe:** los PDF y Excel de la vía C, más precios por ISIN, mantienen el histórico con un día de retraso.

| Aspecto | Detalle |
|---|---|
| Efectivo | PSD2 (A) o `position`/`accounts` (B). |
| Remuneración | `interest` (B) da el tipo, la TAE y la última liquidación; si no, configuración + contraste con la liquidación de intereses. |
| Fondos, ETF y acciones | `holdings` (B), con `--fiscal` para el coste tras traspasos. |
| Autenticación | DNI + contraseña, y SMS o aprobación en la app en dispositivos nuevos. **A&F tendría que guardar la contraseña** para el re-login diario: es el mayor coste de seguridad de esta vía (cifrada en reposo, nunca en el repositorio). ⚠️ Comprobar si basta un dispositivo registrado con el refresh token. |
| Secundarios (anticipo) | Todo disponible: movimientos, retenciones, órdenes, traspasos y plusvalías. |
| Riesgos | Medios: API no documentada (puede cambiar con cada versión de la web), WAF, términos de uso y custodia de la contraseña. |

### 3.5 BBVA — 🟠 PSD2 + importación o API privada

| Aspecto | Detalle |
|---|---|
| Canal efectivo | **PSD2** a través del agregador (BBVA está entre los principales ASPSP españoles listados por Enable Banking). |
| Efectivo | Cuentas a la vista y tarjetas. |
| Remuneración | Normalmente 0 %; si hay cuenta remunerada, configuración. |
| Fondos, ETF y acciones | Fuera de PSD2. Opciones, por orden: **(a)** importar el extracto o la posición global de valores y fondos (PDF/XLSX descargable desde la banca online) o el informe fiscal anual; **(b)** API privada de la banca online (`bbva.es`), ⚠️ con login y SCA, muy protegida y con alto riesgo de bloqueo. Se recomienda **(a)** para la v1. |
| Secundarios (anticipo) | Movimientos por PSD2. Operaciones de valores y fondos por extracto. |

### 3.6 Santander — 🟠 PSD2 + importación o API privada

| Aspecto | Detalle |
|---|---|
| Canal efectivo | **PSD2** a través del agregador. |
| Efectivo | Cuentas (incluida la *Cuenta Online*) y tarjetas. |
| Fondos, ETF y acciones | Fuera de PSD2. Igual que BBVA: **importar** la posición global, el extracto de valores o fondos y el informe fiscal; la API privada de la banca online queda como opción futura ⚠️. |
| Nota | Si las inversiones se gestionan desde *Openbank* (grupo Santander), es otro ASPSP y otra web: tratarlo como proveedor propio si llega a usarse. |

### 3.7 Abanca — 🟠 PSD2 + importación o API privada

| Aspecto | Detalle |
|---|---|
| Canal efectivo | **PSD2** ⚠️: no aparece en la lista de nodos públicos de Redsys consultada. Confirmar en la lista del agregador (aparece en otros agregadores basados en Enable Banking, como Bilance). |
| Fondos, ETF y acciones | Fuera de PSD2. **Importación** de extractos o informe fiscal; API privada ⚠️ como opción futura. |

---

## 4. Fichas de la segunda fase (resumen)

| Proveedor | Tipo | Efectivo | Inversiones | Canal recomendado | Riesgo |
|---|---|---|---|---|---|
| **Unicaja** | Banco | PSD2 (Redsys) | Fondos y valores: importación | PSD2 + importación | 🟡 |
| **Cajamar** | Banco | PSD2 (Redsys, nodo «Grupo Cajamar») | Importación | PSD2 + importación | 🟡 |
| **ING** | Banco | PSD2 (agregador) | Fondos Naranja y bróker: importación | PSD2 + importación | 🟡 |
| **B100** | Neobanco (Sabadell) | PSD2 (nodo Sabadell) | n/a o importación | PSD2 | 🟢 |
| **Freedom24** | Bróker | API oficial Tradernet | API oficial Tradernet (cartera, posiciones, saldos, P/L) | API oficial: claves pública y privada, firma HMAC-SHA256. Freedom24 ofrece además un servidor MCP oficial. | 🟢 |
| **Indexa Capital** | Roboadvisor | API oficial | API oficial REST v1.6 (`api.indexacapital.com`, JWT en la cabecera `X-AUTH-TOKEN`): cuentas, cartera, rentabilidad | API oficial | 🟢 |
| **Interactive Brokers** | Bróker | Flex Web Service | Flex Query «Open Positions» + «Cash Report» | **Flex Web Service** (token de 6 h a 1 año + ID de consulta; flujo `SendRequest` → `GetStatement`, XML/CSV). No requiere la pasarela de la Client Portal API. Datos del cierre del día anterior: suficiente para el histórico diario. | 🟢 |
| **DEGIRO** | Bróker | API privada | API privada (`degiro-connector`, Python): `Portfolio`, `TotalPortfolio`, informe de efectivo | API privada (login + TOTP) + respaldo CSV (`Portfolio.csv`, `Account.csv`) | 🟠 |
| **Mintos** | P2P / bonos | Exportación | CSV del extracto de cuenta (no exporta impagos ni pérdidas) + snapshot manual del valor | Importación + manual | 🟡 |
| **Urbanitae** | Crowdfunding inmobiliario | — | Sin API conocida: panel web o PDF | Importación o manual; API privada ⚠️ futura | 🟡 |
| **Wecity** | Crowdfunding inmobiliario | — | Igual que Urbanitae | Importación o manual | 🟡 |
| **SEGO** (Finance, Factoring, Venture) | Crowdlending | — | Sin API conocida; exportación desde el panel ⚠️ | Importación o manual | 🟡 |
| **Crescenta** | Capital privado | — | Valoración trimestral (NAV) por informe | Manual o importación PDF | 🟢 (baja frecuencia) |

### Servicios de gastos compartidos y beneficios

| Servicio | Datos útiles | Canal | Notas |
|---|---|---|---|
| **Tricount** (bunq) | Saldos que debo o me deben y gastos compartidos | API privada (backend de bunq, por ingeniería inversa: [`tricount-api`](https://pypi.org/project/tricount-api/), [`tricount-extractor`](https://github.com/wenceslas-sanchez/tricount-extractor)) o exportación a Excel desde la app | Las librerías también permiten escribir: el adaptador debe usar **solo lectura**. Los saldos se modelan como cuentas por cobrar o pagar, no como efectivo. |
| **Cobee** (Pluxee) | Saldo de la tarjeta de beneficios y transacciones | Sin API ni exportación conocidas; solo la pestaña «Transacciones» de la app | Entrada manual o API privada ⚠️ futura. Prioridad baja. |

---

## 4 bis. Criptomonedas

> Las criptomonedas son **transversales**: las ofrecen algunos bancos y brókers de la lista, pero la mayoría de los saldos estarán en *exchanges* o en carteras propias. Esta sección es una primera aproximación; las afirmaciones sobre bancos proceden de prensa especializada y de los documentos de cada entidad, y deben contrastarse con el registro de la CNMV o de ESMA.

### 4 bis.1 Cripto en los bancos y plataformas del alcance

| Proveedor | ¿Ofrece cripto? | Canal de lectura recomendado | Notas |
|---|---|---|---|
| **Trade Republic** | Sí (lista limitada de monedas, dentro de la misma app) | `pytr` (⚠️ no consta en su README que lea cripto: comprobar) + **CSV oficial** (incluye cripto) | Finanze lo integra con soporte de cripto. |
| **Revolut** | Sí (Revolut Crypto y Revolut X) | **Extracto de cripto** (*Cripto → Más → Documentos → Extracto*, Excel o CSV, por activo; las operaciones de Revolut X salen en el mismo extracto) | Terceros indican que no hay API para cuentas personales; no he encontrado documentación de una API de Revolut X (⚠️ comprobar). PSD2 cubre solo el efectivo. |
| **BBVA** | Sí: compraventa y custodia de BTC y ETH (licencia MiCA de marzo de 2025), solo personas físicas con residencia fiscal en España | **Subida manual** (⚠️ no consta extracto descargable ni API) | Comisiones publicadas: 0 % de custodia y 4 % en transferencias. Los criptoactivos no están cubiertos por el fondo de garantía de depósitos. |
| **Santander / Openbank** | Openbank (grupo Santander) tiene licencia MiCA desde julio de 2025 y ofrece compra, venta y custodia de varias monedas | **Subida manual** (⚠️ sin canal conocido) | Banco Santander no aparece con nombre propio en el registro; el servicio es de Openbank, otro ASPSP y otra web. Openbank avisa de que no se pueden traer criptomonedas de otras entidades. |
| **Abanca** | ⚠️ Una fuente la incluye entre los bancos con licencia MiCA, con alta en noviembre de 2026; no verificado | Subida manual | Comprobar en el registro de la CNMV. |
| **Unicaja** | No consta (no aparece con nombre propio en el registro, según una fuente) | — | |
| **DEGIRO** | Sí, desde 2025 y ya en España (≈20 monedas; fuente de terceros) y también ETP de cripto | `degiro-connector` (⚠️ comprobar si expone el saldo cripto) + CSV | Los ETP de cripto tienen ISIN y se leen como los demás ETF. |
| **MyInvestor, ING, B100, Indexa, Freedom24, Trading 212, IBKR** | No consta en las fuentes consultadas (Finanze marca Trading 212 e IBKR sin cripto) | — | Los ETP de cripto que coticen en sus bolsas se tratan como ETF. |

**PSD2 no da cripto.** Los criptoactivos no son una cuenta de pago, así que PSD2 solo expone el efectivo en euros de cada banco. No he encontrado ninguna fuente que lo confirme expresamente: es una inferencia a verificar en la prueba con el agregador.

**Consecuencia:** para los bancos (BBVA, Openbank, Abanca) el único canal realista hoy es la **subida manual** de un extracto o la entrada manual del saldo, hasta que haya API o fichero exportable.

### 4 bis.2 Exchanges y plataformas especializadas

| Plataforma | API | Permiso de solo lectura | Librería (Python) | Notas |
|---|---|---|---|---|
| **Binance** | Sí (spot y futuros) | Clave con solo «lectura» | [`binance-connector`](https://github.com/binance/binance-connector-python) (MIT) | Finanze integra spot y futuros (histórico de transacciones en spot). |
| **Kraken** | Sí | Permisos *Query Funds*, *Query Open Orders & Trades* y *Query Closed Orders & Trades* | `python-kraken-sdk` | Los permisos se eligen al crear la clave en *Ajustes → API*. |
| **Coinbase** | Sí | Permiso *View* (⚠️ comprobar el nombre actual) | [`coinbase-advanced-py`](https://github.com/coinbase/coinbase-advanced-py) (Apache-2.0) | |
| **Bit2Me** (exchange español) | Sí (claves en `account.bit2me.com/api-keys`) | Solo se recomienda activar *Wallets*, *Trading*, *Earn* y *Loans* sin retiradas (⚠️ no consta un permiso «solo saldo») | Ejemplos oficiales sin licencia ([`trading-spot-samples`](https://github.com/bit2me-devs/trading-spot-samples)); rotki la integra | Es el exchange con más usuarios en España. La clave solo se muestra una vez. |
| **Bitpanda** | Sí (una guía de terceros indica claves de solo lectura) | ⚠️ por confirmar | — | Comprobar en la documentación oficial. |
| **Crypto.com, Bitvavo, etc.** | Según el exchange | — | Cubiertos por `ccxt` | Fuera de la primera tanda. |

**Todas las claves se crean con permisos de solo lectura, sin retiradas ni trading, y con restricción por IP si el exchange lo permite.** Una clave de lectura filtrada expone igualmente el saldo y el historial.

### 4 bis.3 Carteras propias (*self-custody*) y on-chain

| Caso | Canal | Notas |
|---|---|---|
| Bitcoin | Direcciones o **xpub** (clave pública extendida) → derivar direcciones y consultar el saldo en un explorador | Con la xpub no se pone en riesgo ningún fondo: es solo lectura. Servicios de pago como CoinStats aceptan xpub; la alternativa gratuita es derivarlas en el propio backend. |
| Ethereum y compatibles (ERC-20, BSC, etc.) | **API multicadena de Etherscan v2** (una clave, parámetro `chainid`) | Finanze la usa para ERC-20 y BSC. |
| Tron (TRC-20) | Explorador de Tron | Finanze lo soporta. |
| DeFi y varias cadenas | **Zerion** (clave gratuita, la usa Finanze) | Para posiciones en protocolos, no solo saldos. |

### 4 bis.4 Herramientas y librerías

| Herramienta | Uso | Licencia · actividad | Encaje |
|---|---|---|---|
| [**`ccxt`**](https://github.com/ccxt/ccxt) | API unificada de más de 100 exchanges: `fetch_balance`, `fetch_my_trades`, `fetch_ticker` (Python, TypeScript y otros) | MIT · 45 000 ⭐ · activo (dic. 2026) | **Capa común recomendada** para los exchanges. Contiene métodos de escritura (`create_order`, `withdraw`): el adaptador solo debe exponer los `fetch_*` y **no debe tener acceso a claves con permisos de escritura**. |
| [**rotki**](https://github.com/rotki/rotki) | Gestor local de cripto con exchanges (incluida Bit2Me), cadenas y fiscalidad | **AGPL-3.0** · activo | Solo como **referencia** (formatos de exportación y APIs); no se copia código. |
| Finanze | Integra Binance, Bitcoin (xpub), Ethereum y ERC-20, Tron y BSC, Zerion y cripto de Trade Republic | AGPL-3.0 | Solo referencia. |
| CryptoCompare, CoinGecko | Precios históricos y actuales | — | Fuente de precios (§6): las criptomonedas no tienen ISIN, se identifican por símbolo o identificador de CoinGecko. |
| Koinly, Waltio, Blockpit, CoinTracking | Fiscalidad | De pago | Documentan los formatos de importación de cada exchange (útiles para escribir los parsers de ficheros). |

### 4 bis.5 Impacto en el diseño

1. **Modelo de datos:** `Instrument.type = "crypto"` con `symbol` y `coingecko_id` en lugar de ISIN; los **ETP de cripto sí tienen ISIN** y se tratan como ETF. En la Cartera, las criptomonedas van en **«Alternativos»**.
2. **Nuevo canal `exchange-api`** (o subtipo de `official-api`): claves de solo lectura, que pueden revocarse. Es el canal más limpio de todo el documento: oficial, de solo lectura por permisos y sin custodiar contraseñas.
3. **Nuevo canal `onchain`:** direcciones públicas y xpub; no requiere credenciales.
4. **El respaldo manual universal** (§2.4) se aplica también a cripto: extractos de Revolut, CSV de Trade Republic, etc.
5. **Custodia y fiscalidad:** conviene guardar en cada saldo **quién lo custodia y en qué jurisdicción** (`custodian`, `custody_country`). Los residentes en España con criptoactivos custodiados por terceros **en el extranjero** deben informar de ellos en el **modelo 721** si superan 50 000 € a 31 de diciembre; la autocustodia queda fuera, según la AEAT. Desde enero de 2026, la **DAC8** obliga a los proveedores a reportar a Hacienda. Las ganancias tributan en el IRPF. El cálculo de plusvalías cripto (método FIFO) queda para la fase 2.
6. **Volatilidad y cotización:** el valor se recalcula con precios de mercado (24/7): el *snapshot* diario debe fijar una hora de corte (por ejemplo, 00:00 UTC).

### 4 bis.6 Pruebas técnicas

- [ ] Comprobar en el registro de la CNMV qué entidades de tu lista tienen licencia MiCA (Abanca, Unicaja, MyInvestor).
- [ ] Identificar dónde tienes hoy cripto (Trade Republic, Revolut, BBVA, un exchange, cartera propia) para priorizar los canales.
- [ ] Revolut: exportar el extracto de cripto y fijar el formato; comprobar si existe API de Revolut X.
- [ ] Trade Republic: ver si `pytr` devuelve el saldo cripto o si hay que reconstruirlo desde el CSV.
- [ ] BBVA y Openbank: comprobar si la app permite descargar el extracto de la posición cripto.
- [ ] Exchanges que uses: crear clave de solo lectura y probar `ccxt` (`fetch_balance`, `fetch_my_trades`).

---

## 5. Remuneración del efectivo

Ningún canal estudiado da el tipo de interés como dato estructurado. Se propone lo siguiente:

1. **Configuración por cuenta:** `interestRate` (TIN/TAE), `rateType` (fijo o variable), `validFrom` y `cap` (saldo máximo remunerado). Se edita desde la interfaz.
2. **Contraste:** el clasificador de movimientos (fase 2) detecta los abonos de intereses y calcula la **TAE efectiva** de cada periodo para avisar si difiere de la configurada.
3. **Fondos monetarios** (Revolut, Trade Republic, MyInvestor): se tratan como **posición en fondo**, no como efectivo remunerado, si el proveedor da participaciones y VL.

---

## 6. Fuentes de precios y referencia de instrumentos

Hacen falta cuando el canal da cantidades pero no valor de mercado (importaciones, Trade Republic, entrada manual) y para el histórico diario.

| Necesidad | Opciones | Notas |
|---|---|---|
| Identificar un ISIN (ticker, mercado, tipo) | **OpenFIGI** (gratuita, con clave) | Normaliza los ISIN que dan los proveedores. |
| Cotización de ETF y acciones | EODHD, Twelve Data, Financial Modeling Prep (de pago, con plan gratuito limitado); Yahoo Finance (no oficial) | Basta con el cierre diario; el tiempo real solo en la vista activa. |
| VL de fondos | EODHD (tiene fondos UCITS por ISIN), FT Markets, la web de la gestora; Morningstar (sin API pública gratuita) | El VL de los fondos se publica con 1 o 2 días de retraso: el histórico debe guardar la **fecha del VL**, no solo la del snapshot. |
| Riesgo (escala SRI 1-7) y categoría | KID/PRIIPs del fondo o ETF; ficha de MyInvestor | Necesario para la columna «Riesgo» de la Cartera. Se carga como dato de referencia del instrumento. |
| Divisas | API del BCE (tipos de referencia diarios, gratuita) | Conversión a EUR del patrimonio neto. |

---

## 7. Implicaciones legales y de seguridad

- **Uso personal (v1):** leer las cuentas propias mediante un AISP regulado (Enable Banking) y APIs oficiales con clave propia no plantea problemas. Las APIs privadas son una **zona gris contractual**: decisión consciente del titular, documentada en el adaptador, con posibilidad de desactivarlo.
- **Multiusuario (después):** dar servicio AIS a terceros es actividad regulada por PSD2. Hay dos vías: **(a)** registro como AISP en el Banco de España, o **(b)** operar bajo la licencia de un agregador mediante contrato (modelo agente o *licence-as-a-service*). Lo realista es **(b)**. Las APIs privadas con credenciales de terceros **no deben ofrecerse a otros usuarios** sin revisión legal; para ellos, la vía es importación más APIs oficiales.
- **Custodia de secretos:**
  - Claves de API, tokens de refresco y sesiones cifrados en reposo (cifrado de sobre con KMS o, en local, el llavero del sistema).
  - Nunca en el repositorio, en `.env` versionados ni en registros.
  - Se guardan **tokens de sesión, no contraseñas**, siempre que el proveedor lo permita.
- **Solo lectura por diseño:** cuando el proveedor permite ámbitos, se piden solo los de lectura. En las APIs privadas, el adaptador **solo implementa métodos `GET` o suscripciones de lectura**: los métodos de escritura no existen en el código.
- **Límites de peticiones y PSD2:** respetar los límites (T212: 1 petición/s; PSD2: 4 consultas al día por cuenta sin el usuario presente). Usar caché y sincronizaciones programadas.

---

## 8. Consecuencias para el diseño (entrada para las fases 3 y 4)

1. **Un adaptador por proveedor y canal**, con un manifiesto de capacidades definido como esquema Pydantic:
   ```python
   from typing import Literal, Protocol
   from pydantic import BaseModel, ConfigDict

   Channel = Literal["official-api", "psd2", "private-api", "file-import", "manual"]
   Capability = Literal[
       "cash",
       "cash_interest",
       "funds",
       "etfs",
       "stocks",
       "transactions",
       "orders",
       "documents",
   ]
   AuthKind = Literal["api_key", "oauth_consent", "session_with_2fa", "none"]


   class ProviderAdapterManifest(BaseModel):
       model_config = ConfigDict(frozen=True)

       provider_id: str  # "trading212", "myinvestor", …
       channel: Channel
       capabilities: frozenset[Capability]
       auth: AuthKind
       realtime: bool  # si admite lectura bajo demanda
       file_formats: frozenset[str] = (
           frozenset()
       )  # respaldo manual: {"csv", "xlsx", "pdf"}
       read_only: Literal[True] = True  # invariante de la v1


   class ProviderAdapter(Protocol):
       manifest: ProviderAdapterManifest

       async def get_cash(self, conn: "Connection") -> list["CashBalance"]: ...
       async def get_positions(self, conn: "Connection") -> list["Position"]: ...
   ```
   Un mismo proveedor combina varios adaptadores (p. ej., MyInvestor = `psd2` para el efectivo + `private-api` para las inversiones), y el servicio **fusiona y deduplica** por cuenta o ISIN.
2. **Modelo canónico mínimo** (lo concretará la fase 3): `Provider`, `Connection` (credenciales y estado del consentimiento), `Account` (efectivo, divisa, remuneración), `Instrument` (ISIN, tipo, clase de activo, riesgo), `Position` (cantidad, coste medio, precio, fecha del precio, valor) y `Snapshot` diario.
3. **Estado de la conexión como dato de primera clase:** `ok`, `needs-reauth` (2FA o consentimiento caducado), `degraded` (usando importación de respaldo) o `error`. El panel de notificaciones del frontend lo mostrará.
4. **Respaldo manual universal:** cada proveedor declara en su manifiesto qué formatos de fichero acepta (`file_formats`). Si el canal automático pasa a `degraded` o `error`, la interfaz ofrece subir el fichero; el servicio deduplica contra lo ya leído y marca la fuente de cada dato (`source = official-api | psd2 | private-api | file-import | manual`) para poder auditar su procedencia.
5. **Sincronización:** un trabajo diario crea el snapshot (APScheduler o ARQ) y la lectura bajo demanda refresca solo los canales `realtime`. La importación de ficheros alimenta el mismo modelo con su fecha de valor.
6. **Contrato con el frontend:**
   - Los esquemas Pydantic de entrada y salida de cada endpoint (`response_model`) son la **única fuente de verdad**.
   - FastAPI publica la OpenAPI a partir de ellos.
   - El frontend (Next.js + TypeScript) genera desde esa especificación su cliente tipado y los esquemas **Zod** (p. ej. con `orval` o `@hey-api/openapi-ts`). Así los tipos no se desincronizan entre lenguajes.
7. **Capas en FastAPI:**
   - **Controladores:** `routers` (solo `GET` en la v1).
   - **Servicios:** lógica de negocio (agregación, fusión de adaptadores, rentabilidades).
   - **Repositorios:** persistencia con SQLAlchemy 2.0 (modelos ORM separados de los esquemas Pydantic).
   - **Adaptadores:** un módulo por proveedor y canal.

---

## 9. Pruebas técnicas pendientes (*spikes*)

Por orden de prioridad para la v1:

- [ ] **Enable Banking:** alta en modo restringido; vincular BBVA, Santander, Abanca, MyInvestor y Revolut (y comprobar Trade Republic). Anotar qué cuentas y sub-cuentas aparecen y la duración real del consentimiento.
- [ ] **Trading 212:** clave con ámbitos de solo lectura; leer efectivo, posiciones y metadatos de instrumentos.
- [ ] **MyInvestor:** ejecutar `myinvestor-cli` (solo para observar, con tu propia cuenta) y contrastar con un HAR de tu sesión; documentar endpoints, auth (Keycloak), firma y re-login; comprobar si el refresh token permite evitar guardar la contraseña; confirmar si MyInvestor aparece en Enable Banking; descargar el X-Ray y el informe fiscal.
- [ ] **Trade Republic:** probar `pytr` con tu cuenta (login, 2FA, duración y renovación de la sesión, posiciones y efectivo); exportar el CSV de transacciones, fijar columnas y tipos, y validar la reconstrucción de posiciones frente a `pytr` y a la app; comprobar el efectivo por PSD2.
- [ ] **Revolut:** descargar el extracto de trading (CSV/PDF) y el de cuentas remuneradas; definir el parser.
- [ ] **BBVA, Santander y Abanca:** descargar la posición global y los extractos de valores y fondos; decidir el formato a parsear (XLSX mejor que PDF).
- [ ] **Criptomonedas:** las pruebas de §4 bis.6.
- [ ] **Precios:** elegir proveedor (EODHD frente a alternativas) y comprobar la cobertura de VL de los fondos que tengo por ISIN.

---

## 10. Fuentes

- Trading 212 Public API: <https://docs.trading212.com/> · <https://docs.trading212.com/api/positions.md> · <https://docs.trading212.com/api/account-data.md>
- Trade Republic, exportación CSV oficial: <https://x.com/traderepublic/status/2054197402664394967> · <https://acutic.io/blog/trade-republic-csv-export> · <https://forum.portfolio-performance.info/t/import-trade-republic-csv-transaktionsexport/39126>
- Trade Republic PSD2 (TPP API Guide): <https://assets.traderepublic.com/assets/files/TPP_API_Guide_v2.pdf> · <https://openbankingtracker.com/provider/trade-republic>
- Parqet Autosync con Trade Republic: <https://www.parqet.com/en/blog/trade-republic-neuer-autosync>
- Trade Republic (no oficial): <https://github.com/pytr-org/pytr> · <https://pypi.org/project/traderepublic-sync/> · <https://npmjs.com/package/trade-republic-sdk>
- Revolut Open Banking: <https://developer.revolut.com/docs/open-banking/open-banking-api> · comunidad Emma sobre acciones de Revolut: <https://community.emma-app.com/t/revolut-stocks-integration/5971>
- MyInvestor PSD2: <https://myinvestor.es/legal/normativa-psd2> · X-Ray Morningstar: <https://myinvestor.es/inversion/>
- MyInvestor, cliente no oficial de solo lectura: <https://github.com/jenarvaezg/myinvestor-cli> · documentos e informes fiscales (guía de terceros): <https://www.allinvestview.com/es/impuestos-myinvestor/> · compatibilidad con Fintonic (blog): <https://finantres.com/?p=419600>
- Redsys PSD2 Hub: <https://redsys.es/en/psd2.html> · nodos: <https://market.apis-i.redsys.es/psd2/xs2a/nodos/grupocajamar>
- Enable Banking, particularidades de España: <https://enablebanking.com/docs/markets/es/> · panorama de proveedores: <https://enablebanking.com/blog/the-open-banking-provider-landscape-in-europe-what-to-know-before-you-choose>
- Comparativas de agregadores: <https://www.openbankingtracker.com/gocardless> · <https://www.openbankingtracker.com/api-aggregators/tink> · <https://dev.to/johnfrandsen/the-cheapest-open-banking-apis-for-small-businesses-and-indie-builders-in-2026-5cab>
- Cobertura de Bilance (Enable Banking) en España: <https://www.bilanceapp.com/banks/spain>
- Interactive Brokers Flex Web Service: <https://www.interactivebrokers.com/campus/ibkr-api-page/flex-web-service> · <https://www.interactivebrokers.com/docs/web-api/flex-web-service/client-portal-configuration/enable-and-create-access-token>
- Indexa Capital API v1.6: <https://indexacapital.com/es/esp/api-rest-v1>
- Freedom24 / Tradernet: <https://www.financemagnates.com/forex/freedom24-brings-ai-access-to-tradernet-as-thinkmarkets-ctrader-adopt-mcp/> · <https://mcpservers.org/servers/verbart/tradernet-mcp-server>
- DEGIRO (no oficial): <https://pypi.org/project/degiro-connector>
- Mintos (exportación CSV): <https://p2pdash.pages.dev/platforms/mintos>
- Tricount (no oficial): <https://pypi.org/project/tricount-api/0.1.1/> · <https://github.com/wenceslas-sanchez/tricount-extractor>
- Cobee / Pluxee: <https://www.pluxee.mx/helpcenter/consumidores-cobee/visualizar-compras-transacciones/>
- Criptomonedas (§4 bis): BBVA, contrato y tarifas de criptoactivos <https://www.bbva.es/content/dam/public-web/bbvaes/documents/legal/criptoactivos/Contrato-cripto.pdf> · bancos con licencia MiCA <https://www.criptonoticias.com/regulacion/bancos-espana-mica-criptomonedas/> · <https://hokenfi.com/bancos-licencia-mica-espana-bbva-caixabank-cecabank-openbank-renta4-kutxabank/> · Revolut, extracto de cripto <https://help.revolut.com/en-AU/help/profile-and-plan/managing-my-account/cryptocurrency-statement> · Kraken, permisos de claves <https://docs.kraken.com/exchange/guides/rest/api-keys> · Bit2Me <https://github.com/bit2me-devs/trading-spot-samples> · <https://rotki.com/integrations/bit2me> · `ccxt` <https://github.com/ccxt/ccxt> · Etherscan multicadena <https://kb.etherscan.com/multichain-porfolio-tracker-api> · modelo 721 <https://www.ocu.org/inversiones/fiscalidad-y-derechos/impuestos/articulos/2026/03/criptomonedas-en-el-extranjero-hasta-el-31-de-marzo-para-presentar-el-modelo-721>
- Librerías (§2.5): <https://github.com/finanze/finanze> · <https://github.com/jenarvaezg/myinvestor-cli> · <https://github.com/bennycode/trading212-api> · <https://github.com/icastillejogomez/degiro-api> · <https://github.com/chavithra/degiro-connector> · <https://github.com/csingley/ibflex> · <https://pypi.org/project/tradernet-sdk/> · <https://github.com/enablebanking/enablebanking-api-samples> · <https://pypi.org/project/enablebanking-api> · <https://pypi.org/project/mintospy> · <https://github.com/laur89/revolut-py> · <https://github.com/bankscrap/bankscrap>
