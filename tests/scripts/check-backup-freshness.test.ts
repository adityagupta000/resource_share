/** @jest-environment node */

import {
  evaluateBackupFreshness,
  getBackupWorkflowRuns,
} from "../../scripts/check-backup-freshness";

describe("backup freshness", () => {
  const nowMs = Date.parse("2026-12-02T04:30:00.000Z");

  it("uses the latest successful default-branch run as the completed backup pair", () => {
    const result = evaluateBackupFreshness(
      [
        {
          id: 12,
          status: "completed",
          conclusion: "success",
          head_branch: "main",
          updated_at: "2026-12-02T02:20:00.000Z",
        },
        {
          id: 13,
          status: "completed",
          conclusion: "failure",
          head_branch: "main",
          updated_at: "2026-12-02T03:00:00.000Z",
        },
        {
          id: 14,
          status: "completed",
          conclusion: "success",
          head_branch: "feature",
          updated_at: "2026-12-02T04:00:00.000Z",
        },
      ],
      { nowMs },
    );

    expect(result).toMatchObject({
      fresh: true,
      code: "BACKUP_PAIR_CURRENT",
      latestRunId: 12,
    });
  });

  it("reports missing and overdue complete pairs", () => {
    expect(evaluateBackupFreshness([], { nowMs })).toMatchObject({
      fresh: false,
      code: "NO_COMPLETE_BACKUP_PAIR",
      latestRunId: null,
    });

    expect(
      evaluateBackupFreshness(
        [
          {
            id: 22,
            status: "completed",
            conclusion: "success",
            head_branch: "main",
            updated_at: "2026-12-01T02:00:00.000Z",
          },
        ],
        { nowMs },
      ),
    ).toMatchObject({
      fresh: false,
      code: "BACKUP_PAIR_OVERDUE",
      latestRunId: 22,
    });
  });

  it("does not include response bodies in safe API errors", async () => {
    await expect(
      getBackupWorkflowRuns({
        repository: "adityagupta000/resource_share",
        token: "test-token",
        fetchImpl: jest.fn().mockResolvedValue({
          ok: false,
          status: 403,
          text: async () => "sensitive response content",
        }),
      }),
    ).rejects.toMatchObject({
      code: "GITHUB_API_HTTP_403",
    });
  });
});
