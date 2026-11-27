#!/bin/sh
set -eu

env_file=${COMPOSE_ENV_FILE:-.env}
if [ ! -f "$env_file" ]; then
  echo "No local environment file found; generating one with unique credentials."
  node scripts/generate-secrets.js --output-file "$env_file"
fi

if [ -n "${COMPOSE_ENV_FILE:-}" ]; then
  compose() {
    docker compose --env-file "$COMPOSE_ENV_FILE" -f compose.yaml "$@"
  }
else
  compose() {
    docker compose -f compose.yaml "$@"
  }
fi

echo "Building and starting CampusConnect without removing existing data..."
compose up -d --build

echo "Waiting for the database and application to become healthy..."
attempt=0
while [ "$attempt" -lt 90 ]; do
  db_health=$(compose ps --format '{{.Health}}' db 2>/dev/null || true)
  app_health=$(compose ps --format '{{.Health}}' app 2>/dev/null || true)

  if [ "$db_health" = "healthy" ] && [ "$app_health" = "healthy" ]; then
    echo "CampusConnect database and application are healthy."
    compose ps
    echo "Before student signup, provision the first administrator with:"
    printf '  docker compose'
    if [ -n "${COMPOSE_ENV_FILE:-}" ]; then
      printf ' --env-file "%s"' "$COMPOSE_ENV_FILE"
    fi
    printf ' -f compose.yaml run --rm admin-provisioner\n'
    exit 0
  fi

  attempt=$((attempt + 1))
  printf '.'
  sleep 2
done

printf '\nCampusConnect did not become healthy before the timeout.\n' >&2
compose ps >&2 || true
compose logs --tail 50 db app >&2 || true
exit 1
