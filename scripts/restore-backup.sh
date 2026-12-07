#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Usage:
  scripts/restore-backup.sh <manifest.json> <compose-project> <env-file>

Restores a complete backup set into separate disposable Compose resources.
The project must be new and empty; it is never an in-place restore command.
EOF
}

if [ "$#" -ne 3 ]; then
  usage
  exit 2
fi

manifest=$1
project=$2
env_file=$3

if [ ! -f "$manifest" ] || [ ! -f "$env_file" ]; then
  echo "Manifest or Compose env file not found." >&2
  exit 2
fi

case "$project" in
  ""|*[!a-zA-Z0-9_-]*)
    echo "Compose project name must contain only letters, digits, hyphens, and underscores." >&2
    exit 2
    ;;
  campusconnect-demo)
    echo "Refusing to operate on the protected campusconnect-demo project." >&2
    exit 2
    ;;
esac

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if [[ "$env_file" != /* && ! "$env_file" =~ ^[A-Za-z]:\\ ]]; then
  env_file="$PWD/$env_file"
fi

while IFS= read -r env_line || [ -n "$env_line" ]; do
  env_line=${env_line%$'\r'}
  case "$env_line" in
    ""|\#*) continue ;;
  esac
  key=${env_line%%=*}
  value=${env_line#*=}
  export "$key=$value"
done < "$env_file"

backup_dir=$(cd "$(dirname "$manifest")" && pwd)
manifest_name=$(basename "$manifest")

backup_id=$(sed -n 's/.*"backupId"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest")
sql_name=$(sed -n 's/.*"filename"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | sed -n '1p')
uploads_name=$(sed -n 's/.*"filename"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | sed -n '2p')
sql_hash=$(sed -n 's/.*"sha256"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | sed -n '1p')
uploads_hash=$(sed -n 's/.*"sha256"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | sed -n '2p')

[ -n "$backup_id" ] || { echo "Invalid backup manifest: missing backupId." >&2; exit 1; }
[ "$manifest_name" = "${backup_id}.manifest.json" ] || {
  echo "Invalid backup manifest filename." >&2
  exit 1
}
[ "$sql_name" = "${backup_id}.sql.gz" ] || { echo "Invalid database archive name." >&2; exit 1; }
[ "$uploads_name" = "${backup_id}.uploads.tar.gz" ] || { echo "Invalid uploads archive name." >&2; exit 1; }

for file in "$backup_dir/$sql_name" "$backup_dir/$uploads_name"; do
  [ -f "$file" ] || {
    echo "Incomplete backup set: missing $(basename "$file")" >&2
    exit 1
  }
done

actual_sql_hash=$(sha256sum "$backup_dir/$sql_name" | awk '{print $1}')
actual_uploads_hash=$(sha256sum "$backup_dir/$uploads_name" | awk '{print $1}')
[ "$actual_sql_hash" = "$sql_hash" ] || {
  echo "Database archive checksum mismatch." >&2
  exit 1
}
[ "$actual_uploads_hash" = "$uploads_hash" ] || {
  echo "Private uploads archive checksum mismatch." >&2
  exit 1
}
gzip -t "$backup_dir/$sql_name"
tar -tzf "$backup_dir/$uploads_name" >/dev/null

compose=(docker compose --env-file "$env_file" --project-name "$project" --file "$repo_root/compose.yaml")

if [ -n "$("${compose[@]}" ps --all --quiet)" ]; then
  echo "Restore target project already contains containers; use a new empty project." >&2
  exit 1
fi
for volume in "${project}_postgres_data" "${project}_private_uploads" "${project}_backups"; do
  if docker volume inspect "$volume" >/dev/null 2>&1; then
    echo "Restore target volume already exists: $volume" >&2
    exit 1
  fi
done
if docker network inspect "${project}_campusconnect" >/dev/null 2>&1; then
  echo "Restore target network already exists; use a new empty project." >&2
  exit 1
fi

"${compose[@]}" up -d --wait --wait-timeout 180 db

for attempt in $(seq 1 60); do
  if "${compose[@]}" exec -T db pg_isready -U "${DB_USER:-postgres}" -d "${DB_NAME:?DB_NAME must be set in the Compose env file}" >/dev/null 2>&1; then
    break
  fi
  if [ "$attempt" -eq 60 ]; then
    echo "Restored PostgreSQL service did not become ready." >&2
    exit 1
  fi
  sleep 1
done

db_name=${DB_NAME:?DB_NAME must be set in the Compose env file}
db_owner=${DB_USER:?DB_USER must be set in the Compose env file}
db_password=${DB_PASSWORD:?DB_PASSWORD must be set in the Compose env file}

export PGPASSWORD="$db_password"
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$db_owner" -d postgres \
  -c "DROP DATABASE \"$db_name\" WITH (FORCE);" \
  -c "CREATE DATABASE \"$db_name\" OWNER \"$db_owner\";"
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$db_owner" -d "$db_name" \
  < <(gzip -dc "$backup_dir/$sql_name")

"${compose[@]}" exec -T \
  -e DB_APP_PASSWORD="${DB_APP_PASSWORD:?DB_APP_PASSWORD must be set}" \
  -e DB_CRON_PASSWORD="${DB_CRON_PASSWORD:?DB_CRON_PASSWORD must be set}" \
  -e DB_BACKUP_PASSWORD="${DB_BACKUP_PASSWORD:?DB_BACKUP_PASSWORD must be set}" \
  -e DB_ADMIN_ACTIONS_PASSWORD="${DB_ADMIN_ACTIONS_PASSWORD:?DB_ADMIN_ACTIONS_PASSWORD must be set}" \
  -e DB_OWNER="$db_owner" \
  db psql -v ON_ERROR_STOP=1 -U "$db_owner" -d "$db_name" \
  < "$repo_root/database/init/09_runtime_roles.sql"

"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U "$db_owner" -d "$db_name" <<'SQL'
DO $restore_check$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.campusconnect_schema_migrations
    WHERE migration_name = '20261204_staff_action_passwords.sql'
  ) AND to_regclass('auth.staff_action_credentials') IS NULL THEN
    RAISE EXCEPTION 'The staff action-password migration is recorded but its table is missing.';
  END IF;

  IF to_regclass('auth.staff_action_credentials') IS NULL THEN
    RAISE EXCEPTION 'The staff action-password table was not recreated during restore.';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.staff_action_credentials) THEN
    RAISE EXCEPTION 'The restored staff action-password table must be empty.';
  END IF;
END
$restore_check$;
SQL

upload_volume="${project}_private_uploads"
docker volume create \
  --label "com.docker.compose.project=$project" \
  --label "com.docker.compose.volume=private_uploads" \
  "$upload_volume" >/dev/null
docker run --rm -v "$upload_volume:/data" alpine:3.21 sh -c \
  'test -z "$(find /data -mindepth 1 -print -quit)"'
docker run --rm -i -v "$upload_volume:/data" alpine:3.21 \
  sh -c 'tar -xz -C /data' < "$backup_dir/$uploads_name"
docker run --rm \
  -v "$upload_volume:/data:ro" \
  -v "$backup_dir:/backup:ro" \
  -v "$repo_root/scripts/verify-backup-objects.js:/verify.js:ro" \
  node:22-alpine node /verify.js /data "/backup/$manifest_name"

echo "Restored backup set $manifest_name into Compose project $project."
