"""Structured logging: one record, shown as a console line and carried as OTel attributes.

Console line, fields separated by `` | ``::

    {time} | {date} | {path} | {function} | {level} | {message} | {latency}

shortcut: records go to stdout only, no OTLP exporter; add one when a collector exists.
"""

import functools
import inspect
import logging
import time
from collections.abc import Awaitable, Callable, MutableMapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import structlog
from opentelemetry import trace

# backend/src/assets_and_funds/telemetry.py -> repository root (/app in Docker)
_ROOT = Path(__file__).resolve().parents[3]

type Event = MutableMapping[str, Any]  # structlog event dicts are untyped by design


def _relative_dotted(path: str) -> str:
    """Return ``path`` from the repository root with dots instead of slashes."""
    try:
        return ".".join(Path(path).resolve().relative_to(_ROOT).parts)
    except ValueError:
        return Path(path).name


def _to_record(_: object, __: str, event: Event) -> Event:
    """Name the fields as OTel attributes, so the line and the exported record cannot diverge."""
    now = datetime.now(UTC)
    context = trace.get_current_span().get_span_context()
    return {
        "time": now.strftime("%H:%M"),
        "date": now.strftime("%Y-%m-%d"),
        "code.filepath": _relative_dotted(event.pop("filepath", None) or event["pathname"]),
        "code.function": event.pop("function", None) or f"{event['func_name']}()",
        "log.level": event["level"].upper(),
        "message": event["event"],
        "duration_ms": event.pop("duration_ms", None),
        "trace_id": f"{context.trace_id:032x}" if context.is_valid else None,
        "span_id": f"{context.span_id:016x}" if context.is_valid else None,
    }


def _render_line(_: object, __: str, record: Event) -> str:
    """Render a record as the console line."""
    ms = record["duration_ms"]
    latency = "-" if ms is None else f"{ms:.2f} ms"
    return " | ".join(
        [
            record["time"],
            record["date"],
            record["code.filepath"],
            record["code.function"],
            record["log.level"],
            record["message"],
            latency,
        ]
    )


def configure_logging(level: str = "INFO") -> None:
    """Configure structlog to print the console line to stdout."""
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.CallsiteParameterAdder(
                {
                    structlog.processors.CallsiteParameter.PATHNAME,
                    structlog.processors.CallsiteParameter.FUNC_NAME,
                }
            ),
            _to_record,
            _render_line,
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.getLevelNamesMapping()[level]),
        logger_factory=structlog.PrintLoggerFactory(),
    )


def get_logger() -> structlog.typing.FilteringBoundLogger:
    """Return a logger; call it as ``get_logger().info("message")``."""
    return structlog.get_logger()  # type: ignore[no-any-return]  # structlog returns Any


def logged[**P, R](message: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Log ``message`` at INFO once the call ends, with its signature and latency.

    On failure it logs the exception class (never its text, which may hold secrets) at ERROR
    and re-raises. Works on sync and async functions.

    Args:
        message: One English sentence, with no secrets, personal data or amounts.

    Returns:
        A decorator that keeps the wrapped function's signature.
    """

    def decorate(func: Callable[P, R]) -> Callable[P, R]:
        fields = {
            "function": f"{func.__qualname__}{inspect.signature(func)}:",
            "filepath": inspect.getfile(func),
        }

        def emit(start: float, error: BaseException | None) -> None:
            ms = (time.perf_counter() - start) * 1000
            if error is None:
                get_logger().info(message, duration_ms=ms, **fields)
            else:
                get_logger().error(f"{type(error).__name__} in call", duration_ms=ms, **fields)

        if inspect.iscoroutinefunction(func):

            @functools.wraps(func)
            async def awrapper(*args: P.args, **kwargs: P.kwargs) -> Any:  # noqa: ANN401
                start = time.perf_counter()
                try:
                    result = await cast(Awaitable[Any], func(*args, **kwargs))
                except Exception as exc:
                    emit(start, exc)
                    raise
                emit(start, None)
                return result

            return cast(Callable[P, R], awrapper)

        @functools.wraps(func)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
            start = time.perf_counter()
            try:
                result = func(*args, **kwargs)
            except Exception as exc:
                emit(start, exc)
                raise
            emit(start, None)
            return result

        return wrapper

    return decorate
