from datetime import date
from decimal import Decimal
from itertools import count

import pytest

from assets_and_funds.services.income import Estimate, Source, estimate_income
from assets_and_funds.services.movements import CashMovement

TODAY = date(2026, 1, 10)  # the window is 2025
_IDS = count()


def movement(
    day: date,
    amount: str,
    concept: str = "Nomina",
    counterparty: str | None = "Acme SL",
    *,
    id: str | None = None,
    account: str = "main",
    provider: str = "bank",
    channel: str = "psd2",
    kind: str = "transfer",
    rate: bool = True,
) -> CashMovement:
    return CashMovement(
        id=id or f"m{next(_IDS):04}",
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


def monthly(
    amount: str,
    concept: str = "Nomina",
    counterparty: str | None = "Acme SL",
    months: range = range(1, 13),
    day: int = 28,
) -> list[CashMovement]:
    return [movement(date(2025, m, day), amount, concept, counterparty) for m in months]


def anchors() -> list[CashMovement]:
    """Purchases that show the history starts before the window and reaches its end."""
    days = (date(2024, 12, 2), date(2025, 12, 30))
    return [movement(day, "-10", "Compra", "Bakery", kind="card") for day in days]


def estimate(movements: list[CashMovement], today: date = TODAY) -> Estimate:
    return estimate_income([*anchors(), *movements], "Jane Doe", today)


def only(result: Estimate, kind: str) -> Source:
    (source,) = [s for s in result.sources if s.kind == kind]
    return source


def excluded(result: Estimate) -> dict[str, int]:
    return {e.reason: len(e.movement_ids) for e in result.exclusions}


def test_estimate_income_annualises_twelve_instalments() -> None:
    base = only(estimate(monthly("2000")), "base-salary")

    assert (base.annual_net, base.instalments, base.confidence) == (Decimal("24000"), 12, "high")
    assert (base.payer, base.review) == ("Acme SL", ())
    assert (base.coverage_start, base.coverage_end) == (date(2025, 1, 1), date(2025, 12, 31))


def test_estimate_income_adds_the_two_extra_instalments_found() -> None:
    extras = [
        movement(date(2025, 6, 20), "1900", "Paga extra"),
        movement(date(2025, 12, 20), "1900", "Paga extra"),
    ]

    base = only(estimate(monthly("2000") + extras), "base-salary")

    assert (base.annual_net, base.instalments) == (Decimal("27800"), 14)
    assert len(base.movement_ids) == 14


def test_estimate_income_counts_a_combined_june_payslip_once() -> None:
    payments = monthly("2000", months=range(1, 6)) + monthly("2000", months=range(7, 13))
    june = movement(date(2025, 6, 28), "4000")

    result = estimate([*payments, june])

    base = only(result, "base-salary")
    assert base.annual_net == Decimal("26000")
    assert base.movement_ids.count(june.id) == 1
    assert [s.kind for s in result.sources] == ["base-salary"]


def test_estimate_income_does_not_invent_instalments_for_a_partial_year() -> None:
    base = only(estimate(monthly("2000", months=range(8, 13))), "base-salary")

    assert (base.annual_net, base.instalments, base.confidence) == (Decimal("24000"), None, "low")
    assert base.review == ("short-history", "instalments-unconfirmed")


def test_estimate_income_counts_an_irregular_bonus_once_without_annualising() -> None:
    bonus = movement(date(2025, 3, 15), "3000", "Bonus anual")

    result = estimate([*monthly("2000"), bonus])

    variable = only(result, "variable-pay")
    assert (variable.annual_net, variable.movement_ids) == (Decimal("3000"), (bonus.id,))
    assert only(result, "base-salary").annual_net == Decimal("24000")


def test_estimate_income_keeps_a_december_bonus_out_of_the_instalments() -> None:
    bonus = movement(date(2025, 12, 15), "2000", "Bonus")

    result = estimate([*monthly("2000"), bonus])

    assert only(result, "base-salary").instalments == 12
    assert only(result, "variable-pay").annual_net == Decimal("2000")


def test_estimate_income_flags_two_concurrent_employers() -> None:
    result = estimate(monthly("2000") + monthly("800", counterparty="Globex SA", day=27))

    assert [(s.payer, s.annual_net) for s in result.sources] == [
        ("Acme SL", Decimal("24000")),
        ("Globex SA", Decimal("9600")),
    ]
    assert all("multiple-employers" in s.review for s in result.sources)


def test_estimate_income_drops_the_previous_employer_after_a_change() -> None:
    old = monthly("2000", months=range(1, 7))
    new = monthly("2400", counterparty="Globex SA", months=range(7, 13))

    result = estimate(old + new)

    base = only(result, "base-salary")
    assert (base.payer, base.annual_net) == ("Globex SA", Decimal("28800"))
    assert "multiple-employers" not in base.review
    assert excluded(result) == {"ended": 6}


def test_estimate_income_without_history_is_empty() -> None:
    assert estimate_income([], "Jane Doe", TODAY) == Estimate(None, None, (), ())


def test_estimate_income_ignores_the_running_month() -> None:
    result = estimate_income([movement(date(2026, 1, 2), "2000")], "Jane Doe", TODAY)

    assert result == Estimate(None, None, (), ())


def test_estimate_income_counts_a_file_and_api_overlap_once() -> None:
    api = monthly("2000")
    files = [
        movement(date(2025, 11, 28), "2000", counterparty=None, channel="file-import"),
        movement(date(2025, 12, 29), "2000", counterparty=None, channel="file-import"),
    ]

    result = estimate(api + files)

    assert only(result, "base-salary").movement_ids == tuple(m.id for m in api)
    assert excluded(result) == {"duplicate": 2}


def test_estimate_income_keeps_two_equal_payments_of_one_channel() -> None:
    twice = [movement(date(2025, m, 28), "50", "Clase", "Ana") for m in (10, 11, 12, 12)]

    source = only(estimate(twice), "other-income")

    assert len(source.movement_ids) == 4
    assert excluded(estimate(twice)) == {}


def test_estimate_income_excludes_own_transfers_by_pair_name_and_word() -> None:
    movements = [
        movement(date(2025, 3, 3), "-500", "Envio", None, account="savings"),
        movement(date(2025, 3, 4), "500", "Ingreso", None),
        movement(date(2025, 4, 3), "300", "Ingreso", "DOE JANE"),
        movement(date(2025, 5, 3), "200", "Traspaso a mi cuenta", None),
    ]

    result = estimate(movements)

    assert result.sources == ()
    assert excluded(result) == {"own-transfer": 3}


def test_estimate_income_keeps_payroll_sent_on_to_another_own_account() -> None:
    sent = [
        m
        for month in range(1, 13)
        for m in (
            movement(date(2025, month, 28), "-2000", "Envio", None),
            movement(date(2025, month, 28), "2000", "Ingreso", None, account="savings"),
        )
    ]

    result = estimate(monthly("2000") + sent)

    assert only(result, "base-salary").annual_net == Decimal("24000")
    assert excluded(result) == {"own-transfer": 12}


def test_estimate_income_excludes_inflows_that_are_not_income() -> None:
    movements = [
        movement(date(2025, 2, 1), "-80", "Compra", "Store"),
        movement(date(2025, 2, 9), "80", "Ingreso", "Store"),
        movement(date(2025, 3, 1), "20", "Devolucion recibo", "Power"),
        movement(date(2025, 4, 1), "9000", "Abono prestamo", "Lender"),
        movement(date(2025, 5, 1), "700", "Venta de valores", "Broker"),
        movement(date(2025, 6, 1), "15", "Bizum de Ana", None),
        movement(date(2025, 7, 1), "12", "Dividendo", "Corp", kind="dividend"),
    ]

    result = estimate(movements)

    assert result.sources == ()
    assert excluded(result) == {
        "investment-income": 1,
        "refund": 2,
        "loan-proceeds": 1,
        "investment-sale": 1,
        "peer-transfer": 1,
    }


def test_estimate_income_annualises_recurring_monthly_income() -> None:
    source = only(estimate(monthly("600", "Alquiler piso", "Tenant")), "other-income")

    assert (source.annual_net, source.confidence) == (Decimal("7200"), "medium")
    assert source.review == ("possible-payroll",)


def test_estimate_income_annualises_recurring_quarterly_income() -> None:
    payments = [movement(date(2025, m, 10), "900", "Alquiler", "Tenant") for m in (3, 6, 9, 12)]

    source = only(estimate(payments), "other-income")

    assert (source.annual_net, source.review) == (Decimal("3600"), ())


def test_estimate_income_excludes_a_one_off_inflow() -> None:
    result = estimate([movement(date(2025, 5, 10), "1000", "Regalo", "Ana")])

    assert result.sources == ()
    assert excluded(result) == {"one-off": 1}


def test_estimate_income_uses_the_latest_pay_after_a_raise() -> None:
    payments = monthly("2000", months=range(1, 10)) + monthly("2200", months=range(10, 13))

    assert only(estimate(payments), "base-salary").annual_net == Decimal("26400")


def test_estimate_income_flags_a_missing_rate() -> None:
    foreign = movement(date(2025, 3, 15), "500", "Bonus", rate=False)

    result = estimate([*monthly("2000"), foreign])

    assert "missing-rate" in only(result, "base-salary").review
    assert excluded(result) == {"missing-rate": 1}


def test_estimate_income_flags_stale_history() -> None:
    result = estimate(monthly("2000"), today=date(2026, 6, 10))

    assert "stale-history" in only(result, "base-salary").review
    assert result.coverage_end == date(2025, 12, 31)


def paid_on(*days: date, amount: str = "2000") -> list[CashMovement]:
    return [movement(day, amount) for day in days]


def every_28th(*months: int) -> list[date]:
    return [date(2025, month, 28) for month in months]


def test_estimate_income_counts_pay_arriving_early_next_month_in_its_pay_month() -> None:
    days = [*every_28th(1, 2, 3, 4), date(2025, 6, 1), *every_28th(6, 7, 8, 9, 10, 11, 12)]

    base = only(estimate(paid_on(*days)), "base-salary")

    assert (base.annual_net, base.instalments) == (Decimal("24000"), 12)


def test_estimate_income_counts_pay_brought_forward_in_its_pay_month() -> None:
    days = [date(2025, month, 1) for month in (1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12)]

    base = only(estimate(paid_on(*days, date(2025, 4, 30))), "base-salary")

    assert (base.annual_net, base.instalments) == (Decimal("24000"), 12)


def test_estimate_income_leaves_out_pay_of_the_month_before_the_window() -> None:
    late = paid_on(date(2025, 1, 1))

    base = only(estimate([*late, *paid_on(*every_28th(*range(1, 13)))]), "base-salary")

    assert late[0].id not in base.movement_ids
    assert (base.annual_net, base.instalments, len(base.movement_ids)) == (Decimal("24000"), 12, 12)


def test_estimate_income_counts_pay_brought_forward_into_the_window() -> None:
    days = [date(2025, month, 1) for month in range(2, 13)]
    early = paid_on(date(2024, 12, 31))

    result = estimate([*early, *paid_on(date(2024, 12, 1), *days)])

    base = only(result, "base-salary")
    assert early[0].id in base.movement_ids
    assert (len(base.movement_ids), base.coverage_start) == (12, date(2025, 1, 1))


def test_estimate_income_counts_last_month_pay_arriving_in_the_running_month() -> None:
    late = paid_on(date(2026, 1, 1))

    result = estimate([*paid_on(*every_28th(*range(1, 12))), *late])

    base = only(result, "base-salary")
    assert late[0].id in base.movement_ids
    assert (base.annual_net, base.instalments) == (Decimal("24000"), 12)


def test_estimate_income_leaves_out_pay_brought_forward_from_the_running_month() -> None:
    days = [date(2025, month, 1) for month in range(1, 13)]
    early = paid_on(date(2025, 12, 31))

    result = estimate([*paid_on(*days), *early])

    base = only(result, "base-salary")
    assert early[0].id not in base.movement_ids
    assert (len(base.movement_ids), base.instalments) == (12, 12)
    assert excluded(result) == {}


def test_estimate_income_keeps_an_extra_paid_at_month_end_in_its_month() -> None:
    extra = paid_on(date(2025, 12, 30))

    result = estimate([*paid_on(*every_28th(*range(1, 13))), *extra], today=date(2026, 1, 15))

    base = only(result, "base-salary")
    assert base.movement_ids.count(extra[0].id) == 1
    assert (base.annual_net, len(base.movement_ids)) == (Decimal("26000"), 13)


def test_estimate_income_keeps_real_extra_pay_labelled_as_payroll() -> None:
    days = [*every_28th(*range(1, 13)), date(2025, 6, 15), date(2025, 12, 15)]

    base = only(estimate(paid_on(*days)), "base-salary")

    assert (base.annual_net, base.instalments) == (Decimal("28000"), 14)


def test_estimate_income_lowers_confidence_for_stale_or_unconverted_pay() -> None:
    stale = estimate(monthly("2000"), today=date(2026, 6, 10))
    foreign = movement(date(2025, 3, 15), "500", "Bonus", rate=False)
    unconverted = estimate([*monthly("2000"), foreign])

    assert only(stale, "base-salary").confidence == "low"
    assert only(unconverted, "base-salary").confidence == "low"


@pytest.mark.parametrize(("later", "annual"), [("3000", "36000"), ("1200", "14400")])
def test_estimate_income_follows_a_change_of_pay_level(later: str, annual: str) -> None:
    payments = monthly("2000", months=range(1, 9)) + monthly(later, months=range(9, 13))

    result = estimate(payments)

    assert [(s.kind, s.annual_net) for s in result.sources] == [("base-salary", Decimal(annual))]
    assert excluded(result) == {}


@pytest.mark.parametrize("api_months", [(9, 10, 11), (10, 11, 12)])
def test_estimate_income_joins_a_file_payer_with_its_api_name(api_months: tuple[int, ...]) -> None:
    file = [
        movement(date(2025, m, 28), "2000", "Nomina Acme", None, channel="file-import")
        for m in range(1, 13)
    ]
    extras = [
        movement(date(2025, m, 15), "2000", "Nomina Acme extra", None, channel="file-import")
        for m in (6, 12)
    ]
    api = [
        movement(date(2025, m, 28), "2000", "Transferencia nomina", "Acme Consulting SL")
        for m in api_months
    ]

    base = only(estimate([*file, *extras, *api]), "base-salary")

    assert (base.annual_net, base.instalments) == (Decimal("28000"), 14)
    assert (base.payer, base.review) == ("Acme Consulting SL", ())


@pytest.mark.parametrize("payer", ["Acme SL", None])
def test_estimate_income_does_not_take_overtime_for_an_instalment(payer: str | None) -> None:
    overtime = [movement(date(2025, m, 28), "150", "Nomina horas extra", payer) for m in (3, 4)]

    result = estimate([*monthly("2000", counterparty=payer), *overtime])

    base = only(result, "base-salary")
    assert (base.annual_net, base.instalments) == (Decimal("24000"), 12)
    assert only(result, "variable-pay").annual_net == Decimal("300")


def test_estimate_income_adds_up_a_salary_paid_in_two_parts() -> None:
    parts = monthly("1000", day=15) + monthly("1000")

    result = estimate(parts)

    base = only(result, "base-salary")
    assert [s.kind for s in result.sources] == ["base-salary"]
    assert (base.annual_net, base.instalments) == (Decimal("24000"), 12)
    assert set(base.movement_ids) == {m.id for m in parts}


@pytest.mark.parametrize(("today", "rate"), [(date(2026, 6, 10), True), (TODAY, False)])
def test_estimate_income_distrusts_stale_or_unconverted_extras(today: date, rate: bool) -> None:
    rent = monthly("300", "Alquiler", "Tenant")
    bonus = movement(date(2025, 3, 15), "900", "Bonus")
    foreign = [
        movement(date(2025, 4, 15), "100", concept, payer, rate=rate)
        for concept, payer in (("Bonus", "Acme SL"), ("Alquiler", "Tenant"))
    ]

    result = estimate([*monthly("2000"), *rent, bonus, *foreign], today)

    assert only(result, "variable-pay").confidence == "low"
    assert only(result, "other-income").confidence == "low"
