BEGIN;

CREATE TABLE IF NOT EXISTS public.resource_view_sessions (
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE,
  PRIMARY KEY (resource_id, session_id)
);

CREATE INDEX IF NOT EXISTS idx_resource_view_sessions_session_id
  ON public.resource_view_sessions(session_id);

COMMENT ON TABLE public.resource_view_sessions IS
  'Resources counted once per active auth session; rows cascade with the resource or session.';

ALTER TABLE public.resource_view_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.resource_view_sessions FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.resource_view_sessions TO campusconnect_app;
GRANT SELECT ON TABLE public.resource_view_sessions TO campusconnect_backup;

DROP POLICY IF EXISTS campusconnect_app_access
  ON public.resource_view_sessions;
CREATE POLICY campusconnect_app_access
  ON public.resource_view_sessions
  FOR ALL TO campusconnect_app
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS campusconnect_backup_read
  ON public.resource_view_sessions;
CREATE POLICY campusconnect_backup_read
  ON public.resource_view_sessions
  FOR SELECT TO campusconnect_backup
  USING (true);

COMMIT;
