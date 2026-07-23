-- ============================================
-- Admin Seed (handled by the application)
-- ============================================
-- Admin creation requires Argon2id password hashing, which runs
-- in Node.js — not SQL. This is handled automatically by
-- instrumentation.ts on first boot:
--
--   If auth.users has zero rows AND ADMIN_EMAIL + ADMIN_PASSWORD
--   are set in .env, the app creates the admin account with a
--   properly hashed password before serving any requests.
--
-- Nothing to do here. This file is intentionally a no-op.
-- ============================================

DO $$
BEGIN
  RAISE NOTICE 'Admin seed: handled by instrumentation.ts on first app boot.';
  RAISE NOTICE 'Set ADMIN_EMAIL and ADMIN_PASSWORD in .env before starting the app.';
END$$;
