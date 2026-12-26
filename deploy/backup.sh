#!/bin/bash
# Daily encrypted backup, run by launchd (see deploy/README.md). Needs the Docker db up and the
# master key in the login keychain. BACKUP_DIR, when set, is where the copies go instead of
# data/backups (for example a folder in iCloud Drive: the files are already encrypted).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"
export AAF_MASTER_KEY="$(security find-generic-password -a aaf -s aaf-master-key -w)"
cd backend
if [ -n "${BACKUP_DIR:-}" ]; then
  uv run aaf backup create --directory "$BACKUP_DIR"
else
  uv run aaf backup create
fi
