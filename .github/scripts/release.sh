#!/usr/bin/env bash
# Adds every unreleased merge into main to CHANGELOG.md, tags it and pushes both atomically.
# Run from the repository root on a clone with full history; it resets the tree to origin/main.
set -euo pipefail

if [ -z "${CI:-}" ]; then
  echo "release.sh resets the working tree: it only runs with CI set" >&2
  exit 1
fi

readonly MAX_ATTEMPTS=3
readonly FIRST_TAG=v0.1.0
readonly RELEASE_PREFIX='chore(release): publish v'
readonly FEAT_SUBJECT='^(feat(\(.*\))?!?:|\[AF-[0-9]+\] - \[FEAT\] - )'

git_cliff() {
  uvx git-cliff@2.14.2 "$@"
}

created_tags=""

create_tag() {
  git tag -a "$1" -m "$1" "$2"
  created_tags="$created_tags $1"
}

for ((attempt = 1; attempt <= MAX_ATTEMPTS; attempt++)); do
  # tags of a failed attempt never reached origin
  for tag in $created_tags; do git tag -d "$tag"; done
  created_tags=""
  git fetch --tags origin main
  git reset --hard origin/main

  last=$(git describe --tags --abbrev=0 --first-parent --match 'v[0-9]*' 2>/dev/null || true)
  if [ -z "$last" ]; then
    git_cliff --tag "$FIRST_TAG" -o CHANGELOG.md
    create_tag "$FIRST_TAG" HEAD
    version=$FIRST_TAG
  else
    version=""
    for commit in $(git rev-list --first-parent --reverse "$last..HEAD"); do
      subject=$(git log -1 --format=%s "$commit")
      [[ "$subject" == "$RELEASE_PREFIX"* ]] && continue
      subjects=$(git log --no-merges --format=%s "$last..$commit")
      # nothing to record (only merge and release commits): no version for this merge
      grep -qvF "$RELEASE_PREFIX" <<<"$subjects" && [ -n "$subjects" ] || continue

      IFS=. read -r major minor patch <<<"${last#v}"
      if grep -qE "$FEAT_SUBJECT" <<<"$subjects"; then
        version="v$major.$((minor + 1)).0"
      else
        version="v$major.$minor.$((patch + 1))"
      fi
      git_cliff --tag "$version" --prepend CHANGELOG.md "$last..$commit"
      # git-cliff trims the new section, so it leaves no blank line before the previous one
      awk '/^## \[/ && previous != "" { print "" } { print; previous = $0 }' \
        CHANGELOG.md >CHANGELOG.md.tmp
      mv CHANGELOG.md.tmp CHANGELOG.md
      create_tag "$version" "$commit"
      last=$version
    done
    if [ -z "$version" ]; then
      echo "Nothing to release"
      exit 0
    fi
  fi

  git add CHANGELOG.md
  git commit --allow-empty -m "$RELEASE_PREFIX${version#v}"
  refs=""
  for tag in $created_tags; do refs="$refs refs/tags/$tag"; done
  # shellcheck disable=SC2086 # one argument per tag
  if git push --atomic origin HEAD:main $refs; then
    exit 0
  fi
  echo "Push rejected (attempt $attempt of $MAX_ATTEMPTS)" >&2
done

exit 1
