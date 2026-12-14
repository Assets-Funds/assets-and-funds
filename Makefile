# Local development. Python through uv, JavaScript through Bun. Run `make help`.
BACKEND_PORT ?= 8100
FRONTEND_PORT ?= 3000
SECRETS = AAF_DB_PASSWORD_FILE=../secrets/db_password AAF_MASTER_KEY="$$(security find-generic-password -a aaf -s aaf-master-key -w)"

.DEFAULT_GOAL := help
.PHONY: help db backend frontend auth auth-backend all stop format test

help: ## List the commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-13s %s\n", $$1, $$2}'

db: ## PostgreSQL (Docker), also where Better Auth keeps users
	docker compose up -d --wait db

backend: db ## API with uv on :8100 (migrates first); BACKEND_PORT to change it
	cd backend && $(SECRETS) uv run alembic upgrade head
	cd backend && $(SECRETS) uv run uvicorn assets_and_funds.main:app --port $(BACKEND_PORT)

frontend: ## Next.js with bun on :3000, whatever API_MODE says (default mock)
	cd frontend && bun run dev --port $(FRONTEND_PORT)

auth: db ## Sign-in and sign-up only: database + frontend with mock data
	$(MAKE) frontend

auth-backend: db ## Auth + backend: database, uv API and frontend on real data
	API_MODE=http API_BASE_URL=http://127.0.0.1:$(BACKEND_PORT) $(MAKE) -j2 backend frontend

all: ## Every service: Docker database and API, plus the frontend on that API
	docker compose up -d --build --wait
	API_MODE=http API_BASE_URL=http://127.0.0.1:$${AAF_PORT:-8000} $(MAKE) frontend

stop: ## Stop the Docker services (data stays)
	docker compose stop

format: ## Ruff (fix + format) and Prettier, writing the changes
	cd backend && uv run ruff check --fix . && uv run ruff format .
	cd frontend && bun run format

test: ## pytest (needs AAF_TEST_DATABASE_URL for the database tests) and vitest
	cd backend && uv run pytest -q
	cd frontend && bun run test
