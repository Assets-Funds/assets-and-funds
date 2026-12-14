"""Query parameters shared by the list endpoints (fase 4, §3)."""

from datetime import date
from typing import Annotated, Literal

from fastapi import Query
from pydantic import BaseModel, ConfigDict, Field

from assets_and_funds.schemas.common import AssetClass, ProviderId
from assets_and_funds.schemas.xray import DocumentKind


class DateRange(BaseModel):
    """Optional ``from`` and ``to`` dates, both inclusive."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    from_: date | None = Field(None, alias="from")
    to: date | None = None


class Scope(BaseModel):
    """Restrict a computation to one provider or one account."""

    model_config = ConfigDict(extra="forbid")

    provider: ProviderId | None = None
    account: str | None = None


class ListFilters(DateRange, Scope):
    """Filters, sorting and paging common to every list."""

    q: str | None = Field(None, max_length=100, description="Free text over names and concepts.")
    sort: str | None = Field(
        None, pattern=r"^-?[a-z_]+$", description="Field, ``-`` for descending."
    )
    page: int = Field(1, ge=1)
    page_size: int = Field(50, ge=1, le=200)


class PositionFilters(ListFilters):
    """Position list filters."""

    asset_class: AssetClass | None = None


class MovementFilters(ListFilters):
    """Cash movement filters."""

    kind: Literal["transfer", "card", "interest", "dividend", "fee", "tax", "other"] | None = None


class OrderFilters(ListFilters):
    """Order filters."""

    status: Literal["completed", "in-progress", "cancelled"] | None = None


class DocumentFilters(ListFilters):
    """Document filters."""

    kind: DocumentKind | None = None


class ReportOptions(Scope):
    """Language and privacy of the generated PDF."""

    locale: Literal["es-ES", "en-GB"] = "es-ES"
    privacy: bool = False


class HistoryFilters(DateRange, Scope):
    """Net worth history filters."""


# FastAPI reads a query model only through ``Annotated[Model, Query()]``.
ListQuery = Annotated[ListFilters, Query()]
PositionQuery = Annotated[PositionFilters, Query()]
MovementQuery = Annotated[MovementFilters, Query()]
OrderQuery = Annotated[OrderFilters, Query()]
DocumentQuery = Annotated[DocumentFilters, Query()]
HistoryQuery = Annotated[HistoryFilters, Query()]
ScopeQuery = Annotated[Scope, Query()]
ReportQuery = Annotated[ReportOptions, Query()]
