import { render, screen } from "@testing-library/react";
import { MaintenanceHistory } from "@/components/admin/maintenance-history";
import type { MaintenanceHistoryData } from "@/lib/maintenance-history";

jest.mock("@/components/admin/workflow-execution-timeline", () => ({
  WorkflowExecutionTimeline: () => (
    <div>Workflow execution timeline</div>
  ),
}));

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

const initialTimelineRange = {
  from: "2026-12-01",
  to: "2026-12-07",
};

function renderHistory(history: MaintenanceHistoryData) {
  return render(
    <MaintenanceHistory
      {...history}
      initialTimelineRange={initialTimelineRange}
    />,
  );
}

function completeHistory(
  runs: MaintenanceHistoryData["backup"]["runs"] = [],
): MaintenanceHistoryData["backup"] {
  return {
    available: true,
    complete: true,
    coverageStart: null,
    runs,
  };
}

describe("MaintenanceHistory", () => {
  it("shows skipped workflow dispatch runs with IST time and a GitHub link", () => {
    const history: MaintenanceHistoryData = {
      backup: completeHistory([run]),
      cleanup: completeHistory([run]),
    };

    renderHistory(history);

    expect(screen.getAllByText("Skipped")).toHaveLength(4);
    expect(screen.getAllByText("Workflow dispatch")).toHaveLength(2);
    expect(screen.getAllByText(/IST$/)).toHaveLength(2);
    expect(
      screen.getAllByRole("link", { name: "View run" })[0],
    ).toHaveAttribute("href", run.html_url);
  });

  it("visualizes real run outcomes for each workflow", () => {
    const history: MaintenanceHistoryData = {
      backup: {
        available: true,
        runs: [
          { ...run, id: 101, conclusion: "success" },
          { ...run, id: 102, conclusion: "skipped" },
          { ...run, id: 103, conclusion: "failure" },
          { ...run, id: 104, conclusion: "cancelled" },
        ],
        complete: true,
        coverageStart: null,
      },
      cleanup: {
        available: true,
        complete: true,
        coverageStart: null,
        runs: [{ ...run, id: 104, conclusion: "success" }],
      },
    };

    renderHistory(history);

    expect(
      screen.getByRole("img", {
        name: "Cleanups run outcomes: 1 successful, across 1 run",
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Run outcomes")).toHaveLength(1);
    expect(
      screen.getByRole("img", {
        name: "Backups run outcomes: 1 successful, 1 skipped, 1 failed, 1 cancelled, across 4 runs",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Outcome mix · latest 4 runs")).toBeInTheDocument();
  });

  it("renders the shared timeline without changing existing outcome summaries", () => {
    const history: MaintenanceHistoryData = {
      backup: {
        ...completeHistory([
          run,
          {
            ...run,
            id: 102,
            created_at: "2026-12-03T08:30:21Z",
            run_started_at: "2026-12-03T08:30:21Z",
          },
        ]),
      },
      cleanup: completeHistory([run]),
    };

    renderHistory(history);

    expect(screen.getByText("Workflow execution timeline")).toBeInTheDocument();
    expect(screen.getByText("Run outcomes")).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Recorded Rollbacks" })).toBeInTheDocument();
  });

  it("omits a chart when workflow history is unavailable or empty", () => {
    const history: MaintenanceHistoryData = {
      backup: {
        available: false,
        complete: false,
        coverageStart: null,
        runs: [],
      },
      cleanup: completeHistory(),
    };

    renderHistory(history);

    expect(screen.queryByRole("img", { name: /run outcomes:/ })).toBeNull();
    expect(
      screen.getByText("Workflow execution timeline"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Run outcomes")).toBeNull();
  });

  it("shows the recorded rollback and keeps the remaining workflow history visible on API failure", () => {
    const history: MaintenanceHistoryData = {
      backup: {
        available: false,
        complete: false,
        coverageStart: null,
        runs: [],
      },
      cleanup: completeHistory([run]),
    };

    renderHistory(history);

    expect(
      screen.getByText(/GitHub Actions history is unavailable right now/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Cleanups")).toHaveLength(2);
    expect(screen.getByText("#14")).toBeInTheDocument();
    expect(screen.getByText("December 2, 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open runbook record" })).toHaveAttribute(
      "href",
      expect.stringContaining("DISASTER_RECOVERY.md#"),
    );
  });
});
