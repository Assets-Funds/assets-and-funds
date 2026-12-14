"""Price history of one instrument, for the detail of a position."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query

from assets_and_funds.auth import current_user
from assets_and_funds.errors import PRIVATE_RESPONSES, ApiError
from assets_and_funds.exceptions import AafError
from assets_and_funds.reference import prices
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.portfolio import PriceHistory, PricePoint, PriceRange
from assets_and_funds.telemetry import get_logger

router = APIRouter(
    tags=["instruments"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/instruments/{isin}/prices", operation_id="get_instrument_prices")
async def get_instrument_prices(
    isin: Annotated[str, Path(pattern=r"^[A-Z0-9]{12}$")],
    session: Session,
    span: Annotated[PriceRange, Query(alias="range")] = "1y",
) -> PriceHistory:
    """Closes of the instrument over ``range``, read from its mapped Yahoo symbol."""
    symbol = (await PriceRepository(session).sources()).get(isin)
    if symbol is None:
        raise ApiError(404, "not-found", "No price source for this instrument")
    api = prices.client([symbol])
    try:
        currency, points = await prices.fetch_series(api, symbol, span)
    except AafError as exc:
        get_logger().warning(f"Series not read for {symbol}: {type(exc).__name__}")
        raise ApiError(404, "not-found", "Price history unavailable") from None
    finally:
        await api.aclose()
    return PriceHistory(
        symbol=symbol,
        currency=currency,
        range=span,
        points=[PricePoint(at=p.at, close=p.close) for p in points],
    )
