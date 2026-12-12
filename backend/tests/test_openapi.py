from pathlib import Path

from typer.testing import CliRunner

from assets_and_funds.cli import CONTRACT, app

runner = CliRunner()


def test_committed_contract_is_up_to_date() -> None:
    result = runner.invoke(app, ["openapi", "export", "--check"])
    assert result.exit_code == 0, result.output


def test_check_fails_when_the_file_differs(tmp_path: Path) -> None:
    stale = tmp_path / "openapi.json"
    stale.write_text("{}\n")
    result = runner.invoke(app, ["openapi", "export", "--check", "--output", str(stale)])
    assert result.exit_code == 1
    assert stale.read_text() == "{}\n"


def test_export_writes_the_contract(tmp_path: Path) -> None:
    out = tmp_path / "openapi.json"
    assert runner.invoke(app, ["openapi", "export", "--output", str(out)]).exit_code == 0
    assert out.read_text() == CONTRACT.read_text()
