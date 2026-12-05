BEGIN;

ALTER TABLE auth.users
  DROP CONSTRAINT IF EXISTS email_format;

ALTER TABLE auth.users
  ADD CONSTRAINT email_format CHECK (
    email ~* '^[A-Za-z0-9._%''+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}$'
  );

COMMIT;
