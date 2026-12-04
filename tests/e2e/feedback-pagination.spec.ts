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

test.describe("Feedback pagination", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  const pageSize = 20;
  const filteredRows = 123;
  const syntheticDescription =
    "Synthetic disposable feedback payload. ".repeat(28);
  let pool: Pool;
  let users: Phase08User[] = [];
  let moderatorContext: BrowserContext;
  let studentContext: BrowserContext;
  let student: Phase08User;
  let peer: Phase08User;
  let feedbackIds: string[] = [];

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "student", "moderator"]);
    [student, peer] = users;
    moderatorContext = await createUserContext(browser, users[2]);
    studentContext = await createUserContext(browser, student);

    const records = Array.from({ length: 160 }, (_, index) => {
      const sequence = index + 1;
      const isFiltered = sequence <= filteredRows;
      return {
        userId: sequence % 2 === 0 ? student.id : peer.id,
        type: isFiltered ? "bug" : "feature",
        subject: `Synthetic pagination feedback ${String(sequence).padStart(3, "0")}`,
        description: syntheticDescription,
        priority: "medium",
        status: isFiltered ? "open" : "resolved",
      };
    });
    const values: unknown[] = [];
    const placeholders = records.map((record, index) => {
      const start = index * 6;
      values.push(
        record.userId,
        record.type,
        record.subject,
        record.description,
        record.priority,
        record.status,
      );
      return `($${start + 1}, $${start + 2}, $${start + 3}, $${start + 4}, $${start + 5}, $${start + 6}, '2026-01-15T12:00:00Z'::timestamptz)`;
    });
    const result = await pool.query<{ id: string }>(
      `INSERT INTO public.feedback
         (user_id, type, subject, description, priority, status, created_at)
       VALUES ${placeholders.join(", ")}
       RETURNING id`,
      values,
    );
    feedbackIds = result.rows.map(({ id }) => id);
  });

  test.afterAll(async () => {
    await moderatorContext?.close();
    await studentContext?.close();
    if (pool) {
      try {
        if (feedbackIds.length > 0) {
          await pool.query(
            "DELETE FROM public.feedback WHERE id = ANY($1::uuid[])",
            [feedbackIds],
          );
        }
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("bounds filtered results and keeps role-scoped totals across live inserts", async () => {
    const page = await moderatorContext.newPage();
    try {
      const response = await page.goto(
        `${appBaseURL}/feedback?type=bug&status=open&page=1`,
      );
      expect(response).not.toBeNull();
      const responseBytes = (await response!.body()).byteLength;
      const subjects = await page
        .getByRole("heading", { level: 3 })
        .allTextContents();
      const expectedFirstPage = await pool.query<{ subject: string }>(
        `SELECT subject FROM public.feedback
         WHERE type = 'bug' AND status = 'open'
         ORDER BY created_at DESC, id ASC
         LIMIT $1`,
        [pageSize],
      );

      expect(subjects).toEqual(
        expectedFirstPage.rows.map(({ subject }) => subject),
      );
      expect(subjects).toHaveLength(pageSize);
      await expect(
        page.getByText("Showing 1 to 20 of 123 feedback entries"),
      ).toBeVisible();
      expect(responseBytes).toBeLessThan(350_000);
      console.log(
        `DISPOSABLE_FEEDBACK_PAGE rows=${subjects.length} total=${filteredRows} responseBytes=${responseBytes}`,
      );

      await page.getByRole("link", { name: "Next page" }).click();
      await expect(page).toHaveURL(/page=2/);
      await expect(
        page.getByText("Showing 21 to 40 of 123 feedback entries"),
      ).toBeVisible();
      await page.getByRole("link", { name: "Previous page" }).click();
      await expect(page).toHaveURL(/page=1/);
      await page.goBack();
      await expect(page).toHaveURL(/page=2/);

      await page.getByRole("link", { name: "Last page" }).click();
      await expect(page).toHaveURL(/page=7/);
      const expectedLastPage = await pool.query<{ subject: string }>(
        `SELECT subject FROM public.feedback
         WHERE type = 'bug' AND status = 'open'
         ORDER BY created_at DESC, id ASC
         OFFSET 120`,
      );
      expect(
        await page.getByRole("heading", { level: 3 }).allTextContents(),
      ).toEqual(expectedLastPage.rows.map(({ subject }) => subject));
      await expect(
        page.getByText("Showing 121 to 123 of 123 feedback entries"),
      ).toBeVisible();

      await page.goto(
        `${appBaseURL}/feedback?type=bug&status=open&page=999`,
      );
      await expect(page.getByText("Page 7 of 7")).toBeVisible();
      expect(
        await page.getByRole("heading", { level: 3 }).allTextContents(),
      ).toEqual(expectedLastPage.rows.map(({ subject }) => subject));

      await page.goto(
        `${appBaseURL}/feedback?type=bug&status=open&page=7`,
      );
      await page.getByRole("combobox").nth(1).click();
      await page.getByRole("option", { name: "Resolved" }).click();
      await expect(page).toHaveURL(/type=bug&status=resolved/);
      expect(
        await page.evaluate(() => new URL(window.location.href).searchParams.has("page")),
      ).toBe(false);
      await expect(page.getByText("No feedback found.")).toBeVisible();

      const insertedBetweenReads = await pool.query<{ id: string }>(
        `INSERT INTO public.feedback
           (user_id, type, subject, description, priority, status, created_at)
           VALUES ($1, 'bug', $2, $3, 'medium', 'open', '2025-01-15T12:00:00Z')
           RETURNING id`,
        [
          peer.id,
          "Synthetic pagination feedback inserted between reads",
          syntheticDescription,
        ],
      );
      feedbackIds.push(insertedBetweenReads.rows[0].id);
      await page.goto(
        `${appBaseURL}/feedback?type=bug&status=open&page=7`,
      );
      await expect(
        page.getByText("Showing 121 to 124 of 124 feedback entries"),
      ).toBeVisible();
      const expectedAfterInsert = await pool.query<{ subject: string }>(
        `SELECT subject FROM public.feedback
         WHERE type = 'bug' AND status = 'open'
         ORDER BY created_at DESC, id ASC
         OFFSET 120`,
      );
      expect(
        await page.getByRole("heading", { level: 3 }).allTextContents(),
      ).toEqual(expectedAfterInsert.rows.map(({ subject }) => subject));

      await page.goto(
        `${appBaseURL}/feedback?type=feature&status=resolved&page=9`,
      );
      await expect(page.getByText("Page 2 of 2")).toBeVisible();
      await expect(
        page.getByText("Showing 21 to 37 of 37 feedback entries"),
      ).toBeVisible();
    } finally {
      await page.close();
    }

    const studentPage = await studentContext.newPage();
    try {
      await studentPage.goto(
        `${appBaseURL}/feedback?type=bug&status=open&page=1`,
      );
      const subjects = await studentPage
        .getByRole("heading", { level: 3 })
        .allTextContents();
      expect(subjects).toHaveLength(pageSize);
      expect(subjects.every((subject) => Number(subject.slice(-3)) % 2 === 0)).toBe(
        true,
      );
      await expect(
        studentPage.getByText("Showing 1 to 20 of 61 feedback entries"),
      ).toBeVisible();
      await studentPage.goto(`${appBaseURL}/feedback?type=report`);
      await expect(studentPage.getByText("No feedback found.")).toBeVisible();
    } finally {
      await studentPage.close();
    }
  });
});
