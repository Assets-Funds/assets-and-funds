# Despliegue en el Mac

A&F corre en tu Mac: Docker para la base de datos y la API (`just all`), y la clave maestra en el llavero. No hay servidor aparte ni puertos expuestos: todo escucha solo en `127.0.0.1`.

## Copia diaria

`deploy/backup.sh` hace la copia cifrada (ver «Copias de seguridad» en el README). Para lanzarla cada día a las 03:00:

```bash
just backup-schedule      # instala el agente de launchd
just backup-unschedule    # lo quita
```

- Si el Mac está dormido a esa hora, launchd la lanza al despertar.
- El agente necesita que Docker esté abierto y la base de datos arrancada (`just db`). Activa «Abrir al iniciar sesión» en Docker Desktop.
- El registro queda en `data/backups/backup.log`.

## Una copia fuera del Mac

Una copia que solo está en este Mac se pierde con él. Los ficheros ya van cifrados, así que puedes guardarlos en un sitio externo sin más:

```bash
BACKUP_DIR="$HOME/Library/Mobile Documents/com~apple~CloudDocs/aaf-backups" deploy/backup.sh
```

Para que el agente diario use esa carpeta, añade `BACKUP_DIR` en `EnvironmentVariables` del `.plist` antes de instalarlo, o copia `data/backups/` a un disco externo cada cierto tiempo.

La clave maestra **no** va en esa copia: sin ella los ficheros no se abren. Guárdala aparte (gestor de contraseñas) y comprueba de vez en cuando con `just backup-verify`.

## Restaurar en un Mac vacío

1. Instala los requisitos del README, clona el repositorio y ejecuta los comandos de esta
   guía desde su raíz. Prepara la contraseña del nuevo PostgreSQL y las dependencias del frontend.

   ```bash
   mkdir -p secrets
   (umask 077; openssl rand -hex 24 > secrets/db_password)
   (cd frontend && bun install)
   ```

2. Recupera la clave maestra original del gestor de contraseñas y guárdala en el llavero del
   Mac. Usa el nombre de servicio `aaf-master-key` y la cuenta `aaf`. La receta
   `backup-restore` carga esa clave al ejecutar la CLI.

3. Arranca solo PostgreSQL y restaura la copia en una base temporal. Sustituye la ruta del
   ejemplo por la del fichero recuperado.

   ```bash
   just db
   just backup-restore "/ruta/a/la/copia.dump.enc" aaf_restore
   ```

4. Comprueba los totales en `aaf_restore`. Con la API y el frontend todavía parados,
   conserva la base vacía como `aaf_empty` y dale a la restaurada el nombre `aaf`.
   Así la API y Better Auth usarán la misma base al arrancar.

   ```bash
   docker compose exec -T db psql -U aaf -d postgres -v ON_ERROR_STOP=1 --single-transaction \
     -c 'ALTER DATABASE aaf RENAME TO aaf_empty' \
     -c 'ALTER DATABASE aaf_restore RENAME TO aaf'
   just all
   ```
