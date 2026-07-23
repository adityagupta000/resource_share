-- ============================================
-- DELETE ALL DATA (KEEP SCHEMA)
-- Use this to clear all data from database
-- ============================================

BEGIN;

-- Disable triggers temporarily to avoid foreign key issues
SET session_replication_role = replica;

-- Delete all data from tables (CASCADE handles foreign keys)
TRUNCATE TABLE
  public.item_messages,
  public.claims,
  public.lost_items,
  public.lost_items_archive,
  public.ratings,
  public.feedback,
  public.assignments,
  public.resources,
  public.profiles,
  public.security_audit_log,
  auth.sessions,
  auth.users
CASCADE;

-- Re-enable triggers
SET session_replication_role = DEFAULT;

COMMIT;

-- Verify tables are empty
SELECT
  schemaname || '.' || tablename as table_name,
  (xpath('//row/c/text()', query_to_xml(format('SELECT COUNT(*) as c FROM %I.%I', schemaname, tablename), true, false, '')))[1]::text::int as row_count
FROM pg_tables
WHERE schemaname IN ('public', 'auth')
ORDER BY schemaname, tablename;
