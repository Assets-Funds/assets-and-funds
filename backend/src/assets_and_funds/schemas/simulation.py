"""The request and the result of a simulation; neither is ever stored.

Its closed sets of values live here so the API and the services share them.
"""

from datetime import date
from decimal import Decimal
from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from assets_and_funds.schemas.common import DecimalStr, Money
from assets_and_funds.schemas.profile import Amount, ProfileKey, RequiredText

Horizon = Literal[1, 2, 3, 5, 10, 15, 20, 25, 30, 40]  # years

PortfolioIssueCode = Literal[
    "stale-connection",
    "stale-price",
    "balance-mismatch",
    "limited-history",
    "proxy-used",
    "empty-portfolio",
    "non-positive-total",
    "unvalued-item",
    "duplicate-source",
    "missing-source",
    "missing-prices",
    "missing-fx",
    "stale-series",
    "short-series",
    "short-common-window",
]
CashFlowIssueCode = Literal[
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


class CashFlowAssumptions(BaseModel):
    """Yearly rates as decimal fractions, and how variable pay and bills behave."""

    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)

    # The range is also told in words: JSON Schema cannot bound a string.
    salary_growth: DecimalStr = Field(
        ge=Decimal("-0.20"),
        le=Decimal("0.25"),
        decimal_places=4,
        description="Yearly salary growth from -0.20 to 0.25, with at most 4 decimals.",
    )
    inflation: DecimalStr = Field(
        ge=Decimal("-0.05"),
        le=Decimal("0.25"),
        decimal_places=4,
        description="Yearly inflation from -0.05 to 0.25, with at most 4 decimals.",
    )
    # Calendar month that receives the whole variable pay; spread over the year when None.
    variable_pay_month: int | None = Field(default=None, ge=1, le=12)
    fixed_keys: frozenset[ProfileKey] = frozenset()  # expenses that do not follow inflation


class Goal(BaseModel):
    """One financial goal to evaluate at a future date.

    Attributes:
        kind: What the money is for. A savings goal is a threshold, the rest are purchases.
        amount: Target in EUR.
        currency: Only EUR.
        target_date: Day the goal is due.
        price_basis: Whether ``amount`` is in today's prices or in those of the target date.
        home_payment: Whether ``amount`` is the deposit or the full price; only for a home.
        name: What the user calls the goal; only for ``other``.
    """

    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)

    kind: Literal["car", "home", "savings", "other"]
    amount: Amount = Field(gt=0, max_digits=14, decimal_places=2)
    currency: Literal["EUR"] = "EUR"
    target_date: date
    price_basis: Literal["today", "nominal"]
    home_payment: Literal["deposit", "full"] | None = None
    name: RequiredText | None = None

    @model_validator(mode="after")
    def validate_conditional_fields(self) -> Self:
        """Require ``home_payment`` for a home and ``name`` for ``other``, and only there."""
        if (self.kind == "home") != (self.home_payment is not None):
            raise ValueError("home_payment is required for home and only for home")
        if (self.kind == "other") != (self.name is not None):
            raise ValueError("name is required for other and only for other")
        return self


class SimulationRequest(BaseModel):
    """What the client chooses for one run; everything else comes from the signed-in user."""

    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)

    horizon: Horizon
    assumptions: CashFlowAssumptions
    goal: Goal | None = None


class _Output(BaseModel):
    # A failure while building a result must not print the user's figures in a traceback.
    model_config = ConfigDict(hide_input_in_errors=True)


class SimulationIssue(_Output):
    """Something the reader of a projection must know; a blocking one forbids it."""

    area: Literal["portfolio", "cash-flow"]
    code: Literal[PortfolioIssueCode, CashFlowIssueCode]
    blocking: bool
    subject: str | None  # instrument, currency, provider or profile key concerned, if one


class SimulationCoverage(_Output):
    """What the projection rests on; ``null`` is unknown because nothing was computed."""

    window_start: date | None  # first and last month of the historical returns
    window_end: date | None
    window_months: int | None
    uncovered_weight: DecimalStr | None  # fraction of the portfolio without usable history
    flow_complete: bool
    debt_complete: bool  # when false, part of the debt is not subtracted


class SimulationModel(_Output):
    """What is needed to reproduce a result from the same data."""

    version: str
    seed: int
    paths: int


class SimulationYear(_Output):
    """Percentiles over all paths at the end of one year, in EUR.

    ``p10``, ``p50`` and ``p90`` are nominal; ``real_*`` are the same figures in money of the
    start date, divided by ``price_index``.
    """

    year: int  # 0 is the opening
    p10: Money
    p50: Money
    p90: Money
    real_p10: Money
    real_p50: Money
    real_p90: Money
    shortfall_share: DecimalStr  # fraction of paths with any uncovered deficit so far
    price_index: DecimalStr  # divide by it for money of the start date


class SimulationGoalOutcome(_Output):
    """Whether the paths reach the goal and what it does to them.

    ``baseline_available`` and ``available`` are positive cash plus investments, without and
    with the goal, and do not subtract debt. ``wealth`` is net worth with the goal, including
    what was acquired, net of known debt. All amounts are nominal.
    """

    month: date  # first day of the evaluated month; the goal is checked at its end
    price: Money
    success_share: DecimalStr
    median_shortfall: Money | None  # over the paths that miss; null if none does
    baseline_available: list[SimulationYear]
    available: list[SimulationYear]
    wealth: list[SimulationYear]


class SimulationProjection(_Output):
    """Yearly net worth, nominal and net of known debt, and the outcome of the goal."""

    years: list[SimulationYear]
    goal: SimulationGoalOutcome | None


class SimulationResult(_Output):
    """One run. ``projection`` is ``null`` when the data is insufficient, as ``issues`` say."""

    as_of: AwareDatetime
    horizon: Horizon
    opening_age: int | None  # age of the user at the start; null when the profile has none
    coverage: SimulationCoverage
    model: SimulationModel
    issues: list[SimulationIssue]
    projection: SimulationProjection | None
