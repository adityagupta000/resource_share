import { randomUUID } from "crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Pool } from "pg";
import { digestAuthToken } from "@/lib/auth/self-hosted";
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
    const viewResponse = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/resources/${resourceId}/view`) &&
        response.request().method() === "POST",
    );
    await page.goto(`${appBaseURL}/resources/${resourceId}`);
    await expect(page.getByRole("heading", { name: resourceTitle })).toBeVisible();
    expect((await viewResponse).status()).toBe(200);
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

  test("counts once per session across refreshes, retries, and concurrent tabs", async ({
    browser,
  }) => {
    const listing = await ownerContext.newPage();
    let preview: Page | undefined;
    let demoPreviewContext: BrowserContext | undefined;
    let demoPreview: Page | undefined;
    let ownerTabA: Page | undefined;
    let ownerTabB: Page | undefined;
    let separateVisitor: Page | undefined;
    let anonymousContext: BrowserContext | undefined;

    try {
      await listing.goto(`${appBaseURL}/resources?search=${encodeURIComponent(resourceTitle)}`);
      const detailLink = listing.getByRole("link", { name: resourceTitle });
      await expect(detailLink).toBeVisible();
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await detailLink.hover();
      await listing.waitForTimeout(500);
      expect(await readViews()).toBe(0);

      const initialViewResponse = listing.waitForResponse(
        (response) =>
          response.url().includes(`/api/resources/${resourceId}/view`) &&
          response.request().method() === "POST",
      );
      await detailLink.click();
      expect((await initialViewResponse).status()).toBe(200);
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await expect(
        listing.getByRole("main").getByText(owner.name, { exact: true }),
      ).toBeVisible();
      await expect.poll(readViews).toBe(1);

      await listing.reload();
      await expect(listing.getByText(/^\d+ views$/)).toHaveCount(0);
      await expect.poll(readViews).toBe(1);

      const retryResponse = await listing.evaluate(async (id) => {
        const csrfToken = document.cookie
          .split("; ")
          .find((cookie) => cookie.startsWith("csrf_token_value="))
          ?.split("=")[1];
        if (!csrfToken) {
          throw new Error("Missing browser CSRF token.");
        }
        const response = await fetch(`/api/resources/${id}/view`, {
          method: "POST",
          headers: { "x-csrf-token": decodeURIComponent(csrfToken) },
        });
        return {
          status: response.status,
          body: (await response.json()) as { views: number },
        };
      }, resourceId);
      expect(retryResponse).toEqual({ status: 200, body: { views: 1 } });
      await expect.poll(readViews).toBe(1);

      preview = await ownerContext.newPage();
      await preview.goto(`${appBaseURL}/resources/preview/${resourceId}`);
      await expect(preview.getByRole("heading", { name: resourceTitle })).toBeVisible();
      expect(await readViews()).toBe(1);

      demoPreviewContext = await createUserContext(browser, owner);
      demoPreview = await demoPreviewContext.newPage();
      await demoPreview.goto(`${appBaseURL}/dashboard`);
      const demoViewRequests: string[] = [];
      demoPreview.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname.endsWith("/view")
        ) {
          demoViewRequests.push(request.url());
        }
      });
      const previewStartStatus = await demoPreview.evaluate(async () => {
        const csrfToken = document.cookie
          .split("; ")
          .find((cookie) => cookie.startsWith("csrf_token_value="))
          ?.split("=")[1];
        if (!csrfToken) {
          throw new Error("Missing browser CSRF token.");
        }
        const response = await fetch("/api/preview/start", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": decodeURIComponent(csrfToken),
          },
          body: JSON.stringify({ role: "student" }),
        });
        return response.status;
      });
      expect(previewStartStatus).toBe(200);
      await demoPreview.goto(
        `${appBaseURL}/resources/a1000000-0000-4000-8000-000000000001`,
      );
      await expect(
        demoPreview.getByRole("heading", {
          name: "Data Structures — Study Notes",
        }),
      ).toBeVisible();
      expect(demoViewRequests).toEqual([]);
      expect(await readViews()).toBe(1);

      const failedRead = await listing.goto(
        `${appBaseURL}/resources/${randomUUID()}`,
      );
      expect(failedRead?.status()).toBe(404);
      await expect.poll(readViews).toBe(1);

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
      await expect.poll(readViews).toBe(1);

      [ownerTabA, ownerTabB] = await Promise.all([
        openDetail(ownerContext),
        openDetail(ownerContext),
      ]);
      await expect.poll(readViews).toBe(1);

      separateVisitor = await openDetail(peerContext);
      await expect.poll(readViews).toBe(2);

      const sessionRows = await pool.query<{ id: string; token: string }>(
        "SELECT id, token FROM auth.sessions WHERE token = ANY($1::text[])",
        [[digestAuthToken(owner.token), digestAuthToken(peer.token)]],
      );
      const ownerSessionId = sessionRows.rows.find(
        (session) => session.token === digestAuthToken(owner.token),
      )?.id;
      const peerSessionId = sessionRows.rows.find(
        (session) => session.token === digestAuthToken(peer.token),
      )?.id;
      expect(ownerSessionId).toBeDefined();
      expect(peerSessionId).toBeDefined();

      await pool.query("DELETE FROM auth.sessions WHERE id = $1", [
        ownerSessionId,
      ]);
      const ownerDedupRows = await pool.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM public.resource_view_sessions WHERE session_id = $1",
        [ownerSessionId],
      );
      const peerDedupRows = await pool.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM public.resource_view_sessions WHERE session_id = $1",
        [peerSessionId],
      );
      expect(ownerDedupRows.rows[0]?.count).toBe(0);
      expect(peerDedupRows.rows[0]?.count).toBe(1);

      const ownerPage = ownerTabA;
      if (!ownerPage) {
        throw new Error("Missing owner browser tab for session revocation check.");
      }
      const revokedSessionResponse = await ownerPage.request.get(
        `${appBaseURL}/api/auth/session`,
      );
      expect(revokedSessionResponse.status()).toBe(401);

      await pool.query("DELETE FROM public.resources WHERE id = $1", [
        resourceId,
      ]);
      const resourceDedupRows = await pool.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM public.resource_view_sessions WHERE resource_id = $1",
        [resourceId],
      );
      expect(resourceDedupRows.rows[0]?.count).toBe(0);
      expect(await readViews()).toBeUndefined();

      const deletedResourceResponse = await separateVisitor.goto(
        `${appBaseURL}/resources/${resourceId}`,
      );
      expect(deletedResourceResponse?.status()).toBe(404);
    } finally {
      await Promise.all([
        listing.close(),
        preview?.close(),
        demoPreview?.close(),
        ownerTabA?.close(),
        ownerTabB?.close(),
        separateVisitor?.close(),
        anonymousContext?.close(),
        demoPreviewContext?.close(),
      ]);
    }
  });
});
