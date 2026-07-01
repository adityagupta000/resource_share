-- ============================================
-- Self-Hosted Authentication Schema
-- Replaces Supabase Auth with PostgreSQL-based auth
-- ============================================

CREATE SCHEMA IF NOT EXISTS auth;

-- ============================================
-- AUTH USERS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  encrypted_password TEXT NOT NULL,
  email_confirmed_at TIMESTAMP WITH TIME ZONE,
  confirmation_token TEXT UNIQUE,
  confirmation_sent_at TIMESTAMP WITH TIME ZONE,
  recovery_token TEXT UNIQUE,
  recovery_sent_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_sign_in_at TIMESTAMP WITH TIME ZONE,
  raw_user_meta_data JSONB DEFAULT '{}'::jsonb,

  -- Constraints
  CONSTRAINT email_format CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}$'),
  CONSTRAINT confirmation_token_length CHECK (confirmation_token IS NULL OR length(confirmation_token) >= 32),
  CONSTRAINT recovery_token_length CHECK (recovery_token IS NULL OR length(recovery_token) >= 32)
);

COMMENT ON TABLE auth.users IS 'Self-hosted authentication users table';
COMMENT ON COLUMN auth.users.email IS 'User email address (unique, case-insensitive)';
COMMENT ON COLUMN auth.users.encrypted_password IS 'bcrypt hashed password (14 rounds)';
COMMENT ON COLUMN auth.users.raw_user_meta_data IS 'Signup metadata (name, roll_number, branch, semester)';

-- ============================================
-- AUTH SESSIONS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS auth.sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  ip_address INET,
  user_agent TEXT,

  -- Constraints
  CONSTRAINT token_length CHECK (length(token) >= 64),
  CONSTRAINT expires_future CHECK (expires_at > created_at)
);

COMMENT ON TABLE auth.sessions IS 'Active user sessions with JWT tokens';
COMMENT ON COLUMN auth.sessions.token IS 'JWT session token (stored in httpOnly cookie)';
COMMENT ON COLUMN auth.sessions.expires_at IS '30-day sliding window expiry';

-- ============================================
-- AUTH REFRESH TOKENS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS auth.refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  parent TEXT,
  revoked BOOLEAN DEFAULT FALSE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

  -- Constraints
  CONSTRAINT token_length CHECK (length(token) >= 64),
  CONSTRAINT expires_future CHECK (expires_at > created_at)
);

COMMENT ON TABLE auth.refresh_tokens IS 'Refresh tokens for session renewal';
COMMENT ON COLUMN auth.refresh_tokens.parent IS 'Parent token for token rotation';
COMMENT ON COLUMN auth.refresh_tokens.revoked IS 'Revoked tokens cannot be used';

-- ============================================
-- INDEXES FOR PERFORMANCE
-- ============================================
CREATE INDEX IF NOT EXISTS idx_auth_users_email ON auth.users(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_auth_users_confirmation_token ON auth.users(confirmation_token) WHERE confirmation_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_users_recovery_token ON auth.users(recovery_token) WHERE recovery_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_sessions_token ON auth.sessions(token);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_expires ON auth.sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth.sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_refresh_tokens_token ON auth.refresh_tokens(token) WHERE revoked = FALSE;
CREATE INDEX IF NOT EXISTS idx_auth_refresh_tokens_user ON auth.refresh_tokens(user_id) WHERE revoked = FALSE;

-- ============================================
-- AUTOMATIC TIMESTAMP UPDATES
-- ============================================
CREATE OR REPLACE FUNCTION auth.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_auth_users_updated_at
  BEFORE UPDATE ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION auth.update_updated_at_column();

-- ============================================
-- SESSION CLEANUP FUNCTION
-- ============================================
CREATE OR REPLACE FUNCTION auth.cleanup_expired_sessions()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM auth.sessions WHERE expires_at < NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  DELETE FROM auth.refresh_tokens WHERE expires_at < NOW() OR revoked = TRUE;

  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION auth.cleanup_expired_sessions() IS 'Removes expired sessions and revoked refresh tokens';

-- ============================================
-- CREATE STUB auth.uid() FUNCTION
-- (Required for RLS policies compatibility)
-- ============================================

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Stub function for RLS policy compatibility
  -- Returns NULL as we handle auth in application layer
  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION auth.uid() IS 'Stub function for RLS policy compatibility (returns NULL)';

-- ============================================
-- SCHEDULE SESSION CLEANUP (if pg_cron available)
-- ============================================
DO $$
BEGIN
  -- Run cleanup daily at 4 AM
  PERFORM cron.schedule('cleanup-expired-sessions', '0 4 * * *', 'SELECT auth.cleanup_expired_sessions();');
  RAISE NOTICE 'Scheduled daily session cleanup at 4 AM';
EXCEPTION
  WHEN undefined_table THEN
    RAISE WARNING 'pg_cron not available. Session cleanup must be triggered manually or via application';
  WHEN OTHERS THEN
    RAISE WARNING 'Could not schedule session cleanup: %', SQLERRM;
END$$;
