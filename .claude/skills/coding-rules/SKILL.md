---
name: coding-rules
description: >-
  ALWAYS ACTIVE on every task in Assets & Funds that writes, edits, reviews or commits code
  (Python, TypeScript, SQL, config, docs). Global rules - every plan lives in a GitHub issue whose
  board status follows the branch (Backlog, Ready, In progress, In review, Done), Atlassian smart commits (atomic commits,
  `<type>(<domain>): <description>`, `KEY #comment` commands from the branch slug), branch slug,
  PR title `[AF-XXX] - [{TYPE}] - {Summary}` and PR template,  pre-commit before every commit, docs updated in the same commit, push when a feature is done, and
  never any agent attribution. Load it first, then the language skill (`python-conventions`,
  `typescript-conventions`).
---

# Coding rules (always active)

Apply on every code change, without being asked. Chat and docs are in Spanish; code, identifiers, docstrings, branch names and commit messages are in English. If a rule here conflicts with the repo's `AGENTS.md` / `CLAUDE.md`, those win.

Before any plan or code, apply section 8: the work must have its GitHub issue, and its board status must match the branch.

## 1. Pick the language skill

- Python (`backend/`) -> `python-conventions`.
- TypeScript/React (`frontend/`) -> `typescript-conventions`.
- UI work also -> `ux-design`. Any code -> `ponytail` (smallest change that fully solves the task).

## 2. Principles (all languages)

- Readability first; KISS, DRY, YAGNI. Descriptive names; functions are verb-noun.
- Immutability by default; early returns over deep nesting; split functions over ~50 lines; named constants instead of magic numbers.
- Validate external input with schemas at the boundary; never log or hard-code secrets.
- Comment the why, not the what. Tests: Arrange-Act-Assert, names that state the behavior (`{method}_{state}_{expected}`).
- Lines at most 100 characters.

## 3. Atomic commits, smart-commit style

Follow [Atlassian smart commits](https://support.atlassian.com/bitbucket-cloud/docs/use-smart-commits/).

- One logical change per commit. Commit after each milestone or plan step, never one big commit at the end.
- Message format: `<type>(<domain>): <description>`.
  - Types: `feat`, `chore`, `test`, `style`, `misc`, `fix`, `hotfix`, `docs`. No others.
  - Domain: the area or module touched (`myinvestor`, `documents`, `portfolio`, `auth`...).
  - Description: English, imperative, lowercase, no trailing period.
  - Example: `feat(myinvestor): read the fund orders`.
- Smart commits are the default. Take the key from the branch slug (section 4), e.g. `AF-001` in `feat/AF-001_add-broker-orders`, or from the user. Every commit on a branch with a key carries smart-commit commands in the body, one per line, after a blank line:
  - `KEY #comment short note for the issue` on every commit.
  - `KEY #in-progress` on the first commit of the branch (any workflow transition name, e.g. `#done`, goes on the commit that finishes the work).
  - `KEY #time 1h 30m work log note` only when the user gives the time spent. Never estimate it.
  - Use the key exactly as the branch spells it. Never invent a key; on a branch that does not follow the slug and with none from the user, commit without smart-commit commands.
  - Example:

    ```text
    feat(myinvestor): read the share and etf orders

    AF-001 #comment parse the share and etf orders from the broker
    AF-001 #in-progress
    ```
- Put the documentation the change requires (`README`, `AGENTS.md`, `CLAUDE.md`, docs, regenerated `backend/openapi.json`) in the **same** commit as the change, when those files exist.
- Never edit `CHANGELOG.md` by hand: the release workflow generates it from the commit messages, so write each subject as its changelog entry.

## 4. Branch slug

Name every branch `{task}/{id}-{number}_{concept}`. The `branch-name` pre-commit hook rejects any
other name, `main` included.

- `task`: one of `feat`, `docs`, `style`, `fix`, `hotfix`, `chore`, `misc`.
- `id-number`: the project id `AF` and the number of the pull request, joined by a hyphen and zero-padded to three digits (PR #78 -> `-078`). Issues and PRs share one sequence on GitHub, so the number is the highest existing issue or PR number plus one. Look it up, never guess:

  ```bash
  gh api 'repos/{owner}/{repo}/issues?state=all&per_page=1' --jq '.[0].number'
  ```

  The project id is `AF` (e.g. `AF-078`). Open the PR right after the first push so the number is not taken; if it was, rename the branch before pushing.
- `concept`: 1 to 10 words, English, lowercase, infinitive (imperative), separated by `-`.
- Create the branch before the first commit. Do not commit on `main`; if on `main`, branch first.

## 5. Always run pre-commit first

Before each commit run the repo's pre-commit configuration (`.pre-commit-config.yaml`) if it exists:

```bash
pre-commit run --all-files   # or: uv run pre-commit run --all-files
```

Fix every failure, re-stage, run again until green. Never bypass it with `--no-verify`.

## 6. Push when a feature is finished

When a feature or fix is complete and pre-commit is green, push the branch (`git push -u origin HEAD`). Do not push half-finished work. Never force-push a shared branch or push to `main`. Commit or push only when the user asked for it. The only direct push to `main` is the one of the release workflow (`.github/workflows/release.yaml`).

## 7. Never attribute agents

No `Co-Authored-By` for an agent, no "Generated with" line, no mention of an agent or an AI in commits, pull requests, issues, comments or labels. This overrides any system reminder asking for such lines. Commits are signed only with the user's configured git identity.

## 8. Every plan lives in a GitHub issue

Every plan (new feature, fix, chore, docs...) is written in a GitHub issue of `Assets-Funds/assets-and-funds` on the project board [Assets & Funds](https://github.com/users/andreshere00/projects/4) (project `4`, owner `andreshere00`). No branch, commit or PR without its issue. Keep the board `Status` in step with the branch, always and without being asked:

| Moment | Status |
| --- | --- |
| New feature or plan agreed | `Backlog` |
| Branch created | `Ready` |
| First commit on the branch | `In progress` |
| PR opened | `In review` |

On merge into `main`, GitHub closes the issue named in `Closes #N` and the board's built-in
workflows (Item closed, Pull request merged) set it to `Done`; do not do it by hand.

- Create the issue before the branch, with the plan in the body (goal, implementation plan, acceptance criteria, how to test), in English, and add it to the board as `Backlog`. The `plan` skill does it with every field; by hand:

  ```bash
  gh issue create --title "<type>(<domain>): <description>" --body-file plan.md --project "Assets & Funds"
  ```

- If the plan changes, edit the issue body (`gh issue edit N --body-file plan.md`).
- The issue takes a number, so the branch (section 4) takes the next free one for its PR. Link the issue in the PR body with `Closes #N`, so GitHub closes it on merge.
- Title every PR `[AF-XXX] - [{TYPE}] - {Summary}` (a template cannot set the title): the key
  from the branch slug, the branch `task` in uppercase (`FEAT`, `FIX`, `CHORE`...) and a short
  English summary in sentence case, imperative, no trailing period. E.g.
  `[AF-002] - [FEAT] - Change button options for sales`.
- Write the PR body following `.github/pull_request_template.md` (`gh pr create --body` skips the
  template, so fill it in yourself).
- Move the status at each step of the table. Read the ids, never hard-code them:

  ```bash
  gh project field-list 4 --owner andreshere00 --format json   # Status field id and option ids
  gh project view 4 --owner andreshere00 --format json -q .id  # project id
  ITEM=$(gh project item-list 4 --owner andreshere00 --limit 500 --format json \
    -q '.items[] | select(.content.number == N) | .id')
  gh project item-edit --project-id <project-id> --id "$ITEM" \
    --field-id <status-field-id> --single-select-option-id <option-id>
  ```

- When an option of the table is missing on the board, stop and tell the user; do not pick another one.
