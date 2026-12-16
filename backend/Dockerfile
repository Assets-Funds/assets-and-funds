FROM python:3.15-slim-trixie

# Debian DSA-6714-1 (CVE-2026-150246): update shadow before running useradd.
RUN set -eu; \
    apt-get update; \
    apt-get install -y --no-install-recommends --only-upgrade passwd login.defs; \
    for package in passwd login.defs; do \
        version="$(dpkg-query -W -f='${Version}' "$package")"; \
        dpkg --compare-versions "$version" ge 1:4.17.5-0+deb13u1; \
    done; \
    rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /usr/local/bin/uv

# Same layout as the repository, so log paths read backend.src.assets_and_funds...
WORKDIR /app/backend
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PATH="/app/backend/.venv/bin:$PATH"

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY alembic.ini ./
COPY migrations ./migrations
COPY src ./src
RUN uv sync --frozen --no-dev && useradd --system --no-create-home aaf

USER aaf
# One process only: the scheduler will live inside it (fase 4, §5.4).
# Migrations run on every start (fase 3, §9).
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn assets_and_funds.main:app --host 0.0.0.0 --port 8000"]
