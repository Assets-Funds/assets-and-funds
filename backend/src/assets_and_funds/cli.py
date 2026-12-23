"""``aaf``: administration CLI. It calls the same services as the API (fase 4, §4)."""

import asyncio
import json
import sys
from collections.abc import Awaitable, Callable, Mapping
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Annotated, get_args

import typer
from pydantic import SecretStr, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters import psd2
from assets_and_funds.adapters.registry import default_registry
from assets_and_funds.config import get_settings
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import AafError
from assets_and_funds.imports.manual import set_account, set_position
from assets_and_funds.imports.service import import_file
from assets_and_funds.main import app as api
from assets_and_funds.models import Snapshot
from assets_and_funds.reference import prices as yahoo
from assets_and_funds.repositories.breakdowns import BreakdownRepository
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.schemas.common import Channel
from assets_and_funds.schemas.xray import BreakdownInput
from assets_and_funds.services.backup import create_backup, restore_backup, verify_backup
from assets_and_funds.services.daily import load_ecb_rates, refresh_prices, run_daily
from assets_and_funds.vault import generate_key, load_box

app = typer.Typer(no_args_is_help=True, help="Assets & Funds administration.")
openapi_app = typer.Typer(no_args_is_help=True, help="The API contract.")
connections_app = typer.Typer(no_args_is_help=True, help="Provider connections.")
secrets_app = typer.Typer(no_args_is_help=True, help="The master key.")
app.add_typer(openapi_app, name="openapi")
app.add_typer(connections_app, name="connections")
positions_app = typer.Typer(no_args_is_help=True, help="Manual positions.")
accounts_app = typer.Typer(no_args_is_help=True, help="Manual cash balances.")
app.add_typer(secrets_app, name="secrets")
app.add_typer(positions_app, name="positions")
app.add_typer(accounts_app, name="accounts")
psd2_app = typer.Typer(no_args_is_help=True, help="Bank accounts through PSD2.")
app.add_typer(psd2_app, name="psd2")
prices_app = typer.Typer(no_args_is_help=True, help="Daily prices by ISIN.")
app.add_typer(prices_app, name="prices")
myinvestor_app = typer.Typer(no_args_is_help=True, help="MyInvestor through its web API.")
app.add_typer(myinvestor_app, name="myinvestor")
xray_app = typer.Typer(no_args_is_help=True, help="Portfolio composition data.")
app.add_typer(xray_app, name="xray")

backup_app = typer.Typer(no_args_is_help=True, help="Encrypted database backups.")
app.add_typer(backup_app, name="backup")


@xray_app.command("import-breakdowns")
def import_breakdowns(user_id: str, path: Path) -> None:
    """Import dated instrument allocations from a JSON file for one user."""
    try:
        items = TypeAdapter(list[BreakdownInput]).validate_json(path.read_bytes())
    except (OSError, ValidationError) as exc:
        raise typer.BadParameter("cannot read valid breakdown JSON", param_hint="path") from exc
    if not items or len(items) > 10000:
        raise typer.BadParameter("supply between 1 and 10000 breakdowns", param_hint="path")
    if any(item.as_of > datetime.now(UTC) for item in items):
        raise typer.BadParameter("breakdown dates cannot be in the future", param_hint="path")

    async def action(repo: ConnectionRepository) -> int:
        await BreakdownRepository(repo.session).save(user_id, items)
        return len(items)

    typer.echo(f"imported {_run(action)} breakdown(s)")


CONTRACT = Path(__file__).resolve().parents[2] / "openapi.json"
Fields = Annotated[list[str], typer.Option("--field", help="A credential to ask for; repeatable.")]


def render_contract() -> str:
    """Return the OpenAPI document exactly as it is committed."""
    return json.dumps(api.openapi(), indent=2, ensure_ascii=False) + "\n"


@openapi_app.command("export")
def export(
    check: Annotated[bool, typer.Option(help="Fail instead of writing if stale.")] = False,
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


@secrets_app.command("generate-key")
def generate_master_key() -> None:
    """Print a new master key. Store it in the keychain, not in a file in the repository."""
    typer.echo(generate_key())


def _run[T](action: Callable[[ConnectionRepository], Awaitable[T]]) -> T:
    """Run ``action`` in one transaction; report expected failures without a traceback."""

    async def go() -> T:
        engine = make_engine()
        try:
            async with AsyncSession(engine, expire_on_commit=False) as session, session.begin():
                return await action(ConnectionRepository(session))
        finally:
            await engine.dispose()

    try:
        return asyncio.run(go())
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None


def _seal(fields: list[str]) -> bytes | None:
    """Ask for each credential without echo, so none reaches the shell history, and encrypt."""
    if not fields:
        return None
    asked = {name: SecretStr(typer.prompt(name, hide_input=True)) for name in fields}
    return load_box(get_settings()).seal(asked)


@connections_app.command("add")
def add(
    provider_id: str,
    channel: Annotated[str, typer.Option(help=f"One of {', '.join(get_args(Channel))}.")],
    fields: Fields = [],  # noqa: B006 - Typer reads the default, it is never mutated
    name: Annotated[str | None, typer.Option(help="Display name; defaults to the id.")] = None,
) -> None:
    """Create a connection and store its credentials encrypted."""
    if channel not in get_args(Channel):
        raise typer.BadParameter(f"unknown channel {channel!r}", param_hint="--channel")

    async def action(repo: ConnectionRepository) -> str:
        known = next(
            (
                m
                for m in default_registry().manifests()
                if (m.provider_id, m.channel) == (provider_id, channel)
            ),
            None,
        )
        asked = fields or (list(known.credential_fields) if known else [])
        connection = await repo.add(
            provider_id,
            name or (known.provider_name if known else provider_id),
            channel,
            _seal(asked),
        )
        return connection.id

    typer.echo(_run(action))


@app.command("sync")
def sync(
    connection: Annotated[str | None, typer.Option(help="Read only this connection id.")] = None,
) -> None:
    """Run the daily cycle now: ECB rates, a read of each connection and today's snapshot."""

    async def go() -> Mapping[str, str]:
        engine = make_engine()
        try:
            return await run_daily(
                engine,
                default_registry(),
                lambda: load_box(get_settings()),
                datetime.now(UTC),
                load_ecb_rates,
                only=connection,
            )
        finally:
            await engine.dispose()

    for connection_id, outcome in asyncio.run(go()).items():
        typer.echo(f"{connection_id}  {outcome}")
    # shortcut: a failed read exits 0; the state is in `connections list` and in /summary warnings.


Conn = Annotated[str, typer.Option(help="Connection id (channel file-import or manual).")]


@positions_app.command("set")
def positions_set(  # noqa: PLR0913
    connection: Conn,
    name: str,
    quantity: str,
    price: str,
    isin: str = "",
    symbol: str = "",
    currency: str = "EUR",
    average_cost: Annotated[str, typer.Option(help="Per unit; defaults to the price.")] = "",
    kind: str = "other",
    asset_class: str = "other",
    price_date: Annotated[str, typer.Option(help="YYYY-MM-DD; defaults to today.")] = "",
) -> None:
    """Create or update one position by hand. The price stays as typed until the next update."""
    now = datetime.now(UTC)
    row = {
        "isin": isin, "symbol": symbol, "name": name, "kind": kind, "asset_class": asset_class,
        "currency": currency, "quantity": quantity, "average_cost": average_cost or price,
        "price": price, "price_date": price_date or now.date().isoformat(),
    }  # fmt: skip

    async def action(repo: ConnectionRepository) -> str:
        await set_position(repo.session, connection, row, now)
        return "saved"

    typer.echo(_run(action))


@accounts_app.command("set")
def accounts_set(
    connection: Conn,
    account: str,
    name: str,
    balance: str,
    currency: str = "EUR",
    balance_date: Annotated[str, typer.Option(help="YYYY-MM-DD; defaults to today.")] = "",
) -> None:
    """Create or update one cash balance by hand."""
    now = datetime.now(UTC)
    row = {
        "account": account, "name": name, "currency": currency, "balance": balance,
        "balance_date": balance_date or now.date().isoformat(),
    }  # fmt: skip

    async def action(repo: ConnectionRepository) -> str:
        await set_account(repo.session, connection, row, now)
        return "saved"

    typer.echo(_run(action))


@app.command("import")
def import_command(
    path: Annotated[Path, typer.Argument(exists=True, dir_okay=False, readable=True)],
    connection: Annotated[
        str,
        typer.Option(help="Connection id (file-import, manual, or MyInvestor private-api)."),
    ],
    dry_run: Annotated[bool, typer.Option(help="Validate and count, store nothing.")] = False,
) -> None:
    """Import a file into a connection; importing the same file twice changes nothing."""

    async def action(repo: ConnectionRepository) -> str:
        result = await import_file(
            repo.session, connection, path.name, path.read_bytes(), datetime.now(UTC), dry_run
        )
        return (
            f"{result.status}: format {result.format_id}, "
            f"{result.positions} positions, {result.cash} accounts, {result.movements} movements"
        )

    typer.echo(_run(action))


@connections_app.command("list")
def list_connections() -> None:
    """Show every connection. Credentials are never shown."""

    async def action(repo: ConnectionRepository) -> list[str]:
        return [
            f"{c.id}  {c.provider_id:<14} {c.channel:<12} {c.status:<13} "
            f"{'enabled' if c.enabled else 'disabled'}"
            for c in await repo.list()
        ]

    for line in _run(action):
        typer.echo(line)


@connections_app.command("reauth")
def reauth(connection_id: str, fields: Fields = []) -> None:  # noqa: B006
    """Replace the credentials after a 2FA or consent renewal and clear the failure state."""

    async def action(repo: ConnectionRepository) -> None:
        connection = await repo.get(connection_id)
        connection.secret = _seal(fields)
        connection.set_state("ok", None, datetime.now(UTC))
        connection.enabled = True

    _run(action)


@myinvestor_app.command("refresh")
def myinvestor_refresh() -> None:
    """Store a fresh web token (hidden prompt) and read MyInvestor right away.

    The token lives 15 minutes and cannot be renewed by A&F (the login needs a browser
    reCAPTCHA), so log in at myinvestor.es, copy the bearer token and run this at once.
    """

    async def action(repo: ConnectionRepository) -> str:
        found = [
            c
            for c in await repo.list()
            if (c.provider_id, c.channel) == ("myinvestor", "private-api")
        ]
        box = load_box(get_settings())
        token = SecretStr(typer.prompt("token", hide_input=True))
        secret = box.seal({"token": token})
        if found:
            found[0].secret = secret
            found[0].set_state("ok", None, datetime.now(UTC))
            found[0].enabled = True
            return found[0].id
        return (await repo.add("myinvestor", "MyInvestor", "private-api", secret)).id

    connection_id = _run(action)
    # shortcut: shells out to the same code as `aaf sync`; a failed read still exits 0.
    sync(connection_id)


@connections_app.command("disable")
def disable(connection_id: str) -> None:
    """Stop reading a connection and delete its stored credentials."""

    async def action(repo: ConnectionRepository) -> None:
        connection = await repo.get(connection_id)
        connection.enabled, connection.secret = False, None

    _run(action)


@prices_app.command("find")
def prices_find(isin: str) -> None:
    """List the listings for an ISIN with their last price, to choose which one to map."""

    async def go() -> list[str]:
        api = yahoo.client()
        try:
            lines = []
            for c in await yahoo.search(api, isin):
                priced = yahoo.client([c.symbol])
                try:
                    q = await yahoo.fetch_quote(priced, c.symbol)
                    lines.append(
                        f"{c.symbol}  {c.exchange}  {q.price} {q.currency}  {q.day}  {c.name}"
                    )
                except AafError:
                    lines.append(f"{c.symbol}  {c.exchange}  no price  {c.name}")
                finally:
                    await priced.aclose()
            return lines
        finally:
            await api.aclose()

    try:
        lines = asyncio.run(go())
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None
    typer.echo("\n".join(lines) or "no listings")


@prices_app.command("map")
def prices_map(isin: str, symbol: str) -> None:
    """Price an ISIN with a Yahoo symbol; it must answer a price now."""

    async def probe() -> yahoo.Quote:
        api = yahoo.client([symbol])
        try:
            return await yahoo.fetch_quote(api, symbol)
        finally:
            await api.aclose()

    async def store(repo: ConnectionRepository) -> None:
        await PriceRepository(repo.session).set_source(isin, symbol)

    try:
        quote = asyncio.run(probe())
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None
    _run(store)
    typer.echo(f"mapped: {symbol} {quote.price} {quote.currency} on {quote.day}")


@prices_app.command("refresh")
def prices_refresh() -> None:
    """Reprice the mapped positions now, without reading any connection."""

    async def go() -> int:
        engine = make_engine()
        try:
            return await refresh_prices(engine, yahoo.load_quotes)
        finally:
            await engine.dispose()

    typer.echo(f"{asyncio.run(go())} positions repriced")


snapshots_app = typer.Typer(no_args_is_help=True, help="The net-worth series.")
app.add_typer(snapshots_app, name="snapshots")


@snapshots_app.command("backfill")
def snapshots_backfill() -> None:
    """Store a reconstructed past series read from stdin (see ``scripts/rebuild_history.py``).

    Days that already have a snapshot are kept as they are.
    """
    points = json.loads(sys.stdin.read())

    async def action(repo: ConnectionRepository) -> int:
        owner = (await repo.list())[0].user_id
        stored = 0
        for p in points:
            day = date.fromisoformat(p["day"])
            if await repo.session.scalar(
                select(Snapshot.id).where(
                    Snapshot.day == day, Snapshot.user_id.is_not_distinct_from(owner)
                )
            ):
                continue
            by_provider = p["by_provider"]
            repo.session.add(
                Snapshot(
                    user_id=owner,
                    day=day,
                    total_value_eur=sum(Decimal(v) for v in by_provider.values()),
                    payload={
                        "by_provider": by_provider,
                        "reconstructed": True,
                        "approximated": p["approximated"],
                        "warnings": [],
                    },
                )
            )
            stored += 1
        return stored

    typer.echo(f"{_run(action)} snapshots stored")


AppId = Annotated[str, typer.Option(help="The Enable Banking application id.")]
KeyFile = Annotated[Path, typer.Option(help="The application's private key (PEM).")]


@psd2_app.command("banks")
def psd2_banks(app_id: AppId, key_file: KeyFile, country: str = "ES") -> None:
    """List the banks of a country with the exact names that ``link`` expects."""

    async def go() -> dict[str, int]:
        client = psd2.ConsentClient(psd2.make_jwt(app_id, key_file.read_bytes(), datetime.now(UTC)))
        try:
            return await client.banks(country)
        finally:
            await client.aclose()

    try:
        banks = asyncio.run(go())
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None
    typer.echo("\n".join(f"{name}  ({secs // 86400} days)" for name, secs in sorted(banks.items())))


@psd2_app.command("alias")
def psd2_alias(user_id: str, name: str) -> None:
    """Set the display alias on a user's existing PSD2 accounts."""
    alias = name.strip()
    if not alias:
        raise typer.BadParameter("the alias cannot be empty", param_hint="name")

    async def action(repo: ConnectionRepository) -> int:
        return await PortfolioRepository(repo.session).set_psd2_alias(user_id, alias)

    typer.echo(f"updated {_run(action)} account(s)")


@psd2_app.command("link")
def psd2_link(  # noqa: PLR0913
    provider_id: str,
    bank: Annotated[str, typer.Option(help="The bank's exact name, as `psd2 banks` shows it.")],
    app_id: AppId,
    key_file: KeyFile,
    redirect_url: Annotated[str, typer.Option(help="One of the URLs allowed for the application.")],
    country: str = "ES",
    days: Annotated[int | None, typer.Option(help="Consent length; the bank's maximum.")] = None,
) -> None:
    """Grant read access to one bank. Open the printed page, then paste the URL you land on."""
    pem = key_file.read_bytes()
    now = datetime.now(UTC)

    def ask(page: str) -> str:
        typer.echo(f"Open this page, sign in to the bank and allow access:\n\n{page}\n")
        return str(typer.prompt("Paste the full URL you were redirected to"))

    async def go() -> psd2.Linked:
        client = psd2.ConsentClient(psd2.make_jwt(app_id, pem, now))
        try:
            return await psd2.link(client, bank, country, redirect_url, now, ask, days)
        finally:
            await client.aclose()

    async def store(repo: ConnectionRepository, linked: psd2.Linked) -> str:
        secret = {
            "app_id": app_id,
            "private_key": pem.decode(),
            "session_id": linked.session_id,
            "accounts": json.dumps(linked.accounts),
        }
        box = load_box(get_settings())
        connection = await repo.add(
            provider_id, provider_id, "psd2", box.seal({k: SecretStr(v) for k, v in secret.items()})
        )
        connection.consent_expires_at = linked.expires_at
        return str(connection.id)

    try:
        linked = asyncio.run(go())
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None
    connection_id = _run(lambda repo: store(repo, linked))
    typer.echo(f"linked {len(linked.accounts)} account(s) until {linked.expires_at:%Y-%m-%d}")
    typer.echo(f"connection {connection_id}")
    typer.echo("If this bank was entered by hand, run `aaf connections disable` on that one.")


BACKUP_DIR = Path(__file__).resolve().parents[3] / "data" / "backups"


def _guard[T](action: Callable[[], T]) -> T:
    """Report expected failures without a traceback."""
    try:
        return action()
    except AafError as exc:
        typer.echo(f"error: {exc}", err=True)
        raise typer.Exit(1) from None


@backup_app.command("create")
def backup_create(
    directory: Path = BACKUP_DIR,
    keep: Annotated[int, typer.Option(help="Copies to keep (at least one).")] = 14,
) -> None:
    """Dump the database through the ``db`` container and store it encrypted."""
    path = _guard(
        lambda: create_backup(load_box(get_settings()), directory, datetime.now(UTC), keep)
    )
    typer.echo(f"backup written: {path}")


@backup_app.command("restore")
def backup_restore(file: Path, database: str) -> None:
    """Restore a backup into a new, empty database (never the live one)."""
    _guard(lambda: restore_backup(load_box(get_settings()), file, database))
    typer.echo(f"restored into database {database}")


@backup_app.command("verify")
def backup_verify(file: Path) -> None:
    """Restore a backup into a scratch database and compare its row counts with the live one."""
    differences = _guard(lambda: verify_backup(load_box(get_settings()), file))
    if differences:
        for table, (live, restored) in differences.items():
            typer.echo(f"{table}: live {live}, backup {restored}", err=True)
        raise typer.Exit(1)
    typer.echo("backup restores and every table has the same row count")
