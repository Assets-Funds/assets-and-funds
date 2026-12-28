"""Recurring expense proposals. All data is fictitious."""

from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from decimal import Decimal
from itertools import count

import pytest

from assets_and_funds.schemas.profile import Treatment
from assets_and_funds.services.expenses import (
    ExpenseEstimate,
    ExpenseItem,
    estimate_expenses,
)
from assets_and_funds.services.movements import CashMovement
from assets_and_funds.services.spending import reconcile_outflows

TODAY = date(2026, 1, 10)  # the window is 2025
_IDS = count()


def movement(
    day: date,
    amount: str,
    concept: str,
    counterparty: str | None = None,
    *,
    kind: str = "other",
    rate: bool = True,
    channel: str = "psd2",
) -> CashMovement:
    return CashMovement(
        id=f"m{next(_IDS):04}",
        account_id="a1",
        provider_id="bank",
        source_channel=channel,
        day=day,
        amount=Decimal(amount),
        currency="EUR",
        concept=concept,
        counterparty=counterparty,
        kind=kind,
        amount_eur=Decimal(amount) if rate else None,
    )


def monthly(
    amounts: Sequence[str],
    concept: str,
    counterparty: str | None = None,
    *,
    year: int = 2025,
    day: int = 5,
    kind: str = "other",
) -> list[CashMovement]:
    return [
        movement(date(year, month, day), f"-{amount}", concept, counterparty, kind=kind)
        for month, amount in enumerate(amounts, start=13 - len(amounts))
    ]


def anchors() -> list[CashMovement]:
    """Inflows that show the history starts before the window and reaches its end."""
    days = (date(2023, 11, 2), date(2025, 12, 30))
    return [movement(day, "1", "Ajuste") for day in days]


def estimate(
    movements: Sequence[CashMovement], treatments: Mapping[str, Treatment] | None = None
) -> ExpenseEstimate:
    reconciliation = reconcile_outflows([*anchors(), *movements], (), "Jane Doe", TODAY)
    result = estimate_expenses(reconciliation, "u1", treatments or {})
    assert result.residual is not None
    eligible = sum(
        (
            -m.amount_eur
            for m in movements
            if m.amount_eur is not None and date(2025, 1, 1) <= m.day <= date(2025, 12, 31)
        ),
        Decimal(0),
    )
    assert eligible == (
        result.observed("active")
        + result.observed("cancelled")
        + result.observed("ignored")
        + result.residual.observed
    )
    return result


def annual_recurring(result: ExpenseEstimate) -> Decimal:
    return sum(
        (i.annual_amount or Decimal(0) for i in result.items if i.status == "active"), Decimal(0)
    )


def only(result: ExpenseEstimate) -> ExpenseItem:
    (item,) = result.items
    return item


def test_estimate_expenses_averages_a_variable_electricity_bill() -> None:
    amounts = ["40", "60"] * 6

    item = only(estimate(monthly(amounts, "Recibo luz", "Volt SA")))

    assert (item.purpose, item.method, item.cadence) == ("bill", "direct-debit", "monthly")
    assert (item.status, item.confidence) == ("active", "high")
    assert item.amount == 50
    assert item.annual_amount == 600


def test_estimate_expenses_proposes_a_single_annual_charge_as_candidate() -> None:
    result = estimate([movement(date(2025, 3, 1), "-90", "Cuota anual Cloudbox", kind="card")])

    item = only(result)
    assert (item.cadence, item.status, item.confidence) == ("annual", "candidate", "low")
    assert result.residual is not None
    assert result.residual.observed == 90
    assert annual_recurring(result) == 0


def test_estimate_expenses_accepts_two_annual_charges() -> None:
    charges = [
        movement(date(year, 3, 1), "-90", "Suscripcion Cloudbox", kind="card")
        for year in (2024, 2025)
    ]

    item = only(estimate(charges))

    assert (item.purpose, item.cadence, item.status) == ("subscription", "annual", "active")
    assert item.confidence == "medium"
    assert item.observed == 90
    assert item.annual_amount == 90


def test_estimate_expenses_reads_rent_paid_by_transfer() -> None:
    rent = monthly(["700"] * 12, "Transferencia alquiler", "Ann Smith", kind="transfer")

    item = only(estimate(rent))

    assert (item.purpose, item.method, item.annual_amount) == ("bill", "transfer", Decimal(8400))


def test_estimate_expenses_flags_a_loan_paid_by_direct_debit() -> None:
    item = only(estimate(monthly(["250"] * 12, "Adeudo prestamo 00123", "Lend Bank")))

    assert (item.purpose, item.method) == ("loan", "direct-debit")
    assert item.review == ("unknown-loan-terms",)


def test_estimate_expenses_does_not_project_a_cancelled_service() -> None:
    gym = monthly(["30"] * 12, "Suscripcion gym")[:6]

    result = estimate(gym)

    item = only(result)
    assert item.status == "cancelled"
    assert result.observed("cancelled") == 180
    assert annual_recurring(result) == 0


def test_estimate_expenses_drops_a_service_cancelled_before_the_window() -> None:
    result = estimate(monthly(["30"] * 6, "Suscripcion gym", year=2024))

    assert result.items == ()


def test_estimate_expenses_detects_a_quarterly_bill() -> None:
    water = [movement(date(2025, m, 10), "-45", "Recibo agua") for m in (1, 4, 7, 10)]

    item = only(estimate(water))

    assert (item.cadence, item.annual_amount) == ("quarterly", Decimal(180))


def test_estimate_expenses_leaves_supermarket_shopping_in_the_residual() -> None:
    days = [date(2025, 1, 2) + timedelta(days=gap) for gap in range(0, 360, 5)]
    shopping = [
        movement(day, f"-{20 + index % 7 * 9}", "Compra", "Grocer", kind="card")
        for index, day in enumerate(days)
    ]

    result = estimate(shopping)

    assert result.items == ()
    assert result.residual is not None
    assert result.residual.annual == result.residual.observed
    assert result.residual.confidence == "medium"


def test_estimate_expenses_shows_an_unidentified_stable_charge_as_candidate() -> None:
    item = only(estimate(monthly(["15"] * 12, "Cargo Zeta")))

    assert (item.purpose, item.status) == ("bill", "candidate")
    assert item.review == ("unidentified-purpose",)


def test_estimate_expenses_sums_several_contracts_of_one_period() -> None:
    lines = [
        *monthly(["20"] * 12, "Recibo telefono", "Phoneco", day=5),
        *monthly(["10"] * 12, "Recibo telefono", "Phoneco", day=20),
    ]

    item = only(estimate(lines))

    assert (item.cadence, item.amount, item.annual_amount) == ("monthly", Decimal(30), Decimal(360))
    assert item.review == ("possible-several-contracts",)


@pytest.mark.parametrize(
    ("new_price", "amount"),
    [("10.40", "10.40"), ("12.00", "11.00")],  # within 5% the last price, else the average
)
def test_estimate_expenses_applies_a_price_increase(new_price: str, amount: str) -> None:
    prices = ["10.00"] * 6 + [new_price] * 6

    item = only(estimate(monthly(prices, "Suscripcion Streambox", kind="card")))

    assert item.amount == Decimal(amount)


def test_estimate_expenses_keeps_the_key_when_amount_and_class_change() -> None:
    before = monthly(["10"] * 12, "Cargo Zeta 0001 marzo", "Zeta SL")
    after = monthly(["99"] * 12, "Cargo Zeta 0002", "Zeta SL", kind="card")

    first, second = only(estimate(before)), only(estimate(after))

    assert first.key == second.key
    assert (first.purpose, second.purpose) == ("bill", "subscription")


@pytest.mark.parametrize(
    ("treatment", "status", "recurring"),
    [("count", "active", 180), ("residual", "residual", 0), ("ignore", "ignored", 0)],
)
def test_estimate_expenses_applies_the_treatment(
    treatment: Treatment, status: str, recurring: int
) -> None:
    charges = monthly(["15"] * 12, "Cargo Zeta")
    key = only(estimate(charges)).key

    result = estimate(charges, {key: treatment})

    assert only(result).status == status
    assert annual_recurring(result) == recurring
    assert result.residual is not None
    assert result.residual.observed == (180 if treatment == "residual" else 0)


def test_estimate_expenses_judges_completeness_on_the_window() -> None:
    old = movement(date(2024, 6, 1), "-10", "Compra", rate=False)
    recent = movement(date(2025, 6, 1), "-10", "Compra", rate=False)

    assert estimate([old]).complete
    assert not estimate([recent]).complete


def test_estimate_expenses_without_history_is_empty() -> None:
    result = estimate_expenses(reconcile_outflows((), (), None, TODAY), "u1", {})

    assert (result.items, result.residual, result.complete) == ((), None, True)


def test_estimate_expenses_counts_a_confirmed_expense_without_cadence() -> None:
    charges = monthly(["15"] * 12, "Cargo Zeta")
    key = only(estimate(charges)).key

    result = estimate(charges[-2:], {key: "count"})

    assert (only(result).status, only(result).cadence) == ("active", None)
    assert result.observed("active") == 30


def test_estimate_expenses_joins_file_history_with_the_named_copies() -> None:
    concept = "Transferencia alquiler"
    from_file = [
        movement(date(2025, month, 3), "-800", concept, channel="file-import")
        for month in range(1, 10)
    ]
    from_api = [
        movement(date(2025, month, 3), "-800", concept, "Fake Landlord") for month in range(9, 13)
    ]
    reconciliation = reconcile_outflows([*anchors(), *from_file, *from_api], (), "Jane Doe", TODAY)

    item = only(estimate_expenses(reconciliation, "u1", {}))

    assert (item.status, item.observed) == ("active", Decimal(9600))
    assert item.key == only(estimate(from_api)).key


def file_history(concept: str, months: range) -> list[CashMovement]:
    return [
        movement(date(2025, month, 5), "-40", concept, channel="file-import") for month in months
    ]


def api_copies(concept: str, months: Sequence[int]) -> list[CashMovement]:
    return [movement(date(2025, month, 5), "-40", concept) for month in months]


def reconciled_items(movements: Sequence[CashMovement]) -> tuple[ExpenseItem, ...]:
    reconciliation = reconcile_outflows([*anchors(), *movements], (), "Jane Doe", TODAY)
    return estimate_expenses(reconciliation, "u1", {}).items


def test_estimate_expenses_joins_file_history_with_the_unnamed_copies() -> None:
    bill = [
        *file_history("Recibo luz Volt", range(1, 12)),
        *api_copies("Adeudo Volt", (11, 12)),
        # Both copies of an inflow are duplicates too, with words that no outflow has.
        movement(date(2025, 2, 1), "5", "Abono Zeta", channel="file-import"),
        movement(date(2025, 2, 1), "5", "Ingreso Zeta"),
    ]

    (item,) = reconciled_items(bill)

    assert (item.status, item.cadence) == ("active", "monthly")
    assert (item.observed, item.annual_amount) == (Decimal(480), Decimal(480))


def test_estimate_expenses_prefers_the_named_copies_over_the_unnamed_ones() -> None:
    movements = [
        *file_history("Recibo luz Volt", range(1, 13)),
        *[movement(date(2025, m, 5), "-40", "Recibo", "Energia SA") for m in (11, 12)],
        *api_copies("Adeudo Volt", (10,)),
    ]

    (item,) = reconciled_items(movements)

    assert item.label == "Energia SA"
    assert (item.status, item.observed) == ("active", Decimal(440))


@pytest.mark.parametrize("api_order", [("Volt", "Rivo"), ("Rivo", "Volt")])
def test_estimate_expenses_keeps_two_merchants_apart_whatever_the_ids(
    api_order: tuple[str, str],
) -> None:
    movements = [
        *file_history("Recibo Volt", range(1, 12)),
        *file_history("Recibo Rivo", range(1, 12)),
    ]
    for month in (11, 12):  # the ids of the API copies follow this order
        for merchant in api_order:
            movements += api_copies(f"Adeudo {merchant}", (month,))

    items = reconciled_items(movements)

    assert [(i.status, i.observed) for i in items] == [("active", Decimal(480))] * 2


@pytest.mark.parametrize(
    ("concept", "copies", "others"),
    [
        ("Recibo luz Volt", ("Adeudo Rivo", "Adeudo Rivo"), None),  # no shared word
        ("Recibo luz Volt", ("Adeudo Volt", "Adeudo Volt"), "Cuota Volt"),  # not distinctive
        ("Recibo luz gas", ("Adeudo luz", "Cargo gas"), None),  # two targets
    ],
)
def test_estimate_expenses_does_not_join_unnamed_copies(
    concept: str, copies: tuple[str, str], others: str | None
) -> None:
    movements = [
        *file_history(concept, range(1, 12)),
        *api_copies(copies[0], (10,)),
        *api_copies(copies[1], (11,)),
    ]
    if others:
        movements.append(movement(date(2025, 3, 20), "-7", others))

    items = reconciled_items(movements)

    file_item = max(items, key=lambda i: i.observed)
    assert file_item.observed == 360  # the nine months that have no copy
