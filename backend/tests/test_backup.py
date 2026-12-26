from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr

from assets_and_funds.exceptions import BackupError, SecretsError
from assets_and_funds.services import backup
from assets_and_funds.vault import SecretBox, generate_key

DUMP = b"PGDMP-fake-dump-with-iban-ES0000"
NOW = datetime(2026, 12, 15, 3, 0, tzinfo=UTC)


class FakeDb:
    """Stands in for the ``db`` container and records what it was asked."""

    def __init__(self, restored_rows: int = 3) -> None:
        self.calls: list[list[str]] = []
        self.stdin: bytes | None = None
        self.restored_rows = restored_rows

    def __call__(self, args: list[str], data: bytes | None) -> bytes:
        self.calls.append(args)
        tool = args[len(backup.DB_EXEC)]
        if tool == "pg_dump":
            return DUMP
        if tool == "pg_restore":
            self.stdin = data
        if tool == "psql":
            rows = self.restored_rows if "aaf_verify" in args else 3
            return f"movement|{rows}\nposition|5\n".encode()
        return b""


def box() -> SecretBox:
    return SecretBox(SecretStr(generate_key()))


def test_create_backup_writes_an_encrypted_file_without_the_dump(tmp_path: Path) -> None:
    vault = box()
    path = backup.create_backup(vault, tmp_path, NOW, run=FakeDb())
    assert path.name == "aaf-20261215-030000.dump.enc"
    assert DUMP not in path.read_bytes()
    assert vault.decrypt(path.read_bytes()) == DUMP


def test_create_backup_keeps_only_the_newest_copies(tmp_path: Path) -> None:
    vault = box()
    for day in (13, 14, 15):
        backup.create_backup(vault, tmp_path, NOW.replace(day=day), keep=2, run=FakeDb())
    assert [p.name[4:12] for p in sorted(tmp_path.iterdir())] == ["20261214", "20261215"]


@pytest.mark.parametrize("keep", [0, -2])
def test_create_backup_rejects_invalid_retention_without_touching_copies(
    tmp_path: Path, keep: int
) -> None:
    vault, db = box(), FakeDb()
    existing = backup.create_backup(vault, tmp_path, NOW, run=FakeDb())
    original = existing.read_bytes()

    with pytest.raises(BackupError, match="at least one copy"):
        backup.create_backup(vault, tmp_path, NOW.replace(day=16), keep=keep, run=db)

    assert db.calls == []
    assert list(tmp_path.iterdir()) == [existing]
    assert existing.read_bytes() == original


def test_restore_backup_feeds_the_decrypted_dump_to_a_new_database(tmp_path: Path) -> None:
    vault, db = box(), FakeDb()
    path = backup.create_backup(vault, tmp_path, NOW, run=db)
    backup.restore_backup(vault, path, "aaf_copy", run=db)
    assert db.stdin == DUMP
    assert any("createdb" in call for call in db.calls)


def test_restore_backup_refuses_the_live_database(tmp_path: Path) -> None:
    vault = box()
    path = backup.create_backup(vault, tmp_path, NOW, run=FakeDb())
    with pytest.raises(BackupError):
        backup.restore_backup(vault, path, "aaf", run=FakeDb())


def test_restore_backup_with_another_key_fails_before_touching_the_database(
    tmp_path: Path,
) -> None:
    path = backup.create_backup(box(), tmp_path, NOW, run=FakeDb())
    db = FakeDb()
    with pytest.raises(SecretsError):
        backup.restore_backup(box(), path, "aaf_copy", run=db)
    assert db.calls == []


def test_verify_backup_reports_the_tables_whose_rows_differ(tmp_path: Path) -> None:
    vault = box()
    path = backup.create_backup(vault, tmp_path, NOW, run=FakeDb())
    assert backup.verify_backup(vault, path, run=FakeDb()) == {}
    assert backup.verify_backup(vault, path, run=FakeDb(restored_rows=2)) == {"movement": (3, 2)}
