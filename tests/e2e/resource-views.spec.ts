import { randomUUID } from "crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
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

test.describe("Resource detail view counting", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !phase08Enabled,
    "Requires the isolated Phase 08 PostgreSQL and production app fixture",
  );

  let pool: Pool;
  let users: Phase08User[] = [];
  let owner: Phase08User;
  let peer: Phase08User;
  let ownerContext: BrowserContext;
  let peerContext: BrowserContext;
  let resourceId = "";
  let resourceTitle = "";

  const readViews = async () => {
    const result = await pool.query<{ views: number }>(
      "SELECT views FROM public.resources WHERE id = $1",
      [resourceId],
    );
    return result.rows[0]?.views;
  };

  const openDetail = async (context: BrowserContext): Promise<Page> => {
    const page = await context.newPage();
    await page.goto(`${appBaseURL}/resources/${resourceId}`);
    await expect(page.getByRole("heading", { name: resourceTitle })).toBeVisible();
    return page;
  };

  test.beforeAll(async ({ browser }) => {
    pool = createOwnerPool();
    [owner, peer] = users = await createUsers(pool, ["student", "student"]);
    ownerContext = await createUserContext(browser, owner);
    peerContext = await createUserContext(browser, peer);
    resourceTitle = `Phase 08 view counter ${randomUUID()}`;
    const inserted = await pool.query(
      `INSERT INTO public.resources
       (title, description, category, subject, file_url, file_name,
        file_size, file_type, uploaded_by, views)
       VALUES ($1, 'Synthetic view-count fixture', 'notes', 'Phase 08',
               'https://example.test/view-count.txt', 'view-count.txt',
               10, 'text/plain', $2, 0)
       RETURNING id`,
      [resourceTitle, owner.id],
    );
    resourceId = inserted.rows[0].id as string;
  });

  test.afterAll(async () => {
    await ownerContext?.close();
    await peerContext?.close();
    if (!pool) return;
    try {
      if (resourceId) {
        await pool.query("DELETE FROM public.resources WHERE id = $1", [resourceId]);
      }
      await deleteUsers(pool, users);
    } finally {
      await pool.end();
    }
  });

  test("counts successful detail visits, excludes prefetch and preview, and records concurrent visits", async ({
    browser,
  }) => {
    const listing = await ownerContext.newPage();
    let preview: Page | undefined;
    let concurrentOwner: Page | undefined;
    let concurrentPeer: Page | undefined;
    let anonymousContext: BrowserContext | undefined;

    try {
      await listing.goto(`${appBaseURL}/resources?search=${encodeURIComponent(resourceTitle)}`);
      const detailLink = listing.getByRole("link", { name: resourceTitle });
      await expect(detailLink).toBeVisible();
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await detailLink.hover();
      await listing.waitForTimeout(500);
      expect(await readViews()).toBe(0);

      await detailLink.click();
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await expect(
        listing.getByRole("main").getByText(owner.name, { exact: true }),
      ).toBeVisible();
      await expect.poll(readViews).toBe(1);

      await listing.reload();
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await expect.poll(readViews).toBe(2);

      preview = await ownerContext.newPage();
      await preview.goto(`${appBaseURL}/resources/preview/${resourceId}`);
      await expect(preview.getByRole("heading", { name: resourceTitle })).toBeVisible();
      expect(await readViews()).toBe(2);

      const failedRead = await listing.goto(
        `${appBaseURL}/resources/${randomUUID()}`,
      );
      expect(failedRead?.status()).toBe(404);
      await expect.poll(readViews).toBe(2);

      anonymousContext = await browser.newContext({ baseURL: appBaseURL });
      const csrfToken = randomUUID();
      await anonymousContext.addCookies([
        {
          name: "csrf_token",
          value: csrfToken,
          domain: "localhost",
          path: "/",
          httpOnly: true,
          secure: false,
          sameSite: "Lax",
        },
      ]);
      const anonymousResponse = await anonymousContext.request.post(
        `/api/resources/${resourceId}/view`,
        { headers: { "x-csrf-token": csrfToken } },
      );
      expect(anonymousResponse.status()).toBe(401);
      await expect.poll(readViews).toBe(2);

      [concurrentOwner, concurrentPeer] = await Promise.all([
        openDetail(ownerContext),
        openDetail(peerContext),
      ]);
      await expect.poll(readViews).toBe(4);
    } finally {
      await Promise.all([
        listing.close(),
        preview?.close(),
        concurrentOwner?.close(),
        concurrentPeer?.close(),
        anonymousContext?.close(),
      ]);
    }
  });
});
