"""Project the monthly cash flow and the outstanding debt."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from assets_and_funds.schemas.expenses import ExpenseBreakdown, ExpenseConcept, LoanTerms
from assets_and_funds.schemas.income import IncomeEstimate
from assets_and_funds.schemas.simulation import CashFlowAssumptions
from assets_and_funds.services.movements import first_day, month_index
from assets_and_funds.services.valuation import CENT, cents

MONTHS_PER_YEAR = 12
RESIDUAL_KEY = "other-spending"

IssueCode = Literal[
    "missing-income",
    "missing-expense",
    "unknown-principal",
    "unknown-interest-rate",
    "unknown-end-date",
    "unsupported-currency",
    "loan-not-modelled",
    "balance-at-maturity",
    "payment-below-interest",
    "unknown-fixed-key",
]
FLOW_GAPS: frozenset[IssueCode] = frozenset({"missing-income", "missing-expense"})
DEBT_GAPS: frozenset[IssueCode] = frozenset(
    {
        "unknown-principal",
        "unknown-interest-rate",
        "unknown-end-date",
        "unsupported-currency",
        "loan-not-modelled",
    }
)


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


@dataclass(frozen=True)
class CashFlowIssue:
    """Something the reader of a projection must know."""

    code: IssueCode
    key: str | None = None  # profile key concerned, if one


@dataclass(frozen=True)
class CashFlowMonth:
    """One projected month in EUR; ``real_*`` are in money of the start date."""

    month: date  # its first day
    income: Decimal
    expenses: Decimal  # without loan instalments
    interest: Decimal
    principal: Decimal
    unsplit_payments: Decimal  # instalments of loans whose debt is unknown
    net_flow: Decimal
    real_net_flow: Decimal
    debt: Decimal  # known balances only
    real_debt: Decimal
    price_index: Decimal


@dataclass(frozen=True)
class CashFlowProjection:
    """The monthly cash flow and debt, and what they lack."""

    months: list[CashFlowMonth]
    opening_debt: Decimal  # known balances at the start
    debt_complete: bool
    flow_complete: bool
    issues: list[CashFlowIssue]


def _pay_month(loan: Loan, balance: Decimal | None, month: int) -> LoanMonth:
    is_due = loan.end_date is None or month <= month_index(loan.end_date)
    instalment = loan.instalment if is_due else Decimal(0)
    if balance == 0:  # repaid: nothing is charged, whatever the rate
        return LoanMonth(Decimal(0), Decimal(0), Decimal(0), Decimal(0))
    if balance is None or loan.interest_rate is None:
        return LoanMonth(instalment, None, None, None)
    # Past the end date whatever is left stays as debt and accrues nothing.
    interest = cents(balance * loan.interest_rate / MONTHS_PER_YEAR) if is_due else Decimal(0)
    payment = min(instalment, balance + interest)
    remaining = balance + interest - payment
    # A rounded instalment leaves at most about a cent per payment: the last one takes it.
    is_last = loan.end_date is not None and month == month_index(loan.end_date)
    if is_last and loan.instalment and remaining * loan.instalment <= CENT * (loan.principal or 0):
        payment += remaining
    principal = payment - interest
    return LoanMonth(payment, interest, principal, balance - principal)


def _open_balance(loan: Loan, start: date) -> Decimal | None:
    is_known = loan.interest_rate is not None or loan.principal == 0
    balance = loan.principal if is_known else None
    if balance is not None and loan.principal_as_of is not None:
        for month in range(month_index(loan.principal_as_of) + 1, month_index(start) + 1):
            balance = _pay_month(loan, balance, month).balance
    return balance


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
    first = month_index(start) + 1
    balance = _open_balance(loan, start)
    schedule: list[LoanMonth] = []
    for month in range(first, first + months):
        paid = _pay_month(loan, balance, month)
        balance = paid.balance
        schedule.append(paid)
    return schedule


def _index(rate: Decimal, offset: int) -> Decimal:
    return (1 + rate) ** (Decimal(offset) / MONTHS_PER_YEAR)


def _total(amounts: Iterable[Decimal]) -> Decimal:
    return sum(amounts, Decimal(0))


def _annual_expenses(expenses: ExpenseBreakdown) -> dict[str, Decimal | None]:
    annual = {c.key: c.annual for c in expenses.recurring}
    # Candidates and its items are already inside it; without it the rest is unknown.
    other = expenses.other_spending
    annual[RESIDUAL_KEY] = other.annual if other else None
    return annual


def _is_repaid(terms: LoanTerms) -> bool:
    return terms.remaining_principal is not None and not terms.remaining_principal.amount


def _find_unmodelled_loans(expenses: ExpenseBreakdown) -> list[CashFlowIssue]:
    other = expenses.other_spending
    outside = [*expenses.candidates, *expenses.ignored, *(other.items if other else [])]
    for concept in expenses.cancelled:
        terms = concept.loan_terms
        owed = terms.remaining_principal if terms else None
        if owed is not None or "ended" not in concept.flags:
            outside.append(concept)
    return [
        CashFlowIssue("loan-not-modelled", c.key)
        for c in outside
        if c.loan_terms and not _is_repaid(c.loan_terms)
    ]


def _find_gaps(
    income: IncomeEstimate, expenses: ExpenseBreakdown, assumptions: CashFlowAssumptions
) -> list[CashFlowIssue]:
    items = income.take_home.items
    issues = [CashFlowIssue("missing-income", i.kind) for i in items if i.annual_net is None]
    # An inflow without exchange rate is in no item, so the income is short by it.
    if not items or any(e.reason == "missing-rate" for e in income.exclusions):
        issues.append(CashFlowIssue("missing-income"))
    annual = _annual_expenses(expenses)
    missing = [CashFlowIssue("missing-expense", k) for k, v in annual.items() if v is None]
    # The total is also unknown when the movements behind it are incomplete.
    if not missing and expenses.annual_total is None:
        missing = [CashFlowIssue("missing-expense")]
    unknown = sorted(assumptions.fixed_keys - annual.keys())
    issues += missing + [CashFlowIssue("unknown-fixed-key", key) for key in unknown]
    return issues + _find_unmodelled_loans(expenses)


def _read_loan(concept: ExpenseConcept) -> tuple[Loan | None, list[CashFlowIssue]]:
    terms, key = concept.loan_terms, concept.key
    if terms is None:
        return None, []
    repaid = _is_repaid(terms)
    if concept.annual is None and not repaid:  # no instalment to amortize with
        return None, [CashFlowIssue("loan-not-modelled", key)]
    owed, issues = terms.remaining_principal, []
    if owed is None:
        issues.append(CashFlowIssue("unknown-principal", key))
    elif owed.currency != "EUR" and not repaid:
        issues.append(CashFlowIssue("unsupported-currency", key))
    if terms.interest_rate is None and not repaid:
        issues.append(CashFlowIssue("unknown-interest-rate", key))
    # A debt that cannot be amortized and has no maturity has no known end.
    if issues and terms.end_date is None:
        issues.append(CashFlowIssue("unknown-end-date", key))
    loan = Loan(
        key=key,
        instalment=cents((concept.annual or Decimal(0)) / MONTHS_PER_YEAR),
        principal=owed.amount if owed and (owed.currency == "EUR" or repaid) else None,
        principal_as_of=terms.principal_as_of,
        interest_rate=terms.interest_rate,
        end_date=terms.end_date,
    )
    return loan, issues


def _check_schedule(loan: Loan, schedule: list[LoanMonth], start: date) -> list[CashFlowIssue]:
    issues = []
    if any(m.principal is not None and m.principal < 0 for m in schedule):
        issues.append(CashFlowIssue("payment-below-interest", loan.key))
    last = month_index(start) + len(schedule)
    if loan.end_date and month_index(loan.end_date) <= last and schedule[-1].balance:
        issues.append(CashFlowIssue("balance-at-maturity", loan.key))
    return issues


def _sum_income(
    income: IncomeEstimate, assumptions: CashFlowAssumptions, offset: int, month: date
) -> Decimal:
    amounts = []
    for item in income.take_home.items:
        if item.annual_net is None:
            continue
        if item.kind == "variable-pay" and assumptions.variable_pay_month:
            if month.month == assumptions.variable_pay_month:
                amounts.append(cents(item.annual_net))
            continue
        is_salary = item.kind == "base-salary"
        growth = _index(assumptions.salary_growth, offset) if is_salary else Decimal(1)
        amounts.append(cents(item.annual_net * growth / MONTHS_PER_YEAR))
    return _total(amounts)


def _sum_expenses(
    expenses: ExpenseBreakdown, assumptions: CashFlowAssumptions, offset: int
) -> Decimal:
    prices = _index(assumptions.inflation, offset)
    loans = {c.key for c in expenses.recurring if c.loan_terms}
    return _total(
        cents(annual * (1 if key in assumptions.fixed_keys else prices) / MONTHS_PER_YEAR)
        for key, annual in _annual_expenses(expenses).items()
        if annual is not None and key not in loans
    )


def _build_month(
    month: date,
    income: Decimal,
    expenses: Decimal,
    loans: list[LoanMonth],
    price_index: Decimal,
) -> CashFlowMonth:
    interest = _total(m.interest for m in loans if m.interest is not None)
    principal = _total(m.principal for m in loans if m.principal is not None)
    unsplit = _total(m.payment for m in loans if m.balance is None)
    debt = _total(m.balance for m in loans if m.balance is not None)
    net_flow = income - expenses - interest - principal - unsplit
    return CashFlowMonth(
        month=month,
        income=income,
        expenses=expenses,
        interest=interest,
        principal=principal,
        unsplit_payments=unsplit,
        net_flow=net_flow,
        real_net_flow=cents(net_flow / price_index),
        debt=debt,
        real_debt=cents(debt / price_index),
        price_index=price_index,
    )


def project_cash_flow(
    income: IncomeEstimate,
    expenses: ExpenseBreakdown,
    assumptions: CashFlowAssumptions,
    start: date,
    months: int,
) -> CashFlowProjection:
    """Project income, expenses and debt over the calendar months that follow the start.

    Nothing unknown counts as zero silently: it is left out and reported as an issue.

    Args:
        income: Estimated take-home pay.
        expenses: Recurring expenses, loans among them, and the rest of the spending.
        assumptions: Rates and timing of this run.
        start: Day the projection starts.
        months: Number of months to project.

    Returns:
        The monthly figures, the opening debt and the issues found.

    Raises:
        ValueError: If there is no month to project.
    """
    if months < 1:
        raise ValueError("at least one month must be projected")
    issues = _find_gaps(income, expenses, assumptions)
    loans = []
    for concept in expenses.recurring:
        loan, found = _read_loan(concept)
        issues += found
        if loan:
            loans.append(loan)
    schedules = [amortize_loan(loan, start, months) for loan in loans]
    for loan, schedule in zip(loans, schedules, strict=True):
        issues += _check_schedule(loan, schedule, start)
    projected = []
    for offset in range(1, months + 1):
        month = first_day(month_index(start) + offset)
        projected.append(
            _build_month(
                month,
                _sum_income(income, assumptions, offset, month),
                _sum_expenses(expenses, assumptions, offset),
                [schedule[offset - 1] for schedule in schedules],
                _index(assumptions.inflation, offset),
            )
        )
    codes = {issue.code for issue in issues}
    return CashFlowProjection(
        months=projected,
        opening_debt=_total(_open_balance(loan, start) or Decimal(0) for loan in loans),
        debt_complete=not codes & DEBT_GAPS,
        flow_complete=not codes & FLOW_GAPS,
        issues=issues,
    )


@dataclass(frozen=True)
class Settlement:
    """Cash and investments after one month, and the deficit neither of them covered."""

    cash: Decimal
    invested: Decimal
    unfunded: Decimal


def settle_flow(cash: Decimal, invested: Decimal, net_flow: Decimal) -> Settlement:
    """Invest a surplus, or fund a deficit from cash first and then from investments.

    Nothing is taken below zero and no debt is created. An overdraft stays as it is.

    Args:
        cash: Cash before the month, negative if overdrawn.
        invested: Investments before the month.
        net_flow: Surplus of the month, or its deficit when negative.

    Returns:
        The balances after the month and the uncovered part of the deficit.
    """
    if net_flow >= 0:
        return Settlement(cash, invested + net_flow, Decimal(0))
    from_cash = min(max(cash, Decimal(0)), -net_flow)
    from_invested = min(max(invested, Decimal(0)), -net_flow - from_cash)
    return Settlement(
        cash - from_cash, invested - from_invested, -net_flow - from_cash - from_invested
    )
