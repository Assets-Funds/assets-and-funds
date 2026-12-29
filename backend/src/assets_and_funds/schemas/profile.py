"""Private simulation inputs: personal data, suggestions and manual overrides."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ModelWrapValidatorHandler,
    StringConstraints,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from assets_and_funds.schemas.common import CurrencyCode
from assets_and_funds.schemas.geo import COMMUNITIES, PROVINCES
from assets_and_funds.schemas.iso import CURRENCIES

ValueKind = Literal[
    "base-salary",
    "variable-pay",
    "other-income",
    "subscription",
    "loan",
    "bill",
    "other-spending",
]
INCOME_KINDS = frozenset({"base-salary", "variable-pay", "other-income"})
# One profile value each, under its own UUID key.
REPEATABLE_KINDS = frozenset({"subscription", "loan", "bill"})
# Whether an expense counts as recurring, as other spending or not at all.
Treatment = Literal["count", "residual", "ignore"]
LOAN_TERMS = ("remaining_principal", "principal_as_of", "interest_rate", "end_date")
Frequency = Literal["weekly", "monthly", "bimonthly", "quarterly", "semiannual", "annual"]
Basis = Literal["gross", "net"]
Origin = Literal["inferred", "manual"]
Confidence = Literal["low", "medium", "high"]

# A fixed key, or the lowercase UUID of one subscription, loan or bill.
ProfileKey = Annotated[
    str,
    StringConstraints(
        pattern=r"^(base-salary|variable-pay|other-income|other-spending"
        r"|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$"
    ),
]
# PostgreSQL text cannot hold NUL.
_NO_NUL = r"^[^\x00]*$"
RequiredText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100, pattern=_NO_NUL)
]
City = RequiredText
Label = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100, pattern=_NO_NUL)]
# Tells the contract the bounds that ``ProfileValueInput.amount`` enforces.
Amount = Annotated[
    Decimal,
    WithJsonSchema(
        {"type": "string", "pattern": r"^\d{1,12}(\.\d{1,2})?$", "examples": ["1234.56"]}
    ),
]


# Tells the contract the bounds that ``PersonalData.deduction_rate`` enforces.
DeductionRate = Annotated[
    Decimal,
    WithJsonSchema({"type": "string", "pattern": r"^0(\.\d{1,4})?$", "examples": ["0.2150"]}),
]


InterestRate = Annotated[
    Decimal,
    WithJsonSchema(
        {"type": "string", "pattern": r"^(0(\.\d{1,5})?|1(\.0{1,5})?)$", "examples": ["0.0325"]}
    ),
]


def _is_future(day: date) -> bool:
    # Tomorrow in UTC is not: the user's local date may be ahead.
    return day > datetime.now(UTC).date() + timedelta(days=1)


class PersonalData(BaseModel):
    """Age, place of residence and deduction rate; ``null`` means unknown."""

    model_config = ConfigDict(extra="forbid")

    age: int | None = Field(default=None, ge=0, le=120)
    age_as_of: date | None = None
    community: str | None = None
    province: str | None = None
    city: City | None = None
    deduction_rate: DeductionRate | None = Field(
        default=None,
        ge=Decimal(0),
        le=Decimal("0.6"),
        max_digits=5,
        decimal_places=4,
        description="Share of gross pay withheld as tax and social security, from 0 to 0.6.",
    )

    @model_validator(mode="wrap")
    @classmethod
    def validate_consistency(cls, data: object, handler: ModelWrapValidatorHandler[Self]) -> Self:
        """Require a dated age and a matching geography. The city is not checked."""
        if isinstance(data, cls):
            return data  # checked on input, or read from storage
        self = handler(data)
        if (self.age is None) != (self.age_as_of is None):
            raise ValueError("age and age_as_of go together")
        if self.age_as_of and _is_future(self.age_as_of):
            raise ValueError("age_as_of cannot be in the future")
        if self.community is not None and self.community not in COMMUNITIES:
            raise ValueError("unknown community")
        if self.province is not None:
            if self.province not in PROVINCES:
                raise ValueError("unknown province")
            if PROVINCES[self.province] != self.community:
                raise ValueError("province needs its community")
        if self.city is not None and self.province is None:
            raise ValueError("city needs a province")
        return self


class ProfileValueInput(BaseModel):
    """A recurring income or expense. An amount of zero is zero, not unknown."""

    model_config = ConfigDict(extra="forbid")

    kind: ValueKind
    label: Label | None = None
    amount: Amount = Field(ge=Decimal(0), max_digits=14, decimal_places=2)
    currency: CurrencyCode
    frequency: Frequency
    basis: Basis | None = None
    treatment: Treatment = "count"
    remaining_principal: Amount | None = Field(
        default=None,
        ge=Decimal(0),
        max_digits=14,
        decimal_places=2,
        description="Loan principal still owed, in ``currency``, on ``principal_as_of``.",
    )
    principal_as_of: date | None = None
    interest_rate: InterestRate | None = Field(
        default=None,
        ge=Decimal(0),
        le=Decimal(1),
        max_digits=6,
        decimal_places=5,
        description="Yearly interest of a loan as a fraction, from 0 to 1.",
    )
    end_date: date | None = None

    @field_validator("label")
    @classmethod
    def blank_label_is_unknown(cls, label: str | None) -> str | None:
        """Store a blank label as ``null``."""
        return label or None

    @model_validator(mode="wrap")
    @classmethod
    def validate_consistency_of_value(
        cls, data: object, handler: ModelWrapValidatorHandler[Self]
    ) -> Self:
        """Require a known currency, a basis for income only and terms for a loan only."""
        if isinstance(data, cls):
            return data  # checked on input, or read from storage
        self = handler(data)
        if self.currency not in CURRENCIES:
            raise ValueError("unknown currency")
        if (self.kind in INCOME_KINDS) != (self.basis is not None):
            raise ValueError("basis is required for income and not allowed for expenses")
        if self.treatment != "count" and self.kind not in REPEATABLE_KINDS:
            raise ValueError("only a subscription, loan or bill can change its treatment")
        if self.kind != "loan" and any(getattr(self, term) is not None for term in LOAN_TERMS):
            raise ValueError("loan terms are only allowed for a loan")
        if (self.remaining_principal is None) != (self.principal_as_of is None):
            raise ValueError("remaining_principal and principal_as_of go together")
        if self.principal_as_of and _is_future(self.principal_as_of):
            raise ValueError("principal_as_of cannot be in the future")
        return self


class SuggestedValue(ProfileValueInput):
    """A value inferred from the user's data, with the period it was read from."""

    coverage_start: date
    coverage_end: date
    confidence: Confidence

    @model_validator(mode="wrap")
    @classmethod
    def validate_coverage(cls, data: object, handler: ModelWrapValidatorHandler[Self]) -> Self:
        """Reject a period that ends before it starts."""
        if isinstance(data, cls):
            return data  # checked on input, or read from storage
        self = handler(data)
        if any(getattr(self, term) is not None for term in LOAN_TERMS):
            raise ValueError("a suggestion never states a debt")
        if self.coverage_start > self.coverage_end:
            raise ValueError("coverage_start cannot be after coverage_end")
        return self


class ProfileValue(BaseModel):
    """One concept: ``override`` wins over ``suggestion``; ``origin`` says which one applies."""

    key: ProfileKey
    origin: Origin
    suggestion: SuggestedValue | None
    override: ProfileValueInput | None


class FinancialProfile(BaseModel):
    """The private inputs of the user. A concept that is absent is unknown."""

    personal: PersonalData
    values: list[ProfileValue]
