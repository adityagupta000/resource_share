# Historical restore evidence

[Hosted cleanup and disaster recovery](DISASTER_RECOVERY.md)

## Historical restore verification — 2026-11-28

The manual paired-backup recovery check completed on 2026-11-28. The encrypted
archive was retrieved from Drive, checksum-verified, decrypted, and restored
into an empty local PostgreSQL database and a private RustFS S3-compatible
bucket. The manifest contained one synthetic PDF (636 bytes); its SHA-256
matched after restore. The app signed in as the restored owner and served the
file with that same checksum. Anonymous app access returned 401 and direct
anonymous bucket access returned 403. The restore took 131.9 seconds.

No additional hosted restore target was created. Only the synthetic source
account, asset row, and object were removed after verification; the Drive
archives were preserved. At the time of this historical restore check, the hosted
workflows were manual-only and no hosted cleanup had been run.

## Work package B — hosted backup #6 timed restore (2026-12-01)

### Source archive and integrity

- **Result: PASS.** Hosted encrypted backup run [#6](https://github.com/adityagupta000/resource_share/actions/runs/46597320746)
  used source commit `433ae72ee435c87c819203fbf84de968665df0f0`.
- The archive timestamp (capture start) was **2026-12-01 07:20:01.102 UTC**.
  The manifest was written at **07:20:26.181 UTC**.
- Archive:
  `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age`
- Sidecar:
  `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age.sha256`
- The independently downloaded archive matched its sidecar: **PASS**;
  encrypted archive SHA-256:
  `a5d8947e873dce48bef31d9869664f2d67985f18dfdb047a77d0f797685eda61`.
  Local age decryption and inner backup-set verification: **PASS**.
- The manifest-verified database dump was 13,680 bytes, SHA-256
  `951cdd1e6ba6102b35bc126020e661c672621827a82b5b425ec70ba99c15b9bb`.
  The uploads archive was 3,033,129 bytes, SHA-256
  `360a697058193d0f447862eb933defd55047aec2cbba11036723380272d8fdc1`.

### Timed isolated restore and migration reconciliation

- **Result: PASS.** A new disposable Compose project,
  `cc-restore-wpb-s3`, restored into database
  `campusconnect_restore_wpb_s3` and private RustFS bucket
  `cc-restore-wpb-b-20261201`. The database, bucket, application, and Mailpit
  were isolated; app, Mailpit, and RustFS container logs were disabled.
  Restore-only database, storage, and JWT credentials were newly generated and
  differed from the previous isolated restore credentials. The cron service
  was not started. No production database, bucket, Drive archive, or workflow
  schedule was changed.
- Before running the restore script, the new project had no containers,
  database/storage volumes, or network. Its database target was verified by
  Compose configuration. The restore script completed successfully in
  **11.430 seconds**.
- The restored snapshot contained 18 migration records, one ready migration
  state, 6 `file_assets`, 4 `auth.users`, 4 profiles, and 2 resources. The
  record set matched the archived SQL exactly; sorted migration-set SHA-256:
  `dd527664391ea60360c8d752f2cb6923034f99682262ea0fc536f0d64288a34e`.
- `20261130_phase09_preserve_resources_on_account_delete.sql` is absent from
  both the archived SQL and the fresh restore. This is a faithful restore of
  the captured state, not a restore defect. The migration was not applied as
  part of package B. Track this as a **production-snapshot migration gap as of
  the capture time**; present-day production migration state was not queried
  during this package and is not inferred here.
- The first archive-backed restore remains **duration not captured**. For this
  timed repeat, the clock started with archive verification at
  **2026-12-01 09:16:55.834 UTC** and stopped at the first successful
  authenticated PDF checksum at **09:45:44.544 UTC**. End-to-end recovery
  duration: **00:28:48.710**. Snapshot age at that checksum: **02:25:43.442**.

### Restored object and application access checks

- All **6** manifest objects were placed in the private test bucket and
  verified there by authenticated size and SHA-256 checks. The object keys are
  omitted; the manifest-matched inventory was:
  1. 275,101 bytes — SHA-256
     `6a3fee0b2830506dd8ee7ada6fd78e8ce3f588f4ad6565828a719f1d021a1292`
  2. 74 bytes — SHA-256
     `a878b901f60db5d1d71e3cf1646e98062fe4cf5393329a9eb521272ea7083fdc`
  3. 2,668,280 bytes — SHA-256
     `a0c8cea3a26c69c3f3342c735e9c4560367b47518f9624a8bd8824cc4cdfdf95`
  4. 74 bytes — SHA-256
     `a878b901f60db5d1d71e3cf1646e98062fe4cf5393329a9eb521272ea7083fdc`
  5. 92,392 bytes — SHA-256
     `17a2d4b90c462d0f9abd16daa587685cfff569349a8723bf8d90938bdc92bbe2`
  6. 653 bytes — SHA-256
     `73adf10db4007e5a7830c6800ae21414364c409c1ede8b2ce71240aa2d8410f8`
- The restored PDF owner existed and was confirmed. A password reset was
  requested and completed through the isolated app and Mailpit; owner sign-in
  passed. The restored resource detail route returned **HTTP 200**. The app
  download returned **HTTP 200**, 653 bytes, and the original PDF SHA-256
  matched.
- Signed-out `GET /api/files/{id}` returned **HTTP 401**. An unauthenticated
  direct read of the same, authenticated-verified S3 object returned **HTTP
  403 `AccessDenied`** (not a missing-object or connection error).
- A second synthetic student was registered, confirmed through Mailpit, and
  signed in independently. The owner uploaded a separate temporary PDF; the
  owner read it successfully (**HTTP 200**) and the unrelated account was
  denied (**HTTP 404**). The temporary fixture was deleted successfully; the
  bucket returned to the six restored objects.
- Credentials, account identities, reset/confirmation tokens, private keys,
  object keys, and plaintext backup contents are kept out of this report.

**Package B result: COMPLETE — PASS.** The timed isolated SQL restore, all six
S3 object checks, authenticated PDF checksum, signed-out and anonymous
denials, cross-account temporary-file denial, and this report are complete.

## Measurement provenance and interpretation

These are historical reported observations for the dated archives and source
revisions above, not freshly executed restores of the current release. The
11.430-second interval covers the recorded restore-script invocation after
preparation; individual script start/end timestamps and raw Stopwatch samples
are not included in this public record. It excludes archive retrieval,
decryption, provisioning/application checks and the later first authenticated
PDF checksum. Do not manufacture missing timestamps or treat it as complete
disaster recovery time.

The broader recorded boundaries are explicit UTC timestamps:

```text
2026-12-01 09:45:44.544 - 2026-12-01 09:16:55.834
  = 1,728.710 seconds = 28 minutes 48.710 seconds
2026-12-01 09:45:44.544 - 2026-12-01 07:20:01.102
  = 8,743.442 seconds = 2 hours 25 minutes 43.442 seconds
```

The first is archive-verification start through first successful authenticated
PDF checksum; the second is the snapshot age at that successful read, not
continuous service outage. The earlier 131.9-second November restore has a
different fixture and no complete raw timing boundaries here. Dataset counts,
bytes and hashes above describe the particular manifest/database; they are
not current production inventory. Exact historical seed/raw data is not
distributed, so this record alone cannot reproduce that archive byte-for-byte.
The operation can be repeated with a newly generated synthetic paired set
using the [isolated recovery procedure](DISASTER_RECOVERY.md).

RTO is a desired maximum recovery interval; RPO is the desired maximum data
loss measured in time. No production RTO or RPO is established by these
experiments. Snapshot age, script wall time, complete drill duration and hosted
backup freshness are separate quantities. A skipped freshness job does not
establish an acceptable RPO. No new production or destructive restore was
performed for documentation verification.
