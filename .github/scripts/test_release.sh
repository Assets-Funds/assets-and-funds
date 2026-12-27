#!/usr/bin/env bash
# Tests release.sh against throwaway local repositories; nothing leaves the machine.
# Usage: bash .github/scripts/test_release.sh (needs uvx to run git-cliff).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

export CI=true GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com

ORIGIN="$TMP/origin.git"
WORK="$TMP/work"

fail() {
  echo "FAIL: $1" >&2
  [ -f "$TMP/release.log" ] && cat "$TMP/release.log" >&2
  exit 1
}

assert_eq() {
  [ "$1" = "$2" ] || fail "$3: expected '$2', got '$1'"
}

commit() { # subject [date]
  GIT_AUTHOR_DATE="${2:-}" GIT_COMMITTER_DATE="${2:-}" git -C "$WORK" commit -q --allow-empty -m "$1"
}

start_branch() {
  git -C "$WORK" fetch -q origin
  git -C "$WORK" checkout -q main
  git -C "$WORK" reset -q --hard origin/main
  git -C "$WORK" checkout -q -b "$1"
}

merge_branches() { # branch...
  git -C "$WORK" checkout -q main
  for branch in "$@"; do
    git -C "$WORK" merge -q --no-ff -m "Merge pull request from $branch" "$branch"
  done
  git -C "$WORK" push -q origin main
}

merge_change() { # branch subject
  start_branch "$1"
  commit "$2"
  merge_branches "$1"
}

clone_runner() {
  rm -rf "$TMP/runner"
  git clone -q "$ORIGIN" "$TMP/runner"
}

run_release() {
  (cd "$TMP/runner" && bash "$ROOT/.github/scripts/release.sh") >"$TMP/release.log" 2>&1
}

release() {
  clone_runner
  run_release || fail "release.sh failed"
}

remote_tags() {
  git -C "$ORIGIN" tag --sort=v:refname | tr '\n' ' '
}

remote_main() {
  git -C "$ORIGIN" rev-parse main
}

tagged_subject() {
  git -C "$ORIGIN" log -1 --format=%s "$1^{commit}"
}

changelog() {
  git -C "$ORIGIN" show main:CHANGELOG.md
}

entries() { # tag
  changelog | awk -v head="## [$1]" \
    'index($0, "## [") == 1 { on = index($0, head) == 1 } on && /^- /' | tr '\n' ';'
}

assert_well_formed() {
  changelog >"$TMP/changelog.md"
  assert_eq "$(grep -c '^# Changelog$' "$TMP/changelog.md")" 1 "header count"
  assert_eq "$(head -n 1 "$TMP/changelog.md")" "# Changelog" "first line"
  ! grep -q '[[:space:]]$' "$TMP/changelog.md" || fail "trailing spaces"
  [ -n "$(tail -n 1 "$TMP/changelog.md")" ] || fail "more than one final newline"
  assert_eq "$(tail -c 1 "$TMP/changelog.md" | wc -l | tr -d ' ')" 1 "final newline"
  # one blank line before every heading and never two in a row
  awk '/^$/ && blank { exit 1 } /^##/ && !blank { exit 1 } { blank = /^$/ }' \
    "$TMP/changelog.md" || fail "spacing between sections"
}

git init -q --bare -b main "$ORIGIN"
git init -q -b main "$WORK"
git -C "$WORK" remote add origin "$ORIGIN"
cp "$ROOT/cliff.toml" "$WORK/"
git -C "$WORK" add cliff.toml
commit "chore(repo): start the project"
git -C "$WORK" push -q origin main
merge_change seed "feat(seed): add the seed"

echo "refuses to run outside CI"
clone_runner
! (CI='' run_release) || fail "ran without CI"
assert_eq "$(remote_tags)" "" "tags"

echo "first run creates v0.1.0 on the merged commit"
merged=$(remote_main)
release
assert_eq "$(remote_tags)" "v0.1.0 " "tags"
assert_eq "$(git -C "$ORIGIN" rev-parse 'v0.1.0^{commit}')" "$merged" "tagged commit"
assert_eq "$(git -C "$ORIGIN" cat-file -t v0.1.0)" tag "annotated tag"
assert_eq "$(git -C "$ORIGIN" log -1 --format=%s main)" "chore(release): publish v0.1.0" "commit"
assert_well_formed

echo "second run is a no-op"
head_before=$(remote_main)
release
assert_eq "$(remote_main)" "$head_before" "main"

echo "fix bumps the patch"
merge_change one "fix(api): repair one"
release
assert_eq "$(remote_tags)" "v0.1.0 v0.1.1 " "tags"
assert_eq "$(entries v0.1.1)" "- **api:** repair one;" "v0.1.1 entries"
assert_well_formed

echo "feat bumps the minor"
merge_change two "feat(ui): add two"
release
assert_eq "$(remote_tags)" "v0.1.0 v0.1.1 v0.2.0 " "tags"
assert_eq "$(entries v0.2.0)" "- **ui:** add two;" "v0.2.0 entries"
assert_well_formed

echo "pending merges with interleaved dates get one version each"
start_branch first
commit "fix(a): first one" "2026-01-01T10:00:00Z"
commit "docs(a): first two" "2026-01-03T10:00:00Z"
start_branch second
commit "[AF-7] - [FEAT] - Second one" "2026-01-02T10:00:00Z"
commit "fix(b): second two" "2026-01-04T10:00:00Z"
merge_branches first second
release
assert_eq "$(remote_tags)" "v0.1.0 v0.1.1 v0.2.0 v0.2.1 v0.3.0 " "tags"
assert_eq "$(entries v0.2.1)" "- **a:** first one;- **a:** first two;" "v0.2.1 entries"
assert_eq "$(entries v0.3.0)" "- Second one;- **b:** second two;" "v0.3.0 entries"
assert_eq "$(tagged_subject v0.2.1)" "Merge pull request from first" "v0.2.1 commit"
assert_eq "$(tagged_subject v0.3.0)" "Merge pull request from second" "v0.3.0 commit"
assert_well_formed

echo "a merge without commits of its own gets no version"
git -C "$WORK" fetch -q origin
git -C "$WORK" checkout -q main
git -C "$WORK" reset -q --hard origin/main
empty=$(git -C "$WORK" commit-tree 'HEAD^{tree}' -p HEAD -p 'HEAD~2' -m "Merge nothing")
git -C "$WORK" push -q origin "$empty:main"
release
assert_eq "$(remote_main)" "$empty" "main"

echo "main moving during the run triggers a retry"
merge_change early "fix(c): early"
clone_runner
start_branch late
commit "feat(c): late"
git -C "$WORK" checkout -q main
git -C "$WORK" merge -q --no-ff -m "Merge late" late
cat >"$TMP/runner/.git/hooks/pre-push" <<EOF
#!/bin/sh
[ -f "$TMP/moved" ] && exit 0
touch "$TMP/moved"
env -u GIT_DIR git -C "$WORK" push -q origin main
EOF
chmod +x "$TMP/runner/.git/hooks/pre-push"
run_release || fail "release.sh did not recover"
grep -q "attempt 1 of 3" "$TMP/release.log" || fail "no retry"
assert_eq "$(remote_tags)" "v0.1.0 v0.1.1 v0.2.0 v0.2.1 v0.3.0 v0.3.1 v0.4.0 " "tags"
assert_eq "$(entries v0.3.1)" "- **c:** early;" "v0.3.1 entries"
assert_eq "$(entries v0.4.0)" "- **c:** late;" "v0.4.0 entries"
assert_well_formed

echo "a rejected push fails and publishes nothing"
merge_change refused "fix(d): refused"
printf '#!/bin/sh\nexit 1\n' >"$ORIGIN/hooks/pre-receive"
chmod +x "$ORIGIN/hooks/pre-receive"
head_before=$(remote_main)
tags_before=$(remote_tags)
clone_runner
status=0
run_release || status=$?
assert_eq "$status" 1 "exit code"
grep -q "attempt 3 of 3" "$TMP/release.log" || fail "did not try three times"
assert_eq "$(remote_main)" "$head_before" "main"
assert_eq "$(remote_tags)" "$tags_before" "tags"

echo "OK"
