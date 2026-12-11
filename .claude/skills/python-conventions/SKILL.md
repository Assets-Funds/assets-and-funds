---
name: python-conventions
description: Conventions for writing or editing Python in Assets & Funds (FastAPI, Pydantic, SQLAlchemy). Use on any Python task - full type hints on every signature, Google-style docstrings on public methods, ponytail minimalism, and smart commits. Triggers on writing, fixing, refactoring or reviewing .py files, or committing them.
---

# Python conventions (Assets & Funds)

Apply to every Python change in this repo. Docs and chat are in Spanish; code, identifiers, docstrings and commit messages are in English.

## 1. Minimalism (ponytail)

Follow the `ponytail` skill (level `full`) on every task:

- Do the smallest complete change: reuse existing helpers, then the standard library, then an installed dependency. Never add a dependency for a few lines.
- No abstraction, option, wrapper or "for later" code nobody asked for. Name what you skipped in one line.
- Fix bugs at the root, in shared code, after grepping every caller.
- New non-trivial logic (branch, loop, parser, money, security) ships with one small `pytest` test or an `assert` self-check.
- A shortcut with a known limit gets `# shortcut: <limit>, <when to upgrade>`.
- Never cut: validation at trust boundaries (Pydantic models on all inputs), error handling that prevents data loss, security.
- End the reply with one or two lines: what you skipped or did not check, and any risk.

Project rules that override convenience:

- **Read-only v1:** controllers expose only `GET`. Adapters expose only read methods (allowlist, never blocklist).
- Layers: router (controller) -> service -> repository -> adapter. Pydantic v2 response models are the single source of truth for the OpenAPI schema.

## 2. Typing

- Annotate **every** function and method signature: all parameters and the return type (`-> None` included), public or private, sync or async. Include `self`-less annotations for `*args: Any` / `**kwargs: Any` only when unavoidable.
- Use modern syntax: `list[str]`, `dict[str, int]`, `X | None`, `from __future__ import annotations` only if needed. No `typing.List`/`Optional`.
- No bare `Any` unless justified in a one-line comment. Prefer `Protocol`, `TypedDict`, `Literal`, `Decimal` for money (never `float`).
- Module-level variables and class attributes that are not obvious get annotations.
- Code must pass `mypy --strict` (or `pyright` strict) once configured; do not silence with `# type: ignore` without a reason.

## 3. Docstrings (Google style)

Required on every **public** function, method and class (no leading underscore). Private helpers: only a one-line comment if the why is not obvious.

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

- First line: imperative summary, one sentence, ends with a period.
- Sections in this order: `Args:`, `Returns:`, `Yields:`, `Raises:`. Omit empty ones. Do not repeat types (they are in the signature).
- Routers: the docstring becomes the OpenAPI description, so write it for API consumers.

## 4. Smart commits

Before every commit:

1. Run `pre-commit run --files <staged>` if `.pre-commit-config.yaml` exists; fix failures first.
2. Update README / CHANGELOG / AGENTS.md / CLAUDE.md in the **same** commit if the change requires it.

Format: `<type>(<domain>): <description>`

- Types (only these): `feat`, `chore`, `test`, `style`, `misc`, `fix`, `hotfix`, `docs`.
- Domain: the area or module in parentheses (`feat(adapters):`, `fix(trade-republic):`).
- Description: English, imperative mood, lowercase, no trailing period.
- Atomic: one logical change per commit, committed at each milestone, not one big commit at the end.
- **Never** add attribution to Claude or any AI/agent (no `Co-Authored-By`, no "Generated with"), in commits, PRs, issues or comments. Commits carry only the user's git identity.
