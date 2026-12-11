# Fase 2 — Datos secundarios: cómo exponer la información

> **Alcance:** movimientos, retenciones, órdenes, ganancias y pérdidas, y resumen Morningstar. Parte de los canales ya elegidos en la [fase 1](fase-1-fuentes-de-datos-principales.md) (no se repite su análisis). Todo es de **solo lectura**.
> **Fecha:** diciembre de 2026. Lo marcado con ⚠️ es una hipótesis que hay que comprobar con una prueba técnica (§10).

---

## 1. Resumen ejecutivo

- **Movimientos de efectivo:** los da PSD2 para casi todos los bancos. Es el dato secundario más fácil y con menos riesgo.
- **Órdenes y operaciones de inversión:** dependen del proveedor. Trading 212 las da por API oficial, Trade Republic por `pytr` (línea de tiempo) y MyInvestor por su API privada. Para BBVA, Santander y Abanca solo hay ficheros.
- **Retenciones:** casi nunca son un dato propio. Aparecen como **líneas dentro del movimiento o del evento** (dividendo bruto, retención, neto), o solo en el **informe fiscal anual**. Hay que extraerlas y modelarlas aparte.
- **Ganancias y pérdidas:** solo MyInvestor las da ya calculadas. Para el resto las **calcula A&F** con el método FIFO a partir de las órdenes, y se contrastan con el informe fiscal cuando exista.
- **Morningstar:** no hay API gratuita oficial. La vía realista es el **PDF X-Ray de MyInvestor** (documento) y, como complemento, datos públicos (categoría, estrellas) de fuentes no oficiales con riesgo legal.
- **Criptomonedas (§8):** casi ningún banco da API ni fichero (BBVA y Openbank las ofrecen, sin canal de lectura conocido), así que el canal es la **subida manual**. Los *exchanges* ofrecen API con claves de solo lectura, unificadas con `ccxt`; las carteras propias se leen on-chain.
- **Principio:** el dato secundario sigue las mismas reglas que el principal (canal, `source`, idempotencia, subida manual como respaldo universal).

### Matriz proveedor × dato (primera tanda)

| Proveedor | Movimientos | Órdenes | Retenciones | Ganancias y pérdidas | Morningstar |
|---|---|---|---|---|---|
| **Trading 212** | 🟢 API oficial (`transactions`, `dividends`) | 🟢 API oficial (`history/orders`) | 🟡 ⚠️ en el dividendo; sin Hacienda española | 🟠 cálculo propio | — |
| **Trade Republic** | 🟢 PSD2 (efectivo) + `pytr` | 🟢 `pytr` (línea de tiempo) | 🟡 impuestos y comisiones en el evento (`pytr` los lee) | 🟠 cálculo propio | — |
| **Revolut** | 🟢 PSD2 (efectivo) | 🟠 extracto CSV | 🟠 extracto | 🟠 cálculo propio | — |
| **MyInvestor** | 🟢 PSD2 + API privada | 🟢 API privada | 🟢 API privada | 🟢 ya calculadas (lotes FIFO) | 🟢 X-Ray PDF |
| **BBVA** | 🟢 PSD2 | 🟠 fichero | 🟠 fichero / informe fiscal | 🟠 cálculo propio | — |
| **Santander** | 🟢 PSD2 | 🟠 fichero | 🟠 fichero / informe fiscal | 🟠 cálculo propio | — |
| **Abanca** | 🟢 PSD2 ⚠️ | 🟠 fichero | 🟠 fichero / informe fiscal | 🟠 cálculo propio | — |

🟢 disponible · 🟡 parcial · 🟠 requiere fichero o cálculo propio.

---

## 2. Modelo canónico (esquemas Pydantic)

Todos los canales devuelven los mismos modelos. Importes siempre `Decimal` con su moneda; fechas en UTC con **fecha de operación** y **fecha valor** por separado.

| Modelo | Campos clave |
|---|---|
| `CashMovement` | `account_id`, `booking_date`, `value_date`, `amount`, `currency`, `balance_after` (opcional), `concept`, `counterparty` (opcional), `category` (opcional), `kind` (`transfer`, `card`, `interest`, `dividend`, `fee`, `tax`, `other`), `status` (`booked`, `pending`), `source`, `external_id` |
| `Order` | `provider`, `instrument` (ISIN o símbolo), `side` (`buy`, `sell`, `transfer-in`, `transfer-out`), `kind` (`market`, `limit`, `savings-plan`, `fund-switch`), `status` (`completed`, `in-progress`, `cancelled`), `quantity`, `price`, `fees`, `taxes`, `gross`, `net`, `executed_at`, `settled_at`, `source`, `external_id` |
| `TaxWithholding` | `movement_or_order_id`, `kind` (`dividend`, `interest`, `capital-gain`, `other`), `gross`, `withheld`, `currency`, `country` (origen), `rate` (opcional) |
| `RealizedGain` | `instrument`, `sell_order_id`, `lots` (lista de `{buy_order_id, quantity, cost, proceeds}`), `gain`, `currency`, `method` (`provider` o `computed-fifo`), `computed_at` |
| `Document` | `provider`, `kind` (`morningstar-xray`, `tax-report`, `statement`), `period`, `file_ref`, `source` |

**Reglas comunes**
1. **Identidad:** `external_id` del proveedor cuando existe; si no, clave natural `(proveedor, cuenta, fecha, importe, concepto normalizado, ordinal)`. Es lo que hace idempotentes las cargas.
2. **Una operación, varios movimientos:** una compra genera una orden y un movimiento de efectivo. Se enlazan por `order_id` para no contarla dos veces.
3. **Traspasos entre cuentas propias:** se detectan (importe opuesto, fechas cercanas, IBAN propio) y se marcan `kind = transfer` para no inflar ingresos ni gastos.
4. **Pendiente → contabilizado:** un movimiento `pending` se sustituye por su versión `booked` cuando cambia de estado, sin duplicar.

---

## 3. Movimientos

### 3.1 PSD2 (bancos y neobancos)

- **Datos:** movimientos de cuentas de pago, contabilizados y pendientes, con importe, fecha, concepto y, según el banco, contraparte y código de operación (`bankTransactionCode`, información de remesa estructurada o no).
- **Saldo tras movimiento:** no es obligatorio en PSD2. Si el banco no lo da, A&F lo **reconstruye** a partir del saldo actual y los movimientos, y lo contrasta con el saldo contabilizado.
- **Histórico:** muchos bancos limitan la consulta a **90 días sin autenticación fuerte** y a unos 12–24 meses con ella. ⚠️ Hay que medirlo por banco. El historial anterior se completa con fichero.
- **Variabilidad:** los conceptos y campos cambian por banco, incluso con el mismo agregador. Se necesita una capa de **normalización por banco** (reglas de limpieza del concepto y detección de intereses y comisiones).
- ⚠️ Enable Banking declara un esquema armonizado de transacciones; falta comprobar cómo mapea la información de remesa y el código de operación para cada banco de la lista.

### 3.2 Por proveedor

| Proveedor | Cómo se obtienen | Notas |
|---|---|---|
| **Trading 212** | API oficial: `GET /equity/history/transactions` (ingresos, retiradas, intereses) y `GET /history/dividends`; exportación CSV asíncrona (`POST /equity/history/exports`) | Límites de 6 peticiones por minuto y paginación por cursor. Solo cuentas Invest y Stocks ISA. |
| **Trade Republic** | PSD2 para el efectivo; `pytr` para el resto (`timelineTransactions`, `timelineActivityLog`); CSV oficial como respaldo | `pytr export_transactions` y `dl_docs` generan CSV y JSON de eventos. |
| **Revolut** | PSD2 para el efectivo; extracto CSV para el trading | Los *pockets* de divisa pueden aparecer como cuentas distintas. |
| **MyInvestor** | PSD2 para el efectivo; API privada con saldo, fecha, intereses, dividendos, retenciones y comisiones | Es la fuente más completa. |
| **BBVA, Santander, Abanca** | PSD2; fichero de movimientos (Excel o CSV) para el histórico | Cada banco con su formato. |

---

## 4. Órdenes (transferencia, compra y venta, en curso o completadas)

| Proveedor | Canal | Estados que expone | Observaciones |
|---|---|---|---|
| **Trading 212** | API oficial: `GET /equity/history/orders` (histórico) y órdenes pendientes | Completadas, canceladas, pendientes | ⚠️ Un hilo de la comunidad indica que el histórico omite órdenes frente al CSV y que la cantidad ejecutada llega nula en algunas de mercado. Hay que **contrastar siempre con el CSV**. |
| **Trade Republic** | `pytr`: `orders` (en curso), `timeline` y `timelineDetail` (completadas), `savingsPlans` | En curso y completadas | Los impuestos y comisiones salen de los detalles del evento. |
| **MyInvestor** | API privada (`orders`, traspasos entre fondos) | En curso y completadas | Incluye traspasos de fondos y aportaciones periódicas. |
| **Revolut** | Extracto de trading (CSV) | Solo completadas | Sin órdenes en curso. |
| **BBVA, Santander, Abanca** | Extracto o informe de valores | Solo completadas | Las órdenes en curso no son accesibles. |

**Consecuencia para la pantalla «Operaciones»:** las órdenes **en curso** solo están disponibles en Trading 212, Trade Republic y MyInvestor. Para el resto la pantalla mostrará solo lo completado y lo indicará con la etiqueta del canal.

---

## 5. Retenciones

Qué son aquí: impuestos retenidos en origen o por la entidad sobre dividendos, intereses y, a veces, otras rentas.

- **Dónde aparecen:**
  1. Como **línea del evento** (dividendo bruto, retención, neto): Trade Republic (`pytr` extrae «Steuer» e impuestos del detalle), Trading 212 (dividendos) y MyInvestor (campo propio).
  2. Como **movimiento de efectivo** separado, con concepto «retención» o similar (bancos por PSD2). Se detecta por reglas.
  3. En el **informe fiscal anual** de la entidad (MyInvestor y los bancos españoles), que es la fuente más fiable para el cierre.
- **Reglas fiscales útiles (⚠️ verificar tipos vigentes en la AEAT antes de usarlas):**
  - Dividendos e intereses en España: retención del **19 %**; tributan en la **base del ahorro** (tipos de entre el 19 % y el 30 %, según tramos).
  - La **venta** de acciones y fondos **no lleva retención**: la ganancia se declara.
  - El **traspaso entre fondos** no tributa y difiere la ganancia.
  - Los dividendos extranjeros llevan retención en origen, que puede deducirse con límites. Las plataformas extranjeras (Trade Republic, Trading 212, Revolut) **no aplican la retención española**: la declaración es responsabilidad del usuario.
- **Modelo:** `TaxWithholding` con `gross`, `withheld`, país de origen y tipo efectivo. Se guarda siempre bruto y neto, para poder reconstruir el rendimiento.
- **Contraste:** al cerrar el año, el total de retenciones de A&F se compara con el informe fiscal de cada entidad; la diferencia se muestra como aviso.

---

## 6. Ganancias y pérdidas

### 6.1 Quién las calcula

| Origen | Cuándo | Fiabilidad |
|---|---|---|
| **El proveedor** | MyInvestor (lotes FIFO y plusvalías realizadas por API) | Alta, pero propia de cada entidad |
| **A&F** (`computed-fifo`) | Trading 212, Trade Republic, Revolut, BBVA, Santander, Abanca | Depende de tener **todo el historial de órdenes** |
| **Informe fiscal anual** | Cierre del año, si la entidad lo emite | Es la referencia para contrastar |

### 6.2 Reglas del cálculo propio (⚠️ revisar con un asesor antes de usarlo para declarar)

1. **Método FIFO:** al vender, se consumen los lotes más antiguos de **cada valor** (por ISIN y por conjunto de cuentas del mismo titular, no por cuenta). La CNMV lo indica como criterio de antigüedad.
2. **Coste:** precio de compra + comisiones y gastos; el valor de venta se reduce por las comisiones.
3. **Divisas:** cada operación se convierte a euros con el **tipo de cambio de su fecha** (BCE, §6 de la fase 1).
4. **Traspasos de fondos:** no realizan ganancia; el lote conserva su coste y antigüedad.
5. **Regla de los dos meses** (recompra de valores homogéneos que bloquea la pérdida), de **un año** si no cotizan: ⚠️ no he podido verificarlo en las fuentes consultadas; hay que contrastarlo en la normativa antes de implementarlo. Mientras tanto, la pérdida se marca como **«posible pérdida diferida»** sin aplicarla.
6. **Splits, ampliaciones y fusiones:** requieren eventos corporativos. Sin ellos, el cálculo puede ser incorrecto. Se registran como `corporate-action` y se avisa cuando falten.
7. **Criptomonedas:** FIFO por activo, igual que en la sección de criptomonedas (§8). ⚠️ El tratamiento exacto queda para una revisión fiscal posterior.

### 6.3 Limitaciones declaradas en la aplicación

- **A&F no es asesoramiento fiscal.** Las cifras son informativas; la fuente oficial es el informe fiscal de la entidad.
- Si faltan órdenes anteriores (historial incompleto), el cálculo se marca `incomplete` y no se muestra como cierre.

---

## 7. Resumen Morningstar

El encargo original pide, en la pantalla **Documentos**, «solo el resumen de Morningstar». Opciones:

| Opción | Qué da | Legal y coste | Encaje |
|---|---|---|---|
| **X-Ray PDF de MyInvestor** (`myinvestor-cli xray`) | La radiografía de Morningstar que genera la propia web, por cuenta, plan o fondo | La descarga el propio cliente; uso personal | 🟢 **Recomendada.** Se guarda como `Document` (`morningstar-xray`) con fecha. |
| **Datos públicos de Morningstar** (categoría, estrellas, holdings) con [`mstarpy`](https://github.com/Mael-J/mstarpy) | Datos de fondos y acciones | No oficial, no afiliada; las condiciones de uso no están claras; desde la v10 necesita sesión con Selenium y Chrome | 🟠 Solo como complemento y con riesgo legal. |
| **`morningstar_data` (oficial)** | Datos de Morningstar con licencia | Requiere contrato con Morningstar | 🔴 Fuera de la v1. |
| **Cálculo propio** (distribución por tipo de activo, región, divisa) | Una radiografía básica de la cartera a partir de las posiciones | Sin dependencia externa | 🟡 Útil como sustituto parcial, sin valor «Morningstar». |

**Decisión propuesta:** en la v1, la pantalla Documentos muestra el X-Ray de MyInvestor (cuando exista) y el cálculo propio como resumen para el resto. Los datos de `mstarpy` quedan fuera salvo que se resuelva su licencia.

---

## 8. Criptomonedas

> Las criptomonedas son **transversales** (aquí se tratan los saldos y los movimientos, como en las demás secciones): las ofrecen algunos bancos y brókers de la lista, pero la mayoría de los saldos estarán en *exchanges* o en carteras propias. Esta sección es una primera aproximación; las afirmaciones sobre bancos proceden de prensa especializada y de los documentos de cada entidad, y deben contrastarse con el registro de la CNMV o de ESMA.

### 8.1 Cripto en los bancos y plataformas del alcance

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

### 8.2 Exchanges y plataformas especializadas

| Plataforma | API | Permiso de solo lectura | Librería (Python) | Notas |
|---|---|---|---|---|
| **Binance** | Sí (spot y futuros) | Clave con solo «lectura» | [`binance-connector`](https://github.com/binance/binance-connector-python) (MIT) | Finanze integra spot y futuros (histórico de transacciones en spot). |
| **Kraken** | Sí | Permisos *Query Funds*, *Query Open Orders & Trades* y *Query Closed Orders & Trades* | `python-kraken-sdk` | Los permisos se eligen al crear la clave en *Ajustes → API*. |
| **Coinbase** | Sí | Permiso *View* (⚠️ comprobar el nombre actual) | [`coinbase-advanced-py`](https://github.com/coinbase/coinbase-advanced-py) (Apache-2.0) | |
| **Bit2Me** (exchange español) | Sí (claves en `account.bit2me.com/api-keys`) | Solo se recomienda activar *Wallets*, *Trading*, *Earn* y *Loans* sin retiradas (⚠️ no consta un permiso «solo saldo») | Ejemplos oficiales sin licencia ([`trading-spot-samples`](https://github.com/bit2me-devs/trading-spot-samples)); rotki la integra | Es el exchange con más usuarios en España. La clave solo se muestra una vez. |
| **Bitpanda** | Sí (una guía de terceros indica claves de solo lectura) | ⚠️ por confirmar | — | Comprobar en la documentación oficial. |
| **Crypto.com, Bitvavo, etc.** | Según el exchange | — | Cubiertos por `ccxt` | Fuera de la primera tanda. |

**Todas las claves se crean con permisos de solo lectura, sin retiradas ni trading, y con restricción por IP si el exchange lo permite.** Una clave de lectura filtrada expone igualmente el saldo y el historial.

### 8.3 Carteras propias (*self-custody*) y on-chain

| Caso | Canal | Notas |
|---|---|---|
| Bitcoin | Direcciones o **xpub** (clave pública extendida) → derivar direcciones y consultar el saldo en un explorador | Con la xpub no se pone en riesgo ningún fondo: es solo lectura. Servicios de pago como CoinStats aceptan xpub; la alternativa gratuita es derivarlas en el propio backend. |
| Ethereum y compatibles (ERC-20, BSC, etc.) | **API multicadena de Etherscan v2** (una clave, parámetro `chainid`) | Finanze la usa para ERC-20 y BSC. |
| Tron (TRC-20) | Explorador de Tron | Finanze lo soporta. |
| DeFi y varias cadenas | **Zerion** (clave gratuita, la usa Finanze) | Para posiciones en protocolos, no solo saldos. |

### 8.4 Herramientas y librerías

| Herramienta | Uso | Licencia · actividad | Encaje |
|---|---|---|---|
| [**`ccxt`**](https://github.com/ccxt/ccxt) | API unificada de más de 100 exchanges: `fetch_balance`, `fetch_my_trades`, `fetch_ticker` (Python, TypeScript y otros) | MIT · 45 000 ⭐ · activo (dic. 2026) | **Capa común recomendada** para los exchanges. Contiene métodos de escritura (`create_order`, `withdraw`): el adaptador solo debe exponer los `fetch_*` y **no debe tener acceso a claves con permisos de escritura**. |
| [**rotki**](https://github.com/rotki/rotki) | Gestor local de cripto con exchanges (incluida Bit2Me), cadenas y fiscalidad | **AGPL-3.0** · activo | Solo como **referencia** (formatos de exportación y APIs); no se copia código. |
| Finanze | Integra Binance, Bitcoin (xpub), Ethereum y ERC-20, Tron y BSC, Zerion y cripto de Trade Republic | AGPL-3.0 | Solo referencia. |
| CryptoCompare, CoinGecko | Precios históricos y actuales | — | Fuente de precios (fase 1, §6): las criptomonedas no tienen ISIN, se identifican por símbolo o identificador de CoinGecko. |
| Koinly, Waltio, Blockpit, CoinTracking | Fiscalidad | De pago | Documentan los formatos de importación de cada exchange (útiles para escribir los parsers de ficheros). |

### 8.5 Impacto en el diseño

1. **Modelo de datos:** `Instrument.type = "crypto"` con `symbol` y `coingecko_id` en lugar de ISIN; los **ETP de cripto sí tienen ISIN** y se tratan como ETF. En la Cartera, las criptomonedas van en **«Alternativos»**.
2. **Nuevo canal `exchange-api`** (o subtipo de `official-api`): claves de solo lectura, que pueden revocarse. Es el canal más limpio de todo el documento: oficial, de solo lectura por permisos y sin custodiar contraseñas.
3. **Nuevo canal `onchain`:** direcciones públicas y xpub; no requiere credenciales.
4. **El respaldo manual universal** (fase 1, §2.4) se aplica también a cripto: extractos de Revolut, CSV de Trade Republic, etc.
5. **Custodia y fiscalidad:** conviene guardar en cada saldo **quién lo custodia y en qué jurisdicción** (`custodian`, `custody_country`). Los residentes en España con criptoactivos custodiados por terceros **en el extranjero** deben informar de ellos en el **modelo 721** si superan 50 000 € a 31 de diciembre; la autocustodia queda fuera, según la AEAT. Desde enero de 2026, la **DAC8** obliga a los proveedores a reportar a Hacienda. Las ganancias tributan en el IRPF. El cálculo de plusvalías cripto (FIFO por activo) se hace con el servicio de ganancias (§6).
6. **Volatilidad y cotización:** el valor se recalcula con precios de mercado (24/7): el *snapshot* diario debe fijar una hora de corte (por ejemplo, 00:00 UTC).

### 8.6 Pruebas técnicas

- [ ] Comprobar en el registro de la CNMV qué entidades de tu lista tienen licencia MiCA (Abanca, Unicaja, MyInvestor).
- [ ] Identificar dónde tienes hoy cripto (Trade Republic, Revolut, BBVA, un exchange, cartera propia) para priorizar los canales.
- [ ] Revolut: exportar el extracto de cripto y fijar el formato; comprobar si existe API de Revolut X.
- [ ] Trade Republic: ver si `pytr` devuelve el saldo cripto o si hay que reconstruirlo desde el CSV.
- [ ] BBVA y Openbank: comprobar si la app permite descargar el extracto de la posición cripto.
- [ ] Exchanges que uses: crear clave de solo lectura y probar `ccxt` (`fetch_balance`, `fetch_my_trades`).

---

## 9. Consecuencias para el diseño (entrada para las fases 3 y 4)

1. **Capacidades del adaptador:** se amplía `capabilities` con `movements`, `orders`, `withholdings`, `realized-gains` y `documents`. Cada una puede ser `provider`, `computed` o `file`.
2. **Servicio de conciliación** (`reconciliation`): empareja órdenes y movimientos, detecta traspasos propios y sustituye pendientes por contabilizados.
3. **Servicio de ganancias** (`gains`): FIFO por valor sobre todas las cuentas del titular, con conversión a euros y marca `incomplete`. Es el servicio más delicado y debe tener **tests con casos reales anonimizados**.
4. **Clasificador de movimientos:** reglas por banco para intereses, dividendos, comisiones y retenciones. Alimenta también la **TAE efectiva** de la remuneración (§5 de la fase 1).
5. **Estado por dato:** cada bloque (movimientos, órdenes, ganancias…) se muestra con su canal y su frescura, y permite **subida manual** cuando falta.
6. **Criptomonedas:** nuevos canales `exchange-api` y `onchain` (§8.5) y capacidad `crypto` en el manifiesto del adaptador.
7. **Endpoints `GET`** previstos: `/movements`, `/orders`, `/withholdings`, `/realized-gains`, `/documents`, todos con filtros por proveedor, cuenta, instrumento y fechas, y paginación.

---

## 10. Pruebas técnicas pendientes (*spikes*)

- [ ] **Histórico PSD2:** medir cuántos meses devuelve cada banco (BBVA, Santander, Abanca, MyInvestor, Revolut, Trade Republic) y qué campos de concepto y código de operación trae Enable Banking.
- [ ] **Trading 212:** comparar `history/orders` con la exportación CSV (órdenes que faltan, cantidad nula) y comprobar si los dividendos traen la retención.
- [ ] **Trade Republic:** comprobar con `pytr` que impuestos y comisiones salen de todos los tipos de evento (compra, venta, dividendo, interés, plan de ahorro).
- [ ] **Revolut y bancos:** capturar un extracto real de trading y de valores para fijar el formato del parser.
- [ ] **Retenciones:** contrastar un año completo con el informe fiscal de MyInvestor y de un banco español.
- [ ] **FIFO:** implementar el cálculo con un caso real y compararlo con las plusvalías de MyInvestor, que sirven de referencia.
- [ ] **Regla de los dos meses y eventos corporativos:** verificar la normativa y decidir el alcance de la v1.
- [ ] **Criptomonedas:** las pruebas de §8.6.
- [ ] **Morningstar:** comprobar la descarga del X-Ray y valorar la licencia de `mstarpy`.

---

## 11. Fuentes

- Trading 212, API pública (histórico de órdenes, dividendos, transacciones y exportaciones): <https://docs.trading212.com/api/historical-items.md> · <https://docs.trading212.com/api/historical-events.md> · hilo de la comunidad sobre órdenes omitidas: <https://community.trading212.com/t/new-equity-trading-api-in-beta-try-it-out-in-practice-mode/61788?page=14>
- `pytr`: <https://github.com/pytr-org/pytr> (`pytr/api.py`, `pytr/event.py`, comandos `dl_docs` y `export_transactions`)
- Campos de movimientos Berlin Group: <https://developer.gocardless.com/bank-account-data/transactions> · esquema de transacciones de Enable Banking (espejo de terceros): <https://apis.io/schemas/enable-banking/enable-banking-transaction/>
- `mstarpy`: <https://pypi.org/project/mstarpy/> · `morningstar_data`: <https://pypi.org/project/morningstar-data>
- Fiscalidad (FIFO, retención del 19 %, base del ahorro): CNMV, guías de fiscalidad de acciones y de fondos 2026 <https://internet.cnmv.es/DocPortal/Publicaciones/Guias/GuiaFiscalidadAcciones2026.pdf> · <https://internet.cnmv.es/DocPortal/Publicaciones/Guias/GuiaFiscalidadFondosInversion2026.pdf> · OCU <https://www.ocu.org/inversiones/fiscalidad-y-derechos/impuestos/articulos/2026/02/peaje-fiscal-de-sus-inversiones-y-ahorros>
- MyInvestor (`myinvestor-cli`, X-Ray y documentos): ver la sección 3.4 de la fase 1.
- Criptomonedas (§8): BBVA, contrato y tarifas de criptoactivos <https://www.bbva.es/content/dam/public-web/bbvaes/documents/legal/criptoactivos/Contrato-cripto.pdf> · bancos con licencia MiCA <https://www.criptonoticias.com/regulacion/bancos-espana-mica-criptomonedas/> · <https://hokenfi.com/bancos-licencia-mica-espana-bbva-caixabank-cecabank-openbank-renta4-kutxabank/> · Revolut, extracto de cripto <https://help.revolut.com/en-AU/help/profile-and-plan/managing-my-account/cryptocurrency-statement> · Kraken, permisos de claves <https://docs.kraken.com/exchange/guides/rest/api-keys> · Bit2Me <https://github.com/bit2me-devs/trading-spot-samples> · <https://rotki.com/integrations/bit2me> · `ccxt` <https://github.com/ccxt/ccxt> · Etherscan multicadena <https://kb.etherscan.com/multichain-porfolio-tracker-api> · modelo 721 <https://www.ocu.org/inversiones/fiscalidad-y-derechos/impuestos/articulos/2026/03/criptomonedas-en-el-extranjero-hasta-el-31-de-marzo-para-presentar-el-modelo-721>
