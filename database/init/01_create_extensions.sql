-- ============================================
-- PostgreSQL Extensions for CampusConnect
-- ============================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enable cryptographic functions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enable pg_cron for scheduled tasks (requires superuser)
-- Note: This may not be available in all PostgreSQL installations
-- If pg_cron is not available, the application-level cron service will handle cleanup
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    RAISE NOTICE 'pg_cron extension enabled for scheduled tasks';
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'pg_cron extension not available. Using application-level cron service.';
END$$;
