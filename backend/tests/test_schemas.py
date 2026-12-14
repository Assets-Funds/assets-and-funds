from datetime import UTC, datetime
from decimal import Decimal

import pytest
from pydantic import ValidationError

from assets_and_funds.schemas.common import Money, Page, Source
from assets_and_funds.schemas.connections import Connection


def test_money_serialises_as_decimal_string() -> None:
    money = Money(amount=Decimal("1234.50"), currency="EUR")
    assert money.model_dump(mode="json") == {"amount": "1234.50", "currency": "EUR"}


def test_money_keeps_precision_that_a_float_would_lose() -> None:
    money = Money(amount=Decimal("0.1") + Decimal("0.2"), currency="EUR")
    assert money.model_dump(mode="json")["amount"] == "0.3"


def test_money_schema_declares_a_string() -> None:
    amount = Money.model_json_schema(mode="serialization")["properties"]["amount"]
    assert amount["type"] == "string"


@pytest.mark.parametrize("currency", ["eur", "EURO", "E1R"])
def test_currency_must_be_iso_4217_shaped(currency: str) -> None:
    with pytest.raises(ValidationError):
        Money(amount=Decimal(1), currency=currency)


def test_source_channel_is_closed() -> None:
    Source(provider="trading212", channel="official-api")
    with pytest.raises(ValidationError):
        Source.model_validate({"provider": "trading212", "channel": "scraping"})


def test_page_envelope() -> None:
    page = Page[int](items=[1, 2], page=1, page_size=50, total=2)
    assert page.model_dump() == {"items": [1, 2], "page": 1, "page_size": 50, "total": 2}


def test_naive_datetimes_are_refused() -> None:
    base: dict[str, object] = {
        "id": "c1",
        "provider_id": "bbva",
        "provider_name": "BBVA",
        "channel": "psd2",
        "status": "ok",
        "reason": None,
        "status_since": None,
        "consent_expires_at": None,
        "file_formats": [],
    }
    Connection.model_validate({**base, "last_success_at": datetime.now(UTC)})
    with pytest.raises(ValidationError):
        Connection.model_validate({**base, "last_success_at": datetime(2026, 1, 1)})  # noqa: DTZ001
