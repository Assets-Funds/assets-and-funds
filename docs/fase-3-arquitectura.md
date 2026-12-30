# Fase 3 — Arquitectura

> **Alcance:** diagramas y decisiones de arquitectura de Assets & Funds (A&F) para la v1 (uso personal, solo lectura hacia los proveedores), con los puntos de extensión hacia el multiusuario. Parte de la [fase 1](fase-1-fuentes-de-datos-principales.md) (canales y adaptadores) y la [fase 2](fase-2-datos-secundarios.md) (datos secundarios, Radiografía A&F y criptomonedas).
> **Fecha:** diciembre de 2026. Los diagramas están en **draw.io**: la fuente editable es [`diagrams/fase-3-arquitectura.drawio`](diagrams/fase-3-arquitectura.drawio) (una página por diagrama) y cada página se exporta a SVG en `docs/diagrams/` para verla en el documento. Al cambiar un diagrama, se edita el `.drawio` y se vuelve a exportar su SVG en el mismo commit. Los colores y la tipografía siguen los *tokens* del mock.

---

## 1. Decisiones de arquitectura

| # | Decisión | Motivo |
|---|---|---|
| 1 | **Monolito modular** en Python (FastAPI) con capas router → service → repository → adapter | Un solo usuario y un solo equipo: no hacen falta microservicios. Las capas permiten separar después si hace falta. |
| 2 | **Planificador dentro del mismo proceso** (APScheduler) para el *snapshot* diario | Evita una cola y un segundo despliegue. Si el multiusuario lo exige, se pasa a ARQ con Redis sin tocar servicios. |
| 3 | **PostgreSQL** con SQLAlchemy 2.0 y Alembic | `NUMERIC` exacto para importes (`Decimal`), JSON para datos crudos del proveedor y el mismo motor en local y en producción. |
| 4 | **Solo lectura hacia los proveedores** (invariante): ningún adaptador puede construir una petición de escritura | Requisito de la v1 y medida de seguridad (fase 1, §7). |
| 5 | **API de datos en `GET`, con una lista cerrada de escrituras sobre el estado propio de A&F** (token de sesión y ajustes privados del perfil, §7); el resto de acciones (subir un fichero, alta de conexión, refresco) van por **CLI** en la v1 | La invariante de solo lectura es hacia los proveedores; los ajustes del usuario necesitan guardarse desde la web. |
| 6 | **`backend/openapi.json` versionado** como contrato; el frontend genera su cliente y sus esquemas Zod desde él | Un único origen de los tipos para Python y TypeScript. |
| 7 | **Frontend Next.js** (Bun, shadcn/ui, Tailwind, `next-intl`) que solo habla con el backend a través del cliente generado; en la v1 funciona con **datos mock** detrás de la misma interfaz | Permite construir y probar la interfaz antes que el backend. |
| 8 | **Secretos cifrados** (tokens de sesión y de consentimiento, claves de API) y nunca contraseñas cuando el proveedor lo permite | Fase 1, §7. |
| 9 | **Observabilidad con OpenTelemetry** en el backend (logs estructurados, trazas); el frontend no la necesita por ahora | Skill `python-conventions`, §8. |
| 10 | **Documentos generados** desde una única plantilla HTML y CSS con los *tokens* del mock, en castellano o inglés | Fase 2, §7. |
| 11 | **La v1 corre primero en local** (máquina del usuario) y **después como monolito en una VM de Google Cloud** siempre encendida, accesible solo por VPN en `assets-and-funds.com`, con Docker Compose | Empezar sin exponer nada a la red. El Mac no está encendido de forma continua y la copia diaria lo necesita (17 dic 2026). Un único usuario no necesita escalar: basta una instancia mínima (§9). |

---

## 2. Contexto

Quién usa A&F y con qué sistemas externos habla.

![Diagrama de contexto](diagrams/fase-3-01-contexto.svg)

---

## 3. Contenedores

Las piezas que se despliegan y cómo se comunican. En la v1 todo corre primero en la máquina del usuario y después en un servidor propio, siempre con Docker Compose.

![Diagrama de contenedores](diagrams/fase-3-02-contenedores.svg)

---

## 4. Componentes del backend

![Componentes del backend](diagrams/fase-3-03-componentes.svg)

Vista detallada del contenedor `backend`, con sus conexiones internas y con los proveedores:

![Backend: componentes y conexiones](diagrams/fase-3-12-backend.svg)

**Reglas de dependencia**
- Los routers no contienen lógica: validan parámetros y llaman a un servicio.
- Solo los repositorios hablan con la base de datos; solo los adaptadores hablan con el exterior.
- Los adaptadores devuelven **modelos canónicos** (Pydantic) y no conocen la base de datos.
- Cada adaptador declara su `ProviderAdapterManifest` (canal, capacidades, autenticación, formatos de fichero); el registro elige qué adaptadores ejecutar para cada conexión.

---

## 5. Modelo de datos canónico

Entidades principales y sus relaciones (los campos completos están en la fase 1, §8, y en la fase 2, §2 y §7.2).

![Modelo de datos canónico](diagrams/fase-3-04-modelo-datos.svg)

**Invariantes**
- Todo dato lleva `source` (proveedor y canal) y, si viene de un fichero, la referencia a `IMPORT_FILE`.
- Importes en `NUMERIC` con su divisa; fechas en UTC.
- `SNAPSHOT` es inmutable: guarda la foto diaria (posiciones, valoración y radiografía) para ver la evolución sin recalcular.
- Los datos privados de simulación cuelgan del usuario y se borran con él: `profile` (edad con su
  fecha de referencia, comunidad, provincia y ciudad) y `profile_value` (ingresos y gastos
  recurrentes). Cada concepto tiene como máximo una fila inferida y otra manual: la manual
  prevalece, una nueva inferencia solo cambia la inferida y restablecer borra la manual. Sin filas,
  el valor es desconocido, que no es lo mismo que cero. La provincia se valida contra la comunidad
  (códigos INE); la ciudad no se comprueba contra la provincia.
- Una suscripción, préstamo o recibo (clave UUID) guarda en `profile_value.treatment` si cuenta
  como gasto recurrente (`count`, por defecto), como otro gasto (`residual`) o no cuenta
  (`ignore`). Un préstamo admite además el capital pendiente y su fecha (van juntos), el tipo de
  interés anual (fracción de 0 a 1) y la fecha de fin. Vacío es desconocido, no cero. Solo los
  escribe el usuario: una sugerencia nunca los rellena, porque una cuota no demuestra una deuda.
- `profile.deduction_rate` es la parte del salario bruto que se retiene como impuesto y
  cotización (de 0 a 0,6). Vacío es desconocido y entonces el bruto se calcula con una aproximación.
- Las sugerencias de `base-salary`, `variable-pay` y `other-income` se guardan como filas
  inferidas y se recalculan tras el trabajo diario (una transacción por usuario; el fallo de uno no
  afecta a los demás; también para quien ya no tiene conexiones pero conserva sugerencias), al
  importar movimientos y al cambiar los datos personales. Si el cálculo falla al importar, la
  importación se conserva y el trabajo diario lo reintenta. Solo cuentan las conexiones activas. Un
  concepto sin evidencia pierde su sugerencia: queda desconocido, no a cero. Las filas manuales no
  se tocan.
- Las sugerencias de gastos (`subscription`, `loan` y `bill` activos con confianza media o alta, y
  `other-spending`) se recalculan en esos mismos momentos, salvo al cambiar los datos personales, y
  además al guardar o restablecer el valor manual de un gasto, porque el tratamiento elegido cambia
  el resto. Los candidatos no se guardan. Una sugerencia que deja de aparecer se borra, también para
  quien ya no tiene conexiones. Sin ningún gasto observado, `other-spending` queda desconocido. En
  el trabajo diario y al importar, ingresos y gastos se calculan por separado: el fallo de uno no
  pierde el otro.

**Desglose de gastos** (`GET /profile/expenses`, se calcula en cada lectura y no guarda nada):

- **Periodo:** el mismo que en ingresos. Para ver dos cargos anuales se leen además los 13 meses
  anteriores.
- **Gasto elegible:** cada salida cuenta una vez. Quedan fuera las copias de fichero y API, las
  transferencias propias, las compras de inversiones, las retenciones y las liquidaciones de tarjeta
  que cuadran con sus compras, incluidas las ya excluidas por otro motivo, con o sin las
  devoluciones del periodo. Las devoluciones restan en la compra del mismo comercio: sin pagador, se
  lee del concepto sin palabras como «compra» o «pago», y toma el pagador de las copias de fichero y
  API si es uno solo y el concepto no se queda en palabras de tarjeta. Una liquidación que no cuadra
  cuenta como gasto y se señala. Una compra con tarjeta no se
  excluye como transferencia propia o inversión solo porque coincida el importe.
  Un cargo paga una orden de compra completada si tiene su importe exacto, con hasta 3 días de
  diferencia, o si nombra el instrumento entre 0 y 5 días después y, cuando la orden tiene importe,
  difiere de él un 1 % como máximo. Un código de divisa no nombra un instrumento, y ni las
  liquidaciones de tarjeta ni las comisiones se emparejan por nombre. Cada orden excluye un cargo
  como mucho. Los traspasos entre fondos no son compras: no sale dinero de la cuenta.
- **Recurrentes:** por comercio y concepto, con periodicidad de semanal a anual. El histórico de
  fichero, sin pagador, se une al de la API cuando algún movimiento está en los dos y la copia de la
  API trae pagador o, sin él, los dos conceptos comparten una palabra que ningún otro gasto usa. Las
  copias con pagador prevalecen sobre las que no lo traen; si aun así apunta a varios gastos, no se
  une. Al emparejar copias de igual importe y día, pesan las palabras
  comunes. Los candidatos (confianza baja) y lo que el usuario marca `residual` ya están dentro del
  resto del gasto; los `ignore` se muestran aparte; los cancelados cuentan como pagados pero no se
  proyectan.
- **Proyección anual:** recurrentes más resto del gasto. El valor manual prevalece; sin pagos
  recientes se señala; un préstamo con fecha de fin pasada no se proyecta. Sin algún tipo de cambio,
  el total queda vacío.
- **Préstamos:** una cuota no establece una deuda. Capital, interés y fin solo los escribe el
  usuario, y el aviso de condiciones desconocidas desaparece cuando están los tres.

**Estimación de ingresos** (`GET /profile/income`, se calcula en cada lectura y no guarda nada):

- **Periodo:** los últimos 12 meses naturales completos, menos si el historial es más corto. El mes
  en curso no cuenta, salvo una nómina cobrada en sus primeros días que paga el mes anterior. Una
  nómina cobrada junto a un cambio de mes se asigna al mes que paga; un cobro de los últimos días
  solo pasa al mes siguiente si ese pagador suele pagar a principios de mes.
- **Nómina:** necesita una palabra de nómina en el concepto o el pagador. Un ingreso mensual sin
  ella es «otro ingreso» marcado como posible nómina. La referencia de cada mes es la mediana de los
  dos meses anteriores y los dos siguientes, para seguir subidas y bajadas. Si la mayoría de los
  meses trae varios cobros no marcados como extra, se suman por mes.
- **Pagador:** los ficheros no lo traen y se deduce del concepto. Si un movimiento llega por
  fichero y por API, el nombre de la API se aplica también al resto de ese concepto. Sin ningún
  movimiento solapado, dos nombres distintos cuentan como dos pagadores.
- **Pagas:** 14 si se ven dos extraordinarias; 12 si no hay ninguna y la evidencia cubre
  junio-julio y diciembre; en otro caso queda sin confirmar. Nunca se añade una paga no observada.
  Las horas extra son retribución variable, no una paga.
  Las variables se suman tal como se observan, sin anualizar.
- **Confianza:** baja si la evidencia tiene más de tres meses de antigüedad o falta un tipo de
  cambio.
- **Exclusiones:** duplicados entre fichero y API, traspasos propios, devoluciones, préstamos,
  ventas de inversiones, Bizum, ingresos puntuales o irregulares y pagadores que ya no pagan.
  Dividendos e intereses quedan fuera porque la proyección modela la rentabilidad aparte.
- **Bruto:** con el tipo del usuario, neto / (1 - tipo). Sin él, la aproximación `es-2026.1`, con un
  intervalo de ±3 puntos de tipo efectivo.
- **Neto proyectado:** un neto manual prevalece y se usa tal cual (anualizado). Un bruto manual se
  convierte a neto con el tipo vigente; una variable bruta tributa por encima del salario base (sin
  salario base conocido ni tipo propio queda desconocida); para
  otros ingresos en bruto no hay supuesto y el total queda desconocido. El bruto nunca se suma.

**Supuesto `es-2026.1` (aproximado).** El tipo propio del usuario lo sustituye. Régimen común, una
persona sin descendientes, sin escala autonómica ni regímenes forales:

| Parámetro | Valor |
|---|---|
| Cotización del trabajador | 6,50 % hasta 61.214,40 € |
| Gastos deducibles | 2.000 € |
| Reducción por rendimientos del trabajo | 7.302 € hasta 14.852 €; menos 1,75 por euro hasta 17.673,52 €; desde 2.364,34 €, menos 1,14 por euro hasta 19.747,50 € |
| Escala | 19 % hasta 12.450 €; 24 % hasta 20.200 €; 30 % hasta 35.200 €; 37 % hasta 60.000 €; 45 % hasta 300.000 €; 47 % en adelante |
| Mínimo personal | 5.550 € |

Estado de las cifras:

- **Contrastado con el BOE y la Seguridad Social:** la cotización del trabajador, 6,50 % con contrato
  indefinido (6,55 % con temporal; la parte del MEI se leyó con extracción automática de la página);
  el tope de 61.214,40 € (12 × 5.101,20 € de máximo mensual); los 2.000 € de otros gastos (LIRPF,
  art. 19.2.f); el mínimo personal de 5.550 € (art. 57), y los tramos de la reducción por
  rendimientos del trabajo (art. 20; solo se aplica si las demás rentas no superan 6.500 €).
- **Sin verificar:** los tramos y el tipo máximo de la escala de retención.
- **Limitaciones (posibles omisiones, sin confirmar):** la minoración para rentas bajas (RIRPF,
  art. 85.3), el límite excluyente de retener (art. 81), el tope del 43 % sobre la cuota
  (art. 85.4) y la cotización de solidaridad por encima del tope.
- **Fuentes:** [Ley 35/2006](https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764),
  [Real Decreto 439/2007](https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820) y
  [Seguridad Social](https://www.seg-social.es/wps/portal/wss/internet/Trabajadores/CotizacionRecaudacionTrabajadores/36537).

**Simulación.** Índice de lo que sigue: datos de entrada; flujo de caja y deuda; proyección Monte
Carlo, con su convergencia, su tiempo y sus límites; API; objetivos, y validación.

**Datos de entrada de la simulación** (servicio interno, sin endpoint propio; los usa la
[orquestación](../backend/src/assets_and_funds/services/simulation.py) de cada `POST /simulation`,
solo para el usuario de la sesión):

- **Dos pasos:** el primero lee de la base de datos la cartera de partida y las fuentes de precio y
  las devuelve como datos sueltos. El segundo descarga precios y cambios y calcula sin usar la
  sesión. Quien llama cierra la transacción entre ambos, para no mantenerla abierta durante las
  descargas.
- **Cartera de partida:** la misma valoración que Resumen, solo del usuario y de sus conexiones
  activas. Suma por instrumento y por divisa de efectivo, sin redondear ni renormalizar los pesos.
  Si el total no es positivo, los pesos sobre el total son cero y no se puede proyectar.
- **Incidencias:** bloquean una cartera vacía, un total no positivo, una partida sin tipo de cambio
  y las fuentes duplicadas (el mismo proveedor aporta un instrumento o efectivo de una divisa por dos
  canales distintos, también dos en vivo como PSD2 y API privada, o dos conexiones repiten IBAN y
  divisa). Un saldo o una cantidad a cero en una divisa sin tipo de cambio no bloquea ni avisa en
  Resumen, porque vale cero sea cual sea el cambio. Un fichero importado en la conexión de API privada no duplica. Avisan una conexión
  desactualizada, un precio de 7 días o más y un descuadre de saldo
  ([issue #102](https://github.com/Assets-Funds/assets-and-funds/issues/102)). El mismo ISIN en
  proveedores distintos se suma.
- **Precios:** cierres diarios ajustados (`adjclose`) de Yahoo Finance, que ya recogen los *splits*
  y las distribuciones brutas. Se pide un periodo explícito en barras de un día, fechadas en la
  zona horaria de la bolsa. Una respuesta sin `adjclose`, sin divisa, con otra granularidad o con
  precios no positivos se rechaza, y solo ese activo queda sin precios.
- **Divisas:** histórico diario de referencia del BCE de cada divisa necesaria, leído en memoria:
  no se guarda en `fx_rate`. Los días sin observación se omiten. Cada serie espera como mucho 15 s
  y un tiempo agotado no se reintenta: la divisa queda sin histórico y se avisa con `missing-fx`.
- **Caché y límite de las descargas:** cada histórico de precios o de cambios descargado con éxito se
  guarda 15 minutos en memoria, por símbolo o divisa y periodo pedido, y se comparte entre usuarios
  porque son datos públicos de mercado. Varias peticiones simultáneas del mismo histórico hacen una
  sola descarga; un fallo no se guarda. Entre precios y cambios salen como mucho 50 peticiones,
  reintentos incluidos, en cualquier intervalo de 60 s; las siguientes esperan hueco dentro del
  plazo de la simulación. Ambas cosas son por proceso y se pierden al reiniciar. No afectan a las
  cotizaciones ni a las series de Cartera, ni a la sincronización diaria.
- **Rendimientos mensuales:** en EUR, solo de meses completos. Cada mes vale su último cierre, al
  cambio de ese día; un cierre o un cambio de más de 7 días cuenta como ausente. Un hueco queda sin
  valor: no se rellena ni se une el mes anterior con el siguiente. Las cotizaciones en unidades
  menores (`GBp`, `ZAc`, `ILA`) usan el cambio de su divisa.
- **Cobertura:** ventana máxima de 20 años. Cada serie, y la ventana común a todas, necesita al
  menos 36 rendimientos mensuales; por debajo de 120 meses comunes se avisa. Una serie sin el último
  mes completo está cortada. Un activo sin fuente de precio, sin precios, sin cambio o con una serie
  corta o cortada conserva su peso, se suma al peso sin cubrir y bloquea la proyección. El efectivo
  en euros no necesita serie. Con la cartera vacía, un total no positivo o una partida sin valorar, los
  pesos no significan nada y la respuesta da el peso sin cubrir como `null`.
- **Sustitutos (*proxies*):** solo los que declare quien pide los datos, por instrumento. Sustituyen
  la serie completa, se avisa de su uso y no se guardan.
- **Excluido:** comisiones de corretaje, custodia y cambio de divisa, e impuestos. El efectivo rinde
  un 0 %; en otra divisa solo refleja el tipo de cambio. La foto diaria del patrimonio no se usa
  como rendimiento, porque incluye aportaciones y retiradas.

**Flujo de caja y deuda de la simulación** (servicio puro, sin endpoint propio, tabla ni escritura;
lo llama la orquestación de `POST /simulation` con los ingresos y gastos del usuario, desde el mes
siguiente a la fecha de la cartera y durante el horizonte pedido; sin flujo completo no se descarga
ni se proyecta):

- **Entradas:** los ingresos netos y el desglose de gastos ya revisados, y unos supuestos que se dan
  en cada ejecución y no se guardan: subida salarial anual (de -20 % a 25 %) e inflación anual (de
  -5 % a 25 %), ambas obligatorias; mes de cobro del variable y gastos fijos, opcionales.
- **Convenciones:** el mes `m` es el `m`-ésimo mes natural posterior al de inicio. El índice anual es
  `(1 + tasa) ^ (m / 12)`. Cada componente se redondea a céntimos y los totales suman los
  redondeados. El valor real es el nominal dividido por el índice de inflación, una sola vez.
- **Ingresos:** neto anual entre 12. La subida solo se aplica al salario base. El variable se reparte
  en 12 meses o, si se indica un mes, se cobra entero en él y sin subida.
- **Gastos:** los recurrentes y el resto del gasto, anual entre 12 y actualizados con la inflación,
  salvo los marcados como fijos. Los candidatos ya van dentro del resto.
- **Orden dentro del mes:** ingresos, gastos, cuotas de préstamos y liquidación del flujo neto.
- **Préstamos:** solo los recurrentes. Con capital pendiente declarado de 0 está pagado: no se
  cobra cuota ni deja la deuda incompleta. La cuota no se indexa; interés = saldo × tipo / 12 y el
  resto amortiza capital; la última cuota es el saldo más su interés. Si no cubre el interés, el
  saldo crece. Se deja de pagar al vencimiento: un resto de hasta un céntimo por cuota (número de
  cuotas aproximado como capital / cuota) se suma a la última; uno mayor sigue como deuda sin más
  interés. Un saldo con fecha anterior se amortiza primero hasta el mes de inicio: si es de un mes
  anterior, se da por pagada la cuota del mes de inicio; si es del propio mes de inicio, se da por
  incluida en el saldo. Amortizar capital baja caja y deuda a la vez: el patrimonio solo pierde el
  interés.
- **Liquidación:** el superávit se invierte entero. El déficit sale primero del efectivo y después de
  la inversión; ninguno baja de cero por ello, un descubierto previo se conserva y lo no cubierto se
  informa sin crear deuda.
- **Datos ausentes:** se excluyen y se informan; nunca valen cero.

| Código | Significado | Deja incompleto |
| --- | --- | --- |
| `missing-income` | Ingreso sin neto anual o sin tipo de cambio, o ningún ingreso | El flujo |
| `missing-expense` | Gasto sin importe anual, sin resto del gasto o total de gastos desconocido | El flujo |
| `unknown-principal` | Préstamo sin capital pendiente: la cuota cuenta, el saldo no | La deuda |
| `unknown-interest-rate` | Préstamo sin tipo: la cuota cuenta, el saldo no | La deuda |
| `unknown-end-date` | Préstamo sin vencimiento que no se puede amortizar (capital, tipo o divisa) | La deuda |
| `unsupported-currency` | Capital pendiente en una divisa que no es EUR | La deuda |
| `loan-not-modelled` | Préstamo fuera de los recurrentes o sin cuota | La deuda |
| `balance-at-maturity` | Queda saldo al vencimiento (aviso) | Nada |
| `payment-below-interest` | La cuota no cubre el interés (aviso) | Nada |
| `unknown-fixed-key` | Un gasto fijo indicado no existe (aviso) | Nada |

- **Límites:** el tipo del préstamo es nominal (TIN) y constante, sin comisiones ni amortizaciones
  anticipadas. No se calculan los impuestos por vender inversiones para cubrir un déficit.

**Proyección Monte Carlo** (servicio puro, sin acceso a la base de datos; lo sirve
`POST /simulation`):

- **Entradas:** los datos de entrada preparados y el flujo de caja, que debe empezar el mes
  siguiente a la fecha de la cartera. Horizontes admitidos: 1, 2, 3, 5, 10, 15, 20, 25, 30 y 40
  años. El año `k` es el mes `12k`.
- **Apertura:** el total de la cartera menos la deuda conocida. En el año 0, P10, P50 y P90 son
  ese valor.
- **Muestreo:** cada trayectoria y cada mes toma un mes de la ventana común, al azar, con la misma
  probabilidad, de forma independiente y con reposición. Todos los activos y divisas usan ese
  mismo mes, así que se conservan las relaciones dentro del mes. Solo se usan los meses comunes:
  no se rellena nada.
- **Inversiones:** rinden según los pesos de hoy dentro de lo invertido, rebalanceados cada mes sin
  coste. El efectivo y la inversión no se rebalancean entre sí. Si hoy no hay nada invertido, el
  superávit se invierte y rinde un 0 %.
- **Efectivo:** los saldos positivos rinden según el cambio de sus divisas (el euro, un 0 %). Los
  descubiertos se mantienen constantes en euros, fuera del efectivo disponible. Con solo efectivo
  en euros no hay ventana: el rendimiento es cero. La proporción entre divisas de los saldos
  positivos se mantiene como la de hoy, reajustada cada mes sin coste.
- **Orden dentro del mes:** primero los rendimientos sobre los saldos iniciales y al final la
  liquidación del flujo neto, con las reglas del flujo de caja.
- **Resultado:** por año, P10, P50 y P90 del patrimonio en euros nominales (efectivo, menos
  descubiertos, más inversión, menos deuda), el índice de precios y la proporción de trayectorias
  que han tenido algún déficit sin cubrir. Ese déficit no se resta del patrimonio.
- **Reproducibilidad:** con los mismos datos y semilla el resultado es el mismo, y un horizonte
  corto coincide con el principio de uno largo. Se registran la semilla, el número de
  trayectorias (10.000 por defecto), la versión del modelo y la ventana de la muestra.
- **Plazo de cálculo:** quien llama puede dar un instante límite. Se comprueba antes de cada mes
  simulado, con o sin objetivo, y al superarlo el cálculo se abandona sin resultado parcial. Sin
  plazo no cambia nada; el resultado y la versión del modelo tampoco.

Convergencia y tiempo a 40 años, medidos con
[measure_monte_carlo.py](../backend/scripts/measure_monte_carlo.py): caso sintético de 240 meses con
media mensual del 0,5 % y desviación del 4,5 %, 100.000 € invertidos, sin flujos y 20 semillas por
tamaño. Cada desviación es la desviación típica relativa del percentil del año 40 entre semillas.
Equipo: Apple M1 Pro con 16 GB, macOS 26.7.3 y Python 3.15.2.

| Trayectorias | P10 | P50 | P90 | Tiempo (mediana) |
| --- | --- | --- | --- | --- |
| 1.000 | 4,49 % | 3,23 % | 5,91 % | 0,43 s |
| 2.000 | 4,37 % | 3,34 % | 3,45 % | 0,84 s |
| 5.000 | 3,18 % | 1,90 % | 1,93 % | 2,09 s |
| 10.000 | 1,86 % | 1,36 % | 1,58 % | 4,30 s |

Se usan 10.000 trayectorias: es el menor tamaño medido con las tres desviaciones en un 3 % como
máximo y una mediana de 10 s como máximo.

El peor caso medido (40 años, 10.000 trayectorias y un coche comprado el primer mes, que obliga a
simular dos estados) tarda 9,1 s de mediana y 9,8 s como máximo.

Límites de la proyección:

- Los percentiles se calculan año a año: no son límites garantizados ni trayectorias concretas.
- Como mucho 20 años de historia alimentan 40 de proyección y se supone que la media pasada se
  mantiene. Más trayectorias reducen el error de muestreo, no este.
- Al sortear meses independientes se pierden la autocorrelación, las rachas de volatilidad y la
  duración de las crisis.
- La cartera actual tiene sesgo de supervivencia: su historia es la de lo que se ha mantenido.
- No hay comisiones ni impuestos, y la inflación no está correlacionada con los rendimientos.
- Con un déficit sin cubrir, el patrimonio está sobrestimado, porque las cuotas siguen reduciendo
  la deuda.

**API de la simulación** (`POST /simulation`, exige sesión y responde con `Cache-Control: no-store`):

- **Petición:** el horizonte, los supuestos y, opcionalmente, un objetivo. No admite usuario,
  semilla, trayectorias ni fecha. No se guarda nada, ni la petición ni el resultado, y no se
  escriben en los logs.
- **Respuesta:** fecha de la cartera, cobertura, versión del modelo, semilla y trayectorias,
  incidencias y la proyección, con importes en EUR y netos de la deuda conocida. Cada año da los
  percentiles nominales (`p10`, `p50`, `p90`) y en euros de hoy (`real_p10`, `real_p50`,
  `real_p90`), que el backend obtiene al dividir por `price_index`. No repite el nombre del objetivo.
  Incluye `opening_age`, la edad del usuario al inicio de la proyección: la edad de su perfil más
  los años completos desde que la indicó, o `null` si no la tiene. También llega sin proyección y
  no se escribe en los logs.
- **Datos insuficientes:** sin historia suficiente o con el perfil incompleto responde 200 con
  `projection` a `null` y las incidencias que lo explican. Con deuda incompleta proyecta igualmente
  y marca `debt_complete` a `false`.
- **Errores:** 422 `invalid-filter` (solo nombra el campo), 401 `unauthenticated` y 503
  `simulation-timeout`.
- **Límites:** 60 s en total para descargas, espera y cálculo (la lectura de la base de datos cuenta,
  pero no se interrumpe). Cada proceso calcula una sola proyección a la vez; si la petición se
  abandona, el hueco no se libera hasta que termina el cálculo, como mucho al vencer el plazo.

**Objetivos.** La proyección puede evaluar un objetivo (coche, vivienda, ahorro u otro) sobre las
mismas trayectorias. El resultado base no cambia.

- **Recursos disponibles:** el efectivo positivo más todas las inversiones. No se resta la deuda ni
  los descubiertos.
- **Precio:** el importe es en euros de hoy, y entonces sube con la inflación general hasta la
  fecha, o nominal, y entonces es el que se pagará.
- **Fecha:** se evalúa al final de su mes natural, después de los rendimientos y del flujo del mes.
  Puede contar ingresos de hasta un mes después del día exacto. La fecha debe caer en un mes
  proyectado.
- **Éxito:** la trayectoria cumple si lo disponible alcanza el precio. El déficit que se informa es
  la mediana de lo que falta en las que no llegan.
- **Cargo:** un objetivo de ahorro no retira dinero. Los demás se pagan una vez y enteros, solo en
  las trayectorias que pueden; las demás no compran nada y siguen como la base.
- **Valor adquirido:** la vivienda (entrada o precio completo) suma al patrimonio lo pagado, fijo
  en euros nominales. El coche y los demás gastos valen 0.

Gastar efectivo no es lo mismo que perder patrimonio. Con 50.000 € disponibles y 10.000 € de deuda
(patrimonio de 40.000 €), un coche de 20.000 € deja 30.000 € disponibles y 20.000 € de patrimonio.
Una entrada de vivienda de 20.000 € deja los mismos 30.000 € disponibles, pero el patrimonio sigue
en 40.000 €.

Límites de los objetivos:

- No hay financiación ni cuotas de hipoteca.
- Los impuestos y gastos de la compra solo cuentan si se incluyen en el importe. No se calcula el
  impuesto por vender inversiones.
- Los precios siguen la inflación general, no la de la vivienda.
- Se considera que todas las inversiones se pueden vender.
- Una trayectoria con un déficit anterior sin cubrir cuenta por lo que tenga disponible, así que el
  éxito puede ser optimista. Hay que leerlo junto a la proporción con déficit de la base.
- Tras la fecha, los percentiles mezclan trayectorias que han comprado y que no.
- La diferencia entre dos percentiles no es el percentil de la diferencia.
- Solo euros.

**Validación del recorrido completo** ([issue #119](https://github.com/Assets-Funds/assets-and-funds/issues/119)),
con datos ficticios:

- **Del movimiento a la proyección:**
  [test_simulation_journey.py](../backend/tests/test_simulation_journey.py), a través de la API y
  contra PostgreSQL.
- **Plazos y objetivos:** [test_simulation_goals.py](../backend/tests/test_simulation_goals.py)
  cruza todos los horizontes con todos los tipos de objetivo, con semillas fijas.
- **Del perfil a la simulación en el navegador:**
  [`test:e2e`](../frontend/README.md#recorrido-en-navegador), conectado a la API y en modo mock.
- **Tiempo:** al repetir la medición anterior, 10.000 trayectorias a 40 años tardaron 4,28 s de
  mediana.

---

## 6. Flujos principales

### 6.1 *Snapshot* diario

![Secuencia del snapshot diario](diagrams/fase-3-05-snapshot-diario.svg)

### 6.2 Importación manual de un fichero

![Secuencia de importación de un fichero](diagrams/fase-3-06-importacion-fichero.svg)

### 6.3 Estado de una conexión

![Estados de una conexión](diagrams/fase-3-07-estado-conexion.svg)

### 6.4 Consentimiento PSD2

![Consentimiento PSD2 con Enable Banking](diagrams/fase-3-13-consentimiento-psd2.svg)

`aaf psd2 link` pide el consentimiento a Enable Banking, muestra la página del banco y espera
que el usuario pegue la URL a la que el banco redirige. El retorno no llega al backend: la CLI
comprueba el `state`, abre la sesión, cifra las credenciales con `vault` y guarda la conexión con
su fecha de caducidad. Después, el planificador solo lee. El endpoint `/callbacks/psd2` existe,
pero hoy rechaza toda petición.

### 6.5 Contrato entre backend y frontend

![Contrato entre backend y frontend](diagrams/fase-3-08-contrato-api.svg)

---

## 7. La v1 como «solo lectura»: qué pasa con las escrituras propias

La invariante de solo lectura se aplica **hacia los proveedores** y no cambia nunca. Algunas
operaciones modifican el **estado del propio A&F** (nunca el de un proveedor).

- **Escrituras permitidas en la API web** (todas exigen sesión y solo tocan datos del usuario):

  | Ruta | Qué hace |
  |---|---|
  | `POST /connections/{id}/session` | Guarda cifrado el token web de una conexión `private-api` y la lee al instante. |
  | `PUT /profile/personal` | Sustituye los datos personales; un campo vacío o `null` lo borra. |
  | `PUT /profile/values/{key}` | Fija el valor manual de un ingreso o gasto, incluidos su tratamiento y las condiciones de un préstamo. En un gasto, recalcula además sus sugerencias. |
  | `DELETE /profile/values/{key}` | Restablece: borra el valor manual y vuelve a la sugerencia. Se puede repetir. |

  La lista está cerrada en `backend/tests/test_contract.py`: una escritura nueva exige decidirlo
  aquí. Los ajustes del perfil son un canal aparte del acceso a los proveedores: no llaman a
  ningún adaptador. Los datos de identidad (nombre, correo) siguen en Better Auth.
- **Cálculos por `POST`** (no escriben nada): `POST /simulation` proyecta el patrimonio del usuario
  de la sesión. Es un `POST` solo para que los supuestos y el objetivo, que son privados, viajen en
  el cuerpo y no en la URL. Están en una lista aparte de `test_contract.py`, `COMPUTATIONS`.
- **El resto de operaciones** (subir un fichero, dar de alta una conexión, renovar un
  consentimiento PSD2, forzar un refresco) van por una **CLI de administración** (`uv run` +
  comando) que llama a los mismos servicios.
- **El consentimiento PSD2** necesita una redirección del navegador al banco y una URL de retorno. La CLI abre el enlace del agregador y el usuario pega en ella la URL de retorno; el backend no recibe el código ([§6.4](#64-consentimiento-psd2)).
- **Después de la v1:** cuando la interfaz deba permitir subir ficheros o conectar cuentas, se añaden endpoints de escritura **solo sobre el estado de A&F**, con autenticación.

---

## 8. Seguridad

![Seguridad](diagrams/fase-3-09-seguridad.svg)

- **Secretos:** cifrados en reposo (llavero del sistema en local, Secret Manager en el servidor), envueltos en `SecretStr`, nunca en logs, ficheros versionados ni fixtures. Se guardan tokens, no contraseñas, siempre que el proveedor lo permita.
- **Solo lectura por construcción:** cada adaptador expone una lista blanca de operaciones de lectura; no existe código de escritura hacia los proveedores.
- **Acceso:** en local A&F escucha solo en `localhost`; en servidor, solo detrás de una VPN (o un proxy con autenticación). El multiusuario añadirá autenticación propia y aislamiento de datos por usuario.
- **Datos privados del perfil:** edad, lugar de residencia, ingresos y gastos se sirven solo en
  `/profile`, `/profile/income` y `/profile/expenses` al propio usuario. Ni estos datos ni los
  pagadores, comercios e importes de las estimaciones se escriben en los logs o en los errores (un 422 solo nombra el campo), tampoco van
  en los datos públicos de la sesión, y se borran con la cuenta.
- **APIs privadas:** desactivables por proveedor y fuera del multiusuario salvo revisión legal (fase 1, §7).
- **Datos sensibles en el frontend:** el modo privacidad oculta importes en pantalla y en documentos generados.

---

## 9. Despliegue (v1)

![Despliegue de la v1](diagrams/fase-3-10-despliegue.svg)

- Un único `docker compose up` levanta todo; las migraciones de Alembic se aplican al arrancar el backend.
- Copias de seguridad: volcado diario de PostgreSQL y de los volúmenes de ficheros, cifradas.
- **Etapa 1, local:** puertos publicados solo en `127.0.0.1`; secretos en el llavero del sistema.
- **Etapa 2, servidor propio en GCP:** los mismos servicios con `docker-compose.prod.yml`; acceso solo por VPN, secretos en Secret Manager y copias fuera del servidor. Para pasar de una etapa a otra hay que volcar la base de datos, restaurarla en el servidor y llevar la misma clave maestra.

### 9.1 Despliegue en Google Cloud

![Despliegue en Google Cloud](diagrams/fase-3-11-despliegue-gcp.svg)

- **Monolito en una VM.** Una e2-small (2 GB, Debian 12, Shielded VM) en `europe-southwest1`
  (Madrid), siempre encendida. Docker Compose ejecuta Caddy, el frontend (Next.js con Better
  Auth), el backend (FastAPI, planificador y CLI `aaf`) y PostgreSQL 18. Una sola base `aaf`
  guarda los datos de A&F y las tablas de Better Auth: no hace falta Cloud SQL ni Redis.
- **Solo por VPN.** El cortafuegos admite únicamente UDP 51820 (WireGuard) y TCP 22 desde
  Identity-Aware Proxy. Caddy escucha solo en la interfaz `wg0` (10.8.0.1).
  `vpn.assets-and-funds.com` apunta a la IP estática y `app.assets-and-funds.com` a 10.8.0.1.
  El certificado de Let's Encrypt se obtiene por reto DNS-01 en Cloud DNS, sin abrir el 443.
- **Secretos.** La clave maestra, la contraseña de la base, `BETTER_AUTH_SECRET` y la clave de
  WireGuard viven en Secret Manager y se leen al arrancar. La VM usa una cuenta de servicio
  con permisos mínimos. Una regla del host impide que `frontend` y `db` lleguen al servidor de
  metadatos: solo `caddy` (reto DNS) y `backend` (copias) usan esa cuenta.
- **Datos y copias.** Disco persistente de 30 GB con instantáneas diarias (7 días). La copia
  cifrada de `aaf backup` se sube cada noche a Cloud Storage; una regla de ciclo de vida la
  borra a los 30 días. La VM solo puede crear objetos: no los lee ni los borra. Para restaurar,
  el operador descarga la copia con su propia cuenta y la envía a `data/inbox` de la VM por IAP.
- **Publicación.** GitHub Actions construye las imágenes y las sube a Artifact Registry con
  Workload Identity Federation, sin claves de larga duración. La VM las descarga al desplegar.
- **Operación.** Ops Agent envía logs y métricas a Cloud Logging y Cloud Monitoring, con alertas
  de caída y de copia fallida. Un presupuesto de facturación de 30 €/mes avisa de desvíos; el
  coste previsto ronda 20–25 €/mes.
- **Servicios externos.** A los proveedores solo llama el backend, siempre por `ReadOnlyClient`
  (solo `GET`): Trading 212, Enable Banking (PSD2), MyInvestor, el BCE y Yahoo Finance; Trade
  Republic (`pytr`) llegará con H6. Aparte, Caddy sale a Let's Encrypt y Cloud DNS, y el backend
  sube las copias a Cloud Storage.
- **Riesgos.** MyInvestor y Trade Republic pueden bloquear o pedir verificación desde una IP de
  centro de datos, y el emparejamiento de Trade Republic se hace por SSH. La URL de retorno de
  PSD2 cambia al nuevo dominio. `caddy` y `backend` comparten la cuenta de servicio de la VM,
  con acceso a los secretos: quien comprometa `caddy` puede leer la clave maestra. Se acepta
  porque Caddy solo escucha en la VPN.
- **Hitos.** H12 a H15 del [plan de backend](fase-4-plan-backend.md#6-hitos).

---

## 10. Estructura del repositorio

```text
assets-and-funds/
├── backend/
│   ├── pyproject.toml · uv.lock
│   ├── openapi.json                # contrato versionado
│   ├── alembic/                    # migraciones
│   ├── src/assets_and_funds/
│   │   ├── routers/                # GET y escrituras propias (§7)
│   │   ├── services/               # sync, merge, reconciliation, gains, xray, valuation, import, documents
│   │   ├── repositories/
│   │   ├── models/                 # ORM (SQLAlchemy)
│   │   ├── schemas/                # Pydantic (API y modelos canónicos)
│   │   ├── adapters/
│   │   │   ├── trading212/ · trade_republic/ · myinvestor/ · revolut/ · psd2/ · crypto/ · reference/
│   │   │   └── registry.py         # manifiestos
│   │   ├── documents/              # plantilla única (tokens del mock)
│   │   ├── cli.py                  # administración (importar, conectar, refrescar)
│   │   └── telemetry.py            # OpenTelemetry y formato de log
│   └── tests/                      # unitarios y de contrato (fixtures anonimizadas)
├── frontend/
│   ├── package.json · bun.lock
│   ├── messages/es.json · en.json
│   └── src/ (app/, components/ui/ de shadcn, lib/api/ generado, mocks/)
├── mock/                           # sistema de diseño de referencia
├── docs/
└── docker-compose.yml
```

---

## 11. Evolución hacia el multiusuario

| Aspecto | v1 (personal) | Multiusuario |
|---|---|---|
| PSD2 | Modo restringido de Enable Banking (cuentas propias) | Contrato con el agregador bajo su licencia (fase 1, §7) |
| APIs privadas | Activadas por decisión del titular | Desactivadas por defecto; solo importación y APIs oficiales |
| Usuarios | Registro y acceso con Better Auth; `user_id` en `connection`, `snapshot`, `instrument_breakdown`, `profile` y `profile_value` (lo demás cuelga de la conexión) | Más usuarios sobre el mismo diseño; `user_id` en cada tabla nueva que no cuelgue de una conexión |
| Escrituras propias | CLI y ajustes del perfil | Endpoints autenticados de subida y conexión |
| Planificador | APScheduler en proceso | ARQ con Redis y trabajadores separados |
| Datos de referencia | Licencias de uso personal | Revisar licencias de redistribución (EODHD, gestoras) |

---

## 12. Preguntas abiertas

- [x] CLI en la v1 para las escrituras propias (§7): **confirmado**, salvo la lista cerrada de la API.
- [x] PostgreSQL frente a SQLite: **PostgreSQL** (decisión 3).
- [x] Dónde se ejecuta la v1: **primero en local, después en una VM de Google Cloud por VPN** (decisión 11, §9).
