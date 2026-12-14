"""Errors as ``application/problem+json`` with a stable, translatable ``code``."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from assets_and_funds.schemas.common import Problem
from assets_and_funds.telemetry import get_logger

# shortcut: OpenAPI shows these bodies as plain JSON; add the problem+json media type if needed.
PROBLEM_RESPONSES: dict[int | str, dict[str, Any]] = {
    404: {"model": Problem},
    422: {"model": Problem},
}


# Every route but ``/health`` and the PSD2 callback also answers 401.
PRIVATE_RESPONSES: dict[int | str, dict[str, Any]] = {**PROBLEM_RESPONSES, 401: {"model": Problem}}


class ApiError(Exception):
    """An expected failure that the API reports with a problem document."""

    def __init__(self, status: int, code: str, title: str, detail: str | None = None) -> None:
        """Create the error.

        Args:
            status: HTTP status code.
            code: Stable code from ``Problem.code``.
            title: Short English summary, not shown in the UI.
            detail: Optional extra context; never secrets.
        """
        super().__init__(title)
        self.problem = {"title": title, "status": status, "code": code, "detail": detail}


def _problem(problem: dict[str, object]) -> JSONResponse:
    return JSONResponse(
        Problem.model_validate(problem).model_dump(),
        status_code=int(str(problem["status"])),
        media_type="application/problem+json",
    )


def register_handlers(app: FastAPI) -> None:
    """Route every error of the app through problem documents."""

    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return _problem(exc.problem)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        params = ", ".join(str(e["loc"][-1]) for e in exc.errors())
        return _problem(
            {"title": "Invalid filter", "status": 422, "code": "invalid-filter", "detail": params}
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "not-found" if exc.status_code == 404 else "internal-error"
        return _problem({"title": "Not found", "status": exc.status_code, "code": code})

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        # Only the class name: the message may hold secrets.
        get_logger().error(f"Unhandled {type(exc).__name__}")
        return _problem({"title": "Internal error", "status": 500, "code": "internal-error"})
