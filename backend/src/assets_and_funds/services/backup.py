"""Encrypted database backups (fase 4, H11).

Everything the app keeps (movements, positions, documents and imported files) lives in
PostgreSQL, so one dump is the whole backup. The dump is encrypted with the master key before it
touches the disk, and the tools run inside the ``db`` container: nothing is installed on the host.
"""

import subprocess
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from assets_and_funds.exceptions import BackupError
from assets_and_funds.vault import SecretBox

SUFFIX = ".dump.enc"
PREFIX = "aaf-"
DATABASE = "aaf"
DB_EXEC = ["docker", "compose", "exec", "-T", "db"]
ROW_COUNTS = (  # exact row count of every table, one "name|count" line each
    "select table_name || '|' || (xpath('/row/c/text()', query_to_xml("
    "format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]"
    " from information_schema.tables where table_schema = 'public' "
    "and table_type = 'BASE TABLE' order by 1"
)

Run = Callable[[list[str], bytes | None], bytes]


def run_command(args: list[str], data: bytes | None = None) -> bytes:
    """Run a command and return its output.

    Raises:
        BackupError: If it fails; the message is the tool's own, never the data.
    """
    done = subprocess.run(args, input=data, capture_output=True, check=False)  # noqa: S603
    if done.returncode:
        raise BackupError(f"{args[-1]} failed: {done.stderr.decode(errors='replace').strip()}")
    return done.stdout


def create_backup(
    box: SecretBox, directory: Path, now: datetime, keep: int = 14, run: Run = run_command
) -> Path:
    """Dump the database, encrypt it, write it, and drop the oldest copies beyond ``keep``.

    Raises:
        BackupError: If retention is below one copy or the database dump fails.
    """
    if keep < 1:
        raise BackupError("Backup retention must be at least one copy")
    dump = run([*DB_EXEC, "pg_dump", "-Fc", "-U", DATABASE, DATABASE], None)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{PREFIX}{now:%Y%m%d-%H%M%S}{SUFFIX}"
    path.write_bytes(box.encrypt(dump))
    path.chmod(0o600)
    for old in sorted(directory.glob(f"{PREFIX}*{SUFFIX}"))[:-keep]:
        old.unlink()
    return path


def row_counts(database: str, run: Run = run_command) -> dict[str, int]:
    """Count the rows of every table of a database."""
    out = run([*DB_EXEC, "psql", "-U", DATABASE, "-d", database, "-At", "-c", ROW_COUNTS], None)
    pairs = (line.split("|") for line in out.decode().splitlines() if line)
    return {name: int(count) for name, count in pairs}


def restore_backup(box: SecretBox, file: Path, database: str, run: Run = run_command) -> None:
    """Restore a backup into a new, empty database.

    Raises:
        BackupError: If the database name is the live one or the restore fails.
        SecretsError: If the master key is wrong or the file was altered.
    """
    if database == DATABASE:
        raise BackupError("Refusing to restore over the live database: pick another name")
    dump = box.decrypt(file.read_bytes())
    run([*DB_EXEC, "createdb", "-U", DATABASE, database], None)
    try:
        run([*DB_EXEC, "pg_restore", "-U", DATABASE, "-d", database, "--no-owner"], dump)
    except BackupError:
        run([*DB_EXEC, "dropdb", "-U", DATABASE, database], None)
        raise


def verify_backup(
    box: SecretBox, file: Path, scratch: str = "aaf_verify", run: Run = run_command
) -> dict[str, tuple[int, int]]:
    """Restore a backup into a scratch database and compare its row counts with the live one.

    Returns:
        The tables whose counts differ, as ``name -> (live, restored)``; empty when they match.
        The scratch database is always dropped.
    """
    restore_backup(box, file, scratch, run)
    try:
        restored = row_counts(scratch, run)
    finally:
        run([*DB_EXEC, "dropdb", "-U", DATABASE, scratch], None)
    live = row_counts(DATABASE, run)
    return {
        table: (live.get(table, 0), restored.get(table, 0))
        for table in live | restored
        if live.get(table) != restored.get(table)
    }
