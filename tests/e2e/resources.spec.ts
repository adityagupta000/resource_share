import { randomUUID } from "crypto";
import { hash } from "argon2";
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

test.describe("Phase 08 resources and admin actions", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let student: Phase08User;
  let uploader: Phase08User;
  let admin: Phase08User;
  let studentContext: BrowserContext;
  let uploaderContext: BrowserContext;
  let adminContext: BrowserContext;
  let ratedResourceId = "";
  let pastUploaderResourceId = "";
  let adminResourceId = "";
  let lostItemId = "";
  let adminResourceTitle = "";
  let adminLostItemTitle = "";
  let ratedResourceTitle = "";
  const adminActionPassword = "Disposable-Admin-Action-456!";

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["student", "student", "admin"]);
    [student, uploader, admin] = users;
    await pool.query(
      "UPDATE auth.users SET encrypted_password = $2 WHERE id = $1",
      [admin.id, await hash("Disposable-Admin-Login-123!")],
    );
    await pool.query(
      `INSERT INTO auth.staff_action_credentials (user_id, password_hash)
       VALUES ($1, $2)`,
      [admin.id, await hash(adminActionPassword)],
    );
    studentContext = await createUserContext(browser, student);
    uploaderContext = await createUserContext(browser, uploader);
    adminContext = await createUserContext(browser, admin);

    const resource = async (
      title: string,
      uploadedBy: string | null = uploader.id,
    ) => {
      const result = await pool.query(
        `INSERT INTO public.resources
         (title, description, category, subject, file_url, file_name,
          file_size, file_type, uploaded_by, verified)
         VALUES ($1, $2, 'notes', 'Phase 08', 'https://example.test/demo.txt',
                 'demo.txt', 10, 'text/plain', $3, false)
         RETURNING id`,
        [title, "Synthetic resource for Phase 08 browser coverage.", uploadedBy],
      );
      return result.rows[0].id as string;
    };

    ratedResourceTitle = `Phase 08 rate ${randomUUID()}`;
    ratedResourceId = await resource(ratedResourceTitle);
    pastUploaderResourceId = await resource(
      `Phase 08 past uploader ${randomUUID()}`,
      null,
    );
    adminResourceTitle = `Phase 08 admin resource ${randomUUID()}`;
    adminResourceId = await resource(adminResourceTitle);
    adminLostItemTitle = `Phase 08 admin lost item ${randomUUID()}`;
    const lostItem = await pool.query(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location, status)
       VALUES ($1, $2, 'Synthetic lost item for admin action verification.',
               'other', 'Test campus', 'lost')
       RETURNING id`,
      [uploader.id, adminLostItemTitle],
    );
    lostItemId = lostItem.rows[0].id as string;
  });

  test.afterAll(async () => {
    await studentContext?.close();
    await uploaderContext?.close();
    await adminContext?.close();
    if (pool) {
      try {
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("creates and edits a rating while preserving its original timestamp", async () => {
    const page = await studentContext.newPage();
    const comment = `Phase 08 rating ${Date.now()}`;
    try {
      await page.goto(`${appBaseURL}/resources/${ratedResourceId}`);
      await expect(page).toHaveTitle(`${ratedResourceTitle} | CampusConnect`);
      await page.getByRole("tab", { name: /Reviews/ }).click();
      await page.getByRole("button", { name: "4 stars" }).click();
      await page.getByPlaceholder("Write a review (optional)...").fill(comment);
      await page.getByRole("button", { name: "Submit Review" }).click();

      await expect(
        page.getByRole("button", { name: "Update Review" }),
      ).toBeVisible();
      const created = await pool.query(
        `SELECT id, rating, comment, created_at
         FROM public.ratings WHERE resource_id = $1 AND user_id = $2`,
        [ratedResourceId, student.id],
      );
      expect(created.rowCount).toBe(1);
      expect(created.rows[0].rating).toBe(4);
      expect(created.rows[0].comment).toBe(comment);
      const ratingId = created.rows[0].id as string;
      const createdAt = created.rows[0].created_at as Date;

      const studentCookies = await studentContext.cookies();
      const studentCsrfToken = studentCookies.find(
        (cookie) => cookie.name === "csrf_token",
      )?.value;
      if (!studentCsrfToken) {
        throw new Error("Phase 08 student context has no CSRF cookie.");
      }
      const duplicate = await studentContext.request.post(
        `${appBaseURL}/api/resources/${ratedResourceId}/ratings`,
        {
          headers: { "x-csrf-token": studentCsrfToken },
          data: { rating: 3, comment: "Duplicate review" },
        },
      );
      expect(duplicate.status()).toBe(409);

      await page.getByRole("button", { name: "5 stars" }).click();
      await page
        .getByPlaceholder("Write a review (optional)...")
        .fill(`${comment} updated`);
      await page.getByRole("button", { name: "Update Review" }).click();
      await expect(
        page.getByRole("button", { name: "Update Review" }),
      ).toBeVisible();
      const updated = await pool.query(
        `SELECT rating, comment, created_at FROM public.ratings WHERE id = $1`,
        [ratingId],
      );
      expect(updated.rows[0].rating).toBe(5);
      expect(updated.rows[0].comment).toBe(`${comment} updated`);
      expect(updated.rows[0].created_at.getTime()).toBe(createdAt.getTime());

      const uploaderCookies = await uploaderContext.cookies();
      const csrfToken = uploaderCookies.find(
        (cookie) => cookie.name === "csrf_token",
      )?.value;
      if (!csrfToken) {
        throw new Error("Phase 08 uploader context has no CSRF cookie.");
      }
      const deniedUpdate = await uploaderContext.request.patch(
        `${appBaseURL}/api/resources/${ratedResourceId}/ratings`,
        {
          headers: { "x-csrf-token": csrfToken },
          data: {
            rating: 1,
            comment: "Unauthorized rating change",
            ratingId,
          },
        },
      );
      expect(deniedUpdate.status()).toBe(403);
      const unchanged = await pool.query(
        "SELECT rating, comment FROM public.ratings WHERE id = $1",
        [ratingId],
      );
      expect(unchanged.rows[0]).toEqual({
        rating: 5,
        comment: `${comment} updated`,
      });

      const aggregate = await pool.query(
        "SELECT average_rating, rating_count FROM public.resources WHERE id = $1",
        [ratedResourceId],
      );
      expect(Number(aggregate.rows[0].average_rating)).toBe(5);
      expect(aggregate.rows[0].rating_count).toBe(1);
    } finally {
      await page.close();
    }
  });

  test("prevents uploaders from creating or editing self-ratings", async () => {
    const page = await uploaderContext.newPage();
    try {
      await page.goto(`${appBaseURL}/resources/${adminResourceId}`);
      await page.getByRole("tab", { name: /Reviews/ }).click();
      await expect(page.getByRole("status")).toHaveText(
        "You cannot review your own resource.",
      );
      await expect(
        page.getByRole("button", { name: "Submit Review" }),
      ).toHaveCount(0);

      const uploaderCookies = await uploaderContext.cookies();
      const csrfToken = uploaderCookies.find(
        (cookie) => cookie.name === "csrf_token",
      )?.value;
      if (!csrfToken) {
        throw new Error("Phase 08 uploader context has no CSRF cookie.");
      }

      const createResponse = await uploaderContext.request.post(
        `${appBaseURL}/api/resources/${adminResourceId}/ratings`,
        {
          headers: { "x-csrf-token": csrfToken },
          data: { rating: 5, comment: "Attempted self-rating" },
        },
      );
      expect(createResponse.status()).toBe(403);
      const afterCreateAttempt = await pool.query(
        "SELECT id FROM public.ratings WHERE resource_id = $1 AND user_id = $2",
        [adminResourceId, uploader.id],
      );
      expect(afterCreateAttempt.rowCount).toBe(0);

      const historicalRating = await pool.query(
        `INSERT INTO public.ratings (resource_id, user_id, rating, comment)
         VALUES ($1, $2, 2, 'Synthetic historical self-rating')
         RETURNING id`,
        [adminResourceId, uploader.id],
      );
      const ratingId = historicalRating.rows[0].id as string;
      const aggregateBefore = await pool.query(
        "SELECT average_rating, rating_count FROM public.resources WHERE id = $1",
        [adminResourceId],
      );

      const updateResponse = await uploaderContext.request.patch(
        `${appBaseURL}/api/resources/${adminResourceId}/ratings`,
        {
          headers: { "x-csrf-token": csrfToken },
          data: {
            rating: 5,
            comment: "Attempted self-rating edit",
            ratingId,
          },
        },
      );
      expect(updateResponse.status()).toBe(403);

      const preservedRating = await pool.query(
        "SELECT rating, comment FROM public.ratings WHERE id = $1",
        [ratingId],
      );
      expect(preservedRating.rows[0]).toEqual({
        rating: 2,
        comment: "Synthetic historical self-rating",
      });
      const aggregateAfter = await pool.query(
        "SELECT average_rating, rating_count FROM public.resources WHERE id = $1",
        [adminResourceId],
      );
      expect(aggregateAfter.rows[0]).toEqual(aggregateBefore.rows[0]);
    } finally {
      await page.close();
    }
  });

  test("allows peer ratings on resources with an anonymized uploader", async () => {
    const page = await studentContext.newPage();
    const comment = `Phase 08 past uploader review ${randomUUID()}`;
    try {
      await page.goto(`${appBaseURL}/resources/${pastUploaderResourceId}`);
      await expect(
        page.getByText("Past user", { exact: true }).first(),
      ).toBeVisible();
      await page.getByRole("tab", { name: /Reviews/ }).click();
      await page.getByRole("button", { name: "4 stars" }).click();
      await page.getByPlaceholder("Write a review (optional)...").fill(comment);
      await page.getByRole("button", { name: "Submit Review" }).click();
      await expect(
        page.getByRole("button", { name: "Update Review" }),
      ).toBeVisible();

      const savedRating = await pool.query(
        `SELECT rating, comment
         FROM public.ratings
         WHERE resource_id = $1 AND user_id = $2`,
        [pastUploaderResourceId, student.id],
      );
      expect(savedRating.rows).toEqual([{ rating: 4, comment }]);

      const aggregate = await pool.query(
        "SELECT average_rating, rating_count FROM public.resources WHERE id = $1",
        [pastUploaderResourceId],
      );
      expect(Number(aggregate.rows[0].average_rating)).toBe(4);
      expect(aggregate.rows[0].rating_count).toBe(1);
    } finally {
      await page.close();
    }
  });

  test("denies a student from changing or deleting another user's resource", async () => {
    const cookies = await studentContext.cookies();
    const csrfToken = cookies.find((cookie) => cookie.name === "csrf_token")?.value;
    if (!csrfToken) {
      throw new Error("Phase 08 test context has no CSRF cookie.");
    }

    const update = await studentContext.request.patch(
      `${appBaseURL}/api/resources/${adminResourceId}`,
      {
        headers: { "x-csrf-token": csrfToken },
        data: { verified: true, title: "Unauthorized edit" },
      },
    );
    expect(update.status()).toBe(404);

    const deletion = await studentContext.request.delete(
      `${appBaseURL}/api/resources/${adminResourceId}`,
      { headers: { "x-csrf-token": csrfToken } },
    );
    expect(deletion.status()).toBe(404);
    const unchanged = await pool.query(
      "SELECT title, verified FROM public.resources WHERE id = $1",
      [adminResourceId],
    );
    expect(unchanged.rows[0]).toEqual({
      title: adminResourceTitle,
      verified: false,
    });

    const lostDeletion = await studentContext.request.delete(
      `${appBaseURL}/api/lost-items/${lostItemId}`,
      { headers: { "x-csrf-token": csrfToken } },
    );
    expect(lostDeletion.status()).toBe(403);
    const unchangedItem = await pool.query(
      "SELECT id FROM public.lost_items WHERE id = $1",
      [lostItemId],
    );
    expect(unchangedItem.rowCount).toBe(1);
  });

  test("denies revoked sessions on resource APIs and server-rendered detail pages", async () => {
    const before = await pool.query(
      "SELECT views FROM public.resources WHERE id = $1",
      [ratedResourceId],
    );
    await pool.query("DELETE FROM auth.sessions WHERE user_id = $1", [student.id]);

    const resourceResponse = await studentContext.request.get(
      `${appBaseURL}/api/resources/${ratedResourceId}`,
    );
    const lostItemResponse = await studentContext.request.get(
      `${appBaseURL}/api/lost-items/${lostItemId}`,
    );
    expect(resourceResponse.status()).toBe(401);
    expect(resourceResponse.headers()["cache-control"]).toContain("private");
    expect(lostItemResponse.status()).toBe(401);
    expect(lostItemResponse.headers()["cache-control"]).toContain("private");

    const page = await studentContext.newPage();
    try {
      await page.goto(`${appBaseURL}/resources/${ratedResourceId}`);
      await expect(page).toHaveURL(/\/auth\/login$/);
      await page.goto(`${appBaseURL}/lost-and-found/${lostItemId}`);
      await expect(
        page.getByText(adminLostItemTitle, { exact: true }),
      ).toHaveCount(0);
    } finally {
      await page.close();
    }

    const after = await pool.query(
      "SELECT views FROM public.resources WHERE id = $1",
      [ratedResourceId],
    );
    expect(after.rows[0].views).toBe(before.rows[0].views);
  });

  test("allows the admin to verify/delete resources and delete lost items in the UI", async () => {
    const page = await adminContext.newPage();
    try {
      await page.goto(`${appBaseURL}/admin`);
      await page.getByRole("tab", { name: "Resources" }).click();
      await expect(page.getByText(`By: ${uploader.name}`).first()).toBeVisible();
      await page
        .getByRole("button", { name: `Verify ${adminResourceTitle}` })
        .click();
      await page.getByLabel("Action password").fill(adminActionPassword);
      await page
        .getByRole("button", { name: "Verify resource", exact: true })
        .click();
      await expect(page.getByText("Verified", { exact: true })).toBeVisible();
      const verified = await pool.query(
        "SELECT verified FROM public.resources WHERE id = $1",
        [adminResourceId],
      );
      expect(verified.rows[0].verified).toBe(true);

      const deleteResourceResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/resources/${adminResourceId}`) &&
          response.request().method() === "DELETE",
      );
      await page
        .getByRole("button", { name: `Delete ${adminResourceTitle}` })
        .click();
      const deleteResourceDialog = page.getByRole("alertdialog");
      await deleteResourceDialog
        .getByLabel("Action password")
        .fill(adminActionPassword);
      await deleteResourceDialog
        .getByRole("button", { name: "Delete resource", exact: true })
        .click();
      const resourceResponse = await deleteResourceResponse;
      expect([200, 202]).toContain(resourceResponse.status());
      const deletedResource = await pool.query(
        "SELECT id FROM public.resources WHERE id = $1",
        [adminResourceId],
      );
      expect(deletedResource.rowCount).toBe(0);

      await page.getByRole("tab", { name: "Lost & Found" }).click();
      const deleteLostItemResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/lost-items/${lostItemId}`) &&
          response.request().method() === "DELETE",
      );
      await page
        .getByRole("button", { name: `Delete ${adminLostItemTitle}` })
        .click();
      const deleteLostItemDialog = page.getByRole("alertdialog");
      await deleteLostItemDialog
        .getByLabel("Action password")
        .fill(adminActionPassword);
      await deleteLostItemDialog
        .getByRole("button", { name: "Delete item", exact: true })
        .click();
      const lostItemResponse = await deleteLostItemResponse;
      expect([200, 202]).toContain(lostItemResponse.status());
      const deletedItem = await pool.query(
        "SELECT id FROM public.lost_items WHERE id = $1",
        [lostItemId],
      );
      expect(deletedItem.rowCount).toBe(0);

      await page.getByRole("tab", { name: "Feedback" }).click();
      await expect(
        page.getByRole("button", { name: "Manage" }),
      ).toHaveCount(0);
      await page.getByRole("tab", { name: "Users" }).click();
      const roleSelect = page.getByRole("combobox", {
        name: `Role for ${student.name}`,
      });
      const roleChangeReason = page.getByRole("textbox", {
        name: `Reason for actions on ${student.name}`,
      });
      await roleChangeReason.fill("Synthetic Phase 08 moderator assignment");
      await roleSelect.click();
      await page.getByRole("option", { name: "Moderator" }).click();
      const promoteResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/admin/users/${student.id}`) &&
          response.request().method() === "PUT",
      );
      await page
        .getByRole("button", { name: `Save role for ${student.name}` })
        .click();
      await page.getByLabel("Action password").fill(adminActionPassword);
      await page
        .getByRole("button", {
          name: "Change role to moderator",
          exact: true,
        })
        .click();
      const promoted = await promoteResponse;
      expect(promoted.status(), await promoted.text()).toBe(200);
      let updatedRole = await pool.query(
        "SELECT role FROM public.profiles WHERE id = $1",
        [student.id],
      );
      expect(updatedRole.rows[0].role).toBe("moderator");

      await roleChangeReason.fill("Synthetic Phase 08 moderator removal");
      await roleSelect.click();
      await page.getByRole("option", { name: "Student" }).click();
      const demoteResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/admin/users/${student.id}`) &&
          response.request().method() === "PUT",
      );
      await page
        .getByRole("button", { name: `Save role for ${student.name}` })
        .click();
      await page.getByLabel("Action password").fill(adminActionPassword);
      await page
        .getByRole("button", {
          name: "Change role to student",
          exact: true,
        })
        .click();
      const demoted = await demoteResponse;
      expect(demoted.status(), await demoted.text()).toBe(200);
      updatedRole = await pool.query(
        "SELECT role FROM public.profiles WHERE id = $1",
        [student.id],
      );
      expect(updatedRole.rows[0].role).toBe("student");
    } finally {
      await page.close();
    }
  });
});
