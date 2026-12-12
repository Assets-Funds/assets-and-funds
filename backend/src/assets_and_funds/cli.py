"""``aaf``: administration CLI. It calls the same services as the API (fase 4, §4)."""

import json
from pathlib import Path
from typing import Annotated

import typer

from assets_and_funds.main import app as api

app = typer.Typer(no_args_is_help=True, help="Assets & Funds administration.")
openapi_app = typer.Typer(no_args_is_help=True, help="The API contract.")
app.add_typer(openapi_app, name="openapi")

CONTRACT = Path(__file__).resolve().parents[2] / "openapi.json"


def render_contract() -> str:
    """Return the OpenAPI document exactly as it is committed."""
    return json.dumps(api.openapi(), indent=2, ensure_ascii=False) + "\n"


@openapi_app.command("export")
def export(
    check: Annotated[
        bool, typer.Option(help="Fail instead of writing if the file is stale.")
    ] = False,
    output: Annotated[Path, typer.Option(help="Where the contract is written.")] = CONTRACT,
) -> None:
    """Write ``backend/openapi.json``, the contract the frontend generates its client from."""
    text = render_contract()
    if not check:
        output.write_text(text, encoding="utf-8")
        return
    if not output.exists() or output.read_text(encoding="utf-8") != text:
        typer.echo("openapi.json is stale: run `uv run aaf openapi export`.", err=True)
        raise typer.Exit(1)
