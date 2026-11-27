#!/bin/sh
set -eu

if [ "${DB_SSL:-false}" = "true" ]; then
  certificate_dir=/run/campusconnect-db-server
  tls_dir=/var/lib/postgresql/data/tls

  test -s "$certificate_dir/server.crt"
  test -s "$certificate_dir/server.key"

  mkdir -p "$tls_dir"
  cp "$certificate_dir/server.crt" "$tls_dir/server.crt"
  cp "$certificate_dir/server.key" "$tls_dir/server.key"
  chown postgres:postgres "$tls_dir" "$tls_dir/server.crt" "$tls_dir/server.key"
  chmod 755 "$tls_dir"
  chmod 644 "$tls_dir/server.crt"
  chmod 600 "$tls_dir/server.key"

  /usr/local/bin/docker-entrypoint.sh "$@" \
    -c listen_addresses='*' \
    -c ssl=on \
    -c "ssl_cert_file=$tls_dir/server.crt" \
    -c "ssl_key_file=$tls_dir/server.key" &
else
  /usr/local/bin/docker-entrypoint.sh "$@" &
fi

postgres_pid=$!
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'kill -TERM "$postgres_pid" 2>/dev/null || true; wait "$postgres_pid" 2>/dev/null || true' EXIT

db_user=${POSTGRES_USER:-postgres}
db_name=${POSTGRES_DB:-$db_user}
migrations_dir=/run/campusconnect-migrations/migrations
attempt=0

while [ "$attempt" -lt 120 ]; do
  if pg_isready -h 127.0.0.1 -U "$db_user" -d "$db_name" >/dev/null 2>&1; then
    break
  fi

  if ! kill -0 "$postgres_pid" 2>/dev/null; then
    wait "$postgres_pid" || exit $?
    echo "PostgreSQL exited before becoming ready." >&2
    exit 1
  fi

  attempt=$((attempt + 1))
  sleep 1
done

if ! pg_isready -h 127.0.0.1 -U "$db_user" -d "$db_name" >/dev/null 2>&1; then
  echo "PostgreSQL did not become ready before the migration timeout." >&2
  exit 1
fi

if [ ! -d "$migrations_dir" ]; then
  echo "Forward migration directory is missing: $migrations_dir" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username="$db_user" --dbname="$db_name" <<'SQL'
CREATE TABLE IF NOT EXISTS public.campusconnect_schema_migrations (
  migration_name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.campusconnect_migration_state (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  ready BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT INTO public.campusconnect_migration_state (id, ready)
VALUES (TRUE, FALSE)
ON CONFLICT (id) DO UPDATE SET ready = FALSE;
SQL

forward_migration_count=0
for migration in "$migrations_dir"/*.sql; do
  [ -f "$migration" ] || continue

  case "$migration" in
    *.down.sql) continue ;;
  esac

  forward_migration_count=$((forward_migration_count + 1))
  migration_name=${migration##*/}
  applied=$(psql --username="$db_user" --dbname="$db_name" --tuples-only --no-align \
    --command="SELECT EXISTS (SELECT 1 FROM public.campusconnect_schema_migrations WHERE migration_name = '$migration_name')")

  if [ "$applied" = "t" ]; then
    echo "Migration already applied: $migration_name"
    continue
  fi

  echo "Applying migration: $migration_name"
  psql -v ON_ERROR_STOP=1 --username="$db_user" --dbname="$db_name" --file="$migration"
  psql -v ON_ERROR_STOP=1 --username="$db_user" --dbname="$db_name" \
    --command="INSERT INTO public.campusconnect_schema_migrations (migration_name) VALUES ('$migration_name')"
done

if [ "$forward_migration_count" -eq 0 ]; then
  echo "No forward SQL migrations were found in $migrations_dir." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username="$db_user" --dbname="$db_name" \
  --command="UPDATE public.campusconnect_migration_state SET ready = TRUE WHERE id = TRUE"

wait "$postgres_pid"
