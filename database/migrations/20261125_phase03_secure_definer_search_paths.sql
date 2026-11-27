ALTER FUNCTION auth.uid() SET search_path = pg_catalog;
ALTER FUNCTION public.handle_new_user() SET search_path = pg_catalog, public;
ALTER FUNCTION public.cleanup_expired_items() SET search_path = pg_catalog, public;
