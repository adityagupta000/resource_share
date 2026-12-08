import { expect, test } from "@playwright/test";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

function getISTDate(now: Date): string {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

test("Admin preview filters its fictional runs without loading live history", async ({
  browser,
}) => {
  const frozenNow = new Date();
  const today = getISTDate(frozenNow);
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",
    hasTouch: true,
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();
  await page.clock.install({ time: frozenNow });
  const timelineRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/admin/maintenance-timeline") {
      timelineRequests.push(request.url());
    }
  });

  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Admin preview" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/maintenance");

    await expect(page.getByText("Workflow execution timeline")).toBeVisible();
    const rangePicker = page.getByRole("combobox", {
      name: "Workflow timeline range",
    });
    await expect(rangePicker).toHaveValue("30d");
    const summary = page.locator('[aria-label^="Run outcome summary"]');
    await expect(summary).toHaveAttribute(
      "aria-label",
      /10 runs with known outcomes in this range/,
    );
    await expect(summary).toContainText("Cancelled");
    await expect(
      page.getByRole("img", {
        name: /Backups run outcomes:.*1 cancelled.*across 8 runs/,
      }),
    ).toBeVisible();
    await expect(page.getByRole("row", { name: /#21 / })).toBeVisible();
    await expect(page.getByRole("row", { name: /#42 / })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "From" })).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: /Workflow run outcomes/ }),
    ).toHaveCount(0);

    await rangePicker.selectOption("7d");
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await rangePicker.selectOption("12m");
    await expect(page.getByText(/monthly buckets/)).toBeVisible();

    await rangePicker.selectOption("custom");
    const from = page.getByRole("textbox", { name: "From" });
    const to = page.getByRole("textbox", { name: "To" });
    await expect(from).toBeVisible();
    const olderDate = addDays(today, -400);
    await from.fill(olderDate);
    await to.fill(olderDate);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await expect(
      page.getByText(/No workflow runs were recorded in this range/),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: /Workflow run outcomes/ }),
    ).toHaveCount(0);

    await page.getByRole("combobox", { name: "Workflow timeline range" }).selectOption("custom");
    const mixedOutcomeDate = addDays(today, -1);
    await from.fill(mixedOutcomeDate);
    await to.fill(mixedOutcomeDate);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(summary).toHaveAttribute(
      "aria-label",
      /3 runs with known outcomes in this range/,
    );
    const positiveBar = page.locator(
      '[data-bar-series="backupSuccessful"] rect',
    ).first();
    const negativeBar = page.locator(
      '[data-bar-series="backupFailed"] rect',
    ).first();
    await expect(positiveBar).toBeVisible();
    await expect(negativeBar).toBeVisible();
    const baselineY = await page
      .locator(".recharts-reference-line-line")
      .evaluate((element) => Number(element.getAttribute("y1")));
    const positiveCoordinates = await positiveBar.evaluate((element) => ({
      y: Number(element.getAttribute("y")),
      height: Number(element.getAttribute("height")),
    }));
    const negativeCoordinates = await negativeBar.evaluate((element) => ({
      y: Number(element.getAttribute("y")),
      height: Number(element.getAttribute("height")),
    }));
    expect(positiveCoordinates.y).toBeLessThan(baselineY);
    expect(negativeCoordinates.y + negativeCoordinates.height).toBeGreaterThan(
      baselineY,
    );

    await positiveBar.hover();
    await expect(page.getByText("Backups · 1 successful run")).toBeVisible();
    await expect(page.getByText("Backups · 1 failed run")).toBeVisible();
    await expect(page.getByText("Backups · 1 cancelled run")).toBeVisible();
    const tooltipBounds = await page
      .locator(".recharts-tooltip-wrapper")
      .boundingBox();
    expect(tooltipBounds).not.toBeNull();
    if (tooltipBounds) {
      expect(tooltipBounds.x).toBeGreaterThanOrEqual(0);
      expect(tooltipBounds.x + tooltipBounds.width).toBeLessThanOrEqual(375);
    }

    await page.getByText("View accessible data table").click();
    const table = page.getByRole("table", {
      name: /Workflow run outcomes by daily bucket/,
    });
    await expect(table).toBeVisible();
    const mixedDateLabel = `${new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(`${mixedOutcomeDate}T12:00:00.000Z`))} (IST)`;
    const backupRow = table
      .locator("tbody tr")
      .filter({ hasText: mixedDateLabel })
      .filter({ hasText: "Backups" });
    await expect(backupRow).toHaveCount(1);
    await expect(backupRow.locator("td").nth(1)).toHaveText("1");
    await expect(backupRow.locator("td").nth(2)).toHaveText("1");
    await expect(backupRow.locator("td").nth(3)).toHaveText("0");
    await expect(backupRow.locator("td").nth(4)).toHaveText("1");

    for (const viewport of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const layout = await page.evaluate(() => ({
          pageWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        }));
        expect(
          layout.pageWidth,
          `${viewport.width}px ${colorScheme} layout overflow`,
        ).toBeLessThanOrEqual(layout.viewportWidth);
      }
    }
    expect(timelineRequests).toEqual([]);
  } finally {
    await context.close();
  }
});

test("a real Admin sees the same range picker over the existing run loader", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool = createOwnerPool();
  const users = await createUsers(pool, ["admin"]);
  const context = await createUserContext(browser, users[0]);
  const page = await context.newPage();
  const timelineRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/admin/maintenance-timeline") {
      timelineRequests.push(request.url());
    }
  });

  try {
    await page.goto(`${appBaseURL}/admin/maintenance`);
    await expect(
      page.getByRole("heading", { name: "Maintenance History" }),
    ).toBeVisible();
    await expect(page.getByText("Workflow execution timeline")).toBeVisible();
    const rangePicker = page.getByRole("combobox", {
      name: "Workflow timeline range",
    });
    await expect(rangePicker).toHaveValue("30d");
    await expect(page.getByRole("textbox", { name: "From" })).toHaveCount(0);
    await rangePicker.selectOption("12m");
    await expect(page.getByText(/monthly buckets/)).toBeVisible();
    await expect(page.getByText(/latest 10 loaded runs per workflow/)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Run outcomes" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recorded Rollbacks" }),
    ).toBeVisible();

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
    expect(timelineRequests).toEqual([]);
  } finally {
    await context.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
