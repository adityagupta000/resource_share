BEGIN;

UPDATE auth.sessions
SET token = encode(digest(convert_to(token, 'UTF8'), 'sha256'), 'hex')
WHERE token !~ '^[0-9a-f]{64}$';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'auth.sessions'::regclass
      AND conname = 'auth_sessions_token_sha256_hex'
  ) THEN
    ALTER TABLE auth.sessions
      ADD CONSTRAINT auth_sessions_token_sha256_hex
      CHECK (token ~ '^[0-9a-f]{64}$') NOT VALID;
  END IF;
END
$$;

ALTER TABLE auth.sessions
  VALIDATE CONSTRAINT auth_sessions_token_sha256_hex;

COMMENT ON TABLE auth.sessions IS
  'Active user sessions with JWT token digests';
COMMENT ON COLUMN auth.sessions.token IS
  'Lowercase SHA-256 digest of the JWT stored in the httpOnly cookie';

COMMIT;
