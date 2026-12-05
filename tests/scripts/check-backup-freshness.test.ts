/** @jest-environment node */

import { evaluateBackupFreshness } from "../../scripts/check-backup-freshness";

describe("backup freshness", () => {
  const nowMs = Date.parse("2026-12-02T04:30:00.000Z");
  const clockSkewToleranceMs = 5 * 60 * 1000;

  function completePair(
    id: string,
    archiveTime: number,
    sidecarTime = archiveTime,
  ) {
    const archiveName = `backup_${id}.tar.gz.age`;
    return [
      {
        Name: archiveName,
        Path: archiveName,
        Size: 100,
        ModTime: new Date(archiveTime).toISOString(),
      },
      {
        Name: `${archiveName}.sha256`,
        Path: `${archiveName}.sha256`,
        Size: 80,
        ModTime: new Date(sidecarTime).toISOString(),
      },
    ];
  }

  it("uses the latest complete Drive pair and includes the 26-hour boundary", () => {
    const result = evaluateBackupFreshness(
      [
        {
          Name: "backup_older.tar.gz.age",
          Path: "backup_older.tar.gz.age",
          Size: 100,
          ModTime: "2026-12-01T00:00:00.000Z",
        },
        {
          Name: "backup_older.tar.gz.age.sha256",
          Path: "backup_older.tar.gz.age.sha256",
          Size: 80,
          ModTime: "2026-12-01T00:00:00.000Z",
        },
        {
          Name: "backup_latest.tar.gz.age",
          Path: "backup_latest.tar.gz.age",
          Size: 100,
          ModTime: "2026-12-01T02:30:00.000Z",
        },
        {
          Name: "backup_latest.tar.gz.age.sha256",
          Path: "backup_latest.tar.gz.age.sha256",
          Size: 80,
          ModTime: "2026-12-01T02:30:00.000Z",
        },
      ],
      { nowMs },
    );

    expect(result).toMatchObject({
      fresh: true,
      code: "BACKUP_PAIR_CURRENT",
      completePairCount: 2,
      ageMs: 26 * 60 * 60 * 1000,
    });
  });

  it("reports no complete pair when an archive has no sidecar", () => {
    expect(
      evaluateBackupFreshness(
        [
          {
            Name: "backup_incomplete.tar.gz.age",
            Path: "backup_incomplete.tar.gz.age",
            Size: 100,
            ModTime: "2026-12-02T04:00:00.000Z",
          },
        ],
        { nowMs },
      ),
    ).toMatchObject({
      fresh: false,
      code: "NO_COMPLETE_BACKUP_PAIR",
      completePairCount: 0,
      ageMs: null,
    });
  });

  it("uses the older file timestamp and ignores a newer incomplete archive", () => {
    expect(
      evaluateBackupFreshness(
        [
          {
            Name: "backup_complete.tar.gz.age",
            Path: "backup_complete.tar.gz.age",
            Size: 100,
            ModTime: "2026-12-02T04:00:00.000Z",
          },
          {
            Name: "backup_complete.tar.gz.age.sha256",
            Path: "backup_complete.tar.gz.age.sha256",
            Size: 80,
            ModTime: "2026-12-01T02:29:00.000Z",
          },
          {
            Name: "backup_incomplete.tar.gz.age",
            Path: "backup_incomplete.tar.gz.age",
            Size: 100,
            ModTime: "2026-12-02T04:20:00.000Z",
          },
        ],
        { nowMs },
      ),
    ).toMatchObject({
      fresh: false,
      code: "BACKUP_PAIR_OVERDUE",
      completePairCount: 1,
      ageMs: 26 * 60 * 60 * 1000 + 60 * 1000,
    });
  });

  it.each([
    ["archive", clockSkewToleranceMs, 0, 1, 0],
    ["sidecar", 0, clockSkewToleranceMs, 1, 0],
    ["both", clockSkewToleranceMs, clockSkewToleranceMs, 2, 0],
  ])(
    "tolerates a future %s timestamp exactly at the clock-skew boundary",
    (_label, archiveOffset, sidecarOffset, toleratedCount, expectedAgeMs) => {
      const result = evaluateBackupFreshness(
        completePair(
          "clock_skew",
          nowMs + archiveOffset,
          nowMs + sidecarOffset,
        ),
        { nowMs },
      );

      expect(result).toMatchObject({
        fresh: true,
        code: "BACKUP_PAIR_CURRENT_WITH_CLOCK_SKEW",
        completePairCount: 1,
        eligiblePairCount: 1,
        futureDatedPairCount: 0,
        toleratedFutureTimestampCount: toleratedCount,
        ageMs: expectedAgeMs,
        clockSkewToleranceMs,
      });
    },
  );

  it("rejects a pair with a materially future-dated timestamp", () => {
    const result = evaluateBackupFreshness(
      completePair(
        "future",
        nowMs + clockSkewToleranceMs + 1,
        nowMs - 60 * 60 * 1000,
      ),
      { nowMs },
    );

    expect(result).toMatchObject({
      fresh: false,
      code: "BACKUP_PAIR_FUTURE_DATED",
      completePairCount: 1,
      eligiblePairCount: 0,
      futureDatedPairCount: 1,
      ageMs: null,
    });
  });

  it("uses a valid older pair instead of a materially future-dated pair", () => {
    const result = evaluateBackupFreshness(
      [
        ...completePair("older_valid", nowMs - 25 * 60 * 60 * 1000),
        ...completePair("future", nowMs + 60 * 60 * 1000),
        {
          Name: "backup_incomplete.tar.gz.age",
          Path: "backup_incomplete.tar.gz.age",
          Size: 100,
          ModTime: new Date(nowMs).toISOString(),
        },
      ],
      { nowMs },
    );

    expect(result).toMatchObject({
      fresh: true,
      code: "BACKUP_PAIR_CURRENT_WITH_FUTURE_DATED_PAIR",
      completePairCount: 2,
      eligiblePairCount: 1,
      futureDatedPairCount: 1,
      ageMs: 25 * 60 * 60 * 1000,
    });
  });

  it("rejects a complete-looking pair with invalid modification metadata", () => {
    expect(() =>
      evaluateBackupFreshness(
        [
          {
            Name: "backup_invalid.tar.gz.age",
            Path: "backup_invalid.tar.gz.age",
            Size: 100,
            ModTime: "invalid",
          },
          {
            Name: "backup_invalid.tar.gz.age.sha256",
            Path: "backup_invalid.tar.gz.age.sha256",
            Size: 80,
            ModTime: "2026-12-02T04:00:00.000Z",
          },
        ],
        { nowMs },
      ),
    ).toThrow("Drive backup inventory is invalid.");
  });

  it("rejects a sidecar that does not match the archive name", () => {
    expect(() =>
      evaluateBackupFreshness(
        [
          {
            Name: "backup_archive.tar.gz.age",
            Path: "backup_archive.tar.gz.age",
            Size: 100,
            ModTime: "2026-12-02T04:00:00.000Z",
          },
          {
            Name: "backup_other.tar.gz.age.sha256",
            Path: "backup_archive.tar.gz.age.sha256",
            Size: 80,
            ModTime: "2026-12-02T04:00:00.000Z",
          },
        ],
        { nowMs },
      ),
    ).toThrow("Drive backup inventory is invalid.");
  });
});
