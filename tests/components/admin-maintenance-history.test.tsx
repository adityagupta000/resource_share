import { render, screen } from "@testing-library/react";
import { MaintenanceHistory } from "@/components/admin/maintenance-history";
import type { MaintenanceHistoryData } from "@/lib/maintenance-history";

const run = {
  id: 101,
  run_number: 14,
  event: "workflow_dispatch",
  status: "completed",
  conclusion: "skipped",
  html_url:
    "https://github.com/adityagupta000/resource_share/actions/runs/101",
  created_at: "2026-12-02T14:30:21Z",
  run_started_at: "2026-12-02T14:30:21Z",
  head_branch: "main",
};

describe("MaintenanceHistory", () => {
  it("shows skipped workflow dispatch runs with IST time and a GitHub link", () => {
    const history: MaintenanceHistoryData = {
      backup: { available: true, runs: [run] },
      cleanup: { available: true, runs: [run] },
    };

    render(<MaintenanceHistory {...history} />);

    expect(screen.getAllByText("Skipped")).toHaveLength(2);
    expect(screen.getAllByText("Workflow dispatch")).toHaveLength(2);
    expect(screen.getAllByText(/IST$/)).toHaveLength(2);
    expect(
      screen.getAllByRole("link", { name: "View run" })[0],
    ).toHaveAttribute("href", run.html_url);
  });

  it("shows the recorded rollback and keeps the remaining workflow history visible on API failure", () => {
    const history: MaintenanceHistoryData = {
      backup: { available: false, runs: [] },
      cleanup: { available: true, runs: [run] },
    };

    render(<MaintenanceHistory {...history} />);

    expect(
      screen.getByText(/GitHub Actions history is unavailable right now/),
    ).toBeInTheDocument();
    expect(screen.getByText("Cleanups")).toBeInTheDocument();
    expect(screen.getByText("#14")).toBeInTheDocument();
    expect(screen.getByText("December 2, 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open runbook record" })).toHaveAttribute(
      "href",
      expect.stringContaining("DISASTER_RECOVERY.md#"),
    );
  });
});
