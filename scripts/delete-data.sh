#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || "$1" != "cc-disposable" ]]; then
  echo "Refusing: pass the explicit disposable Compose project name 'cc-disposable'." >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

read -r -p "Type DELETE cc-disposable to clear only that disposable database: " confirm
if [[ "$confirm" != "DELETE cc-disposable" ]]; then
  echo "Aborted. No data was deleted." >&2
  exit 1
fi

docker compose \
  --project-name cc-disposable \
  --project-directory "$ROOT_DIR" \
  -f "$ROOT_DIR/compose.yaml" \
  exec -T db sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "$SCRIPT_DIR/delete-all-data.sql"

echo "All data deleted from disposable project cc-disposable; schema preserved."
