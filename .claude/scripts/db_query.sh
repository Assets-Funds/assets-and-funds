#!/usr/bin/env bash
# Run one read-only SQL statement on the local database (Docker service "db").
# Usage: .claude/scripts/db_query.sh "SELECT count(*) FROM movement"
set -euo pipefail

sql="${1:?Usage: db_query.sh \"SELECT ...\"}"
sql="${sql%"${sql##*[![:space:]]}"}"
sql="${sql%;}"
shopt -s nocasematch
if [[ ! "$sql" =~ ^[[:space:]]*(select|with|table|show|explain)[[:space:]] || "$sql" == *";"* ]]; then
    echo "Only one SELECT, WITH, TABLE, SHOW or EXPLAIN statement, without ';'." >&2
    exit 2
fi

cd "$(dirname "$0")/../.."
# The app user is a superuser: switch to a read-only role and transaction before the query.
exec docker compose exec -T \
    -e PGOPTIONS="-c role=pg_read_all_data -c default_transaction_read_only=on -c statement_timeout=30s" \
    db psql -X -U aaf -d aaf -v ON_ERROR_STOP=1 -P pager=off -c "$sql"
