"""Reconciliation of eligible spending. All data is fictitious."""

from datetime import UTC, date, datetime
from decimal import Decimal
from itertools import count

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.models import AuthUser, BrokerOrder
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.services.movements import CashMovement
from assets_and_funds.services.spending import (
    Purchase,
    Reconciliation,
    purchase_of,
    reconcile_outflows,
)

TODAY = date(2026, 1, 10)
NAME = "Jane Doe"
_IDS = count()


def movement(
    day: date,
    amount: str,
    concept: str = "Compra",
    counterparty: str | None = None,
    *,
    account: str = "a1",
    provider: str = "bank",
    channel: str = "psd2",
    kind: str = "other",
    rate: bool = True,
) -> CashMovement:
    return CashMovement(
        id=f"m{next(_IDS):04}",
        account_id=account,
        provider_id=provider,
        source_channel=channel,
        day=day,
        amount=Decimal(amount),
        currency="EUR",
        concept=concept,
        counterparty=counterparty,
        kind=kind,
        amount_eur=Decimal(amount) if rate else None,
    )


def reconcile(*movements: CashMovement, purchases: tuple[Purchase, ...] = ()) -> Reconciliation:
    result = reconcile_outflows(movements, purchases, NAME, TODAY)
    assert_identities(result, movements)
    return result


def eligible_spending(result: Reconciliation) -> Decimal:
    return sum((s.net_eur for s in result.spending), Decimal(0))


def applied_refunds(result: Reconciliation) -> Decimal:
    return sum((s.refunded_eur for s in result.spending), Decimal(0))


def system_exclusions(result: Reconciliation) -> Decimal:
    amounts = (e.movement.amount_eur for e in result.excluded)
    return sum((-a for a in amounts if a is not None), Decimal(0))


def assert_identities(result: Reconciliation, movements: tuple[CashMovement, ...]) -> None:
    without_rate = {m.id for m in result.missing_rate}
    total = sum(
        (
            -m.amount_eur
            for m in movements
            if m.amount < 0 and m.amount_eur is not None and m.id not in without_rate
        ),
        Decimal(0),
    )
    assert total == (
        eligible_spending(result) + applied_refunds(result) + system_exclusions(result)
    )
    buckets = [s.movement.id for s in result.spending]
    buckets += [e.movement.id for e in result.excluded]
    buckets += list(without_rate)
    assert sorted(buckets) == sorted(m.id for m in movements if m.amount < 0)


def reasons(result: Reconciliation) -> list[str]:
    return [e.reason for e in result.excluded]


def test_reconcile_outflows_without_history_is_empty() -> None:
    result = reconcile()

    assert result.window is None
    assert result.spending == ()
    assert result.missing_rate == ()
    assert eligible_spending(result) == 0


def test_reconcile_outflows_counts_file_and_api_copies_once() -> None:
    day = date(2025, 5, 3)

    result = reconcile(movement(day, "-30"), movement(day, "-30", channel="file-import"))

    assert reasons(result) == ["duplicate"]
    assert eligible_spending(result) == 30


@pytest.mark.parametrize(
    ("concept", "counterparty"),
    [("Transferencia", "Jane A Doe"), ("Traspaso a ahorro", None)],
)
def test_reconcile_outflows_excludes_named_own_transfers(
    concept: str, counterparty: str | None
) -> None:
    result = reconcile(movement(date(2025, 5, 3), "-100", concept, counterparty))

    assert reasons(result) == ["own-transfer"]


def test_reconcile_outflows_excludes_paired_transfers_between_accounts() -> None:
    day = date(2025, 5, 3)

    result = reconcile(
        movement(day, "-100", "Transferencia"),
        movement(day, "100", "Transferencia", account="a2"),
    )

    assert reasons(result) == ["own-transfer"]


@pytest.mark.parametrize(
    "concept",
    ["Compra de valores", "Suscripción fondo", "Plan de pensiones", "Trading 212"],
)
def test_reconcile_outflows_excludes_investment_wording(concept: str) -> None:
    result = reconcile(movement(date(2025, 5, 3), "-100", concept))

    assert reasons(result) == ["investment"]


def test_reconcile_outflows_keeps_a_digital_subscription() -> None:
    result = reconcile(movement(date(2025, 5, 3), "-9.99", "Suscripcion Streambox"))

    assert eligible_spending(result) == Decimal("9.99")


def test_reconcile_outflows_matches_one_payment_per_purchase() -> None:
    purchase = Purchase("bank", date(2025, 5, 2), Decimal("100.00"), "EUR", "Acme")

    result = reconcile(
        movement(date(2025, 5, 3), "-100", "Cargo"),
        movement(date(2025, 5, 4), "-100", "Cargo"),
        movement(date(2025, 5, 3), "-100", "Cargo", provider="other"),
        movement(date(2025, 5, 9), "-100", "Cargo"),
        purchases=(purchase,),
    )

    assert reasons(result) == ["investment"]
    assert eligible_spending(result) == 300


@pytest.mark.parametrize(
    ("quantity", "price", "cash", "amount"),
    [
        ("3", "10.111", "999", "30.33"),
        (None, None, "50", "50"),
        (None, None, "-50", "50"),
    ],
)
def test_purchase_of_uses_the_absolute_value(
    quantity: str | None, price: str | None, cash: str, amount: str
) -> None:
    purchase = purchase_of(
        provider_id="broker",
        ordered_on=TODAY,
        quantity=Decimal(quantity) if quantity else None,
        price=Decimal(price) if price else None,
        cash=Decimal(cash),
        currency="EUR",
        name="Acme",
    )

    assert purchase == Purchase("broker", TODAY, Decimal(amount), "EUR", "Acme")


def test_purchase_of_keeps_an_order_without_amount() -> None:
    purchase = purchase_of(
        provider_id="broker",
        ordered_on=TODAY,
        quantity=None,
        price=None,
        cash=Decimal(0),
        currency="EUR",
        name="Acme",
    )

    assert purchase == Purchase("broker", TODAY, None, "EUR", "Acme")


ORDERED = date(2025, 5, 10)


def order(
    name: str = "Acme Robotics Corp", amount: str | None = None, currency: str = "EUR"
) -> Purchase:
    return Purchase("bank", ORDERED, Decimal(amount) if amount else None, currency, name)


@pytest.mark.parametrize("concept", ["ACME ROBOTICS CORP @ 5", "COMPRA ACME ROBOT"])
def test_reconcile_outflows_matches_a_purchase_by_instrument_name(concept: str) -> None:
    result = reconcile(movement(date(2025, 5, 12), "-500", concept), purchases=(order(),))

    assert reasons(result) == ["investment"]
    assert eligible_spending(result) == 0


def test_reconcile_outflows_counts_an_unrelated_charge_on_the_order_day() -> None:
    result = reconcile(movement(ORDERED, "-500", "Supermarket"), purchases=(order(),))

    assert eligible_spending(result) == 500


def test_reconcile_outflows_excludes_one_charge_per_named_order() -> None:
    charges = [movement(ORDERED, "-500", "Acme Robotics") for _ in range(3)]

    result = reconcile(*charges, purchases=(order(), order()))

    assert reasons(result) == ["investment", "investment"]
    assert eligible_spending(result) == 500


@pytest.mark.parametrize(
    ("day", "amount", "excluded"),
    [
        (date(2025, 5, 15), "-99.90", True),
        (date(2025, 5, 15), "-101", True),
        (date(2025, 5, 16), "-99.90", False),  # too late
        (date(2025, 5, 9), "-99.90", False),  # before the order
        (date(2025, 5, 12), "-98.99", False),  # differs by more than 1 %
        (date(2025, 5, 12), "-101.01", False),
    ],
)
def test_reconcile_outflows_bounds_a_name_match(day: date, amount: str, excluded: bool) -> None:
    result = reconcile(movement(day, amount, "Acme Robotics"), purchases=(order(amount="100"),))

    assert reasons(result) == (["investment"] if excluded else [])


@pytest.mark.parametrize(
    ("provider", "kind", "currency"),
    [("other", "other", "EUR"), ("bank", "other", "USD"), ("bank", "card", "EUR")],
)
def test_reconcile_outflows_does_not_match_by_name(provider: str, kind: str, currency: str) -> None:
    charge = movement(ORDERED, "-500", "Acme Robotics", provider=provider, kind=kind)

    result = reconcile(charge, purchases=(order(currency=currency),))

    assert result.excluded == ()


def test_reconcile_outflows_prefers_the_exact_amount_over_the_name() -> None:
    named = movement(ORDERED, "-99.50", "Acme Robotics")
    exact = movement(date(2025, 5, 12), "-100", "Cargo")

    result = reconcile(named, exact, purchases=(order(amount="100"),))

    assert [e.movement for e in result.excluded] == [exact]


def test_reconcile_outflows_ignores_a_shared_word_with_another_amount() -> None:
    result = reconcile(
        movement(ORDERED, "-900", "Rivo Index"),
        purchases=(order("Zeta Index Fund", "100"),),
    )

    assert eligible_spending(result) == 900


def test_reconcile_outflows_does_not_match_a_currency_code_as_a_name() -> None:
    rent = movement(date(2025, 5, 12), "-900", "Transferencia EUR alquiler")

    result = reconcile(rent, purchases=(order("Vanguard Global Stock EUR"),))

    assert result.excluded == ()
    assert eligible_spending(result) == 900


def test_reconcile_outflows_does_not_match_a_card_statement_by_name() -> None:
    statement = movement(ORDERED, "-650", "Liquidacion tarjeta Visa")

    result = reconcile(statement, purchases=(order("Visa Inc"),))

    assert result.excluded == ()
    assert result.spending[0].flags == ("unreconciled-card-settlement",)
    assert eligible_spending(result) == 650


def test_reconcile_outflows_does_not_match_a_fee_by_name() -> None:
    fee = movement(ORDERED, "-3", "Comision Acme Robotics", kind="fee")
    charge = movement(date(2025, 5, 12), "-500", "Acme Robotics")

    result = reconcile(fee, charge, purchases=(order(),))

    assert [(e.reason, e.movement) for e in result.excluded] == [("investment", charge)]
    assert eligible_spending(result) == 3


@pytest.mark.parametrize(
    ("concept", "kind"),
    [("Retencion intereses", "tax"), ("Impuesto dividendo", "tax"), ("Retencion IRPF", "tax")],
)
def test_reconcile_outflows_excludes_withholdings(concept: str, kind: str) -> None:
    day = date(2025, 5, 3)

    result = reconcile(
        movement(day, "10", "Abono", kind="interest"),
        movement(day, "-1.90", concept, kind=kind),
    )

    assert reasons(result) == ["withholding"]


def test_reconcile_outflows_keeps_a_tax_payment() -> None:
    result = reconcile(movement(date(2025, 5, 3), "-500", "Impuesto IRPF", kind="tax"))

    assert eligible_spending(result) == 500


def test_reconcile_outflows_keeps_a_card_purchase_that_matches_other_amounts() -> None:
    day = date(2025, 5, 3)

    result = reconcile(
        movement(day, "-50", "Compra tarjeta", kind="card"),
        movement(day, "50", "Bizum", account="a2", kind="transfer"),
        purchases=(Purchase("bank", day, Decimal(50), "EUR", "Shop"),),
    )

    assert result.excluded == ()
    assert eligible_spending(result) == 50


def card_purchases() -> list[CashMovement]:
    return [
        movement(date(2025, 5, day), amount, "Shop", account="card", kind="card")
        for day, amount in ((2, "-20"), (15, "-30.50"), (31, "-9.50"))
    ]


def test_reconcile_outflows_excludes_a_reconciled_card_settlement() -> None:
    settlement = movement(date(2025, 6, 5), "-60", "Liquidacion tarjeta")

    result = reconcile(*card_purchases(), settlement)

    assert reasons(result) == ["card-settlement"]
    assert eligible_spending(result) == 60


def test_reconcile_outflows_takes_card_refunds_off_a_settlement() -> None:
    refund = movement(date(2025, 5, 20), "10", "Devolucion Shop", account="card", kind="card")
    settlement = movement(date(2025, 6, 5), "-50", "Liquidacion tarjeta")

    result = reconcile(*card_purchases(), refund, settlement)

    assert reasons(result) == ["card-settlement"]
    assert eligible_spending(result) == 50


@pytest.mark.parametrize(
    ("day", "amount", "account"),
    [
        (date(2025, 6, 5), "-61", "a1"),  # no exact sum
        (date(2025, 6, 25), "-60", "a1"),  # too late after the period
        (date(2025, 6, 5), "-60", "card"),  # same account as the purchases
    ],
)
def test_reconcile_outflows_counts_an_unreconciled_card_settlement(
    day: date, amount: str, account: str
) -> None:
    settlement = movement(day, amount, "Recibo tarjeta", account=account)

    result = reconcile(*card_purchases(), settlement)

    assert result.excluded == ()
    assert result.spending[-1].flags == ("unreconciled-card-settlement",)


@pytest.mark.parametrize(
    ("concept", "counterparty", "reason"),
    [("Trading 212", None, "investment"), ("Shop", NAME, "own-transfer")],
)
def test_reconcile_outflows_settles_a_statement_with_an_excluded_purchase(
    concept: str, counterparty: str | None, reason: str
) -> None:
    day = date(2025, 5, 20)
    excluded = movement(day, "-100", concept, counterparty, account="card", kind="card")
    bought = [movement(day, a, "Shop", account="card", kind="card") for a in ("-20", "-30")]
    settlement = movement(date(2025, 6, 5), "-150", "Liquidacion tarjeta")

    result = reconcile(*bought, excluded, settlement)

    assert {e.movement: e.reason for e in result.excluded} == {
        excluded: reason,
        settlement: "card-settlement",
    }
    assert eligible_spending(result) == 50


def test_reconcile_outflows_flags_a_statement_that_misses_with_an_excluded_purchase() -> None:
    day = date(2025, 5, 20)
    result = reconcile(
        movement(day, "-20", "Shop", account="card", kind="card"),
        movement(day, "-100", "Trading 212", account="card", kind="card"),
        movement(date(2025, 6, 5), "-121", "Liquidacion tarjeta"),
    )

    assert reasons(result) == ["investment"]
    assert result.spending[-1].flags == ("unreconciled-card-settlement",)
    assert eligible_spending(result) == 141


def test_reconcile_outflows_nets_partial_refunds_on_the_purchase() -> None:
    bought = movement(date(2025, 5, 3), "-100", "Compra", "Shop SL")

    result = reconcile(
        bought,
        movement(date(2025, 6, 3), "30", "Abono", "Shop SL"),
        movement(date(2025, 6, 4), "20", "Devolucion Shop"),
        movement(date(2025, 6, 5), "60", "Abono", "Shop SL"),
    )

    (spend,) = result.spending
    assert spend.movement == bought
    assert spend.net_eur == 50
    assert result.unmatched_refunds == ()


def copies(concept: str, amount: str, day: date, payer: str) -> list[CashMovement]:
    return [
        movement(day, amount, concept, channel="file-import"),
        movement(day, amount, concept, payer),
    ]


def test_reconcile_outflows_matches_a_refund_through_a_noisy_concept() -> None:
    old = movement(date(2025, 4, 3), "-100", "Compra AMZN Mktp", channel="file-import")

    result = reconcile(
        old,
        *copies("Compra AMZN Mktp", "-30", date(2025, 5, 3), "Amazon EU"),
        movement(date(2025, 5, 9), "100", "Devolucion", "Amazon EU"),
    )

    assert eligible_spending(result) == 30
    assert result.unmatched_refunds == ()


def test_reconcile_outflows_drops_the_alias_of_a_key_with_two_payers() -> None:
    old = movement(date(2025, 4, 3), "-100", "Compra AMZN Mktp", channel="file-import")
    refund = movement(date(2025, 5, 9), "100", "Devolucion", "Amazon EU")

    result = reconcile(
        old,
        *copies("Compra AMZN Mktp", "-30", date(2025, 5, 3), "Amazon EU"),
        *copies("Pago AMZN Mktp", "-40", date(2025, 5, 4), "Other Payer"),
        refund,
    )

    assert result.unmatched_refunds == (refund,)
    assert eligible_spending(result) == 170


def test_reconcile_outflows_learns_no_alias_from_generic_card_words() -> None:
    unknown = movement(date(2025, 4, 3), "-100", "Compra tarjeta", channel="file-import")
    refund = movement(date(2025, 5, 9), "80", "Devolucion", "Amazon EU")

    result = reconcile(
        unknown, *copies("Compra tarjeta", "-30", date(2025, 5, 3), "Amazon EU"), refund
    )

    assert result.unmatched_refunds == (refund,)
    assert eligible_spending(result) == 130


def test_reconcile_outflows_nets_a_full_refund() -> None:
    result = reconcile(
        movement(date(2025, 5, 3), "-100", "Compra Shop"),
        movement(date(2025, 5, 9), "100", "Devolucion Shop"),
    )

    assert eligible_spending(result) == 0
    assert applied_refunds(result) == 100


def test_reconcile_outflows_lists_a_late_refund_and_subtracts_nothing() -> None:
    refund = movement(date(2025, 9, 1), "100", "Devolucion", "Shop")

    result = reconcile(movement(date(2025, 5, 3), "-100", "Compra", "Shop"), refund)

    assert result.unmatched_refunds == (refund,)
    assert eligible_spending(result) == 100


def test_reconcile_outflows_lists_spending_without_rate_apart() -> None:
    unrated = movement(date(2025, 5, 3), "-100", rate=False)

    result = reconcile(unrated, movement(date(2025, 5, 4), "-10"))

    assert result.missing_rate == (unrated,)
    assert eligible_spending(result) == 10


async def test_buy_orders_reads_completed_purchases_of_own_enabled_connections(
    database: None,
) -> None:
    now = datetime(2026, 1, 10, tzinfo=UTC)
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            AuthUser(id=u, name=NAME, email=f"{u}@example.test", created_at=now)
            for u in ("u1", "u2")
        )
        await session.flush()
        connections = ConnectionRepository(session)
        rows = {}
        for key, user, enabled in (
            ("own", "u1", True),
            ("off", "u1", False),
            ("other", "u2", True),
        ):
            connection = await connections.add(f"broker-{key}", "Broker", "private-api", None)
            connection.user_id, connection.enabled = user, enabled
            rows[key] = connection.id
        for name, connection_key, side, status, kind in (
            ("kept", "own", "buy", "completed", "market"),
            ("sale", "own", "sell", "completed", "market"),
            ("pending", "own", "buy", "in-progress", "market"),
            ("switch", "own", "buy", "completed", "fund-switch"),
            ("disabled", "off", "buy", "completed", "market"),
            ("foreign", "other", "buy", "completed", "market"),
        ):
            session.add(
                BrokerOrder(
                    connection_id=rows[connection_key],
                    key=name,
                    isin="XX0000000000",
                    name=name,
                    side=side,
                    kind=kind,
                    status=status,
                    cash=Decimal(10),
                    currency="EUR",
                    ordered_on=date(2025, 5, 3),
                )
            )
    async with AsyncSession(engine) as session:
        found = await PortfolioRepository(session).buy_orders("u1", date(2025, 1, 1))
    await engine.dispose()

    assert [order.name for order, _ in found] == ["kept"]
