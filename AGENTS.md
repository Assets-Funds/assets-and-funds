# Assets & Funds

## Instrucciones de desarrollo

- Lee primero [coding-rules](.codex/skills/coding-rules/SKILL.md) en cada tarea del repositorio.
  Aplica sus reglas de escritura de código y su flujo de issues, ramas, commits y PR.
- Para `backend/`, aplica [python-conventions](.codex/skills/python-conventions/SKILL.md).
  Para `frontend/`, aplica [typescript-conventions](.codex/skills/typescript-conventions/SKILL.md)
  y consulta también [frontend/AGENTS.md](frontend/AGENTS.md).
- Escribe la documentación en castellano. Usa inglés para el código, los identificadores,
  las ramas y los mensajes de commit.

## Documentación al día

Revisa qué documentos quedan afectados por cada cambio y actualízalos en el mismo commit:

- [README.md](README.md) para funciones, requisitos, arranque y comandos compartidos.
- [frontend/README.md](frontend/README.md) para configuración, autenticación y modos de ejecución.
- [docs/](docs/) para fuentes de datos, decisiones de arquitectura y estado de los planes.
- [Guía de diseño](mock/readme.md) y prototipos en `mock/` si cambia el sistema de diseño o el
  comportamiento que muestran.
- [Contrato OpenAPI](backend/openapi.json) si cambia la API. Regenera el archivo con la CLI
  del proyecto y comprueba el resultado.
- `AGENTS.md` y las skills si cambian las instrucciones de trabajo.
  [CLAUDE.md](CLAUDE.md) importa esta guía común.

El [mock publicado](https://assets-funds.github.io/assets-and-funds/) no se edita a mano: se genera
desde `frontend/` ([cómo](frontend/README.md#mock-estático)). Una ruta nueva de `frontend/src/app`
se añade a la lista de [mock-lib.ts](frontend/scripts/mock-lib.ts).

## Changelog y versiones

[CHANGELOG.md](CHANGELOG.md) se genera: no lo edites a mano. Su fuente son los mensajes de commit,
así que escribe cada asunto como la entrada que se va a publicar.

En cada push a `main`, el workflow [release](.github/workflows/release.yaml) ejecuta
[release.sh](.github/scripts/release.sh): por cada merge pendiente añade una sección al changelog,
crea la etiqueta `vX.Y.Z` en el commit fusionado (`feat` sube la versión menor y el resto, el
parche) y publica el commit `chore(release): publish vX.Y.Z`. Es el único push directo a `main`.
El formato está en [cliff.toml](cliff.toml).

Si cambias el script o `cliff.toml`, ejecuta `bash .github/scripts/test_release.sh` (necesita
`uvx`; solo usa repositorios temporales locales).

## Agentes de Claude Code y Codex

[.claude/agents/](.claude/agents/) define tres agentes con funciones separadas:

- **planner** (Opus): crea el plan de implementación y delega en los otros dos. No edita código.
- **builder** (Sonnet): implementa los pasos del plan y se encarga de git y GitHub.
- **explorer** (Haiku): solo lee. Es el único que abre ficheros grandes (más de 300 líneas o
  40 kB), documentos, `data/` y la base de datos. builder puede leer tramos de hasta 300 líneas
  de un fichero grande de código, porque los necesita para editarlo.

Para trabajar con el planner como agente principal, ejecuta `claude --agent planner`. El hook
[agent_guard.py](.claude/hooks/agent_guard.py) aplica estos límites; si lo cambias, ejecuta
`python3 .claude/hooks/test_agent_guard.py`. En la terminal de builder cubre los comandos
habituales, no todas las formas posibles de leer un fichero.

explorer genera dos índices en la raíz, ignorados por git: `CODEBASE.md` (árbol del código con
símbolos y dependencias) y `DOCUMENTS.md` (qué contiene cada documento leído y dónde).

Codex usa los mismos agentes desde [.codex/agents/](.codex/agents/). Cada TOML fija su modelo y
remite a las instrucciones de `.claude/agents/`, así que los cambios de función se hacen allí.
En Codex no se aplica el hook: los límites dependen solo de las instrucciones.

Para implementar una issue de principio a fin con los tres agentes, usa la skill
[build](.claude/skills/build/SKILL.md): `/build 42` en Claude Code, o `$build 42` en Codex
([.codex/skills/build/SKILL.md](.codex/skills/build/SKILL.md)). Acepta también un número, una URL
o un elemento del tablero del proyecto, y pide confirmación antes de elegir uno. Las dos copias
([.claude/skills/](.claude/skills/build/SKILL.md) y [.codex/skills/](.codex/skills/build/SKILL.md))
deben ser idénticas; cambia las dos a la vez. Cursor toma los agentes de `.claude/agents/` o
`.codex/agents/`, así que no se duplican.

Para crear un ticket a partir de una especificación o de una descripción de al menos 50 caracteres,
usa la skill [plan](.claude/skills/plan/SKILL.md): `/plan mid docs/spec.md` en Claude Code o
`$plan mid docs/spec.md` en Codex. El primer argumento fija cuánto pregunta: `low` lo infiere todo,
`mid` hace entre 3 y 5 preguntas y `high` hace una entrevista completa. En la terminal de Claude Code
sustituye al comando integrado `/plan`; el modo plan sigue disponible con `Mayús+Tab`. La copia de
[.codex/skills/](.codex/skills/plan/SKILL.md) debe ser idéntica; cambia las dos a la vez.

Para revisar una PR, una rama o los cambios sin confirmar, usa la skill
[pr-review](.claude/skills/pr-review/SKILL.md): `/pr-review 42` en Claude Code o `$pr-review 42` en
Codex. Reparte el trabajo entre los tres agentes: builder obtiene el diff y ejecuta las
comprobaciones, planner busca y descarta hallazgos, y explorer aporta los datos del código. La copia
de [.codex/skills/](.codex/skills/pr-review/SKILL.md) debe ser idéntica; cambia las
dos a la vez.

## Worktrees

Cuando crees un worktree, elimínalo sin esperar a que te lo pidan en cuanto su rama esté fusionada
en `main`. Comprueba antes que la PR figura como fusionada, sal del worktree y ejecuta
`git worktree remove <ruta>` desde el checkout principal. Si tiene cambios sin confirmar o commits
que no entraron en la PR, no uses `--force`: consérvalo y avisa al usuario.

## Pre-commit

Revisa [la configuración de pre-commit](.pre-commit-config.yaml) para conocer los hooks activos.
Instálalos una vez por clon con `pre-commit install`. Antes de cada commit y antes de subir la
rama, ejecuta desde la raíz:

```bash
pre-commit run --all-files
```

Corrige los fallos, revisa las modificaciones que hagan los hooks, añade las correcciones al
índice y repite hasta que pase. No uses `--no-verify`. Si hay trabajo en paralelo, ejecuta la
validación completa en un checkout que contenga tu cambio.

Los hooks no ejecutan tests. Ejecuta a mano los del área que cambies (`just test` los ejecuta
todos) antes de subir la rama; la CI los ejecuta en cada PR.

## Notas de dominio y errores conocidos

Registra aquí los errores confirmados que puedan repetirse y las reglas de dominio que afecten
a futuros cambios. Anota el síntoma, la causa, la regla que evita la regresión y un enlace al
issue, PR o documento correspondiente. Usa ejemplos ficticios y omite credenciales y datos reales.

Al cambiar un comportamiento, una integración o el flujo de trabajo, revisa las notas afectadas
y actualízalas en el mismo cambio. Corrige las que hayan quedado desactualizadas, fusiona las
duplicadas y elimina las que ya no sirvan. Si un error está resuelto, conserva su nota solo
mientras documente una regla vigente o ayude a prevenir una regresión.

- **Campos del tablero.** `gh project item-edit --url` responde que la issue no está en el tablero,
  aunque esté, y termina sin error. Edita con los identificadores del proyecto, el elemento, el
  campo y la opción, y comprueba el resultado con `gh project item-list`.
  [Issue #150](https://github.com/Assets-Funds/assets-and-funds/issues/150).
- **Solo lectura y aislamiento.** La aplicación agrega datos; nunca opera ni mueve dinero.
  Cada usuario accede únicamente a sus propios datos. Consulta la
  [arquitectura](docs/fase-3-arquitectura.md).
- **Datos privados del perfil.** `/profile` guarda edad, lugar de residencia, ingresos y gastos.
  El valor manual vive en su propia fila y prevalece sobre el inferido: una inferencia no lo
  toca; sin filas es desconocido y cero es un valor. No registres importes ni lugares, ni los
  lleves a la sesión pública. `POST /simulation` devuelve la edad (`opening_age`) solo a su
  dueño, sin registrarla, y el modo privacidad la oculta. Una escritura nueva en la API se añade
  a la lista de [test_contract.py](backend/tests/test_contract.py) y a la
  [fase 3, §7](docs/fase-3-arquitectura.md). Para comprobar rutas usa `iter_route_contexts`:
  `app.routes` no muestra las de los routers incluidos.
  [Issue #108](https://github.com/Assets-Funds/assets-and-funds/issues/108).
- **Simulación por `POST`.** `POST /simulation` solo calcula: no guarda nada y por eso está en
  `COMPUTATIONS` de [test_contract.py](backend/tests/test_contract.py), no entre las escrituras. Su
  cuerpo es privado: nunca va en la URL ni en los logs, y los errores solo nombran el campo.
  [Issue #116](https://github.com/Assets-Funds/assets-and-funds/issues/116).
- **Estimación de ingresos.** Nunca se añade una paga extra no observada; el solape de fichero y
  API cuenta una vez; bruto y neto nunca se suman; las filas manuales no se tocan; pagadores e
  importes no se escriben en los logs. El CSV no trae pagador y PSD2 sí: el nombre se propaga
  desde los movimientos duplicados, para no contar dos veces un salario.
  [Issue #109](https://github.com/Assets-Funds/assets-and-funds/issues/109).
- **Gastos recurrentes.** Una cuota no establece una deuda: el capital, el interés y el fin solo los
  escribe el usuario. Un `treatment` distinto de `count` no se suma como recurrente, y los candidatos
  ya están dentro de `other_spending`: sumarlos aparte los contaría dos veces.
  [Issue #110](https://github.com/Assets-Funds/assets-and-funds/issues/110).
- **Importes y divisas.** Conserva la precisión decimal y la divisa. La API envía importes como
  cadenas decimales y el backend calcula totales y conversiones. Consulta el
  [plan de frontend](docs/fase-5-plan-frontend.md).
- **Movimientos PSD2 duplicados.** Santander puede enviar una referencia posicional `fecha.n`.
  Usa el hash del contenido cuando la referencia no sea estable. Una entrada con un concepto
  que parezca una comisión tampoco se clasifica como tal: la comisión exige un importe saliente.
  [PR #70](https://github.com/Assets-Funds/assets-and-funds/pull/70).
- **Hidratación del gráfico de evolución.** El formateo del año corto con `Intl` dio resultados
  distintos en servidor y navegador. Conserva el formateo determinista del año del eje.
  [PR #58](https://github.com/Assets-Funds/assets-and-funds/pull/58).
- **Checks de seguridad en GitHub.** Snyk y GitGuardian reciben las credenciales vacías en las
  PR desde forks. Para cambios propios, abre la PR desde una rama del repositorio principal.
  [PR #72](https://github.com/Assets-Funds/assets-and-funds/pull/72).
- **Copias de seguridad.** Un cambio de directorio rompía las rutas relativas de
  verificación. Ejecuta las recetas de verificación y restauración desde la raíz y pasa la
  clave del llavero a la CLI. Valida que la retención sea positiva antes de crear o podar
  copias, porque un valor negativo podía eliminar también el fichero recién escrito.
  [PR #62](https://github.com/Assets-Funds/assets-and-funds/pull/62).

- **Importación de movimientos MyInvestor.** La cuenta de respaldo de fichero puede estar
  desactivada para evitar duplicar saldos. Importa el CSV de movimientos en la conexión
  `private-api` activa, sin cambiar su estado de sincronización y conservando la procedencia
  `file-import`. Deduplica por conexión y hash para permitir reimportaciones desde el respaldo.
  [PR #101](https://github.com/Assets-Funds/assets-and-funds/pull/101).
- **Pruebas con PostgreSQL.** Ejecuta pytest en serie: varias ejecuciones simultáneas
  reconstruyen el mismo esquema de `AAF_TEST_DATABASE_URL` y se interfieren. Se ejecuta a mano y
  en la CI, que lo hace en serie contra un PostgreSQL desechable.
  [PR #101](https://github.com/Assets-Funds/assets-and-funds/pull/101).
- **Tipo de instrumento de MyInvestor.** La radiografía cuenta toda acción (`stock`) como renta
  variable. Marca `stock` solo el grupo `BROKER` con tipo `RV`; un grupo o tipo desconocido es
  `other`, para no inventar la composición de un fondo.
  [PR #122](https://github.com/Assets-Funds/assets-and-funds/pull/122).
- **Renderizado del mock publicado.** La página llegó a publicarse en blanco. El workflow `pages`
  comprueba que cada pantalla se renderiza antes de publicar; no elimines esa comprobación.
  [PR #127](https://github.com/Assets-Funds/assets-and-funds/pull/127).
- **Borrado de cuenta con datos sincronizados.** Cerrar la cuenta fallaba porque varias claves
  foráneas hacia `connection` no tenían acción de borrado. Toda tabla nueva que cuelgue de un
  usuario o de una conexión necesita `ON DELETE CASCADE` y una prueba de borrado.
  [Issue #108](https://github.com/Assets-Funds/assets-and-funds/issues/108).
- **Una conexión de base de datos por petición.** La autenticación mantiene abierta la sesión de
  la petición; abrir otra a la vez puede agotar el pool con muchas llamadas simultáneas. Usa
  `Session` de la petición y, antes de una lectura con sesión propia, haz `commit`.
  [Issue #135](https://github.com/Assets-Funds/assets-and-funds/issues/135).
- **Fechas en las pruebas.** Una prueba con *snapshots* de fecha fija falló al cambiar el año,
  porque `change_ytd` parte del último del año anterior. Lo que dependa del día actual se siembra
  con fechas relativas a `datetime.now(UTC)`, no a `date.today()`, que es local.
  [Issue #180](https://github.com/Assets-Funds/assets-and-funds/issues/180).
