import { expect, test } from "@playwright/test";
import type { MaintenanceTimelineData } from "@/lib/maintenance-timeline";
import type { MaintenanceWorkflowRun } from "@/lib/maintenance-history";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

function run(
  id: number,
  runNumber: number,
  createdAt: string,
  conclusion: string | null,
): MaintenanceWorkflowRun {
  return {
    id,
    run_number: runNumber,
    event: "schedule",
    status: conclusion ? "completed" : "in_progress",
    conclusion,
    html_url: "https://github.com/adityagupta000/resource_share/actions/runs/1",
    created_at: createdAt,
    run_started_at: createdAt,
    head_branch: "main",
  };
}

function createMockTimelineData(
  from: string,
  to: string,
): MaintenanceTimelineData {
  const timestamp = new Date(`${from}T11:00:00+05:30`).toISOString();
  const dayCount =
    Math.floor(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    ) + 1;
  const bucketSize =
    dayCount <= 30 ? "daily" : dayCount <= 180 ? "weekly" : "monthly";

  return {
    from,
    to,
    bucketSize,
    backup: {
      available: true,
      complete: true,
      runs: [
        run(801, 31, timestamp, "success"),
        run(802, 30, timestamp, "failure"),
      ],
    },
    cleanup: {
      available: true,
      complete: true,
      runs: [
        run(811, 51, timestamp, "success"),
        run(812, 50, timestamp, "skipped"),
      ],
    },
  };
}

function trackTimelineRequests(page: import("@playwright/test").Page) {
  const rangeRequests: string[] = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname ===
      "/api/admin/maintenance-timeline"
    ) {
      rangeRequests.push(request.url());
    }
  });
  return rangeRequests;
}

async function exerciseTimelineFilters(
  page: import("@playwright/test").Page,
  rangeRequests = trackTimelineRequests(page),
) {

  await expect(
    page.getByText("Workflow execution timeline", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => rangeRequests.length)
    .toBe(1);
  const initialFrom = new URL(rangeRequests[0]).searchParams.get("from");
  const initialTo = new URL(rangeRequests[0]).searchParams.get("to");
  expect(initialFrom).toBe(
    await page.getByRole("textbox", { name: "From" }).inputValue(),
  );
  expect(initialTo).toBe(
    await page.getByRole("textbox", { name: "To" }).inputValue(),
  );
  await expect(page.getByText(/daily buckets/)).toBeVisible();
  await expect(page.getByText(/Loading workflow runs for/)).toHaveCount(0);

  await page.getByRole("button", { name: "Last 30 days" }).click();
  await expect.poll(() => rangeRequests.length).toBe(2);
  await expect(page.getByText(/daily buckets/)).toBeVisible();
  await expect(page.getByText(/Loading workflow runs for/)).toHaveCount(0);
  expect(new URL(rangeRequests[1]).searchParams.get("from")).not.toBe(
    new URL(rangeRequests[0]).searchParams.get("from"),
  );

  await page.getByRole("button", { name: "Last 12 months" }).click();
  await expect.poll(() => rangeRequests.length).toBe(3);
  await expect(page.getByText(/monthly buckets/)).toBeVisible();
  await expect(page.getByText(/Loading workflow runs for/)).toHaveCount(0);

  const appliedTo = await page.getByRole("textbox", { name: "To" }).inputValue();
  const appliedFrom = appliedTo;
  await page.getByRole("textbox", { name: "From" }).fill(appliedFrom);
  expect(rangeRequests).toHaveLength(3);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect.poll(() => rangeRequests.length).toBe(4);
  await expect(page.getByText(/Loading workflow runs for/)).toHaveCount(0);
  await expect(page.getByText(/daily buckets/)).toBeVisible();
  expect(new URL(rangeRequests[3]).searchParams.get("from")).toBe(appliedFrom);
  expect(new URL(rangeRequests[3]).searchParams.get("to")).toBe(appliedTo);

  await page.getByRole("textbox", { name: "From" }).fill("");
  await page.getByRole("textbox", { name: "To" }).fill("");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Enter valid From and To dates.")).toBeVisible();
  expect(rangeRequests).toHaveLength(4);

  await page.getByRole("textbox", { name: "From" }).fill("2026-12-08");
  await page.getByRole("textbox", { name: "To" }).fill("2026-12-07");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    page.getByText("The From date must be on or before the To date."),
  ).toBeVisible();
  expect(rangeRequests).toHaveLength(4);
  return { initialFrom, initialTo };
}

test("Admin preview applies the timeline filters to fictional runs on mobile", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",
    hasTouch: true,
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();

  try {
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Admin preview" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/maintenance");

    const { initialFrom, initialTo } = await exerciseTimelineFilters(page);
    await page.getByRole("textbox", { name: "From" }).fill(initialFrom ?? "");
    await page.getByRole("textbox", { name: "To" }).fill(initialTo ?? "");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/Loading workflow runs for/)).toHaveCount(0);
    await expect(page.getByText(/daily buckets/)).toBeVisible();

    await page.getByText("View accessible data table").click();
    const table = page.getByRole("table", {
      name: /Workflow run outcomes by daily bucket/,
    });
    await expect(table).toBeVisible();
    await expect(table.locator("tbody tr")).toHaveCount(14);
    await expect(
      table.getByText("Backups", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      table.getByText("Cleanups", { exact: true }).first(),
    ).toBeVisible();
    const overlappingBackupBucket = table
      .locator("tbody tr")
      .filter({ hasText: "Backups" });
    await expect
      .poll(async () => {
        const rows = await overlappingBackupBucket.evaluateAll((elements) =>
          elements.map((row) =>
            Array.from(row.querySelectorAll("th, td")).map((cell) =>
              cell.textContent?.trim(),
            ),
          ),
        );
        return rows.some(
          (cells) =>
            cells[1] === "Backups" && cells[2] === "1" && cells[3] === "1",
        );
      })
      .toBe(true);

    const bar = page.locator(".recharts-bar-rectangle rect").first();
    await expect(bar).toBeVisible();
    const bounds = await bar.boundingBox();
    expect(bounds).not.toBeNull();
    if (bounds) {
      await page.touchscreen.tap(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2,
      );
      await expect(page.getByText(/successful run/).first()).toBeVisible();
    }

    const chart = page.locator("svg[tabindex='0']").first();
    await chart.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText(/Backups ·/).first()).toBeVisible();

    for (const viewport of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      }
    }
  } finally {
    await context.close();
  }
});

test("a real admin can apply the timeline filters in the maintenance view", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool = createOwnerPool();
  const users = await createUsers(pool, ["admin"]);
  const context = await createUserContext(browser, users[0]);
  const page = await context.newPage();

  try {
    const rangeRequests = trackTimelineRequests(page);
    await page.route("**/api/admin/maintenance-timeline?*", async (route) => {
      const { searchParams } = new URL(route.request().url());
      const from = searchParams.get("from");
      const to = searchParams.get("to");
      if (!from || !to) {
        await route.fulfill({ status: 400, json: { error: "Missing range" } });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "private, no-store" },
        body: JSON.stringify(createMockTimelineData(from, to)),
      });
    });

    await page.goto(`${appBaseURL}/admin/maintenance`);
    await expect(
      page.getByRole("heading", { name: "Maintenance History" }),
    ).toBeVisible();
    await exerciseTimelineFilters(page, rangeRequests);

    await page.getByText("View accessible data table").click();
    const table = page.getByRole("table", {
      name: /Workflow run outcomes by daily bucket/,
    });
    await expect(table).toBeVisible();
    await expect(table.getByText("1", { exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recorded Rollbacks" }),
    ).toBeVisible();
  } finally {
    await context.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
