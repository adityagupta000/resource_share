import { randomUUID } from "crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import type { Pool } from "pg";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
  type Phase08User,
} from "./phase08-fixture";

test.describe("Dashboard data and navigation", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let student: Phase08User;
  let studentContext: BrowserContext;
  let activityTitles: { open: string; inProgress: string };
  let resourceTag: string;
  let finalResourceTitle: string;
  let lostItemTag: string;
  let finalLostItemTitle: string;

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool);
    [student] = users;
    studentContext = await createUserContext(browser, student);

    const id = randomUUID();
    const completedTitles = Array.from(
      { length: 5 },
      (_, index) => `Phase 09 completed ${id} ${index + 1}`,
    );
    activityTitles = {
      open: `Phase 09 open deadline ${id}`,
      inProgress: `Phase 09 in-progress task ${id}`,
    };

    for (const [index, title] of completedTitles.entries()) {
      await pool.query(
        `INSERT INTO public.assignments
         (user_id, title, subject, due_date, status, created_at)
         VALUES ($1, $2, 'Phase 09', NOW() - ($3 * INTERVAL '1 day'),
                 'completed', NOW() - ($4 * INTERVAL '1 minute'))`,
        [student.id, title, 10 + index, 5 - index],
      );
    }

    await pool.query(
      `INSERT INTO public.assignments
       (user_id, title, subject, due_date, status, created_at)
       VALUES ($1, $2, 'Phase 09', NOW() + INTERVAL '1 day',
               'pending', NOW() - INTERVAL '2 minutes'),
              ($1, $3, 'Phase 09', NOW() + INTERVAL '2 days',
               'in-progress', NOW() - INTERVAL '1 minute')`,
      [student.id, activityTitles.open, activityTitles.inProgress],
    );

    resourceTag = `phase09-${id}`;
    finalResourceTitle = `${resourceTag} record 101`;
    await pool.query(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name,
        file_size, file_type, uploaded_by, verified, created_at)
       SELECT $1 || ' record ' || seq,
              'Synthetic pagination fixture',
              'notes',
              'Phase 09',
              'https://example.test/phase09-demo.pdf',
              'phase09-demo.pdf',
              100,
              'application/pdf',
              $2,
              false,
              NOW() - (seq * INTERVAL '1 minute')
       FROM generate_series(1, 101) AS series(seq)`,
      [resourceTag, student.id],
    );

    lostItemTag = `phase09-lost-${id}`;
    finalLostItemTitle = `${lostItemTag} record 13`;
    await pool.query(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location, status, created_at)
       SELECT $1,
              $2 || ' record ' || seq,
              'Synthetic pagination fixture',
              'other',
              'Test campus',
              'lost',
              NOW() - (seq * INTERVAL '1 minute')
       FROM generate_series(1, 13) AS series(seq)`,
      [student.id, lostItemTag],
    );
  });

  test.afterAll(async () => {
    await studentContext?.close();
    if (pool) {
      try {
        if (student) {
          await pool.query(
            "DELETE FROM public.assignments WHERE user_id = $1",
            [student.id],
          );
          await pool.query("DELETE FROM public.resources WHERE uploaded_by = $1", [
            student.id,
          ]);
          await pool.query("DELETE FROM public.lost_items WHERE user_id = $1", [
            student.id,
          ]);
        }
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("counts all assignment states and keeps the next open deadline visible", async () => {
    const page = await studentContext.newPage();
    try {
      await page.goto(`${appBaseURL}/dashboard`);
      await expect(page.getByText("Total Completed")).toBeVisible();
      await expect(page.getByText("5", { exact: true })).toHaveCount(2);
      await expect(page.getByText("71%", { exact: true })).toHaveCount(2);
      await expect(page.getByText("Open Assignments")).toBeVisible();
      await expect(
        page.getByText(activityTitles.open, { exact: true }),
      ).toHaveCount(2);
      await expect(
        page.getByText(activityTitles.inProgress, { exact: true }),
      ).toHaveCount(2);
    } finally {
      await page.close();
    }
  });

  test("search and pagination reach a resource beyond the first 100 rows", async () => {
    const page = await studentContext.newPage();
    try {
      await page.goto(
        `${appBaseURL}/resources?search=${encodeURIComponent(resourceTag)}&page=9&pageSize=12`,
      );
      await expect(
        page.getByRole("heading", { name: finalResourceTitle }),
      ).toBeVisible();
      await expect(
        page.getByText("Showing 97 to 101 of 101 resources"),
      ).toBeVisible();

      await page.getByRole("link", { name: "Previous" }).click();
      await expect(page).toHaveURL(/page=8/);
      await expect(
        page.getByRole("heading", { name: finalResourceTitle }),
      ).toHaveCount(0);
    } finally {
      await page.close();
    }
  });

  test("lost-item filters and pagination show records beyond the first page", async () => {
    const page = await studentContext.newPage();
    try {
      await page.goto(`${appBaseURL}/lost-and-found`);
      await page.getByPlaceholder("Search items...").fill(lostItemTag);
      await expect(page).toHaveURL(/search=phase09-lost-/);
      await expect(
        page.getByRole("heading", { name: finalLostItemTitle }),
      ).toHaveCount(0);

      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Lost" }).click();
      await expect(page).toHaveURL(/status=lost/);

      await page.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Other" }).click();
      await expect(page).toHaveURL(/category=other/);

      await page.getByRole("link", { name: "Next" }).click();
      await expect(
        page.getByRole("heading", { name: finalLostItemTitle }),
      ).toBeVisible();
      await expect(page.getByText("Showing 13 to 13 of 13 items")).toBeVisible();
    } finally {
      await page.close();
    }
  });

  test("mobile navigation exposes and follows the required menu links", async () => {
    const page = await studentContext.newPage();
    try {
      await page.setViewportSize({ width: 375, height: 667 });
      await page.goto(`${appBaseURL}/dashboard`);

      const openMenu = page.getByRole("button", { name: "Open menu" });
      await expect(openMenu).toBeVisible();
      await page.evaluate(() => {
        localStorage.removeItem("campusconnect:sidebar-toggle-position");
      });
      await page.reload();
      const defaultPosition = await openMenu.boundingBox();
      expect(defaultPosition).not.toBeNull();

      await page.evaluate(() => {
        document.body.style.minHeight = "1800px";
        window.scrollTo(0, 500);
      });
      await expect
        .poll(async () => (await openMenu.boundingBox())?.y)
        .toBeCloseTo(defaultPosition!.y, 0);

      const startX = defaultPosition!.x + defaultPosition!.width / 2;
      const startY = defaultPosition!.y + defaultPosition!.height / 2;
      const targetPosition = { x: 120, y: 120 };
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(
        targetPosition.x + defaultPosition!.width / 2,
        targetPosition.y + defaultPosition!.height / 2,
        { steps: 8 },
      );
      await page.mouse.up();
      const movedPosition = await openMenu.boundingBox();
      expect(movedPosition?.x).toBeCloseTo(targetPosition.x, 0);
      expect(movedPosition?.y).toBeCloseTo(targetPosition.y, 0);

      await page.evaluate(() => window.scrollTo(0, 900));
      const afterScrollPosition = await openMenu.boundingBox();
      expect(afterScrollPosition?.x).toBeCloseTo(movedPosition!.x, 0);
      expect(afterScrollPosition?.y).toBeCloseTo(movedPosition!.y, 0);

      await page.reload();
      const restoredPosition = await openMenu.boundingBox();
      expect(restoredPosition?.x).toBeCloseTo(movedPosition!.x, 0);
      expect(restoredPosition?.y).toBeCloseTo(movedPosition!.y, 0);
      await openMenu.click();

      const mobileSidebar = page.locator('aside[class*="md:hidden"]');
      const resourcesLink = mobileSidebar.getByRole("link", {
        name: "Resources",
      });
      await expect(resourcesLink).toBeVisible();
      await resourcesLink.click();
      await expect(page).toHaveURL(/\/resources$/);
    } finally {
      await page.close();
    }
  });
});
