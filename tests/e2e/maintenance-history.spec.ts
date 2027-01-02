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

async function selectRangeOption(
  page: import("@playwright/test").Page,
  option: string,
) {
  await page.getByRole("combobox", {
    name: "Workflow timeline range",
  }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function selectCalendarDate(
  page: import("@playwright/test").Page,
  fieldName: string,
  targetDate: string,
) {
  const field = page.getByRole("button", { name: fieldName, exact: true });
  const displayedDate = (await field.innerText()).trim();
  const startDate = displayedDate.split("-").reverse().join("-");
  await field.click();
  const monthOffset = (date: string) => {
    const [year, month] = date.split("-").map(Number);
    return year * 12 + month - 1;
  };
  const difference = monthOffset(targetDate) - monthOffset(startDate);
  const datePopover = page.locator(
    '[data-slot="popover-content"][data-state="open"]',
  );
  const viewport = page.viewportSize();
  const bounds = await datePopover.boundingBox();
  expect(bounds).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport!.width);
  const calendar = datePopover.locator('[data-slot="calendar"]');
  const navigation = calendar.getByRole("button", {
    name: difference < 0 ? "Go to the Previous Month" : "Go to the Next Month",
    exact: true,
  });
  for (let index = 0; index < Math.abs(difference); index += 1) {
    await navigation.click();
  }
  const dateToken = await page.evaluate((date) => {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString();
  }, targetDate);
  await calendar
    .locator(`button[data-day="${dateToken}"]`)
    .click();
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
    await expect(rangePicker).toHaveText("Last 30 days");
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

    await selectRangeOption(page, "Last 7 days");
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await selectRangeOption(page, "Last 12 months");
    await expect(page.getByText(/monthly buckets/)).toBeVisible();

    await selectRangeOption(page, "Custom");
    const from = page.getByRole("button", { name: "From", exact: true });
    await expect(from).toBeVisible();
    const olderDate = addDays(today, -400);
    await selectCalendarDate(page, "From", olderDate);
    await selectCalendarDate(page, "To", olderDate);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await expect(
      page.getByText(/No workflow runs were recorded in this range/),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: /Workflow run outcomes/ }),
    ).toHaveCount(0);

    await selectRangeOption(page, "Custom");
    const mixedOutcomeDate = addDays(today, -1);
    await selectCalendarDate(page, "From", mixedOutcomeDate);
    await selectCalendarDate(page, "To", mixedOutcomeDate);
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
        const fromPicker = page.getByRole("button", {
          name: "From",
          exact: true,
        });
        await fromPicker.click();
        const datePopover = page.locator(
          '[data-slot="popover-content"][data-state="open"]',
        );
        const popoverBounds = await datePopover.boundingBox();
        expect(popoverBounds).not.toBeNull();
        expect(popoverBounds!.x).toBeGreaterThanOrEqual(0);
        expect(popoverBounds!.x + popoverBounds!.width).toBeLessThanOrEqual(
          viewport.width,
        );
        await page.keyboard.press("Escape");
        await expect(fromPicker).toBeFocused();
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
    await expect(rangePicker).toHaveText("Last 30 days");
    await expect(page.getByRole("textbox", { name: "From" })).toHaveCount(0);
    await selectRangeOption(page, "Last 12 months");
    await expect(page.getByText(/monthly buckets/)).toBeVisible();
    await expect(page.getByText(/latest 10 loaded runs per workflow/)).toBeVisible();
    const historyCards = page.locator('[data-slot="card"]').filter({
      has: page.getByText("Latest 10 runs from the main branch.", { exact: true }),
    });
    await expect(historyCards).toHaveCount(2);
    const workflowStates = [];
    for (const title of ["Backups", "Cleanups"]) {
      const card = historyCards.filter({
        has: page.getByText(title, { exact: true }),
      });
      await expect(card).toBeVisible();
      const rowCount = await card.locator("tbody tr").count();
      expect(rowCount).toBeLessThanOrEqual(10);
      const chart = page.getByRole("img", {
        name: new RegExp(`^${title} run outcomes:`),
      });
      if (rowCount > 0) {
        await expect(chart).toBeVisible();
        await expect(chart).toHaveAccessibleName(
          new RegExp(`across ${rowCount} runs?$`),
        );
      } else {
        await expect(chart).toHaveCount(0);
        await expect(
          card.getByText("No runs are available for this workflow.", { exact: true })
            .or(card.getByRole("status").filter({
              hasText: "GitHub Actions history is unavailable right now.",
            })),
        ).toBeVisible();
      }
      workflowStates.push({ workflow: title, rows: rowCount });
    }
    const outcomesHeading = page.getByRole("heading", { name: "Run outcomes" });
    if (workflowStates.some(({ rows }) => rows > 0)) {
      await expect(outcomesHeading).toBeVisible();
    } else {
      await expect(outcomesHeading).toHaveCount(0);
    }
    console.info("MAINTENANCE_HISTORY_INPUT_STATE", JSON.stringify(workflowStates));
    await expect(
      page.getByRole("heading", { name: "Recorded Rollbacks" }),
    ).toBeVisible();
    await selectRangeOption(page, "Custom");
    await page.getByRole("button", { name: "From", exact: true }).click();
    await page
      .locator('[data-slot="popover-content"][data-state="open"]')
      .getByRole("button", { name: "Today", exact: true })
      .click();
    await page.getByRole("button", { name: "To", exact: true }).click();
    await page
      .locator('[data-slot="popover-content"][data-state="open"]')
      .getByRole("button", { name: "Today", exact: true })
      .click();
    await page.getByRole("button", { name: "Apply", exact: true }).click();

    for (const viewport of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const fromPicker = page.getByRole("button", {
          name: "From",
          exact: true,
        });
        await fromPicker.click();
        const datePopover = page.locator(
          '[data-slot="popover-content"][data-state="open"]',
        );
        const popoverBounds = await datePopover.boundingBox();
        expect(popoverBounds).not.toBeNull();
        expect(popoverBounds!.x).toBeGreaterThanOrEqual(0);
        expect(popoverBounds!.x + popoverBounds!.width).toBeLessThanOrEqual(
          viewport.width,
        );
        await page.keyboard.press("Escape");
        await expect(fromPicker).toBeFocused();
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
