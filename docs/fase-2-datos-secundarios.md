# Fase 2 — Datos secundarios: cómo exponer la información

> **Alcance:** movimientos, retenciones, órdenes, ganancias y pérdidas, y resumen Morningstar. Parte de los canales ya elegidos en la [fase 1](fase-1-fuentes-de-datos-principales.md) (no se repite su análisis). Todo es de **solo lectura**.
> **Fecha:** diciembre de 2026. Lo marcado con ⚠️ es una hipótesis que hay que comprobar con una prueba técnica (§9).

---

## 1. Resumen ejecutivo

- **Movimientos de efectivo:** los da PSD2 para casi todos los bancos. Es el dato secundario más fácil y con menos riesgo.
- **Órdenes y operaciones de inversión:** dependen del proveedor. Trading 212 las da por API oficial, Trade Republic por `pytr` (línea de tiempo) y MyInvestor por su API privada. Para BBVA, Santander y Abanca solo hay ficheros.
- **Retenciones:** casi nunca son un dato propio. Aparecen como **líneas dentro del movimiento o del evento** (dividendo bruto, retención, neto), o solo en el **informe fiscal anual**. Hay que extraerlas y modelarlas aparte.
- **Ganancias y pérdidas:** solo MyInvestor las da ya calculadas. Para el resto las **calcula A&F** con el método FIFO a partir de las órdenes, y se contrastan con el informe fiscal cuando exista.
- **Morningstar:** no hay API gratuita oficial. La vía realista es el **PDF X-Ray de MyInvestor** (documento) y, como complemento, datos públicos (categoría, estrellas) de fuentes no oficiales con riesgo legal.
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
7. **Criptomonedas:** FIFO por activo, igual que en la sección de cripto de la fase 1. ⚠️ El tratamiento exacto queda para una revisión fiscal posterior.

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

## 8. Consecuencias para el diseño (entrada para las fases 3 y 4)

1. **Capacidades del adaptador:** se amplía `capabilities` con `movements`, `orders`, `withholdings`, `realized-gains` y `documents`. Cada una puede ser `provider`, `computed` o `file`.
2. **Servicio de conciliación** (`reconciliation`): empareja órdenes y movimientos, detecta traspasos propios y sustituye pendientes por contabilizados.
3. **Servicio de ganancias** (`gains`): FIFO por valor sobre todas las cuentas del titular, con conversión a euros y marca `incomplete`. Es el servicio más delicado y debe tener **tests con casos reales anonimizados**.
4. **Clasificador de movimientos:** reglas por banco para intereses, dividendos, comisiones y retenciones. Alimenta también la **TAE efectiva** de la remuneración (§5 de la fase 1).
5. **Estado por dato:** cada bloque (movimientos, órdenes, ganancias…) se muestra con su canal y su frescura, y permite **subida manual** cuando falta.
6. **Endpoints `GET`** previstos: `/movements`, `/orders`, `/withholdings`, `/realized-gains`, `/documents`, todos con filtros por proveedor, cuenta, instrumento y fechas, y paginación.

---

## 9. Pruebas técnicas pendientes (*spikes*)

- [ ] **Histórico PSD2:** medir cuántos meses devuelve cada banco (BBVA, Santander, Abanca, MyInvestor, Revolut, Trade Republic) y qué campos de concepto y código de operación trae Enable Banking.
- [ ] **Trading 212:** comparar `history/orders` con la exportación CSV (órdenes que faltan, cantidad nula) y comprobar si los dividendos traen la retención.
- [ ] **Trade Republic:** comprobar con `pytr` que impuestos y comisiones salen de todos los tipos de evento (compra, venta, dividendo, interés, plan de ahorro).
- [ ] **Revolut y bancos:** capturar un extracto real de trading y de valores para fijar el formato del parser.
- [ ] **Retenciones:** contrastar un año completo con el informe fiscal de MyInvestor y de un banco español.
- [ ] **FIFO:** implementar el cálculo con un caso real y compararlo con las plusvalías de MyInvestor, que sirven de referencia.
- [ ] **Regla de los dos meses y eventos corporativos:** verificar la normativa y decidir el alcance de la v1.
- [ ] **Morningstar:** comprobar la descarga del X-Ray y valorar la licencia de `mstarpy`.

---

## 10. Fuentes

- Trading 212, API pública (histórico de órdenes, dividendos, transacciones y exportaciones): <https://docs.trading212.com/api/historical-items.md> · <https://docs.trading212.com/api/historical-events.md> · hilo de la comunidad sobre órdenes omitidas: <https://community.trading212.com/t/new-equity-trading-api-in-beta-try-it-out-in-practice-mode/61788?page=14>
- `pytr`: <https://github.com/pytr-org/pytr> (`pytr/api.py`, `pytr/event.py`, comandos `dl_docs` y `export_transactions`)
- Campos de movimientos Berlin Group: <https://developer.gocardless.com/bank-account-data/transactions> · esquema de transacciones de Enable Banking (espejo de terceros): <https://apis.io/schemas/enable-banking/enable-banking-transaction/>
- `mstarpy`: <https://pypi.org/project/mstarpy/> · `morningstar_data`: <https://pypi.org/project/morningstar-data>
- Fiscalidad (FIFO, retención del 19 %, base del ahorro): CNMV, guías de fiscalidad de acciones y de fondos 2026 <https://internet.cnmv.es/DocPortal/Publicaciones/Guias/GuiaFiscalidadAcciones2026.pdf> · <https://internet.cnmv.es/DocPortal/Publicaciones/Guias/GuiaFiscalidadFondosInversion2026.pdf> · OCU <https://www.ocu.org/inversiones/fiscalidad-y-derechos/impuestos/articulos/2026/02/peaje-fiscal-de-sus-inversiones-y-ahorros>
- MyInvestor (`myinvestor-cli`, X-Ray y documentos): ver la sección 3.4 de la fase 1.
