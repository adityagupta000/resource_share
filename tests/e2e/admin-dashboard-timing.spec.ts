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

test.describe("Admin dashboard initial-load baseline", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!phase08Enabled, "Requires the isolated Phase 08 PostgreSQL fixture");

  let pool: Pool;
  let users: Phase08User[] = [];
  let context: BrowserContext;
  let moderatorContext: BrowserContext;
  let studentContext: BrowserContext;
  const fixturePrefix = `admin-timing-${randomUUID()}`;

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    users = await createUsers(pool, ["admin", "student", "moderator"]);
    context = await createUserContext(browser, users[0]);
    studentContext = await createUserContext(browser, users[1]);
    moderatorContext = await createUserContext(browser, users[2]);
    const userIds = users.map((user) => user.id);
    await pool.query(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name, uploaded_by)
       SELECT $1 || ' resource ' || seq,
              'Synthetic admin dashboard resource fixture with representative list content',
              'notes', 'Admin timing', 'https://example.test/admin-timing.pdf',
              'admin-timing.pdf', ($2::uuid[])[((seq - 1) % 3) + 1]
       FROM generate_series(1, 12) AS series(seq)`,
      [fixturePrefix, userIds],
    );
    await pool.query(
      `INSERT INTO public.feedback
       (user_id, type, subject, description, priority, status)
       SELECT ($2::uuid[])[((seq - 1) % 3) + 1],
              'bug', $1 || ' feedback ' || seq,
              'Synthetic admin dashboard feedback fixture with representative list content',
              'low', CASE WHEN seq % 2 = 0 THEN 'open' ELSE 'in-progress' END
       FROM generate_series(1, 12) AS series(seq)`,
      [fixturePrefix, userIds],
    );
    await pool.query(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location)
       SELECT ($2::uuid[])[((seq - 1) % 3) + 1],
              $1 || ' lost item ' || seq,
              'Synthetic admin dashboard lost-item fixture with representative list content',
              'other', 'Test campus'
       FROM generate_series(1, 12) AS series(seq)`,
      [fixturePrefix, userIds],
    );
    await pool.query(
      `INSERT INTO public.security_audit_log
       (event_type, severity, user_id, ip_address, message)
       SELECT 'admin_timing_test', 'low',
              ($2::uuid[])[((seq - 1) % 3) + 1],
              '198.51.100.10', $1 || ' audit event ' || seq
       FROM generate_series(1, 12) AS series(seq)`,
      [fixturePrefix, userIds],
    );
    await pool.query(
      `INSERT INTO public.lost_items_archive
       (user_id, title, description, category, location, status, archive_reason)
       SELECT ($2::uuid[])[((seq - 1) % 3) + 1],
              $1 || ' archived item ' || seq,
              'Synthetic admin dashboard archive fixture with representative list content',
              'other', 'Test campus', 'lost', 'expired'
       FROM generate_series(1, 12) AS series(seq)`,
      [fixturePrefix, userIds],
    );
  });

  test.afterAll(async () => {
    await context?.close();
    await studentContext?.close();
    await moderatorContext?.close();
    if (pool) {
      try {
        await pool.query(
          "DELETE FROM public.feedback WHERE subject LIKE $1",
          [`${fixturePrefix}%`],
        );
        await pool.query(
          "DELETE FROM public.resources WHERE title LIKE $1",
          [`${fixturePrefix}%`],
        );
        await pool.query(
          "DELETE FROM public.lost_items_archive WHERE title LIKE $1",
          [`${fixturePrefix}%`],
        );
        await pool.query(
          "DELETE FROM public.lost_items WHERE title LIKE $1",
          [`${fixturePrefix}%`],
        );
        await pool.query(
          "DELETE FROM public.security_audit_log WHERE message LIKE $1",
          [`${fixturePrefix}%`],
        );
        await deleteUsers(pool, users);
      } finally {
        await pool.end();
      }
    }
  });

  test("loads only the requested tab and records initial HTML payloads", async () => {
    const page = await context.newPage();
    const samples: Array<{
      activeTab: string;
      requestId: string;
      htmlBodyBytes: number;
      encodedBodyBytes: number;
    }> = [];
    try {
      const response = await page.goto(`${appBaseURL}/admin`, {
        waitUntil: "domcontentloaded",
      });
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole("heading", { name: "Admin Dashboard" }),
      ).toBeVisible();
      await expect(page.getByRole("tab", { name: "Users" })).toHaveAttribute(
        "data-state",
        "active",
      );
      await expect(
        page.getByRole("tab", { name: "Resources" }),
      ).toBeVisible();
      const expectedTotals = await pool.query<{
        total_users: string;
        total_resources: string;
        total_lost_items: string;
        pending_feedback: string;
      }>(`
        SELECT
          (SELECT COUNT(*) FROM public.profiles)::text AS total_users,
          (SELECT COUNT(*) FROM public.resources)::text AS total_resources,
          (SELECT COUNT(*) FROM public.lost_items)::text AS total_lost_items,
          (SELECT COUNT(*) FROM public.feedback WHERE status = 'open')::text
            AS pending_feedback
      `);
      for (const [label, value] of [
        ["Total Users", expectedTotals.rows[0].total_users],
        ["Total Resources", expectedTotals.rows[0].total_resources],
        ["Lost & Found Items", expectedTotals.rows[0].total_lost_items],
        ["Pending Feedback", expectedTotals.rows[0].pending_feedback],
      ]) {
        await expect(
          page
            .getByText(label, { exact: true })
            .locator("..")
            .getByText(value, { exact: true }),
        ).toBeVisible();
      }
      const defaultResponseBody = await response!.body();
      const defaultEncodedBodyBytes = await page.evaluate(() => {
        const navigation = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming;
        return navigation.encodedBodySize;
      });
      const defaultRequestId = response!.headers()["x-request-id"] ?? null;
      expect(defaultRequestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      samples.push({
        activeTab: "users",
        requestId: defaultRequestId!,
        htmlBodyBytes: defaultResponseBody.byteLength,
        encodedBodyBytes: defaultEncodedBodyBytes,
      });

      await page.getByRole("tab", { name: "Resources" }).click();
      await expect(page).toHaveURL(/\/admin\?tab=resources$/);
      await expect(
        page.getByRole("heading", { name: "Resource Management" }),
      ).toBeVisible();
      await expect(
        page.getByText(`${fixturePrefix} resource 12`, { exact: true }),
      ).toBeVisible();

      const secondaryResponse = await page.goto(
        `${appBaseURL}/admin?tab=resources`,
        { waitUntil: "domcontentloaded" },
      );
      expect(secondaryResponse?.status()).toBe(200);
      await expect(page.getByRole("tab", { name: "Resources" })).toHaveAttribute(
        "data-state",
        "active",
      );
      await expect(
        page.getByText(`${fixturePrefix} resource 12`, { exact: true }),
      ).toBeVisible();
      const secondaryResponseBody = await secondaryResponse!.body();
      const secondaryEncodedBodyBytes = await page.evaluate(() => {
        const navigation = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming;
        return navigation.encodedBodySize;
      });
      const secondaryRequestId =
        secondaryResponse!.headers()["x-request-id"] ?? null;
      expect(secondaryRequestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      samples.push({
        activeTab: "resources",
        requestId: secondaryRequestId!,
        htmlBodyBytes: secondaryResponseBody.byteLength,
        encodedBodyBytes: secondaryEncodedBodyBytes,
      });

      console.log(
        "ADMIN_DASHBOARD_LOAD_SAMPLES",
        JSON.stringify({
          role: "admin",
          route: "/admin",
          syntheticRowsPerList: 12,
          samples,
        }),
      );
    } finally {
      await page.close();
    }
  });

  test("enforces student and moderator access boundaries on direct tabs", async () => {
    const studentPage = await studentContext.newPage();
    const moderatorPage = await moderatorContext.newPage();
    try {
      await studentPage.goto(`${appBaseURL}/admin?tab=resources`);
      await expect(studentPage).toHaveURL(/\/dashboard$/);
      await expect(
        studentPage.getByRole("heading", { name: "Admin Dashboard" }),
      ).toHaveCount(0);

      await moderatorPage.goto(`${appBaseURL}/admin?tab=audit-log`);
      await expect(
        moderatorPage.getByRole("tab", { name: "Audit Log" }),
      ).toHaveAttribute("data-state", "active");
      await expect(moderatorPage.locator("body")).toContainText(
        "admin_timing_test",
      );
      await expect(moderatorPage.locator("body")).not.toContainText(
        "198.51.100.10",
      );
      await moderatorPage.goto(`${appBaseURL}/admin?tab=users`);
      await expect(
        moderatorPage.getByPlaceholder(
          "Search the latest 50 users by name or account reference...",
        ),
      ).toBeVisible();

      const adminAuditPage = await context.newPage();
      try {
        await adminAuditPage.goto(`${appBaseURL}/admin?tab=audit-log`);
        await expect(adminAuditPage.locator("body")).toContainText(
          "198.51.100.10",
        );
      } finally {
        await adminAuditPage.close();
      }
    } finally {
      await studentPage.close();
      await moderatorPage.close();
    }
  });
});
