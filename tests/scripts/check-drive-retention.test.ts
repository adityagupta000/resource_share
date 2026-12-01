/** @jest-environment node */

import {
  createRetentionReport,
  renderRetentionSummary,
  validateProtectedPair,
} from "../../scripts/check-drive-retention";

describe("Drive retention protection", () => {
  const protectedFile =
    "backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age";
  const protectedSidecar = `${protectedFile}.sha256`;

  const inventory = [
    {
      Path: protectedFile,
      Name: protectedFile,
      Size: 100,
      ModTime: "2026-10-01T00:00:00Z",
      IsDir: false,
    },
    {
      Path: protectedSidecar,
      Name: protectedSidecar,
      Size: 80,
      ModTime: "2026-10-01T00:00:00Z",
      IsDir: false,
    },
    {
      Path: "backup_old.tar.gz.age",
      Name: "backup_old.tar.gz.age",
      Size: 50,
      ModTime: "2026-10-01T00:00:00Z",
      IsDir: false,
    },
  ];

  it("reports inventory and exact dry-run candidates while protecting both pair files", () => {
    const dryRunLog =
      "2026/12/01 18:58:38 NOTICE: backup_old.tar.gz.age: Skipped delete as --dry-run is set (size 50)";
    const report = createRetentionReport(
      JSON.stringify(inventory),
      dryRunLog,
      protectedFile,
    );

    expect(report.protectedNames).toEqual([protectedFile, protectedSidecar]);
    expect(report.candidates.map((entry) => entry.Name)).toEqual([
      "backup_old.tar.gz.age",
    ]);
    expect(renderRetentionSummary(report)).toContain(
      "- backup_old.tar.gz.age — 50 bytes; modified 2026-10-01T00:00:00Z",
    );
    expect(renderRetentionSummary(report)).toContain(
      `- Protected archive and sidecar: ${protectedFile}, ${protectedSidecar}`,
    );
  });

  it("fails closed if either protected file is absent", () => {
    expect(() =>
      validateProtectedPair(inventory.slice(0, 1), protectedFile),
    ).toThrow("PROTECTED_BACKUP_PAIR_MISSING_OR_AMBIGUOUS");
  });

  it("rejects a dry-run that would delete either protected file", () => {
    const dryRunLog =
      `2026/12/01 18:58:38 NOTICE: ${protectedSidecar}: Skipped delete as --dry-run is set (size 80)`;

    expect(() =>
      createRetentionReport(JSON.stringify(inventory), dryRunLog, protectedFile),
    ).toThrow("PROTECTED_BACKUP_PAIR_CANDIDATE");
  });

  it("rejects unsafe protected filenames", () => {
    expect(() =>
      validateProtectedPair(inventory, "../backup.tar.gz.age"),
    ).toThrow("PROTECTED_BACKUP_FILE_INVALID");
  });
});
