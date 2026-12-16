# Local development. Python through uv, JavaScript through Bun. Run `just` to list the recipes.
backend_port := env("BACKEND_PORT", "8100")
frontend_port := env("FRONTEND_PORT", "3000")
master_key := 'AAF_MASTER_KEY="$(security find-generic-password -a aaf -s aaf-master-key -w)"'
secrets := "AAF_DB_PASSWORD_FILE=../secrets/db_password " + master_key

[private]
default:
    @just --list

# Add the Better Auth variables to frontend/.env.local (git-ignored) if missing; prints no secret
env:
    #!/usr/bin/env bash
    set -euo pipefail
    f=frontend/.env.local
    touch "$f"
    add() { grep -q "^$1=" "$f" || echo "$1=$2" >> "$f"; }
    add DATABASE_URL "postgres://aaf:$(tr -d '\n' < secrets/db_password)@127.0.0.1:${AAF_DB_PORT:-5432}/aaf"
    add BETTER_AUTH_SECRET "$(openssl rand -hex 32)"
    add BETTER_AUTH_URL "http://localhost:{{ frontend_port }}"
    echo "frontend/.env.local ready: $(grep -c '^\(DATABASE_URL\|BETTER_AUTH_SECRET\|BETTER_AUTH_URL\)=' "$f")/3 auth variables"

# PostgreSQL (Docker), also where Better Auth keeps users
db:
    docker compose up -d --wait db

# API with uv on :8100 (migrates first); BACKEND_PORT changes the port
backend: db
    cd backend && {{ secrets }} uv run alembic upgrade head
    cd backend && {{ secrets }} uv run uvicorn assets_and_funds.main:app --port {{ backend_port }}

# Next.js with bun on :3000; mode "http" reads the backend at `api`
frontend mode="mock" api="http://127.0.0.1:8100": env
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

# Encrypted backup of the database into data/backups (14 copies kept); the Docker db must be up
backup:
    cd backend && {{ master_key }} uv run aaf backup create

# Restore a backup into a scratch database and compare its row counts with the live one
backup-verify $file:
    {{ master_key }} uv run --project backend aaf backup verify "$file"

# Restore an encrypted backup into a new database
backup-restore $file $database:
    {{ master_key }} uv run --project backend aaf backup restore "$file" "$database"

# Run the backup every day at 03:00 with a launchd agent (login keychain, Docker must be open)
backup-schedule:
    mkdir -p data/backups ~/Library/LaunchAgents
    sed "s|__REPO__|$(pwd)|g" deploy/com.assets-and-funds.backup.plist > ~/Library/LaunchAgents/com.assets-and-funds.backup.plist
    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.assets-and-funds.backup.plist

# Remove the daily backup agent
backup-unschedule:
    launchctl bootout gui/$(id -u)/com.assets-and-funds.backup
    rm -f ~/Library/LaunchAgents/com.assets-and-funds.backup.plist

# Remove regenerable project caches and temporary files
clean:
    #!/usr/bin/env bash
    set -euo pipefail
    find -P . \
        \( -name .git -o -name .claude -o -name .agents -o -name tmp \
            -o -name data -o -name secrets -o -name .venv -o -name node_modules \) -prune -o \
        \( -type d \( -name __pycache__ -o -name .mypy_cache -o -name .pytest_cache \
            -o -name .ruff_cache -o -name .cache -o -name .turbo \
            -o -path ./frontend/.next -o -path ./frontend/coverage \) \
            -prune -exec rm -rf {} + \) -o \
        \( -type f \( -name '*.pyc' -o -name '*.pyo' -o -name '*.tsbuildinfo' \
            -o -name '*.tmp' -o -name '*.temp' -o -name '*.log' -o -name .DS_Store \
            -o -name .eslintcache \) -exec rm -f {} + \)
    if [[ -d frontend/node_modules && ! -L frontend && ! -L frontend/node_modules ]]; then
        find -P frontend/node_modules -maxdepth 1 -type d \
            \( -name .cache -o -name .vite -o -name .vite-temp \) -exec rm -rf {} +
    fi

# Preview local data deletion; apply requires interactive confirmation
delete-data $mode="dry-run":
    #!/usr/bin/env bash
    set -euo pipefail
    case "$mode" in
        dry-run|apply) ;;
        *) echo 'Usage: just delete-data [dry-run|apply]' >&2; exit 2 ;;
    esac
    if [[ -L data || ( -e data && ! -d data ) ]]; then
        echo 'Expected data/ to be a local directory.' >&2
        exit 1
    fi
    if [[ ! -d data ]]; then
        echo 'No local data directory.'
        exit 0
    fi

    echo 'Local paths under data/ to delete:'
    find -P ./data -depth -mindepth 1 -print
    if [[ "$mode" == dry-run ]]; then
        exit 0
    fi

    if [[ ! -t 0 ]]; then
        echo 'Deletion requires an interactive terminal.' >&2
        exit 1
    fi
    if ! read -r -p 'Type DELETE to confirm: ' answer || [[ "$answer" != DELETE ]]; then
        echo 'Deletion cancelled.'
        exit 1
    fi
    find -P ./data -depth -mindepth 1 -delete

# Ruff (fix + format) and Prettier, writing the changes
format:
    cd backend && uv run ruff check --fix . && uv run ruff format .
    cd frontend && bun run format

# pytest (AAF_TEST_DATABASE_URL enables the database tests) and vitest
test:
    cd backend && uv run pytest -q
    cd frontend && bun run test
