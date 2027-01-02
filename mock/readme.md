# Sistema de diseño · Gestión de activos

Sistema de diseño para una firma de gestión de activos y patrimonios: web pública institucional y área privada de clientes. Objetivo: **sobriedad, elegancia y confianza** — moderno en estructura, clásico en tipografía.

## Fuentes
- Paleta de partida aportada por el cliente (variables CSS estilo shadcn, `--radius: 0`, modo claro y oscuro). Se conserva íntegra en `tokens/colors.css` y se amplía con tonos financieros.
- No se aportó logotipo, código, Figma ni fotografía. **«Gestora» es un nombre provisional** que se escribe en Newsreader donde iría la marca.

## Índice
- `styles.css` — punto de entrada (solo `@import`).
- `tokens/` — `fonts.css`, `colors.css`, `semantic.css`, `typography.css`, `spacing.css`, `base.css`.
- `guidelines/` — tarjetas de fundamentos (color, tipo, espaciado, marca).
- `components/` — primitivas React:
  - `core/` Icon · `actions/` Button, IconButton · `forms/` Input, Select, Checkbox, Radio, Switch
  - `surfaces/` Card, Dialog, Tooltip · `feedback/` Badge, Toast · `navigation/` Tabs
  - `data/` Stat, Delta, DataTable, RiskScale
- [Mock publicado](https://assets-funds.github.io/assets-and-funds/) — la aplicación con datos ficticios; se genera desde `frontend/` y no tiene copia aquí.
- `ui_kits/sitio/` — web pública (inicio).
- `ds-loader.js` — carga `_ds_bundle.js` o, si aún no existe, compila `components/` en el navegador (para kits y tarjetas).
- `SKILL.md` — uso como Agent Skill.

### Adiciones intencionadas
Componentes específicos del sector, fuera del set estándar: **Icon** (envoltorio Lucide), **Stat** (KPI), **Delta** (variación con signo), **DataTable** (posiciones/movimientos), **RiskScale** (indicador SRI 1–7 de los KID europeos).

## CONTENT FUNDAMENTALS
- **Idioma:** español de España. Formato es-ES: `2.847.315,42 €`, `+6,84 %` (espacio antes de %), fechas `8 de diciembre de 2026` o `08 dic 2026`.
- **Tratamiento:** de **tú** («Entra en tu cuenta», «Revisa los datos»). La firma habla en **nosotros**.
- **Tono:** sereno, preciso, sin superlativos ni urgencia. Nada de «¡», «increíble», «maximiza». Se prefiere «con criterio», «disciplina», «transparencia».
- **Mayúsculas:** tipo frase en títulos y botones («Nueva operación», no «Nueva Operación»). Versalitas espaciadas solo en overlines y badges.
- **Cifras:** siempre con signo en variaciones (+ / − tipográfico), dos decimales en importes de cliente, sin decimales en cifras redondas de marketing.
- **Avisos legales** visibles y en tono neutro: «Rentabilidades pasadas no garantizan rentabilidades futuras.»
- **Datos estimados:** distingue siempre lo sugerido de lo manual, deja la evidencia tras un desplegable («Detalles») y no permitas editar en modo privacidad.
- **Emoji:** nunca. **Citas** en serif itálica con comillas latinas «».
- Ejemplos: «Preservar y hacer crecer su patrimonio, con criterio.» · «Las órdenes recibidas antes de las 14:00 se tramitan con el valor liquidativo del día.»

## VISUAL FOUNDATIONS
- **Color:** blanco puro + tinta casi negra (`--foreground`). Un único acento: azul institucional `--primary` para acciones y datos. `--primary-deep` (marino) para bloques de autoridad: login, cita de enfoque, pie, tarjeta inversa. Verde `--positive` / rojo `--negative` solo en cifras; `--destructive` solo en acciones irreversibles. Gráficos: un color por serie, `--chart-1…5` (azul, verde azulado, ámbar, violeta y rosa). El color nunca es la única pista: en la proyección, P50, P10 y P90 comparten `--chart-1` y se distinguen por el trazo (continuo, discontinuo y punteado) y por una etiqueta al final de cada línea, sobre una banda clara entre P10 y P90.
- **Tipografía:** *Newsreader* (serif, toque clásico) para titulares, cifras principales y citas; *IBM Plex Sans* para UI y texto; *IBM Plex Mono* para ISIN y referencias. Numerales tabulares en todo dato. Titulares con tracking negativo ligero; overlines 11 px, 0,14 em, mayúsculas.
- **Radio:** 0 en todo (botones, campos, tarjetas, diálogos, interruptores). Única excepción: radio buttons y puntos de aviso.
- **Bordes y reglas:** filete 1 px `--border` para contenedores; **regla fuerte** 1 px `--border-strong` (tinta) bajo cabeceras de tabla, sobre bandas de KPIs y listados editoriales — un recurso de prensa financiera clásica.
- **Tarjetas:** fondo blanco, filete 1 px, sin sombra, cabecera con overline + título serif 22 px, pie separado por filete. Variante hundida (`--muted`) e inversa (marino).
- **Sombras:** ninguna en superficies. `--shadow-pop` solo en capas flotantes (diálogo, toast, menú).
- **Fondos:** planos. Sin gradientes, texturas ni ilustraciones. Alternancia blanco / `--muted` / marino para ritmo de secciones. Única excepción: en el acceso, un degradado muy tenue del color de marca que se desplaza en vertical; detrás del formulario el fondo es liso.
- **Acceso:** en escritorio, el formulario y el bloque de presentación ocupan dos tercios de su mitad (máximo 608 px) y quedan a un 10 % del divisor, de modo que los márgenes exteriores son mayores que el hueco entre ambos. En móvil se muestra solo el formulario.
- **Imagen:** fotografía sobria — arquitectura, materiales, retratos naturales; tonos fríos o b/n, luz natural, sin stock sonriente. Marcadores rayados con etiqueta mono hasta disponer de fotos reales.
- **Layout:** contenedor 1152 px, márgenes 40 px, escala de 4 px (`--space-*`). Mucho aire vertical en web (96–112 px por sección); densidad media en la plataforma. Lateral fijo 240 px desde 1280 px (raíl de iconos de 64 px entre 1024 y 1279 px) y cabecera pegajosa 56 px (medidas de la app).
- **Hover:** fondos pasan a `--muted` (ghost/outline) o a `--primary-hover` (primario); enlaces subrayan. Sin escalados.
- **Pulsado / foco:** foco con borde tinta + halo `--ring-soft` 3 px. Sin efecto de encogido.
- **Animación:** mínima y funcional: 120–280 ms, `cubic-bezier(0.2,0,0,1)`, solo color, posición del interruptor y opacidad. Sin rebotes. El degradado del acceso dura 16 s en bucle y queda quieto si se pide reducir el movimiento.
- **Transparencia/desenfoque:** solo el velo `--overlay` de los diálogos. Sin blur.
- **Modo oscuro:** `class="dark"` en `<html>` (los alias semánticos se resuelven en :root).

## NAVEGACIÓN Y SIMULACIÓN
- **Menús:** Resumen, Cartera, Operaciones, Documentos y Simulación, en el lateral y en la barra inferior (cinco pestañas iguales en pantallas estrechas; la etiqueta nunca se parte ni se recorta).
- **Raíl de iconos:** entre 1024 y 1279 px el lateral muestra solo los iconos; cada enlace conserva su nombre para lectores de pantalla y como texto emergente, y las secciones de Cartera no aparecen. El nombre de la app pasa a la cabecera. La página actual lleva el filete azul de enlace.
- **Resultado desactualizado:** si cambian los datos después de simular, el resultado sigue a la vista con un aviso con icono y texto («Has cambiado los datos: vuelve a simular»), nunca solo con color, y el botón «Volver a simular». Si una simulación falla y queda a la vista una anterior, se dice que es de la anterior.
- **Supuestos y límites del resultado:** plegados; muestran la inflación y la subida salarial con las que se simuló, la historia usada, la parte sin historia, el número de simulaciones y el aviso sobre rentabilidades pasadas. Los avisos sobre los datos se cuentan a la vista y se detallan dentro, cada uno con su salida cuando la hay: Perfil (ingresos, gastos o préstamos), Cartera, «aaf sync», «aaf prices map» (activo sin fuente de precios) o, si falló la descarga de un histórico, volver a simular unos minutos después. Si faltan datos, esas salidas sustituyen al resultado.
- **Elección del objetivo:** controles segmentados (celdas unidas, la elegida en tinta) para el objetivo («Ninguno», «Vivienda», «Coche», «Ahorro», «Otro»), «El importe es» (solo en vivienda) y, debajo, «En precios de» («Hoy» o «La fecha del objetivo»). Los tres empiezan sin nada marcado. El plazo es un desplegable.
- **Supuestos:** inflación y subida salarial van plegados; el resumen muestra los dos valores, y dentro están las unidades («% al año») y «Restablecer supuestos». Se abren solos si un valor no es válido.
- **Escenarios:** el resultado va sin recuadro, con el título, la frase del año final y la unidad a un lado y el selector de unidad al otro (debajo en móvil). Abre con la cifra central (P50), grande, y a su lado la desfavorable (P10) y la favorable (P90); en pantallas estrechas la central ocupa la fila y las otras dos van debajo. Una nota explica que 1 de cada 10 simulaciones queda por debajo del P10, 1 de cada 10 por encima del P90 y que ninguna es una previsión. Debajo, la edad en el año final, o un enlace a Perfil si falta. Con objetivo, estas cifras son las del patrimonio sin él. Después van, en este orden, los avisos, el gráfico, el objetivo, la tabla anual y «Supuestos y límites». El resumen en texto del gráfico solo lo leen los lectores de pantalla. Con objetivo, el gráfico marca su mes con una línea vertical discontinua y el rótulo «Objetivo · dic 2029», a la izquierda de la línea pasada la mitad; el resumen también dice la fecha.
- **Unidad de los importes:** «Euros de hoy» (por defecto) o «Euros de cada año», en un control segmentado pequeño; la frase bajo el título dice siempre el año final y la unidad.
- **Tabla anual:** plegada tras «Ver tabla anual», con una fila por año (la primera, «Hoy, según tus datos»), la edad si se conoce y las tres cifras en la unidad elegida. El título de la tabla dice la unidad y el mes en que termina cada año. En pantallas estrechas se desplaza en horizontal, también con el teclado.
- **Resultado del objetivo:** solo con objetivo. La probabilidad se dice con palabras («Alcanzas el objetivo en el 34,49 % de las simulaciones») con una barra decorativa debajo, y el mes, el precio (la entrada en una vivienda simulada como entrada, el importe en un objetivo de ahorro) y lo que falta (mediana) van en una lista, siempre en euros del mes del objetivo. En compras, una frase junto a los escenarios avisa de que esas cifras no incluyen la compra, y una tabla de tres filas (desfavorable, central y favorable) compara, al final del plazo, el dinero disponible sin y con el objetivo (antes de restar deudas), en la unidad elegida; se avisa de que solo se compra en las simulaciones que pueden pagarlo. En un objetivo de ahorro una frase sustituye a la tabla, porque ahorrar no cambia la proyección. El nombre del objetivo no aparece en el resultado.
- **Objetivos en modo privacidad:** el importe y el nombre se sustituyen por la máscara y «Muestra los valores para editarlo»; plazo y supuestos siguen editables, y en el resultado se ocultan los importes y la edad.

## PERFIL
- **Disposición:** cabecera (título e identidad), resumen, datos y cuenta, en ese orden. Desde 1024 px, cabecera y datos a la izquierda y resumen y cuenta en una columna de 300 px; el conjunto no pasa de 1160 px.
- **Identidad:** bajo el título, el avatar de 56 px con el botón de cámara, el nombre con su lápiz y el correo; con foto, «Quitar foto» junto al correo. El lápiz cambia el nombre por un campo con «Guardar» y «Cancelar», y el foco vuelve al lápiz; un nombre vacío no se guarda.
- **Cuenta:** «Cerrar sesión» y, como enlace discreto, «Cerrar cuenta», que abre el recuadro de confirmación con la contraseña; el foco va a la contraseña y vuelve al enlace al cancelar.
- **Lo que usa tu simulación:** ingresos netos y gastos al año, ahorro estimado al mes («Sin dato» si falta o no se pudo leer) y «Simular con estos datos», que entre 640 y 1023 px va a la derecha de las cifras y baja si no cabe. «Por revisar» cuenta las filas marcadas y enlaza cada una: el enlace la despliega, la muestra y le da el foco. Sin filas por revisar no aparece. Un tipo de deducciones vacío dice «Por defecto».
- **Secciones:** Datos personales, Ingresos y Gastos, sin recuadro, con un filete bajo el título y, en Ingresos y Gastos, el total a su derecha («netos al año», «al año»); en Datos personales, ahí va «Editar» con un lápiz.
- **Filas:** cada estimación es una fila plegada, con el nombre, el origen («Sugerido» o la etiqueta «Manual»), la cifra y la frecuencia a la vista; dentro van los detalles, los movimientos y «Editar». Una fila sin datos dice «Sin dato» y ofrece «Añadir», un enlace con el signo más, sin desplegarse. Los nombres largos se parten, nunca se recortan.
- **Revisar:** la etiqueta marca solo los candidatos y las cifras que cuentan y tienen avisos; nunca lo excluido ni lo que ya está en Otros gastos.
- **Gastos:** Suscripciones, Recibos, Préstamos, Otros y, plegado, «No se cuentan». El capital pendiente de un préstamo va en sus detalles. Un candidato dice «Ya se cuenta en Otros gastos» y, al desplegarlo, elige cómo se cuenta: «Recurrente», «En otros gastos» (marcado) o «No se cuenta», con «Guardar»; si falta el tipo (para «Recurrente»), el importe o la frecuencia, pide completarlo en «Editar». En modo privacidad está desactivado. Un recurrente sin tipo cuenta y va en Otros.
- **Modo privacidad:** un único aviso arriba, los importes y datos ocultos y todos los botones de edición desactivados, nombre y foto incluidos.

## ICONOGRAPHY
- **Lucide** vía CDN (`lucide@0.469.0` UMD), trazo 1,5, monocromo `currentColor`, tamaños 16 / 18 / 20 px. Componente `Icon name="ArrowUpRight"` (PascalCase).
- Sustitución: no se aportó set propio; Lucide se eligió por su trazo fino y neutro. **Reemplazar si la marca tiene iconos propios.**
- Flechas `ArrowUpRight/ArrowDownRight` para variaciones; `Lock` para acceso seguro. Sin emoji, sin iconos rellenos, sin unicode decorativo.
