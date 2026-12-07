#!/bin/sh
set -eu

export LC_ALL=C

database_url=${DATABASE_DIRECT_URL:?DATABASE_DIRECT_URL must be set}
pooled_url=${DATABASE_URL:?DATABASE_URL must be set}
db_owner=${DB_OWNER:?DB_OWNER must be set}
export POSTGRES_USER=$db_owner
export PGPASSWORD=${DB_OWNER_PASSWORD:?DB_OWNER_PASSWORD must be set}

url_authority() {
  authority=${1#*://}
  authority=${authority%%/*}
  printf '%s\n' "$authority"
}

case "$(url_authority "$database_url")" in
  *@*)
    echo "DATABASE_DIRECT_URL must not contain credentials." >&2
    exit 1
    ;;
  *-pooler.*)
    echo "DATABASE_DIRECT_URL must use the direct, non-pooler Neon endpoint." >&2
    exit 1
    ;;
esac
case "$database_url" in
  *sslmode=verify-full*) ;;
  *)
    echo "DATABASE_DIRECT_URL must use sslmode=verify-full." >&2
    exit 1
    ;;
esac
case "$(url_authority "$pooled_url")" in
  *@*)
    echo "DATABASE_URL must not contain credentials." >&2
    exit 1
    ;;
  *-pooler.*) ;;
  *)
    echo "DATABASE_URL must use the Neon pooled endpoint." >&2
    exit 1
    ;;
esac
case "$pooled_url" in
  *sslmode=require*) ;;
  *)
    echo "DATABASE_URL must retain sslmode=require." >&2
    exit 1
    ;;
esac

url_host() {
  authority=${1#*://}
  authority=${authority%%/*}
  authority=${authority##*@}
  printf '%s\n' "${authority%%:*}"
}

url_database() {
  database_path=${1#*://}
  database_path=${database_path#*/}
  database_path=${database_path%%\?*}
  printf '%s\n' "$database_path"
}

direct_host=$(url_host "$database_url")
pooled_host=$(url_host "$pooled_url")
pooled_direct_host=$(printf '%s\n' "$pooled_host" | sed 's/-pooler\././')
if [ "$pooled_direct_host" != "$direct_host" ]; then
  echo "DATABASE_URL and DATABASE_DIRECT_URL must identify the same Neon endpoint and branch." >&2
  exit 1
fi
if [ "$(url_database "$database_url")" != "$(url_database "$pooled_url")" ]; then
  echo "DATABASE_URL and DATABASE_DIRECT_URL must select the same database." >&2
  exit 1
fi

psql_db() {
  psql -X --no-password --dbname="$database_url" --username="$db_owner" "$@"
}

record_migration() {
  psql_db -v ON_ERROR_STOP=1 -v applied_name="$1" <<'SQL'
INSERT INTO public.campusconnect_schema_migrations (migration_name)
VALUES (:'applied_name');
SQL
}

case "${1:-}" in
  migrate)
    database_has_schema=$(psql_db -Atqc \
      "SELECT (to_regclass('auth.users') IS NOT NULL OR to_regclass('public.profiles') IS NOT NULL)::text")
    tracking_exists=$(psql_db -Atqc \
      "SELECT (to_regclass('public.campusconnect_schema_migrations') IS NOT NULL)::text")

    if [ "$database_has_schema" = "true" ] && [ "$tracking_exists" != "true" ]; then
      echo "Database schema exists without CampusConnect migration history; refusing to reinitialize it." >&2
      exit 1
    fi

    psql_db -v ON_ERROR_STOP=1 <<'SQL'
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

    init_count=0
    for init_file in /workspace/database/init/[0-8][0-9]_*.sql; do
      [ -f "$init_file" ] || continue
      init_count=$((init_count + 1))
      init_name="init/${init_file##*/}"
      applied=$(psql_db -Atqc \
        "SELECT EXISTS (SELECT 1 FROM public.campusconnect_schema_migrations WHERE migration_name = '$init_name')::text")
      if [ "$applied" = "true" ]; then
        echo "Initialization already applied: $init_name"
        continue
      fi

      echo "Applying initialization: $init_name"
      if ! psql_db -v ON_ERROR_STOP=1 --file="$init_file"; then
        echo "Initialization failed at $init_name. Inspect the error; if this was the initial bootstrap, use a fresh disposable branch before retrying." >&2
        exit 1
      fi
      record_migration "$init_name"
    done
    if [ "$init_count" -eq 0 ]; then
      echo "No ordered database initialization files were found." >&2
      exit 1
    fi

    migration_count=0
    for migration in /workspace/database/migrations/*.sql; do
      [ -f "$migration" ] || continue
      case "$migration" in
        *.down.sql) continue ;;
      esac

      migration_count=$((migration_count + 1))
      migration_name=${migration##*/}
      applied=$(psql_db -Atqc \
        "SELECT EXISTS (SELECT 1 FROM public.campusconnect_schema_migrations WHERE migration_name = '$migration_name')::text")
      if [ "$applied" = "true" ]; then
        echo "Migration already applied: $migration_name"
        continue
      fi

      echo "Applying migration: $migration_name"
      if ! psql_db -v ON_ERROR_STOP=1 --file="$migration"; then
        echo "Migration failed at $migration_name. Review the error, then rerun this command after resolving it; recorded migrations will be skipped." >&2
        exit 1
      fi
      record_migration "$migration_name"
    done
    if [ "$migration_count" -eq 0 ]; then
      echo "No forward SQL migrations were found." >&2
      exit 1
    fi

    psql_db -v ON_ERROR_STOP=1 \
      --command="UPDATE public.campusconnect_migration_state SET ready = TRUE WHERE id = TRUE"
    echo "Database initialization and forward migrations are complete."
    ;;

  verify)
    for role in app cron backup admin_actions; do
      case "$role" in
        app)
          db_user=${DB_APP_USER:-campusconnect_app_login}
          db_password=${DB_APP_PASSWORD:?DB_APP_PASSWORD must be set}
          ;;
        cron)
          db_user=${DB_CRON_USER:-campusconnect_cron_login}
          db_password=${DB_CRON_PASSWORD:?DB_CRON_PASSWORD must be set}
          ;;
        backup)
          db_user=${DB_BACKUP_USER:-campusconnect_backup_login}
          db_password=${DB_BACKUP_PASSWORD:?DB_BACKUP_PASSWORD must be set}
          ;;
        admin_actions)
          db_user=${DB_ADMIN_ACTIONS_USER:-campusconnect_admin_actions_login}
          db_password=${DB_ADMIN_ACTIONS_PASSWORD:?DB_ADMIN_ACTIONS_PASSWORD must be set}
          ;;
      esac
      echo "Verifying $db_user"
      PGPASSWORD=$db_password psql -X --no-password \
        --dbname="$database_url" --username="$db_user" \
        -v ON_ERROR_STOP=1 --file=/workspace/scripts/verify-hosted-role.sql
    done

    backup_probe=$(mktemp /tmp/campusconnect-backup-check.XXXXXX.sql)
    if ! PGPASSWORD=${DB_BACKUP_PASSWORD:?DB_BACKUP_PASSWORD must be set} \
      pg_dump --dbname="$database_url" \
        --username="${DB_BACKUP_USER:-campusconnect_backup_login}" \
        --no-owner --no-acl --enable-row-security --schema-only \
        --exclude-table=auth.staff_action_credentials \
        --file="$backup_probe"; then
      rm -f "$backup_probe"
      echo "Direct read-only backup probe failed." >&2
      exit 1
    fi
    if [ ! -s "$backup_probe" ]; then
      rm -f "$backup_probe"
      echo "Direct read-only backup probe produced an empty dump." >&2
      exit 1
    fi
    rm -f "$backup_probe"
    echo "Hosted database role verification passed."
    ;;

  *)
    echo "Usage: hosted-db-operator.sh {migrate|verify}" >&2
    exit 2
    ;;
esac
