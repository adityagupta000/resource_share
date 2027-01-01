# Runtime Validation Report

**Generated:** 2026-11-30T08:17:55+05:30  
**Target:** local CampusConnect checkout (personal filesystem path omitted)

This is a historical report. Its source commit SHA was not recorded, so these
results are not release evidence for the current review branch.

## Local validation

- **Build:** PASS — `npm run build`, exit code 0.
- **Typecheck:** PASS — `npm run typecheck`, exit code 0.
- **Lint:** PASS — focused ESLint run over upload/auth/filter changes and new tests, exit code 0.
- **Unit tests:** PASS — 4 suites, 29 tests, exit code 0. React `act(...)` warnings were emitted by the existing ClaimForm tests.
- **Browser tests:** PASS — 3 Chromium tests, exit code 0. Covered login email draft restore/password exclusion, invalid-session auth-page direct/Back navigation, and shared toast placement/timing. Auth API responses were mocked.
- **Startup:** PASS — Playwright started `npm run dev` and reached `http://localhost:3000`.
- **Environment:** Node.js 22.16.0 and Playwright 1.65.1 available; Chromium installed. Docker daemon unavailable. Browser tests ran locally without Docker.

## Requested acceptance checks

- **Render service uses the `campusconnect-production` endpoint, private `campusconnect-files` bucket, and matching app credential:** NOT RUN — no authenticated Render service settings were available. Repository code selects S3 in production and emits sanitized diagnostics, but this does not prove the live service configuration.
- **Valid production PDF upload:** NOT RUN.
- **Image attached to a production form:** NOT RUN.
- **Profile photo saved and visible after refresh:** NOT RUN.
- **Oversized image rejection:** PASS for the API contract — focused test verifies the shared 10 MiB limit and field-level error. NOT RUN for the actual browser form interaction.
- **Uploaded PDF survives a Render restart, downloads with matching SHA-256, and stays inaccessible signed out:** NOT RUN.
- **Draft restoration:** PASS for login email restoration and password exclusion in Chromium; PASS for user-scoped restoration and clearing in hook unit tests. NOT RUN end-to-end across every authenticated form or the logout flow.
- **Auth page redirect with a valid session:** NOT RUN.
- **Expired/revoked/invalid session behavior:** PASS for invalid-session auth page direct URL and browser Back using a mocked 401 response. NOT RUN against real expired/revoked sessions.
- **Shared bottom-right toast and 3-second duration:** PASS in Chromium using a mocked failed sign-in response.
- **Detail views checked from a second authorized account:** NOT RUN.
- **All server/client validation messages visually checked beside their fields:** NOT RUN end-to-end. File validation errors now return field-level messages and upload forms render them inline; broader form-by-form visual verification remains.

## Overall

**NEEDS_SIGNOFF** — local build, lint, unit, and browser checks passed. Production storage credentials/configuration, real upload persistence/access controls, profile-photo refresh, and second-account visibility remain unverified and require authorized Render access and test accounts.
