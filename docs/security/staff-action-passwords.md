# Staff action passwords

Administrators and moderators continue using their normal account password to
sign in. A separate Argon2id action password is required for staff-authorized
changes. Browsing and searching do not require it. The action password is
verified per operation and is never stored in the browser or a session.

## Enroll, change, or recover

Apply the forward database migration before deploying code that requires action
passwords. The operator must use an interactive terminal and a direct database
owner connection; do not use the pooled application role:

```powershell
node --env-file=.env.neon.local scripts/staff-action-password.js enroll
node --env-file=.env.neon.local scripts/staff-action-password.js change
node --env-file=.env.neon.local scripts/staff-action-password.js recover
```

`enroll` is for an active admin or moderator without a credential. `change`
requires the current action password. `recover` is an operator-assisted reset
and is only authorized by possession of the direct database owner credentials.
All password prompts are masked. The new action password must be at least 12
characters and differ from the account's current login password.

Do not pass either password as a command-line argument or environment variable.
The script does not print passwords or hashes. Suspending staff or changing their role removes the credential. Promotion or
restoration does not recreate it; enroll again before performing privileged
actions.

After restoring a database, the credential hashes are absent by design and
restore bootstrap recreates the table empty. Each active administrator and
moderator must be enrolled again with the masked `enroll` command before
performing privileged actions; missing credentials fail closed.

## Neon and Render rollout order

1. Back up the database using the established operator procedure.
2. Apply `database/migrations/20261204_staff_action_passwords.sql` through the
   existing database operator. It creates the restricted credential table and
   revocation triggers; no existing accounts are changed.
3. Verify the migration and confirm `campusconnect_app` has only `SELECT` on
   `auth.staff_action_credentials`; backup and cron roles have no access.
4. From a trusted operator workstation on the release revision, run the masked
   `enroll` command for each active staff member using the direct owner
   connection from `.env.neon.local`. Enroll your real admin before deploying
   the application release.
5. Verify the expected credential rows exist without selecting or displaying
   their hashes. Confirm the application database role still has only `SELECT`
   access to the credential table.
6. Deploy the application release to Render. Existing staff can browse, and
   enrolled staff can perform only the changes their role permits.
7. Verify one permitted admin operation and one permitted moderator operation
   with disposable targets, then verify wrong and missing passwords make no
   changes.
8. Keep the owner environment file out of source control and clear it from the
   operator workstation according to the existing secret-handling policy.

No production migration, enrollment, or deployment is performed by this
change.

## Enforcement and failure boundaries

`lib/security/staff-action-password.ts#verifyStaffActionPassword` rechecks
role, suspension and the enrolled hash, optionally under the caller's
transactional profile lock. It applies a separate `staff-action-password`
quota of five attempts/account/minute. Missing enrollment returns 428;
missing or oversized input returns 400; wrong password or forbidden role
returns 403, with no privileged mutation. The input-length ceiling is 1,024
characters. Normal login policy starts at eight characters; this operator CLI
requires at least 12 and a distinct password. Neither password is a substitute
for the other's authorization boundary.

Resource verification, cross-owner staff deletion, moderation and account
actions supply this credential per request as `actionPassword`. Enrollment
does not grant additional roles. Account role/suspension changes can revoke
the credential, and a restore intentionally does not recover it from backup.
These are implemented controls, not a claim that staff sessions cannot be
compromised. See `tests/lib/staff-action-password.test.ts`,
`tests/e2e/staff-action-passwords.spec.ts`, and the complete
[test inventory](../../tests/README.md) for the current actual test paths.
