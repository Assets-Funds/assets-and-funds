"""Return URL of the bank consent flow (fase 4, §5.6)."""

from fastapi import APIRouter, Response

from assets_and_funds.errors import PROBLEM_RESPONSES, ApiError

router = APIRouter(tags=["callbacks"], responses=PROBLEM_RESPONSES)


@router.get("/callbacks/psd2", operation_id="get_psd2_callback", response_class=Response)
async def get_psd2_callback(state: str, code: str) -> Response:
    """Accept the bank consent. Only a one-time ``state`` created by the CLI is valid."""
    raise ApiError(400, "invalid-state", "Unknown or expired state")
