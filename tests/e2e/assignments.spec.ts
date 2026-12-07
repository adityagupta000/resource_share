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

test.describe("Phase 08 assignments", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let student: Phase08User;
  let stranger: Phase08User;
  let studentContext: BrowserContext;
  let strangerContext: BrowserContext;
  let strangerAssignmentId = "";

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "student"]);
    [student, stranger] = users;
    studentContext = await createUserContext(browser, student);
    strangerContext = await createUserContext(browser, stranger);
    const inserted = await pool.query(
      `INSERT INTO public.assignments
       (user_id, title, due_date)
       VALUES ($1, $2, NOW() + INTERVAL '2 days')
       RETURNING id`,
      [stranger.id, `Phase 08 protected assignment ${randomUUID()}`],
    );
    strangerAssignmentId = inserted.rows[0].id;
  });

  test.afterAll(async () => {
    await studentContext?.close();
    await strangerContext?.close();
    if (pool) {
      try {
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("creates, updates, completes, and deletes an assignment through the UI", async () => {
    const page = await studentContext.newPage();
    const title = `Phase 08 assignment ${Date.now()}`;
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${appBaseURL}/assignments/create`);
      const dueDateField = page.getByLabel("Due Date");
      const dueTimeField = page.getByLabel("Due Time");
      const priorityField = page.getByRole("combobox", { name: "Priority" });
      const desktopFieldBounds = await Promise.all(
        [dueDateField, dueTimeField, priorityField].map((field) =>
          field.boundingBox(),
        ),
      );
      expect(desktopFieldBounds.every(Boolean)).toBe(true);
      expect(
        Math.max(...desktopFieldBounds.map((bounds) => bounds?.y ?? 0)) -
          Math.min(...desktopFieldBounds.map((bounds) => bounds?.y ?? 0)),
      ).toBeLessThan(5);

      await page.setViewportSize({ width: 390, height: 844 });
      const mobileFieldBounds = await Promise.all(
        [dueDateField, dueTimeField, priorityField].map((field) =>
          field.boundingBox(),
        ),
      );
      expect(mobileFieldBounds.every(Boolean)).toBe(true);
      expect(mobileFieldBounds[0]!.y).toBeLessThan(mobileFieldBounds[1]!.y);
      expect(mobileFieldBounds[1]!.y).toBeLessThan(mobileFieldBounds[2]!.y);
      const mobileWidth = await page.evaluate(
        () => document.documentElement.clientWidth,
      );
      const fieldWidths = mobileFieldBounds.map((bounds) => bounds!.width);
      expect(fieldWidths.every((width) => width <= mobileWidth)).toBe(true);

      await page.getByLabel("Title").fill(title);
      await page.getByLabel("Subject (optional)").fill("Release checks");
      await page
        .getByLabel("Description (optional)")
        .fill("Verify assignment persistence and server-owned completion time.");
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 2);
      const localDueDate = [
        dueDate.getFullYear(),
        String(dueDate.getMonth() + 1).padStart(2, "0"),
        String(dueDate.getDate()).padStart(2, "0"),
      ].join("-");
      await page
        .getByLabel("Due Date")
        .fill(localDueDate);
      await page.getByRole("combobox").click();
      await page.getByRole("option", { name: "High" }).click();
      await page.getByRole("button", { name: "Add Assignment" }).click();

      await expect(page).toHaveURL(/\/assignments$/);
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      const created = await pool.query(
        "SELECT id, status, completed_at FROM public.assignments WHERE user_id = $1 AND title = $2",
        [student.id, title],
      );
      expect(created.rowCount).toBe(1);
      const assignmentId = created.rows[0].id as string;

      await page.getByRole("button", { name: "Mark assignment complete" }).click();
      await expect(page.getByText("completed", { exact: true })).toBeVisible();
      let persisted = await pool.query(
        "SELECT status, completed_at FROM public.assignments WHERE id = $1",
        [assignmentId],
      );
      expect(persisted.rows[0].status).toBe("completed");
      expect(persisted.rows[0].completed_at).toBeTruthy();

      await page.getByRole("button", { name: `Actions for ${title}` }).click();
      await page.getByRole("menuitem", { name: "Mark as In Progress" }).click();
      await expect(page.getByText("in progress", { exact: true })).toBeVisible();
      persisted = await pool.query(
        "SELECT status, completed_at FROM public.assignments WHERE id = $1",
        [assignmentId],
      );
      expect(persisted.rows[0]).toEqual({
        status: "in-progress",
        completed_at: null,
      });

      await page.reload();
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: `Actions for ${title}` }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      const deleted = await pool.query(
        "SELECT id FROM public.assignments WHERE id = $1",
        [assignmentId],
      );
      expect(deleted.rowCount).toBe(0);
    } finally {
      await page.close();
    }
  });

  test("uses the browser's local day for the deadline minimum and submits local time as UTC", async ({
    browser,
  }) => {
    const title = `Phase 08 timezone assignment ${randomUUID()}`;
    const contexts: BrowserContext[] = [];

    try {
      const storageState = await studentContext.storageState();
      const openAt = async (timezoneId: string, time: string) => {
        const context = await browser.newContext({
          baseURL: appBaseURL,
          storageState,
          timezoneId,
        });
        contexts.push(context);

        const page = await context.newPage();
        await page.clock.install({ time: new Date(time) });
        await page.goto(`${appBaseURL}/assignments/create`);
        return page;
      };

      const losAngelesPage = await openAt(
        "America/Los_Angeles",
        "2026-12-05T03:00:00.000Z",
      );
      await expect(losAngelesPage.getByLabel("Due Date")).toHaveAttribute(
        "min",
        "2026-12-04",
      );

      const kolkataPage = await openAt(
        "Asia/Kolkata",
        "2026-12-04T19:00:00.000Z",
      );
      const dueDate = kolkataPage.getByLabel("Due Date");
      await expect(dueDate).toHaveAttribute("min", "2026-12-05");
      await expect(kolkataPage.getByLabel("Due Time")).toHaveValue("23:59");
      await kolkataPage.getByLabel("Title").fill(title);
      await dueDate.fill("2026-12-05");

      const createRequestPromise = kolkataPage.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/assignments",
      );
      const createResponsePromise = kolkataPage.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/assignments",
      );
      await kolkataPage
        .getByRole("button", { name: "Add Assignment" })
        .click();

      const createRequest = await createRequestPromise;
      expect(createRequest.postDataJSON()).toMatchObject({
        title,
        due_date: "2026-12-05T18:29:00.000Z",
      });
      expect((await createResponsePromise).status()).toBe(201);
      await expect(kolkataPage).toHaveURL(/\/assignments$/);
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
      await pool.query(
        "DELETE FROM public.assignments WHERE user_id = $1 AND title = $2",
        [student.id, title],
      );
    }
  });

  test("denies another student from updating or deleting an assignment", async () => {
    const cookies = await studentContext.cookies();
    const csrfToken = cookies.find((cookie) => cookie.name === "csrf_token")?.value;
    if (!csrfToken) {
      throw new Error("Phase 08 test context has no CSRF cookie.");
    }

    const update = await studentContext.request.patch(
      `${appBaseURL}/api/assignments/${strangerAssignmentId}`,
      {
        headers: { "x-csrf-token": csrfToken },
        data: { status: "completed" },
      },
    );
    expect(update.status()).toBe(404);

    const deletion = await studentContext.request.delete(
      `${appBaseURL}/api/assignments/${strangerAssignmentId}`,
      { headers: { "x-csrf-token": csrfToken } },
    );
    expect(deletion.status()).toBe(404);
    const persisted = await pool.query(
      "SELECT status FROM public.assignments WHERE id = $1",
      [strangerAssignmentId],
    );
    expect(persisted.rows[0].status).toBe("pending");
  });
});
