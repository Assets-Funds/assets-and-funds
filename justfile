# Local development. Python through uv, JavaScript through Bun. Run `just` to list the recipes.
backend_port := env("BACKEND_PORT", "8100")
frontend_port := env("FRONTEND_PORT", "3000")
master_key := 'AAF_MASTER_KEY="$(security find-generic-password -a aaf -s aaf-master-key -w)"'
secrets := "AAF_DB_PASSWORD_FILE=../secrets/db_password " + master_key

[private]
default:
    @just --list

# PostgreSQL (Docker), also where Better Auth keeps users
db:
    docker compose up -d --wait db

# API with uv on :8100 (migrates first); BACKEND_PORT changes the port
backend: db
    cd backend && {{ secrets }} uv run alembic upgrade head
    cd backend && {{ secrets }} uv run uvicorn assets_and_funds.main:app --port {{ backend_port }}

# Next.js with bun on :3000; mode "http" reads the backend at `api`
frontend mode="mock" api="http://127.0.0.1:8100":
    cd frontend && API_MODE={{ mode }} API_BASE_URL={{ api }} bun run dev --port {{ frontend_port }}

# Sign-in and sign-up only: database + frontend with mock data
auth: db
    just frontend

# Auth + backend: database, uv API and frontend on real data
[parallel]
auth-backend: db backend (frontend "http" "http://127.0.0.1:" + backend_port)

# Every service: Docker database and API, plus the frontend on that API
all:
    {{ master_key }} docker compose up -d --build --wait
    just frontend http "http://127.0.0.1:${AAF_PORT:-8000}"

# Stop the Docker services (data stays)
stop:
    docker compose stop

# Ruff (fix + format) and Prettier, writing the changes
format:
    cd backend && uv run ruff check --fix . && uv run ruff format .
    cd frontend && bun run format

# pytest (AAF_TEST_DATABASE_URL enables the database tests) and vitest
test:
    cd backend && uv run pytest -q
    cd frontend && bun run test
