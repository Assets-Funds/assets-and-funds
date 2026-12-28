"""Project the monthly cash flow and the outstanding debt."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from assets_and_funds.services.valuation import cents

MONTHS_PER_YEAR = 12


@dataclass(frozen=True)
class Loan:
    """A loan paid by monthly instalments, with what is known about its debt."""

    key: str
    instalment: Decimal  # EUR per month
    principal: Decimal | None
    principal_as_of: date | None
    interest_rate: Decimal | None  # yearly nominal fraction
    end_date: date | None


@dataclass(frozen=True)
class LoanMonth:
    """One month of a loan; interest, principal and balance are None if the debt is unknown."""

    payment: Decimal
    interest: Decimal | None
    principal: Decimal | None  # negative when the payment does not cover the interest
    balance: Decimal | None


def _month_number(day: date) -> int:
    return day.year * MONTHS_PER_YEAR + day.month - 1


def _pay_month(loan: Loan, balance: Decimal | None, month: int) -> LoanMonth:
    is_due = loan.end_date is None or month <= _month_number(loan.end_date)
    instalment = loan.instalment if is_due else Decimal(0)
    if balance is None or loan.interest_rate is None:
        return LoanMonth(instalment, None, None, None)
    # Past the end date whatever is left stays as debt and accrues nothing.
    interest = cents(balance * loan.interest_rate / MONTHS_PER_YEAR) if is_due else Decimal(0)
    payment = min(instalment, balance + interest)
    principal = payment - interest
    return LoanMonth(payment, interest, principal, balance - principal)


def amortize_loan(loan: Loan, start: date, months: int) -> list[LoanMonth]:
    """Amortize a loan over the calendar months that follow the start month.

    A principal dated before the start month is first brought up to the start month.

    Args:
        loan: Loan to amortize. Without principal or rate only the payments are known.
        start: Day the projection starts.
        months: Number of months to project.

    Returns:
        One entry per projected month, in order.
    """
    first = _month_number(start) + 1
    balance = None if loan.interest_rate is None else loan.principal
    if balance is not None and loan.principal_as_of is not None:
        for month in range(_month_number(loan.principal_as_of) + 1, first):
            balance = _pay_month(loan, balance, month).balance
    schedule: list[LoanMonth] = []
    for month in range(first, first + months):
        paid = _pay_month(loan, balance, month)
        balance = paid.balance
        schedule.append(paid)
    return schedule
