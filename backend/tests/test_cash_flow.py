from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from assets_and_funds.schemas.common import Money
from assets_and_funds.schemas.expenses import (
    ExpenseBreakdown,
    ExpenseConcept,
    LoanTerms,
    OtherSpending,
)
from assets_and_funds.schemas.income import (
    DeductionAssumption,
    IncomeEstimate,
    IncomeExclusion,
    TakeHome,
    TakeHomeItem,
)
from assets_and_funds.schemas.simulation import CashFlowAssumptions
from assets_and_funds.services.cash_flow import (
    CashFlowIssue,
    CashFlowProjection,
    IssueCode,
    Loan,
    LoanMonth,
    Settlement,
    amortize_loan,
    project_cash_flow,
    settle_flow,
)

START = date(2026, 12, 28)
BILL = "00000000-0000-0000-0000-000000000001"
LOAN = "00000000-0000-0000-0000-000000000002"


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


def _income(**annual: str | None) -> IncomeEstimate:
    items = [
        TakeHomeItem(
            kind=kind.replace("_", "-"),
            origin="manual",
            annual_net=None if amount is None else Decimal(amount),
        )
        for kind, amount in annual.items()
    ]
    return IncomeEstimate(
        coverage_start=None,
        coverage_end=None,
        assumption=DeductionAssumption(version="test", rate=None, source="default"),
        gross_pay=None,
        sources=[],
        exclusions=[],
        take_home=TakeHome(items=items, total=None),
        review=[],
    )


def _concept(
    annual: str | None,
    key: str = BILL,
    terms: LoanTerms | None = None,
    flags: tuple[str, ...] = (),
) -> ExpenseConcept:
    return ExpenseConcept(
        key=key,
        label=None,
        origin="manual",
        purpose="loan" if terms else "bill",
        method="unknown",
        cadence="monthly",
        amount=None,
        annual=None if annual is None else Decimal(annual),
        observed=Decimal(0),
        confidence=None,
        flags=list(flags),
        loan_terms=terms,
        movements=[],
    )


def _terms(
    principal: str | None = "1200",
    rate: str | None = "0",
    currency: str = "EUR",
    end_date: date | None = None,
) -> LoanTerms:
    owed = None if principal is None else Money(amount=Decimal(principal), currency=currency)
    return LoanTerms(
        remaining_principal=owed,
        principal_as_of=None,
        interest_rate=None if rate is None else Decimal(rate),
        end_date=end_date,
    )


def _expenses(
    *recurring: ExpenseConcept,
    other: str | None = "0",
    total: str | None = "0",
    cancelled: tuple[ExpenseConcept, ...] = (),
    candidates: tuple[ExpenseConcept, ...] = (),
) -> ExpenseBreakdown:
    residual = OtherSpending(
        observed=Decimal(0),
        annual=None if other is None else Decimal(other),
        origin="manual",
        confidence=None,
        items=[],
    )
    return ExpenseBreakdown(
        coverage_start=None,
        coverage_end=None,
        reconciliation=None,
        recurring=list(recurring),
        candidates=list(candidates),
        cancelled=list(cancelled),
        ignored=[],
        other_spending=None if other is None else residual,
        annual_total=None if total is None else Decimal(total),
        exclusions=[],
        unmatched_refunds=[],
        unreconciled_card_settlements=[],
        missing_rate=[],
    )


def _project(
    income: IncomeEstimate,
    expenses: ExpenseBreakdown,
    months: int = 12,
    salary_growth: str = "0",
    inflation: str = "0",
    variable_pay_month: int | None = None,
    fixed_keys: frozenset[str] = frozenset(),
) -> CashFlowProjection:
    assumptions = CashFlowAssumptions(
        salary_growth=Decimal(salary_growth),
        inflation=Decimal(inflation),
        variable_pay_month=variable_pay_month,
        fixed_keys=fixed_keys,
    )
    return project_cash_flow(income, expenses, assumptions, START, months)


def test_project_cash_flow_zero_rates_frees_the_instalment_once_repaid() -> None:
    expenses = _expenses(_concept("6000", LOAN, _terms()), other="12000")

    projection = _project(_income(base_salary="24000"), expenses, months=4)

    assert [m.net_flow for m in projection.months] == [500, 500, 800, 1000]
    assert [m.debt for m in projection.months] == [700, 200, 0, 0]
    assert [m.month for m in projection.months][:2] == [date(2027, 1, 1), date(2027, 2, 1)]
    assert projection.opening_debt == 1200
    assert projection.debt_complete
    assert projection.flow_complete
    assert projection.issues == []


def test_project_cash_flow_salary_growth_compounds_monthly() -> None:
    projection = _project(_income(base_salary="24000"), _expenses(), salary_growth="0.12")

    assert projection.months[5].income == Decimal("2116.60")
    assert projection.months[11].income == Decimal("2240.00")


def test_project_cash_flow_indexed_expense_keeps_its_real_value() -> None:
    projection = _project(_income(base_salary="0"), _expenses(_concept("12000")), inflation="0.21")

    assert projection.months[5].expenses == Decimal("1100.00")
    assert projection.months[11].expenses == Decimal("1210.00")
    assert projection.months[11].real_net_flow == Decimal("-1000.00")


def test_project_cash_flow_fixed_expense_loses_real_value() -> None:
    projection = _project(
        _income(base_salary="0"),
        _expenses(_concept("12000")),
        inflation="0.21",
        fixed_keys=frozenset({BILL}),
    )

    assert projection.months[5].real_net_flow == Decimal("-909.09")
    assert projection.months[11].real_net_flow == Decimal("-826.45")


@pytest.mark.parametrize(
    ("pay_month", "expected"), [(3, [0, 0, 6000, 0]), (None, [500, 500, 500, 500])]
)
def test_project_cash_flow_variable_pay_follows_its_timing(
    pay_month: int | None, expected: list[int]
) -> None:
    projection = _project(
        _income(variable_pay="6000"), _expenses(), months=4, variable_pay_month=pay_month
    )

    assert [m.income for m in projection.months] == expected


def test_project_cash_flow_overspending_gives_a_negative_flow() -> None:
    projection = _project(_income(base_salary="12000"), _expenses(other="18000"), months=1)

    assert projection.months[0].net_flow == Decimal("-500.00")


def test_project_cash_flow_missing_inputs_are_reported() -> None:
    expenses = _expenses(_concept(None), total=None)

    projection = _project(
        _income(base_salary=None), expenses, months=1, fixed_keys=frozenset({LOAN})
    )

    assert not projection.flow_complete
    assert projection.issues == [
        CashFlowIssue("missing-income", "base-salary"),
        CashFlowIssue("missing-expense", BILL),
        CashFlowIssue("unknown-fixed-key", LOAN),
    ]


def test_project_cash_flow_without_any_data_is_incomplete() -> None:
    projection = _project(_income(), _expenses(other=None, total=None), months=1)

    assert projection.issues == [
        CashFlowIssue("missing-income"),
        CashFlowIssue("missing-expense", "other-spending"),
    ]


def test_project_cash_flow_unknown_other_spending_is_not_zero() -> None:
    expenses = _expenses(_concept("1200"), other=None, total="1200")

    projection = _project(_income(base_salary="24000"), expenses, months=1)

    assert projection.issues == [CashFlowIssue("missing-expense", "other-spending")]
    assert not projection.flow_complete


@pytest.mark.parametrize(
    ("terms", "codes"),
    [
        (_terms(principal=None), ["unknown-principal", "unknown-end-date"]),
        (_terms(rate=None), ["unknown-interest-rate", "unknown-end-date"]),
        (_terms(currency="USD"), ["unsupported-currency", "unknown-end-date"]),
        (_terms(rate=None, end_date=date(2030, 1, 31)), ["unknown-interest-rate"]),
    ],
)
def test_project_cash_flow_unknown_debt_counts_the_instalment_unsplit(
    terms: LoanTerms, codes: list[str]
) -> None:
    expenses = _expenses(_concept("6000", LOAN, terms))

    projection = _project(_income(base_salary="24000"), expenses, months=1)

    [month] = projection.months
    assert month.unsplit_payments == 500
    assert month.net_flow == 1500
    assert month.debt == 0
    assert [issue.code for issue in projection.issues] == codes
    assert not projection.debt_complete
    assert projection.flow_complete


def test_project_cash_flow_loan_outside_recurring_is_flagged() -> None:
    other_loan = "00000000-0000-0000-0000-000000000003"
    repaid = _concept(None, BILL, _terms(principal="0"), ("ended",))
    owed = _concept(None, LOAN, _terms(), ("ended",))
    candidate = _concept("6000", other_loan, _terms())

    projection = _project(
        _income(base_salary="24000"),
        _expenses(cancelled=(repaid, owed), candidates=(candidate,)),
        months=1,
    )

    assert projection.issues == [
        CashFlowIssue("loan-not-modelled", other_loan),
        CashFlowIssue("loan-not-modelled", LOAN),
    ]
    assert not projection.debt_complete


@pytest.mark.parametrize(
    ("annual", "terms", "code"),
    [
        ("600", _terms(principal="12000", rate="0.06"), "payment-below-interest"),
        ("600", _terms(end_date=date(2027, 1, 31)), "balance-at-maturity"),
    ],
)
def test_project_cash_flow_schedule_warnings_keep_the_debt_complete(
    annual: str, terms: LoanTerms, code: IssueCode
) -> None:
    expenses = _expenses(_concept(annual, LOAN, terms))

    projection = _project(_income(base_salary="24000"), expenses, months=2)

    assert projection.issues == [CashFlowIssue(code, LOAN)]
    assert projection.debt_complete


def test_project_cash_flow_leaves_its_inputs_untouched() -> None:
    income = _income(base_salary="24000")
    expenses = _expenses(_concept("6000", LOAN, _terms()), other="12000")
    saved = (income.model_copy(deep=True), expenses.model_copy(deep=True))

    _project(income, expenses, salary_growth="0.1")
    _project(income, expenses, inflation="0.2")

    assert (income, expenses) == saved


def test_project_cash_flow_without_months_is_rejected() -> None:
    with pytest.raises(ValueError, match="at least one month"):
        _project(_income(), _expenses(), months=0)


@pytest.mark.parametrize(
    ("field", "low", "high"),
    [("salary_growth", "-0.20", "0.25"), ("inflation", "-0.05", "0.25")],
)
def test_cash_flow_assumptions_rates_are_bounded(field: str, low: str, high: str) -> None:
    rates = {"salary_growth": Decimal(0), "inflation": Decimal(0)}
    step = Decimal("0.0001")

    for limit, outside in ((Decimal(low), -step), (Decimal(high), step)):
        CashFlowAssumptions.model_validate(rates | {field: limit})
        with pytest.raises(ValidationError):
            CashFlowAssumptions.model_validate(rates | {field: limit + outside})


def test_settle_flow_deficit_takes_cash_then_investments_then_is_unfunded() -> None:
    cash, invested = Decimal(700), Decimal(600)
    results = []

    for _ in range(3):
        settled = settle_flow(cash, invested, Decimal(-500))
        cash, invested = settled.cash, settled.invested
        results.append((settled.cash, settled.invested, settled.unfunded))

    assert results == [
        (Decimal(200), Decimal(600), Decimal(0)),
        (Decimal(0), Decimal(300), Decimal(0)),
        (Decimal(0), Decimal(0), Decimal(200)),
    ]


def test_settle_flow_surplus_is_invested() -> None:
    settled = settle_flow(Decimal(200), Decimal(600), Decimal(500))

    assert settled == Settlement(Decimal(200), Decimal(1100), Decimal(0))


def test_settle_flow_overdraft_is_kept_and_investments_fund_the_deficit() -> None:
    settled = settle_flow(Decimal(-300), Decimal(600), Decimal(-500))

    assert settled == Settlement(Decimal(-300), Decimal(100), Decimal(0))


def test_settle_flow_repaid_principal_only_loses_the_interest_of_net_worth() -> None:
    expenses = _expenses(_concept("6000", LOAN, _terms(principal="12000", rate="0.06")))
    [month] = _project(_income(base_salary="0"), expenses, months=1).months

    settled = settle_flow(Decimal(5000), Decimal(15000), month.net_flow)

    assert settled.cash + settled.invested - month.debt == 7940  # 8000 before the month


@pytest.mark.parametrize("amounts", [{"base_salary": "24000"}, {}])
def test_project_cash_flow_income_without_rate_is_reported_once(amounts: dict[str, str]) -> None:
    excluded = IncomeExclusion(reason="missing-rate", movements=[])
    income = _income(**amounts).model_copy(update={"exclusions": [excluded, excluded]})

    projection = _project(income, _expenses(), months=1)

    assert projection.issues == [CashFlowIssue("missing-income")]
    assert not projection.flow_complete


@pytest.mark.parametrize(("annual", "currency"), [("600", "EUR"), ("600", "USD"), (None, "EUR")])
def test_project_cash_flow_repaid_loan_charges_nothing(annual: str | None, currency: str) -> None:
    terms = _terms(principal="0", rate=None, currency=currency)
    expenses = _expenses(_concept(annual, LOAN, terms), candidates=(_concept("600", BILL, terms),))

    projection = _project(_income(base_salary="24000"), expenses, months=2)

    assert [m.net_flow for m in projection.months] == [2000, 2000]
    assert [m.unsplit_payments + m.debt for m in projection.months] == [0, 0]
    assert projection.debt_complete
    assert [i.code for i in projection.issues] == ([] if annual else ["missing-expense"])


def test_amortize_loan_repaid_without_rate_has_no_payments() -> None:
    schedule = amortize_loan(_loan(principal="0", rate=None), START, 2)

    assert schedule == [LoanMonth(Decimal(0), Decimal(0), Decimal(0), Decimal(0))] * 2


def test_amortize_loan_rounding_residue_is_paid_at_maturity() -> None:
    loan = _loan(instalment="833.33", principal="10000", rate="0", end_date=date(2027, 12, 31))

    schedule = amortize_loan(loan, START, 14)

    assert [m.payment for m in schedule[10:]] == [Decimal("833.33"), Decimal("833.37"), 0, 0]
    assert schedule[-1].balance == 0


def test_project_cash_flow_rounding_residue_raises_no_warning() -> None:
    terms = _terms(principal="10000", end_date=date(2027, 12, 31))
    expenses = _expenses(_concept("9999.96", LOAN, terms))

    projection = _project(_income(base_salary="24000"), expenses, months=14)

    assert projection.issues == []
    assert projection.months[-1].debt == 0
