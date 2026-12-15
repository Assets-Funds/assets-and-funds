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

1. Instala los requisitos del README y clona el repositorio.
2. Guarda la clave maestra en el llavero: `security add-generic-password -a aaf -s aaf-master-key -w "<clave>"`.
3. `just db` y `cd backend && uv run aaf backup restore <fichero> aaf_restore`.
4. Comprueba los totales y, si todo va bien, renombra la base (`ALTER DATABASE`) o apunta `AAF_DATABASE_URL` a ella.
