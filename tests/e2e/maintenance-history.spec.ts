import { expect, test } from "@playwright/test";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

test("Admin preview filters its fictional runs without loading live history", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",
    hasTouch: true,
    viewport: { width: 375, height: 812 },
  });
  const page = await context.newPage();
  const timelineRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/admin/maintenance-timeline") {
      timelineRequests.push(request.url());
    }
  });

  try {
    await page.goto("/auth/login");
    await page.getByRole("button", { name: "Admin preview" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto("/admin/maintenance");

    await expect(page.getByText("Workflow execution timeline")).toBeVisible();
    const rangePicker = page.getByRole("combobox", {
      name: "Workflow timeline range",
    });
    await expect(rangePicker).toHaveValue("30d");
    await expect(page.getByRole("textbox", { name: "From" })).toHaveCount(0);

    await rangePicker.selectOption("7d");
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await rangePicker.selectOption("12m");
    await expect(page.getByText(/monthly buckets/)).toBeVisible();

    await rangePicker.selectOption("custom");
    const from = page.getByRole("textbox", { name: "From" });
    const to = page.getByRole("textbox", { name: "To" });
    await expect(from).toBeVisible();
    await from.fill("2026-01-15");
    await to.fill("2026-01-16");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/daily buckets/)).toBeVisible();
    await expect(page.getByText(/4 loaded runs in this range/)).toBeVisible();
    await expect(
      page.getByText(/latest 10 loaded runs per workflow/),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: /Workflow run outcomes/ }),
    ).toHaveCount(0);

    await page.getByText("View accessible data table").click();
    const table = page.getByRole("table", {
      name: /Workflow run outcomes by daily bucket/,
    });
    await expect(table).toBeVisible();
    await expect(table.locator("tbody tr")).toHaveCount(4);
    const rows = await table.locator("tbody tr").evaluateAll((elements) =>
      elements.map((row) =>
        Array.from(row.querySelectorAll("th, td")).map((cell) =>
          cell.textContent?.trim(),
        ),
      ),
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(["Backups", "2", "0"]),
        expect.arrayContaining(["Cleanups", "0", "0", "1"]),
      ]),
    );

    const bar = page.locator(".recharts-bar-rectangle rect").first();
    await expect(bar).toBeVisible();
    const bounds = await bar.boundingBox();
    expect(bounds).not.toBeNull();
    if (bounds) {
      await page.touchscreen.tap(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2,
      );
      await expect(page.getByRole("status").filter({ hasText: /IST/ })).toBeVisible();
    }

    await page.getByRole("combobox", { name: "Workflow timeline range" }).selectOption("custom");
    await from.fill("2026-01-14");
    await to.fill("2026-01-14");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/No loaded workflow runs match this range/)).toBeVisible();
    await expect(page.getByText(/Jan 15, 2026/)).toBeVisible();

    await page.getByRole("combobox", { name: "Workflow timeline range" }).selectOption("custom");
    await from.fill("2026-01-15");
    await to.fill("2026-01-16");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.locator(".recharts-bar-rectangle rect").first()).toBeVisible();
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
    await expect(page.getByText("Run outcomes")).toBeVisible();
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
