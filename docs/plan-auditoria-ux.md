# Plan de soluciones de la auditoría UX

Cuatro fases, con una rama y una PR cada una: **A**, fallos visuales; **B**, textos y claridad;
**C**, accesibilidad; **D**, pulido. Las fases A y B están implementadas; el resto, pendiente.

## Resumen

| Fase | Problema | Solución | Listo cuando |
|---|---|---|---|
| A | Tarjetas de entidades desbordadas | Cabecera con salto de línea y columnas según el ancho disponible | No hay solapes a 375, 1024, 1280 y 1440 px |
| A | Plusvalía cortada | El porcentaje puede bajar a una segunda línea | Se lee entero con importes de 7 cifras |
| B | «Rendimiento» engaña | Renombrar a «Evolución del patrimonio» y anotar las aportaciones | El gráfico se entiende sin leer las tarjetas |
| B | BBVA muestra «0,00 €» | Comprobar qué envía el backend; sin dato válido, mostrar «—» | Un error nunca parece un saldo real |
| B | Aviso de datos antiguos sin salida | Enlazar a las entidades afectadas | Desde el aviso se llega a la acción |
| D | Total repetido y gráficos poco útiles | Quitar el total del gráfico; un solo gráfico circular con selector | Menos repetición sin perder datos |

## Cartera

| Fase | Problema | Solución | Listo cuando |
|---|---|---|---|
| A | Nombres solapados | Arreglo común del logo en posiciones y efectivo | No hay texto encima de otro |
| C | Enlaces y cabeceras de orden pequeños | Ampliar la zona pulsable sin agrandar el icono | Miden al menos 24×24 px |
| D | En móvil, los importes tocan el borde | Margen derecho en la tabla | Hay separación a 375 px |

## Operaciones

| Fase | Problema | Solución | Listo cuando |
|---|---|---|---|
| A | Nombres solapados en órdenes y movimientos | El mismo arreglo común | Se comprueban las cuatro pestañas |
| D | En móvil, los filtros ocupan mucho | Botón «Filtros» que indique cuántos hay activos | La primera fila se ve sin desplazarse mucho |

## Documentos

| Fase | Problema | Solución | Listo cuando |
|---|---|---|---|
| B | El formato se ve como `application/pdf` | Mostrar «PDF» o «CSV» | No se ven tipos técnicos |
| D | El tamaño aparece como «412,9kB» | Separar número y unidad | Se lee «412,9 kB» |

## Otras páginas y elementos comunes

| Fase | Zona | Solución |
|---|---|---|
| A | Logo de entidad | Versión compacta: monograma cuadrado y nombre solo para lectores de pantalla |
| B | Todos los textos | Unificar en «tú», incluidas las páginas legales |
| B | Notificaciones | Explicar qué hacer en la app; el comando, como detalle desplegable |
| B | Cabecera | Botón visible para el modo incógnito |
| B | Aviso PSD2 | Solo donde hay saldos: Resumen y Cartera |
| C | Tarjetas | Títulos como `h2` |
| C | Colores | Oscurecer el texto gris y el borde de los campos en modo claro |
| D | Todas las páginas | Título de pestaña propio, `theme-color` y `color-scheme` |
| D | Errores | `error.tsx` y `not-found.tsx` con una forma de volver |
| D | Animaciones | Desenfocar importes solo al cambiar el modo incógnito; quitar `transition-all` |
| D | Gráfico | Periodo en la URL |

Acceso, Registro, Perfil y Búsqueda no tienen fallos propios; les afectan los cambios comunes.

## Comprobación de cada fase

- Revisar a 375 y 1280 px, en claro y oscuro, con nombres largos e importes grandes.
- Pasar los tests, `lint`, `typecheck` y `pre-commit`.
- Actualizar `frontend/README.md` y los prototipos de `mock/` si cambia lo que describen.
