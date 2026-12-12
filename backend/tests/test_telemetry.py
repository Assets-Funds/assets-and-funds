import re

import pytest

from assets_and_funds.telemetry import configure_logging, get_logger, logged

LINE = re.compile(
    r"^\d{2}:\d{2} \| \d{4}-\d{2}-\d{2} \| (?P<path>[\w.]+) \| (?P<func>.+) \| "
    r"(?P<level>[A-Z]+) \| (?P<msg>.+) \| (?P<latency>-|\d+\.\d{2} ms)$"
)


@pytest.fixture(autouse=True)
def _logging() -> None:
    configure_logging("INFO")


def test_plain_log_line(capsys: pytest.CaptureFixture[str]) -> None:
    get_logger().info("Data loaded")
    match = LINE.match(capsys.readouterr().out.strip())
    assert match
    assert match["path"] == "backend.tests.test_telemetry.py"
    assert match["func"] == "test_plain_log_line()"
    assert (match["level"], match["msg"], match["latency"]) == ("INFO", "Data loaded", "-")


def test_decorator_shows_signature_and_latency(capsys: pytest.CaptureFixture[str]) -> None:
    @logged("Cost computed")
    def cost(arg1: int, arg2: float, arg3: str = "x") -> dict[str, object]:
        return {}

    cost(1, 2.0)
    match = LINE.match(capsys.readouterr().out.strip())
    assert match
    assert match["func"].endswith(
        "cost(arg1: int, arg2: float, arg3: str = 'x') -> dict[str, object]:"
    )
    assert match["latency"] != "-"


async def test_decorator_async_error_hides_exception_text(
    capsys: pytest.CaptureFixture[str],
) -> None:
    @logged("never shown")
    async def boom() -> None:
        raise ValueError("secret-token")

    with pytest.raises(ValueError):
        await boom()
    out = capsys.readouterr().out
    assert "secret-token" not in out
    assert " | ERROR | ValueError in call | " in out


def test_level_filter(capsys: pytest.CaptureFixture[str]) -> None:
    get_logger().debug("hidden")
    assert capsys.readouterr().out == ""
