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

test.describe("Phase 08 feedback and profile journeys", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let studentContext: BrowserContext;
  let moderatorContext: BrowserContext;
  let student: Phase08User;
  let moderator: Phase08User;
  let duplicateRollNumber = "";

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "moderator"]);
    [student, moderator] = users;
    studentContext = await createUserContext(browser, student);
    moderatorContext = await createUserContext(browser, moderator);
  });

  test.afterAll(async () => {
    await studentContext?.close();
    await moderatorContext?.close();
    if (pool) {
      try {
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("submits feedback with subject and priority and persists it after reload", async () => {
    const page = await studentContext.newPage();
    const subject = `Phase 08 feedback ${Date.now()}`;
    try {
      await page.goto(`${appBaseURL}/feedback/create`);
      await page.getByLabel("Subject").fill(subject);
      await page
        .getByLabel("Description")
        .fill("A synthetic feedback report saved by the Phase 08 browser test.");
      await page.getByLabel("Priority").click();
      await page.getByRole("option", { name: "High" }).click();
      await page.getByRole("button", { name: "Submit Feedback" }).click();

      await expect(page).toHaveURL(/\/feedback$/);
      await page.reload();
      await expect(page.getByRole("heading", { name: subject })).toBeVisible();
      await expect(page.getByText("high", { exact: true })).toBeVisible();

      const saved = await pool.query(
        `SELECT subject, priority, user_id
         FROM public.feedback WHERE subject = $1`,
        [subject],
      );
      expect(saved.rows).toEqual([
        { subject, priority: "high", user_id: student.id },
      ]);
    } finally {
      await page.close();
    }
  });

  test("retains the feedback draft and does not navigate when the database rejects it", async () => {
    const page = await studentContext.newPage();
    const subject = `Phase08 forced DB failure ${Date.now()}`;
    await pool.query(`
      CREATE OR REPLACE FUNCTION public.phase08_reject_feedback()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.subject LIKE 'Phase08 forced DB failure %' THEN
          RAISE EXCEPTION 'synthetic Phase 08 database failure';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER phase08_reject_feedback
      BEFORE INSERT ON public.feedback
      FOR EACH ROW EXECUTE FUNCTION public.phase08_reject_feedback();
    `);

    try {
      await page.goto(`${appBaseURL}/feedback/create`);
      await page.getByLabel("Subject").fill(subject);
      await page
        .getByLabel("Description")
        .fill("A synthetic request that the disposable database rejects.");
      await page.getByRole("button", { name: "Submit Feedback" }).click();

      await expect(page).toHaveURL(/\/feedback\/create$/);
      await expect(
        page.getByText("Failed to create feedback", { exact: true }),
      ).toBeVisible();
      await expect(page.getByLabel("Subject")).toHaveValue(subject);
      const saved = await pool.query(
        "SELECT id FROM public.feedback WHERE subject = $1",
        [subject],
      );
      expect(saved.rowCount).toBe(0);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS phase08_reject_feedback ON public.feedback");
      await pool.query("DROP FUNCTION IF EXISTS public.phase08_reject_feedback()");
      await page.close();
    }
  });

  test("persists profile edits after a full reload", async () => {
    const page = await studentContext.newPage();
    const updatedName = `Phase 08 profile ${Date.now()}`;
    const rollNumber = `P08-${Date.now()}`;
    try {
      await page.goto(`${appBaseURL}/profile`);
      await page.getByLabel("Full Name").fill(updatedName);
      await page.getByLabel("Roll Number").fill(rollNumber);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByText("Profile updated successfully.")).toBeVisible();

      await page.reload();
      await expect(page.getByLabel("Full Name")).toHaveValue(updatedName);
      await expect(page.getByLabel("Roll Number")).toHaveValue(rollNumber);
      const saved = await pool.query(
        "SELECT name, roll_number FROM public.profiles WHERE id = $1",
        [student.id],
      );
      expect(saved.rows[0]).toEqual({
        name: updatedName,
        roll_number: rollNumber,
      });
      duplicateRollNumber = rollNumber;
    } finally {
      await page.close();
    }
  });

  test("rejects a duplicate roll number without changing the saved profile", async () => {
    const page = await studentContext.newPage();
    const conflictingRoll = `P08-CONFLICT-${Date.now()}`;
    await pool.query(
      "UPDATE public.profiles SET roll_number = $1 WHERE id = $2",
      [conflictingRoll, moderator.id],
    );
    try {
      await page.goto(`${appBaseURL}/profile`);
      await page.getByLabel("Roll Number").fill(conflictingRoll);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(
        page.getByText("Roll number is already in use", { exact: true }),
      ).toBeVisible();
      const saved = await pool.query(
        "SELECT roll_number FROM public.profiles WHERE id = $1",
        [student.id],
      );
      expect(saved.rows[0].roll_number).toBe(duplicateRollNumber);
    } finally {
      await page.close();
    }
  });

  test("moderators cannot open the student feedback form", async () => {
    const page = await moderatorContext.newPage();
    try {
      await page.goto(`${appBaseURL}/feedback/create`);
      await expect(page).toHaveURL(/\/admin$/);
      await expect(
        page.getByRole("heading", { name: "Submit Feedback" }),
      ).toHaveCount(0);
    } finally {
      await page.close();
    }
  });
});
