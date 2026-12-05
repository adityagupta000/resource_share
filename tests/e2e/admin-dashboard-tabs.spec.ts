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

test.describe("Admin dashboard tab behavior", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!phase08Enabled, "Requires the isolated Phase 08 PostgreSQL fixture");

  let pool: Pool;
  let users: Phase08User[] = [];
  let adminContext: BrowserContext;
  let moderatorContext: BrowserContext;
  let studentContext: BrowserContext;
  const fixturePrefix = `admin-tabs-${randomUUID()}`;

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["admin", "student", "moderator"]);
    adminContext = await createUserContext(browser, users[0]);
    studentContext = await createUserContext(browser, users[1]);
    moderatorContext = await createUserContext(browser, users[2]);

    await pool.query(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name, uploaded_by)
       VALUES ($1, 'Synthetic admin tab fixture', 'notes', 'Admin tabs',
               'https://example.test/admin-tabs.pdf', 'admin-tabs.pdf', $2)`,
      [`${fixturePrefix} resource`, users[0].id],
    );
    await pool.query(
      `INSERT INTO public.security_audit_log
       (event_type, severity, user_id, ip_address, message)
       VALUES ('admin_tabs_test', 'low', $1, '198.51.100.18', $2)`,
      [users[0].id, `${fixturePrefix} audit message`],
    );
  });

  test.afterAll(async () => {
    await adminContext?.close();
    await moderatorContext?.close();
    await studentContext?.close();
    if (pool) {
      try {
        await pool.query("DELETE FROM public.resources WHERE title = $1", [
          `${fixturePrefix} resource`,
        ]);
        await pool.query(
          "DELETE FROM public.security_audit_log WHERE message = $1",
          [`${fixturePrefix} audit message`],
        );
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("loads the selected tab and enforces role-specific access", async () => {
    const adminPage = await adminContext.newPage();
    const moderatorPage = await moderatorContext.newPage();
    const studentPage = await studentContext.newPage();

    try {
      const usersResponse = await adminPage.goto(`${appBaseURL}/admin`);
      expect(usersResponse?.status()).toBe(200);
      await expect(adminPage.getByRole("tab", { name: "Users" })).toHaveAttribute(
        "data-state",
        "active",
      );
      await adminPage.getByRole("tab", { name: "Resources" }).click();
      await expect(adminPage).toHaveURL(/\/admin\?tab=resources$/);
      await expect(
        adminPage.getByText(`${fixturePrefix} resource`, { exact: true }),
      ).toBeVisible();

      await moderatorPage.goto(`${appBaseURL}/admin?tab=audit-log`);
      await expect(
        moderatorPage.getByText("admin_tabs_test", { exact: true }),
      ).toBeVisible();
      await expect(moderatorPage.locator("body")).not.toContainText(
        "198.51.100.18",
      );
      await expect(moderatorPage.locator("body")).not.toContainText(
        `${fixturePrefix} audit message`,
      );

      await studentPage.goto(`${appBaseURL}/admin?tab=resources`);
      await expect(studentPage).toHaveURL(/\/dashboard$/);
      await expect(
        studentPage.getByRole("heading", { name: "Admin Dashboard" }),
      ).toHaveCount(0);
    } finally {
      await adminPage.close();
      await moderatorPage.close();
      await studentPage.close();
    }
  });
});
