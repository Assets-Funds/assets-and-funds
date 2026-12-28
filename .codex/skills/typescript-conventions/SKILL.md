---
name: typescript-conventions
description: Conventions for writing or editing TypeScript/React/Next.js in Assets & Funds (frontend with mocked data, generated API client). Use on any .ts/.tsx task - Bun, shadcn/ui + Tailwind, strict typing, TSDoc on exported APIs, ponytail minimalism, efficient React/Next.js, pre-commit and smart commits.
---

# TypeScript conventions (Assets & Funds)

Apply to every TypeScript change in this repo. Docs and chat are in Spanish; code, identifiers, comments, TSDoc and commit messages are in English.

## 1. Minimalism (ponytail)

Follow the `ponytail` skill (level `full`) on every task:

- Smallest complete change: reuse existing components and helpers, then the platform/standard library, then an installed dependency. Never add a dependency for a few lines.
- No abstraction, option, wrapper or "for later" code nobody asked for. Name what you skipped in one line.
- Fix bugs at the root, in shared code, after grepping every caller.
- New non-trivial logic (branch, loop, parser, money) ships with one small test (Vitest, run with `bun run test`) or an assertion.
- A shortcut with a known limit gets `// shortcut: <limit>, <when to upgrade>`.
- Never cut: validation at trust boundaries, accessibility, error handling that prevents data loss.
- End the reply with one or two lines: what you skipped or did not check, and any risk.

Project rules:

- The frontend consumes the backend only through the client **generated from `backend/openapi.json`** (orval or `@hey-api/openapi-ts`), the committed contract, never from a running server. Regenerate the client whenever that file changes. Never hand-write API types or fetchers that duplicate it.
- v1 is read-only towards providers. The only mutations are the writes of A&F's own state that the contract declares (`docs/fase-3-arquitectura.md`, §7); add none without that decision.
- Screens: Resumen, Cartera, Operaciones, Documentos, search, notifications, light/dark mode, **privacy mode** (amounts hidden) and a **language switch button** (Spanish / English). Any component that renders an amount goes through the shared amount component so privacy mode always applies.
- Mock data lives behind the same client interface so it can be swapped for the real API.

## 2. Tooling (fixed)

| Need | Tool |
|---|---|
| Runtime, package manager, scripts | **Bun** (`bun install`, `bun run`, `bun add`); `bun.lock` committed. No npm/yarn/pnpm |
| Framework | Next.js + React + TypeScript |
| UI | **shadcn/ui** components (add with `bunx shadcn@latest add <component>`); build screens by composing them, no custom widget when shadcn has one |
| Styling | **Tailwind CSS**, included in shadcn (CSS variables for light/dark themes). No other CSS framework, no ad-hoc CSS files beyond the global theme |
| Format / lint / tests | scripts in `package.json`: `format:check`, `lint`, `test` (run with `bun run`) |
| Git hooks | pre-commit (see `.pre-commit-config.yaml`): format and lint must pass; tests run by hand and in CI |

Design and accessibility decisions follow the `ux-design` skill.

## Languages (i18n)

- Two locales: **`es-ES` (default)** and **`en-GB`**. A button in the header switches between them; the choice persists (cookie) and sets `<html lang>`.
- Use `next-intl` (App Router). **No hardcoded UI text**: every string lives in `messages/es.json` and `messages/en.json`, with the same keys; a missing key fails the tests.
- Numbers, currencies, percentages and dates go through `Intl` with the active locale (`2.847.315,42 €` in Spanish, `€2,847,315.42` in English). Never format by hand.
- Spanish copy follows `mock/readme.md` (Spain Spanish, informal *tú*); English copy is plain British English with the same tone.
- Provider names, ISINs, tickers and data coming from providers (movement concepts, fund names) are **not translated**.
- Generated documents use the language active when they are generated.

## Generated documents

Every document A&F generates (portfolio X-ray, reports, summaries, PDF/HTML exports) follows **one unified design inspired by the current frontend mock**: the same tokens (`mock/tokens/*.css`: colours, type, spacing, borders, shadows), the same visual components and the content rules in `mock/readme.md` (Spain Spanish, informal *tú*, `es-ES` formats). See the `gestion-activos-design` skill in `mock/SKILL.md`. Build them from one shared HTML/CSS base template, honour privacy mode, and never restyle third-party documents (Morningstar X-Ray, bank statements, tax reports).

## 3. Typing

- `strict: true`, plus `noUncheckedIndexedAccess`. No `any`: use `unknown` and narrow. No `as` casts or `!` without a one-line reason; prefer type guards and `satisfies`.
- Annotate **return types of exported functions** and all parameters; let inference handle locals.
- Model states with discriminated unions (`{ status: "ok" } | { status: "needs-reauth" }`), not boolean flags. Use `readonly` and `as const` for fixed data.
- Money is never `number` arithmetic on floats for calculations: values arrive as strings or minor units from the API and are formatted with `Intl.NumberFormat`.
- Prefer `type` for unions and shapes, `interface` only for extendable object contracts. Derive types from schemas (`z.infer`) instead of duplicating them.
- Validate external data (API, files, `localStorage`) with Zod at the boundary.

## 4. Documentation (TSDoc)

Required on every **exported** function, hook, component and type. Internal helpers: a one-line comment only if the why is not obvious.

```ts
/**
 * Formats an amount for display, honouring privacy mode.
 *
 * @param amount - Value in minor units of `currency`.
 * @param currency - ISO 4217 code.
 * @returns The formatted string, or a mask when privacy mode is on.
 */
export function formatAmount(amount: number, currency: string): string { ... }
```

Do not repeat types in TSDoc (they are in the signature).

## 5. Efficient React / Next.js

- Server Components by default; add `"use client"` only for interactivity, and push it to the smallest leaf.
- Fetch on the server, in parallel (`Promise.all`); avoid waterfalls and client-side fetch-in-effect.
- Do not memoize (`useMemo`, `useCallback`, `memo`) without a measured reason. Derive values during render instead of syncing state in effects.
- Stable `key`s, lists virtualised only when long. Import what you use (no barrel re-exports that defeat tree-shaking); `next/dynamic` for heavy charts.
- Use `next/image` and `next/font`; no layout shift; respect `prefers-reduced-motion` and colour contrast in both themes.

## 6. Smart commits

Before every commit:

1. Run `pre-commit run` on staged files (format, lint) and `bunx tsc --noEmit`; fix failures first. Run `bun run test` before pushing the branch.
2. Update README / AGENTS.md / CLAUDE.md in the **same** commit if the change requires it. `CHANGELOG.md` is generated from the commit messages by the release workflow: never edit it by hand.

Format: `<type>(<domain>): <description>`

- Types (only these): `feat`, `chore`, `test`, `style`, `misc`, `fix`, `hotfix`, `docs`.
- Domain: the area or module in parentheses (`feat(portfolio):`, `fix(privacy-mode):`).
- Description: English, imperative mood, lowercase, no trailing period.
- Atomic: one logical change per commit, committed at each milestone.
- **Never** add attribution to Claude or any AI/agent (no `Co-Authored-By`, no "Generated with"), in commits, PRs, issues or comments.
