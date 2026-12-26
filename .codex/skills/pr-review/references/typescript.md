# TypeScript and React: what the gates miss

Check only what the diff touches. Each item is a lead to verify, not a finding.

Lint here is **not type-aware**: unawaited promises, async callbacks where a sync one is expected,
leaking `any` and non-exhaustive `switch` pass it. Look for them yourself.

## Server and client boundary

- Server Action, route handler or `proxy.ts` without its own authentication and ownership check.
  An action accepts direct POST requests even if no button calls it.
- Action arguments not validated; returns more than the UI needs.
- Whole user, account or config object passed to a Client Component: every field reaches the
  browser. Server-only module without `server-only`.
- Privacy mode that hides an amount the browser should not have received, or an amount rendered
  outside the shared amount component.
- `"use client"` higher in the tree than needed; secret behind `NEXT_PUBLIC_`.
- User-controlled URL in `href` or `redirect`; `dangerouslySetInnerHTML`.

## External data and types

- `await res.json()` or storage read cast with `as`, without the generated or a Zod schema.
- New `as`, `!`, `eslint-disable` or `@ts-expect-error` without a reason.
- Hand-written type or fetcher duplicating the generated client.
- Write towards the API that the contract does not declare.

## Money, dates and i18n

- `Number()`, `parseFloat` or float sums on amounts: totals belong to the backend.
- `?? 0` showing unknown as zero.
- Date-only string parsed with `new Date` (read as UTC, can show the previous day).
- Hardcoded UI text; key missing in `messages/es.json` or `messages/en.json`; format not using the
  active locale.

## React and Next.js

- Effect used for derived state, event logic, POSTs or chained updates.
- Fetch in an effect without cancelling stale responses; sequential `await`s that could run
  together.
- Hydration risk: `new Date()`, random values, `window` or locale-dependent `Intl` during render.
- Unstable or index `key` in a list that reorders.
- Missing loading, empty or error state.
- New route in `frontend/src/app` not added to `frontend/scripts/mock-lib.ts`.

## Accessibility

- Clickable non-button; control without accessible name; `role` without its keyboard behaviour;
  focus lost in dialogs; meaning carried by colour alone.

## Tests

- No Testing Library or DOM environment here, and Vitest passes with zero tests: a green run proves
  little. New logic (parsing, money, branches) needs a Vitest test of the pure function.
- Do not request component tests the project cannot run.
