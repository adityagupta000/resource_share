import { expect, test } from "@playwright/test";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

test("Admin preview Lost & Found cards do not load thumbnails when filtered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const fileRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/files/")) {
      fileRequests.push(request.url());
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Admin preview" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin?tab=lost-found");
  await expect(
    page.getByRole("heading", { name: "Lost & Found Management" }),
  ).toBeVisible();

  const bottleCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "Blue water bottle" })
    .first();
  await expect(bottleCard).toBeVisible();
  await expect(bottleCard.locator("img")).toHaveCount(0);
  const calculatorCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "Found calculator" })
    .first();
  await expect(calculatorCard).toBeVisible();
  await expect(calculatorCard.locator("img")).toHaveCount(0);
  const title = bottleCard.getByRole("heading", {
    name: "Blue water bottle",
  });
  const status = bottleCard.getByText("lost", { exact: true });
  const category = bottleCard.getByText("Bottle", { exact: true });
  const titleBounds = await title.boundingBox();
  const statusBounds = await status.boundingBox();
  const categoryBounds = await category.boundingBox();
  expect(titleBounds).not.toBeNull();
  expect(statusBounds).not.toBeNull();
  expect(categoryBounds).not.toBeNull();
  expect(Math.abs(titleBounds!.y - statusBounds!.y)).toBeLessThan(12);
  expect(Math.abs(titleBounds!.y - categoryBounds!.y)).toBeLessThan(12);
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
  await page
    .getByPlaceholder("Search the latest 50 items by title, description, or location...")
    .fill("calculator");
  await expect(page.getByText("Found calculator")).toBeVisible();
  await expect(page.getByText("Blue water bottle")).toHaveCount(0);
  expect(fileRequests).toEqual([]);
});

test("real Admin Lost & Found cards omit image requests and wrap long metadata", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool = createOwnerPool();
  const users = await createUsers(pool, ["admin"]);
  const longTitle = `Lost item ${"X".repeat(180)}`;
  const imageId = "33333333-3333-4333-8333-333333333333";
  await pool.query(
    `INSERT INTO public.lost_items
       (user_id, title, description, category, location, item_image_url,
        status, reward_offered)
     VALUES ($1, $2, $3, $4, $5, $6, 'found', $7)`,
    [
      users[0].id,
      longTitle,
      "A synthetic lost item used to verify the admin list layout.",
      "Electronics",
      `North Campus · ${"Library entrance · ".repeat(8)}`,
      `/api/files/${imageId}`,
      `Reward · ${"Campus credit · ".repeat(8)}`,
    ],
  );
  const context = await createUserContext(browser, users[0]);
  const page = await context.newPage();
  const fileRequests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname.startsWith("/api/files/")
    ) {
      fileRequests.push(request.url());
    }
  });

  try {
    await page.goto(`${appBaseURL}/admin?tab=lost-found`);
    const itemCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: longTitle })
      .first();
    await expect(itemCard).toBeVisible();
    await expect(itemCard.locator("img")).toHaveCount(0);
    await expect(itemCard.getByText("found", { exact: true })).toBeVisible();
    await expect(itemCard.getByText("Electronics", { exact: true })).toBeVisible();

    await page
      .getByPlaceholder(
        "Search the latest 50 items by title, description, or location...",
      )
      .fill("North Campus");
    await expect(itemCard).toBeVisible();
    expect(fileRequests).toEqual([]);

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
    expect(fileRequests).toEqual([]);
  } finally {
    await context.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
