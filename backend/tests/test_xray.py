import asyncio
import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from typer.testing import CliRunner

from assets_and_funds.cli import app as cli_app
from assets_and_funds.exceptions import ParseError
from assets_and_funds.main import create_app
from assets_and_funds.models import Account, Connection, Instrument
from assets_and_funds.repositories.breakdowns import BreakdownRepository
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.schemas.xray import BreakdownInput
from assets_and_funds.services.sync import sync_connection
from assets_and_funds.services.xray import _rounded_weights
from tests.test_sync import BOX, setup
from tests.test_views import _no_job, add_user


def test_breakdown_rejects_invalid_weights() -> None:
    base = {
        "isin": "US0000000001",
        "dimension": "sector",
        "as_of": datetime.now(UTC),
        "source": "factsheet",
    }
    for buckets in (
        {"information-technology": "1.1"},
        {"unclassified": "0.5"},
        {"information-technology": "NaN"},
        {"information-technology": "0"},
        {"information-technology": "0.6", "financials": "0.5"},
    ):
        with pytest.raises(ValidationError):
            BreakdownInput(**base, buckets=buckets)


@pytest.mark.parametrize(
    ("dimension", "code"), [("country", "UK"), ("country", "EU"), ("currency", "ABC")]
)
def test_breakdown_rejects_non_iso_codes(dimension: str, code: str) -> None:
    with pytest.raises(ValidationError):
        BreakdownInput.model_validate(
            {
                "isin": "US0000000001",
                "dimension": dimension,
                "as_of": datetime.now(UTC),
                "source": "factsheet",
                "buckets": {code: "1"},
            }
        )


def test_rounded_weights_preserve_total_and_unclassified() -> None:
    buckets = _rounded_weights(
        {"a": Decimal(1), "b": Decimal(1), "unclassified": Decimal(1)}, Decimal(3)
    )
    assert sum((bucket.weight for bucket in buckets), Decimal(0)) == Decimal(1)
    assert any(bucket.bucket == "unclassified" for bucket in buckets)
    assert _rounded_weights({}, Decimal(0)) == []

    tiny_unknown = _rounded_weights(
        {"a": Decimal("999.999"), "unclassified": Decimal("0.001")}, Decimal(1000)
    )
    assert sum((bucket.weight for bucket in tiny_unknown), Decimal(0)) == Decimal(1)
    assert next(bucket.weight for bucket in tiny_unknown if bucket.bucket == "unclassified") > 0


@pytest.mark.usefixtures("database")
async def test_xray_exposes_partial_coverage_and_isolates_users(tmp_path: Path) -> None:
    engine, _, registry, cid = await setup()
    await sync_connection(engine, registry, lambda: BOX, cid, datetime.now(UTC))
    token = await add_user("xray@example.test")
    stranger = await add_user("other@example.test")
    async with AsyncSession(engine) as session, session.begin():
        connection = await session.get(Connection, cid)
        assert connection is not None
        connection.user_id = "id-xray@example.test"
        await FxRepository(session).upsert([(datetime.now(UTC).date(), "USD", Decimal("1.06"))])
        instruments = list(await session.scalars(select(Instrument).order_by(Instrument.symbol)))
        instruments[0].isin = "US0000000001"
        instruments[1].kind = "fund"
        await session.flush()
        item = BreakdownInput(
            isin="US0000000001",
            dimension="sector",
            as_of=datetime.now(UTC),
            source="factsheet",
            buckets={"information-technology": Decimal("0.6")},
        )
        repo = BreakdownRepository(session)
        await repo.save("id-xray@example.test", [item])
        with pytest.raises(ParseError):
            await repo.save("id-other@example.test", [item])

    file = tmp_path / "breakdowns.json"
    file.write_text(
        json.dumps(
            [
                {
                    "isin": "US0000000001",
                    "dimension": "sector",
                    "source": "factsheet",
                    "as_of": datetime.now(UTC).isoformat(),
                    "buckets": {"information-technology": "0.6"},
                }
            ]
        )
    )
    result = await asyncio.to_thread(
        CliRunner().invoke,
        cli_app,
        ["xray", "import-breakdowns", "id-xray@example.test", str(file)],
    )
    assert result.exit_code == 0, result.output

    app = create_app()
    app.router.lifespan_context = _no_job
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        response = client.get("/xray")
        assert response.status_code == 200
        data = response.json()
        assert data["total_value"]["amount"] == "300.00"
        exposures = {e["dimension"]: e["buckets"] for e in data["exposures"]}
        coverage = {c["dimension"]: Decimal(c["covered"]) for c in data["coverage"]}
        assert all(
            sum(Decimal(b["weight"]) for b in buckets) == 1 for buckets in exposures.values()
        )
        assert coverage["sector"] == Decimal("0.2000")
        assert coverage["asset-class"] == Decimal("0.6667")
        assert coverage["provider"] == 1
        assert coverage["currency"] == Decimal("0.3333")
        dates = {c["dimension"]: datetime.fromisoformat(c["as_of"]) for c in data["coverage"]}
        # The sector breakdown is newer than its position; region has no data at all.
        assert dates["sector"] == dates["region"] == dates["provider"]
        assert Decimal(data["concentration_index"]) == Decimal("0.3333")
        assert {b["bucket"] for b in exposures["asset-class"]} == {
            "cash",
            "equity",
            "unclassified",
        }
        assert client.get(f"/xray?account={cid}").json()["total_value"]["amount"] == "300.00"
        client.headers["Authorization"] = f"Bearer {stranger}"
        assert client.get("/xray").json()["total_value"]["amount"] == "0.00"
        assert client.get(f"/xray?account={cid}").json()["total_value"]["amount"] == "0.00"
        async with AsyncSession(engine) as session, session.begin():
            account = await session.scalar(select(Account))
            assert account is not None
            account.balance = Decimal("-1")
        client.headers["Authorization"] = f"Bearer {token}"
        overdrawn = client.get("/xray").json()
        assert overdrawn["total_value"]["amount"] == "200.00"
        assert "missing-data" in {w["code"] for w in overdrawn["warnings"]}
    await engine.dispose()
