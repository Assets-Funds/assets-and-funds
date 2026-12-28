from datetime import date
from decimal import Decimal

import pytest

from assets_and_funds.services.cash_flow import Loan, LoanMonth, amortize_loan

START = date(2026, 12, 28)


def _loan(
    instalment: str = "500",
    principal: str | None = "12000",
    rate: str | None = "0.06",
    as_of: date | None = None,
    end_date: date | None = None,
) -> Loan:
    return Loan(
        key="mortgage",
        instalment=Decimal(instalment),
        principal=None if principal is None else Decimal(principal),
        principal_as_of=as_of,
        interest_rate=None if rate is None else Decimal(rate),
        end_date=end_date,
    )


def test_amortize_loan_zero_rate_stops_when_repaid() -> None:
    schedule = amortize_loan(_loan(principal="1200", rate="0"), START, 4)

    assert [m.payment for m in schedule] == [500, 500, 200, 0]
    assert [m.balance for m in schedule] == [700, 200, 0, 0]


def test_amortize_loan_with_rate_splits_interest_and_principal() -> None:
    schedule = amortize_loan(_loan(), START, 2)

    assert [m.interest for m in schedule] == [Decimal("60.00"), Decimal("57.80")]
    assert [m.balance for m in schedule] == [Decimal("11560.00"), Decimal("11117.80")]


def test_amortize_loan_old_principal_is_brought_up_to_the_start() -> None:
    schedule = amortize_loan(_loan(as_of=date(2026, 10, 15)), START, 1)

    assert schedule == [
        LoanMonth(
            payment=Decimal("500"),
            interest=Decimal("55.59"),
            principal=Decimal("444.41"),
            balance=Decimal("10673.39"),
        )
    ]


def test_amortize_loan_past_end_date_keeps_the_balance_as_debt() -> None:
    loan = _loan(principal="1200", rate="0", end_date=date(2027, 2, 10))

    schedule = amortize_loan(loan, START, 3)

    assert [m.payment for m in schedule] == [500, 500, 0]
    assert [m.balance for m in schedule] == [700, 200, 200]


def test_amortize_loan_instalment_below_interest_grows_the_balance() -> None:
    [month] = amortize_loan(_loan(instalment="50"), START, 1)

    assert month.interest == Decimal("60.00")
    assert month.principal == Decimal("-10.00")
    assert month.balance == Decimal("12010.00")


@pytest.mark.parametrize(("principal", "rate"), [("12000", None), (None, "0.06")])
def test_amortize_loan_unknown_debt_only_reports_the_payment(
    principal: str | None, rate: str | None
) -> None:
    schedule = amortize_loan(_loan(principal=principal, rate=rate), START, 2)

    assert schedule == [LoanMonth(Decimal("500"), None, None, None)] * 2
