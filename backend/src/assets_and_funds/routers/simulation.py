"""Projections of the wealth of the signed-in user; nothing is stored."""

from fastapi import APIRouter, Depends, Request, Response

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES, ApiError
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.common import Problem
from assets_and_funds.schemas.simulation import SimulationRequest, SimulationResult
from assets_and_funds.services.simulation import run_simulation

router = APIRouter(
    tags=["simulation"],
    responses={**PRIVATE_RESPONSES, 503: {"model": Problem}},
    dependencies=[Depends(current_user)],
)


@router.post("/simulation", operation_id="post_simulation")
async def post_simulation(
    body: SimulationRequest,
    session: Session,
    user: CurrentUser,
    request: Request,
    response: Response,
) -> SimulationResult:
    """Project net worth from the user's portfolio and profile; nothing is stored.

    It is a POST only so the private assumptions and goal travel in the body. Without enough
    data ``projection`` is null and ``issues`` say why.
    """
    response.headers["Cache-Control"] = "no-store"
    try:
        return await run_simulation(session, user, body, request.app.state.simulation_lock)
    except TimeoutError:
        raise ApiError(503, "simulation-timeout", "The projection took too long") from None
