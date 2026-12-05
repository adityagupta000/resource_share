-- ============================================
-- SECURITY AUDIT TABLES
-- security logging and monitoring
-- ============================================

BEGIN;

-- Security audit log table
CREATE TABLE IF NOT EXISTS public.security_audit_log (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 event_type TEXT NOT NULL,
 severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
 user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
 ip_address TEXT,
 user_agent TEXT,
 metadata JSONB,
 message TEXT,
 created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for fast querying
CREATE INDEX IF NOT EXISTS idx_security_audit_log_event_type ON public.security_audit_log(event_type);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_severity ON public.security_audit_log(severity);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_user_id ON public.security_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_created_at ON public.security_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_ip_address ON public.security_audit_log(ip_address) WHERE ip_address IS NOT NULL;

COMMENT ON TABLE public.security_audit_log IS 'Security audit trail for compliance and forensics';

-- Explicitly invoked cleanup helper; no schedule is created here.
CREATE OR REPLACE FUNCTION public.cleanup_old_audit_logs()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.security_audit_log
  WHERE created_at < NOW() - INTERVAL '90 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

COMMENT ON FUNCTION public.cleanup_old_audit_logs() IS
  'Deletes security audit rows older than 90 days when explicitly invoked';

COMMIT;
