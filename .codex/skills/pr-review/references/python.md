# Python: what the gates miss

Check only what the diff touches. Each item is a lead to verify, not a finding.

## Data isolation and input

- Query by id with no user predicate, `session.get` included. A new id route needs a two-user test.
- Response model exposing more than the screen needs; write schema that lets the client set
  `user_id`, ids or state.
- New write route missing from the closed list in `backend/tests/test_contract.py`.
- SQL built with f-strings; a secret without `SecretStr`; token, amount, place or connection string
  in a log or exception message.
- External call without timeout; adapter able to build a write request.

## Sessions, async and concurrency

- A second session while the request session is open (pool exhaustion). Commit before a read that
  uses its own session.
- A connection held across a slow provider call.
- Commit in the exit code of a `yield` dependency: it can fail after the client saw success.
- Sync I/O or CPU-heavy work inside `async def`, also through a helper.
- One `AsyncSession` shared by concurrent tasks; lazy load of a relationship (implicit I/O).
- Task created and not referenced; `gather` leaving siblings running after a failure.
- Query inside a loop (N+1). Check-then-insert without a unique constraint.

## Money and dates

- `float` anywhere in a money path, including `Decimal(1.1)` and Pydantic lax mode accepting floats.
- Rounding early or more than once; adding amounts of different currencies.
- `if amount:` or `or 0` turning zero and unknown into the same thing.
- Booking or value date derived from a UTC instant; naive `datetime` or `date.today()`.
- Deduplication by an unstable provider reference (PSD2 `date.n`): use the content hash.
- Fee classification that ignores the sign of the amount.

## Errors

- `except Exception` returning an empty default: a failed sync looks like an empty account.
- A new failure that does not map to the project's error codes or connection states.

## Models and migrations

Read every migration line by line.

- A rename written as drop plus add (data loss).
- New table under a user or connection without `ON DELETE CASCADE` and a delete test.
- `NOT NULL` column without a default on a filled table; index without `CONCURRENTLY` or unvalidated
  constraint on a large table (lock).
- Model change without migration; downgrade that loses data silently.

## Tests

- Asserts only the status code, or recomputes the expected value with the production formula.
- Mock patched where defined instead of where looked up; mock without `spec`; async mock not
  asserted as awaited.
- Network access; missing failure, empty or other-user case.

## Useful extra check

Rules not enabled in the project that catch real bugs. Run on changed files and keep only the hits
on changed lines:

```bash
uv run --project backend ruff check --select ASYNC,DTZ,FAST,BLE,RUF,PT <files>
```
