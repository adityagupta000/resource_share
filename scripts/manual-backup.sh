#!/usr/bin/env bash
set -Eeuo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$repo_root"

project=${COMPOSE_PROJECT_NAME:-campusconnect}
if [ "$project" = "campusconnect-demo" ]; then
  echo "Refusing to operate on the protected campusconnect-demo project." >&2
  exit 2
fi

compose=(docker compose --file "$repo_root/compose.yaml")
if [ -n "${COMPOSE_ENV_FILE:-}" ]; then
  env_file=$COMPOSE_ENV_FILE
  case "$env_file" in
    /*|[A-Za-z]:\\*) ;;
    *) env_file="$repo_root/$env_file" ;;
  esac
  compose+=(--env-file "$env_file")
fi
compose+=(--project-name "$project")

app_was_running=false
cron_was_running=false
if "${compose[@]}" ps --status running --services | grep -Fxq app; then
  app_was_running=true
fi
if "${compose[@]}" ps --status running --services | grep -Fxq cron; then
  cron_was_running=true
fi

resume_writers() {
  status=$?
  trap - EXIT
  if [ "$app_was_running" = true ] && ! "${compose[@]}" start app; then
    echo "Failed to restart the app after the backup attempt." >&2
    status=1
  fi
  if [ "$cron_was_running" = true ] && ! "${compose[@]}" start cron; then
    echo "Failed to restart the cleanup worker after the backup attempt." >&2
    status=1
  fi
  exit "$status"
}
trap resume_writers EXIT

echo "Pausing app and cleanup-worker writes for Compose project $project."
"${compose[@]}" stop app cron
"${compose[@]}" --profile operations run --rm backup \
  node scripts/backup-service.js --once --confirm-write-pause
