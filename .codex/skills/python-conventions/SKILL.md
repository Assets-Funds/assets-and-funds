---
name: python-conventions
description: Conventions for writing or editing Python in Assets & Funds (FastAPI, Pydantic, SQLAlchemy). Use on any Python task - full type hints on every signature, Google-style docstrings on public methods, ponytail minimalism, money/date rules, adapter security, error model, contract tests, uv/Ruff/Pytest/pre-commit, and smart commits.
---

# Python conventions (Assets & Funds)

Apply to every Python change in this repo. Docs and chat are in Spanish; code, identifiers, docstrings and commit messages are in English.

## 1. Minimalism (ponytail)

Follow the `ponytail` skill (level `full`): smallest complete change; reuse helpers, then stdlib, then an installed dependency; no abstraction, option or "for later" code nobody asked for; fix bugs at the root after grepping callers; new non-trivial logic ships with one small test; shortcuts get `# shortcut: <limit>, <when to upgrade>`. Never cut validation at trust boundaries, error handling that prevents data loss, or security. End the reply with what you skipped or did not check, and any risk.

## 2. Tooling (fixed)

| Need | Tool |
|---|---|
| Web framework | FastAPI (+ Pydantic v2, SQLAlchemy 2.0, Alembic) |
| Dependencies and venv | `uv` (`uv add`, `uv sync`, `uv run`); lockfile committed; licence checked before adding (MIT/BSD/Apache ok; GPL/AGPL/no licence = docs only) |
| Lint + format | Ruff (`ruff check`, `ruff format`); enable rules `E,F,I,UP,B,S,ANN,D` with Google docstring convention |
| Type check | mypy in `strict` mode (`uv run mypy`), with the Pydantic plugin; no `# type: ignore` without a reason |
| Tests | Pytest (`uv run pytest`); no network in unit tests |
| Git hooks | pre-commit (see `.pre-commit-config.yaml`) |

Ruff `ANN` checks that annotations exist; mypy checks that they are correct.

## 3. Layout and FastAPI

- `routers/` (GET, plus the writes of A&F's own state listed in `backend/tests/test_contract.py`; no logic) -> `services/` -> `repositories/` -> `adapters/<provider>/`. Pydantic `schemas` are separate from SQLAlchemy models.
- Every route has `response_model`, a stable `operation_id` (the frontend client is generated from it) and a tag per screen. Docstring = OpenAPI description.
- **The API is language-neutral:** it returns data, enum codes and error codes, never UI text; the frontend translates them (Spanish and English). Only generated documents are rendered in the requested locale (`es-ES` or `en-GB`).
- **`backend/openapi.json` is the API contract.** It is exported from the FastAPI app (`app.openapi()`) by one script, committed, and regenerated in the **same commit** as any change to routes or response schemas. Never edit it by hand. Once the backend exists, a pre-commit hook regenerates it and fails if it differs.
- Use `httpx.AsyncClient`, never `requests`; wrap sync libraries (e.g. `pytr`) with `asyncio.to_thread`.
- SQLAlchemy 2.0 `select()` style, one session per request, queries only in repositories.

## 3b. Generated documents

Every document A&F generates (portfolio X-ray, reports, summaries, PDF/HTML exports) follows **one unified design inspired by the current frontend mock**: the same tokens (`mock/tokens/*.css`: colours, type, spacing, borders, shadows), the same visual components and the content rules in `mock/readme.md` (Spain Spanish, informal *tú*, `es-ES` formats). See the `gestion-activos-design` skill in `mock/SKILL.md`. Build them from one shared HTML/CSS base template, honour privacy mode, and never restyle third-party documents (Morningstar X-Ray, bank statements, tax reports). If the backend renders a document (e.g. PDF), it uses that same template and tokens; no separate styling.

## 4. Typing

- Annotate **every** parameter and return type (`-> None` too), public or private, sync or async.
- Modern syntax: `list[str]`, `X | None`. No `typing.List`/`Optional`. No bare `Any` without a one-line reason. Prefer `Protocol`, `TypedDict`, `Literal`.

## 5. Docstrings (Google style)

Required on every **public** function, method and class; private helpers only a one-line comment if the why is not obvious.

```python
def convert(amount: Decimal, currency: str, rate_date: date) -> Decimal:
    """Convert an amount to EUR using the ECB rate of the given day.

    Args:
        amount: Value in the source currency.
        currency: ISO 4217 code of the source currency.
        rate_date: Day whose reference rate is used.

    Returns:
        The amount in EUR, rounded to 2 decimals.

    Raises:
        RateNotFoundError: If no rate exists for that day.
    """
```

Imperative one-line summary ending in a period; sections in order `Args`, `Returns`, `Yields`, `Raises`; do not repeat types.

## 6. Money and dates

- Money is `Decimal`, never `float`. Always travels with its currency (`Money(amount, currency)`). Round once, at the edge, with `ROUND_HALF_EVEN`.
- Datetimes are timezone-aware and stored in UTC. The daily snapshot uses one fixed cut-off hour (00:00 UTC).

## 7. Adapter security and resilience

- Secrets only from environment or a secrets manager; wrap them in `SecretStr`. Never in logs, exceptions, `repr` or fixtures.
- Adapters expose read methods only, through a single **allowlist**; no write request can be built.
- Every external call has a timeout and retries with backoff.

## 8. Logging (structured, OpenTelemetry)

- Stack: stdlib `logging` + `structlog`, exported with the OpenTelemetry SDK (`opentelemetry-sdk`, OTLP exporter, both Apache-2.0). Each record is structured (JSON attributes) and carries `trace_id`/`span_id`; the console shows the line format below.
- Never `print`. One logger per module (`structlog.get_logger()`).
- Console line, fields separated by ` | `:

```
{time} | {date} | {relative_file_path} | {method_or_function} | {log_level} | {log_message} | {latency}
12:03 | 2026-12-06 | backend.api.src.assets_and_funds.revolut.client.py | cost(arg1, arg2: float, arg3) -> dict[str, object]: | INFO | Revolut data has been successfully loaded | 12.34 ms
```

| Field | Rule |
|---|---|
| `time`, `date` | `HH:MM` and `YYYY-MM-DD`, UTC |
| `relative_file_path` | path from the repo root with dots instead of slashes, keeping the `.py` extension |
| `method_or_function` | the signature as declared (names, annotations, return type, trailing `:`), **never argument values** |
| `log_level` | `DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL` |
| `log_message` | English, one sentence, no secrets, no personal data, no amounts |
| `latency` | milliseconds with 2 decimals (`12.34 ms`) of the call being logged; `-` when not measured |

- The same fields are OTel attributes (`code.filepath`, `code.function`, `log.level`, `duration_ms`) so the line and the exported record never diverge. Build the line in one formatter, not at call sites.
- Measure latency with one shared decorator or context manager (`time.perf_counter`), not ad hoc timing in each function.
- Log at adapter and service boundaries (load, parse, persist, error); do not log inside tight loops.

## 9. Errors and data lineage

- Own exception hierarchy (`ReauthRequired`, `ProviderUnavailable`, `ParseError`) mapped to connection states `ok`, `needs-reauth`, `degraded`, `error`. Never `except Exception: pass`.
- Every datum carries its `source` (provider + channel). Manual uploads are idempotent and deduplicated by natural key.

## 10. Contract tests

Each adapter has recorded, anonymised fixtures and a test that fails when the provider format changes (the connection then becomes `degraded`). Unit tests never hit the network.

## 11. Smart commits

Before every commit: `pre-commit run` on staged files and fix failures; update README / AGENTS.md / CLAUDE.md in the **same** commit if needed. `CHANGELOG.md` is generated from the commit messages by the release workflow: never edit it by hand.

Format `<type>(<domain>): <description>`: types only `feat`, `chore`, `test`, `style`, `misc`, `fix`, `hotfix`, `docs`; description in English, imperative, lowercase, no trailing period. One logical change per commit, committed at each milestone. **Never** add attribution to Claude or any AI/agent (no `Co-Authored-By`, no "Generated with") in commits, PRs, issues or comments.
