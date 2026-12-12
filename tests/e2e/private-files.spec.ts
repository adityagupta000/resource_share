import { createHash, randomUUID } from "crypto";
import { execFileSync } from "child_process";
import path from "path";
import { expect, test, type Page } from "@playwright/test";
import { SignJWT } from "jose";
import { Pool } from "pg";
import { digestAuthToken } from "@/lib/auth/self-hosted";

const probeId = "22222222-2222-4222-8222-222222222222";
const storageRoot = process.env.UPLOAD_STORAGE_DIR;
const appBaseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const databaseE2EEnabled =
  process.env.PRIVATE_UPLOADS_DATABASE_E2E === "true" &&
  Boolean(storageRoot) &&
  path.basename(storageRoot || "").startsWith("campus-private-integration-") &&
  Boolean(process.env.JWT_SECRET);

function createSyntheticPdf(): Buffer {
  const firstPageContent =
    "BT /F1 14 Tf 20 100 Td (Private PDF preview fixture - page 1) Tj ET\n";
  const secondPageContent =
    "BT /F1 14 Tf 20 100 Td (Private PDF preview fixture - page 2) Tj ET\n";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(firstPageContent)} >>\nstream\n${firstPageContent}endstream\nendobj\n`,
    "5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(secondPageContent)} >>\nstream\n${secondPageContent}endstream\nendobj\n`,
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let contents = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(contents));
    contents += object;
  }
  const xrefOffset = Buffer.byteLength(contents);
  contents += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    contents += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  contents += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\n`;
  contents += `startxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(contents, "ascii");
}

async function addSessionCookie(page: Page, token: string, cookieName: string) {
  await page.context().addCookies([
    {
      name: cookieName,
      value: token,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ]);
}

test.describe("private file delivery on the production server", () => {
  test("keeps public login available while legacy static file URLs return 404", async ({
    page,
    request,
  }) => {
    const login = await page.goto("/auth/login");
    expect(login?.status()).toBe(200);

    for (const extension of ["jpg", "pdf"]) {
      const legacyUrl = `/uploads/resources/${probeId}/phase02-probe.${extension}`;
      const browserResponse = await page.goto(legacyUrl);
      expect(browserResponse?.status()).toBe(404);
      expect(await request.get(legacyUrl).then((response) => response.status())).toBe(
        404,
      );
    }
  });

  test("denies anonymous access to private file APIs", async ({ request }) => {
    const fileResponse = await request.get(`/api/files/${probeId}`);
    expect(fileResponse.status()).toBe(401);
    expect(fileResponse.headers()["cache-control"] ?? "").not.toContain("public");

    const legacyApiResponse = await request.get(
      `/api/uploads/resources/${probeId}/phase02-probe.pdf`,
    );
    expect([401, 404]).toContain(legacyApiResponse.status());
  });
});

test.describe("authenticated private-file delivery with disposable PostgreSQL", () => {
  test.describe.configure({ mode: "serial" });

  test.skip(!databaseE2EEnabled, "Requires the isolated Phase 02 PostgreSQL fixture");

  const userId = randomUUID();
  const memberId = randomUUID();
  const resourceId = randomUUID();
  let assetId = "";
  const lostItemId = randomUUID();
  let imageAssetId = "";
  const email = `private-e2e-${randomUUID()}@example.test`;
  const memberEmail = `private-e2e-member-${randomUUID()}@example.test`;
  const content = createSyntheticPdf();
  const imageContent = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=",
    "base64",
  );
  const cookieName = process.env.SESSION_COOKIE_NAME || "campusconnect_session";
  let pool: Pool | undefined;
  let token = "";
  let memberToken = "";

  async function uploadFixture(
    sessionToken: string,
    fileName: string,
    contentType: string,
    bytes: Buffer,
    purpose: "resource" | "image",
  ): Promise<string> {
    const csrfToken = randomUUID();
    const formData = new FormData();
    formData.set(
      "file",
      new Blob([new Uint8Array(bytes)], { type: contentType }),
      fileName,
    );
    formData.set("type", purpose);
    const response = await fetch(`${appBaseURL}/api/upload`, {
      method: "POST",
      headers: {
        cookie: `${cookieName}=${sessionToken}; csrf_token=${csrfToken}; csrf_token_value=${csrfToken}`,
        "x-csrf-token": csrfToken,
      },
      body: formData,
    });
    if (!response.ok) {
      throw new Error(`Private E2E fixture upload failed with ${response.status}`);
    }
    const result = (await response.json()) as {
      data?: { assetId?: string };
    };
    if (!result.data?.assetId) {
      throw new Error("Private E2E fixture upload returned no asset ID");
    }
    return result.data.assetId;
  }

  test.beforeAll(async () => {
    pool = new Pool({
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });

    token = await new SignJWT({ email })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    memberToken = await new SignJWT({ email: memberEmail })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(memberId)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const [id, userEmail, sessionToken, name] of [
        [userId, email, token, "Disposable Browser User"],
        [memberId, memberEmail, memberToken, "Disposable Browser Member"],
      ]) {
        await client.query(
          `INSERT INTO auth.users
           (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
           VALUES ($1, $2, 'disposable-test-hash', NOW(), $3)`,
          [id, userEmail, JSON.stringify({ name })],
        );
        await client.query(
          "INSERT INTO auth.sessions (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL '30 minutes')",
          [id, digestAuthToken(sessionToken)],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    assetId = await uploadFixture(
      token,
      "browser-notes.pdf",
      "application/pdf",
      content,
      "resource",
    );
    imageAssetId = await uploadFixture(
      token,
      "synthetic-item.png",
      "image/png",
      imageContent,
      "image",
    );
    const parentClient = await pool.connect();
    try {
      await parentClient.query("BEGIN");
      await parentClient.query(
        `INSERT INTO public.resources
         (id, title, category, subject, file_url, file_name, file_size, file_type, uploaded_by)
         VALUES ($1, 'Disposable browser file test', 'notes', 'Test', $2, 'browser-notes.pdf', $3, 'application/pdf', $4)`,
        [resourceId, `/api/files/${assetId}`, content.length, userId],
      );
      await parentClient.query(
        `UPDATE public.file_assets
         SET status = 'active', resource_id = $2, expires_at = NULL
         WHERE id = $1 AND owner_id = $3 AND purpose = 'resource'`,
        [assetId, resourceId, userId],
      );
      await parentClient.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location, item_image_url)
         VALUES ($1, $2, 'Synthetic private item image', 'Disposable browser fixture',
                 'other', 'Test location', $3)`,
        [lostItemId, userId, `/api/files/${imageAssetId}`],
      );
      await parentClient.query(
        `UPDATE public.file_assets
         SET status = 'active', lost_item_id = $2, expires_at = NULL
         WHERE id = $1 AND owner_id = $3 AND purpose = 'lost_item'`,
        [imageAssetId, lostItemId, userId],
      );
      await parentClient.query("COMMIT");
    } catch (error) {
      await parentClient.query("ROLLBACK");
      throw error;
    } finally {
      parentClient.release();
    }
  });

  test.beforeEach(async () => {
    await pool!.query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '30 minutes')
       ON CONFLICT (token) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [userId, digestAuthToken(token)],
    );
    await pool!.query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '30 minutes')
       ON CONFLICT (token) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [memberId, digestAuthToken(memberToken)],
    );
  });

  test.afterAll(async () => {
    if (pool) {
      const csrfToken = randomUUID();
      const headers = {
        cookie: `${cookieName}=${token}; csrf_token=${csrfToken}; csrf_token_value=${csrfToken}`,
        "x-csrf-token": csrfToken,
      };
      const resources = await pool.query<{ id: string }>(
        "SELECT id FROM public.resources WHERE uploaded_by = $1",
        [userId],
      );
      for (const resource of resources.rows) {
        const response = await fetch(
          `${appBaseURL}/api/resources/${resource.id}`,
          { method: "DELETE", headers },
        );
        if (response.status !== 200 && response.status !== 404) {
          throw new Error(
            `Private E2E resource cleanup failed with ${response.status}`,
          );
        }
      }
      const lostItems = await pool.query<{ id: string }>(
        "SELECT id FROM public.lost_items WHERE user_id = $1",
        [userId],
      );
      for (const item of lostItems.rows) {
        const response = await fetch(
          `${appBaseURL}/api/lost-items/${item.id}`,
          { method: "DELETE", headers },
        );
        if (response.status !== 200 && response.status !== 404) {
          throw new Error(
            `Private E2E lost-item cleanup failed with ${response.status}`,
          );
        }
      }
      const temporaryAssets = await pool.query<{ id: string }>(
        `SELECT id FROM public.file_assets
         WHERE owner_id = $1 AND status = 'temporary'`,
        [userId],
      );
      for (const asset of temporaryAssets.rows) {
        const response = await fetch(
          `${appBaseURL}/api/upload?fileId=${encodeURIComponent(asset.id)}`,
          { method: "DELETE", headers },
        );
        if (response.status !== 200 && response.status !== 404) {
          throw new Error(
            `Private E2E temporary file cleanup failed with ${response.status}`,
          );
        }
      }
      await pool.query("DELETE FROM public.file_assets WHERE owner_id = $1", [
        userId,
      ]);
      await pool.query("DELETE FROM public.resources WHERE uploaded_by = $1", [
        userId,
      ]);
      await pool.query("DELETE FROM public.lost_items WHERE user_id = $1", [
        userId,
      ]);
      await pool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
        [userId, memberId],
      ]);
      await pool.end();
    }
  });

  test("serves the seeded file only to a live database session", async ({ browser }) => {
    const anonymousContext = await browser.newContext();
    const anonymousResponse = await anonymousContext.request.get(
      `${appBaseURL}/api/files/${assetId}`,
    );
    expect(anonymousResponse.status()).toBe(401);
    await anonymousContext.close();

    const authenticatedContext = await browser.newContext();
    await authenticatedContext.addCookies([
      {
        name: cookieName,
        value: token,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax",
      },
      {
        name: "csrf_token",
        value: randomUUID(),
        domain: "localhost",
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax",
      },
    ]);

    const csrfCookie = (await authenticatedContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    );
    if (!csrfCookie) {
      throw new Error("Disposable CSRF cookie was not initialized");
    }
    const csrfToken = csrfCookie.value;
    const sessionHeaders = { cookie: `${cookieName}=${token}` };
    const csrfHeaders = {
      cookie: `${cookieName}=${token}; csrf_token=${csrfToken}`,
      "x-csrf-token": csrfToken,
    };
    const uploadUrl = `${appBaseURL}/api/upload`;
    const formData = {
      file: {
        name: "uploaded-e2e.pdf",
        mimeType: "application/pdf",
        buffer: content,
      },
      type: "resource",
    };
    const rejectedUpload = await authenticatedContext.request.post(uploadUrl, {
      headers: sessionHeaders,
      multipart: formData,
    });
    expect(rejectedUpload.status()).toBe(403);

    const uploadResponse = await authenticatedContext.request.post(uploadUrl, {
      headers: csrfHeaders,
      multipart: formData,
    });
    expect(uploadResponse.status()).toBe(200);
    const uploadResult = await uploadResponse.json();
    const uploadedFileId = uploadResult.data.assetId as string;

    const temporaryFileResponse = await authenticatedContext.request.get(
      `${appBaseURL}/api/files/${uploadedFileId}`,
      { headers: sessionHeaders },
    );
    expect(temporaryFileResponse.status()).toBe(200);
    expect(await temporaryFileResponse.body()).toEqual(content);

    const deleteResponse = await authenticatedContext.request.delete(
      `${uploadUrl}?fileId=${uploadedFileId}`,
      { headers: csrfHeaders },
    );
    expect(deleteResponse.status()).toBe(200);
    const deletedFileResponse = await authenticatedContext.request.get(
      `${appBaseURL}/api/files/${uploadedFileId}`,
      { headers: sessionHeaders },
    );
    expect(deletedFileResponse.status()).toBe(404);

    const response = await authenticatedContext.request.get(
      `${appBaseURL}/api/files/${assetId}`,
      { headers: sessionHeaders },
    );
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.body()).toEqual(content);

    await pool!.query("DELETE FROM auth.sessions WHERE user_id = $1", [userId]);
    const revokedResponse = await authenticatedContext.request.get(
      `${appBaseURL}/api/files/${assetId}`,
      { headers: sessionHeaders },
    );
    expect(revokedResponse.status()).toBe(401);
    await authenticatedContext.close();
  });

  test("renders the private PDF through the resource preview UI", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await addSessionCookie(page, token, cookieName);
    await page.route("**/*", async (route) => {
      const requestOrigin = new URL(route.request().url()).origin;
      const appOrigin = new URL(appBaseURL).origin;
      if (requestOrigin === appOrigin) {
        await route.continue();
      } else {
        await route.abort();
      }
    });
    const workerResponse = await context.request.get(
      `${appBaseURL}/pdf.worker.min.mjs`,
    );
    expect(workerResponse.status()).toBe(200);
    expect(workerResponse.headers()["content-type"]).toMatch(
      /javascript|ecmascript/,
    );
    const fileResponse = page.waitForResponse((response) =>
      response.url().includes(`/api/resources/${resourceId}/preview`),
    );

    const pageResponse = await page.goto(
      `${appBaseURL}/resources/preview/${resourceId}`,
    );
    expect(pageResponse?.status()).toBe(200);
    const productionCsp = pageResponse?.headers()["content-security-policy"];
    expect(productionCsp).not.toContain("'unsafe-eval'");
    expect(productionCsp).not.toContain("localhost");
    expect((await fileResponse).status()).toBe(200);
    await expect.poll(
      () =>
        page
          .locator("canvas")
          .first()
          .evaluate((canvas) => (canvas as HTMLCanvasElement).width),
      { timeout: 30000 },
    ).toBeGreaterThan(0);
    await expect(page.getByText("Page 1 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Page 2 of 2")).toBeVisible({
      timeout: 5000,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${appBaseURL}/resources/${resourceId}`);
    await expect(
      page.getByRole("heading", { name: "Disposable browser file test" }),
    ).toBeVisible();
    const detailCanvas = page.locator(".pdf-container canvas").first();
    await expect.poll(
      () =>
        detailCanvas.evaluate((canvas) => (canvas as HTMLCanvasElement).width),
      { timeout: 30000 },
    ).toBeGreaterThan(0);
    await expect.poll(async () => {
      const zoomLabel = await page.getByText(/^\d+%$/).textContent();
      return Number.parseInt(zoomLabel || "", 10);
    }).toBeLessThan(100);

    const canvasBounds = await detailCanvas.boundingBox();
    const pageBounds = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(canvasBounds?.width).toBeGreaterThan(0);
    expect(canvasBounds?.width).toBeLessThanOrEqual(pageBounds.clientWidth);
    expect(pageBounds.scrollWidth).toBeLessThanOrEqual(pageBounds.clientWidth);
    expect(
      await detailCanvas.evaluate((canvas) =>
        canvas.closest('[data-slot="card"]'),
      ),
    ).toBeNull();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect
      .poll(async () => (await detailCanvas.boundingBox())?.width || 0)
      .toBeGreaterThan(canvasBounds?.width || 0);

    await context.close();
  });

  test("renders the private lost-item image through the detail UI", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await addSessionCookie(page, token, cookieName);
    const imageResponse = page.waitForResponse((response) =>
      response.url().includes(`/api/files/${imageAssetId}`),
    );

    const pageResponse = await page.goto(
      `${appBaseURL}/lost-and-found/${lostItemId}`,
    );
    expect(pageResponse?.status()).toBe(200);
    expect((await imageResponse).status()).toBe(200);
    const image = page.getByRole("img", { name: "Synthetic private item image" });
    await expect(image).toBeVisible();
    await expect.poll(
      () => image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    await context.close();
  });

  test("uploads from both forms, denies temporary cross-user access, and serves attached files", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    const host = new URL(appBaseURL).hostname;
    const ownerCsrf = randomUUID();

    await addSessionCookie(ownerPage, token, cookieName);
    await ownerContext.addCookies([
      {
        name: "csrf_token",
        value: ownerCsrf,
        domain: host,
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax",
      },
    ]);
    await addSessionCookie(memberPage, memberToken, cookieName);

    const currentMemberCsrf = async () => {
      const csrfCookie = (await memberContext.cookies()).find(
        (cookie) => cookie.name === "csrf_token",
      );
      if (!csrfCookie) {
        throw new Error("Member CSRF cookie was not initialized");
      }
      return csrfCookie.value;
    };

    const resourceTitle = `Private form resource ${randomUUID()}`;
    let resourceAssetId = "";
    await ownerPage.route("**/api/resources", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { file_url: string };
        const id = body.file_url.match(/^\/api\/files\/([0-9a-f-]{36})$/i)?.[1];
        if (!id) {
          throw new Error("Resource form did not submit a private asset reference");
        }
        resourceAssetId = id;
        const privateRead = await memberContext.request.get(
          `${appBaseURL}/api/files/${id}`,
        );
        expect(privateRead.status()).toBe(404);
        const deniedAttach = await memberContext.request.post(
          `${appBaseURL}/api/resources`,
          {
            headers: { "x-csrf-token": await currentMemberCsrf() },
            data: {
              title: "Unauthorized attachment attempt",
              category: "notes",
              subject: "Privacy check",
              file_url: body.file_url,
            },
          },
        );
        expect(deniedAttach.status()).toBe(404);
      }
      await route.continue();
    });

    await ownerPage.goto(`${appBaseURL}/resources/upload`);
    await ownerPage.locator('input[type="file"]').setInputFiles({
      name: "browser-uploaded-notes.pdf",
      mimeType: "application/pdf",
      buffer: content,
    });
    await ownerPage.getByLabel("Title").fill(resourceTitle);
    await ownerPage
      .getByLabel("Description")
      .fill("Uploaded with the real resource form");
    await ownerPage.getByRole("combobox").nth(0).click();
    await ownerPage.getByRole("option", { name: "Notes" }).click();
    await ownerPage.getByLabel("Subject").fill("Private browser journey");
    await ownerPage.getByRole("button", { name: "Upload Resource" }).click();
    await expect(ownerPage).toHaveURL(/\/resources\?uploaded=true$/);

    const resource = await pool!.query<{
      id: string;
      file_url: string;
      file_name: string;
      file_size: number;
      file_type: string;
      downloads: number;
    }>(
      `SELECT id, file_url, file_name, file_size, file_type, downloads
       FROM public.resources WHERE title = $1 AND uploaded_by = $2`,
      [resourceTitle, userId],
    );
    expect(resource.rows).toHaveLength(1);
    expect(resource.rows[0]).toMatchObject({
      file_url: `/api/files/${resourceAssetId}`,
      file_name: "browser-uploaded-notes.pdf",
      file_size: content.length,
      file_type: "application/pdf",
      downloads: 0,
    });
    const attachedResourceId = resource.rows[0].id;
    const resourceAsset = await pool!.query<{
      status: string;
      owner_id: string;
      resource_id: string;
    }>(
      "SELECT status, owner_id, resource_id FROM public.file_assets WHERE id = $1",
      [resourceAssetId],
    );
    expect(resourceAsset.rows[0]).toEqual({
      status: "active",
      owner_id: userId,
      resource_id: attachedResourceId,
    });

    const workerResponse = await memberContext.request.get(
      `${appBaseURL}/pdf.worker.min.mjs`,
    );
    expect(workerResponse.status()).toBe(200);
    expect(workerResponse.headers()["content-type"]).toMatch(
      /javascript|ecmascript/,
    );
    const previewResponse = memberPage.waitForResponse((response) =>
      response.url().includes(`/api/resources/${attachedResourceId}/preview`),
    );
    const previewPageResponse = await memberPage.goto(
      `${appBaseURL}/resources/preview/${attachedResourceId}`,
    );
    expect(previewPageResponse?.status()).toBe(200);
    expect((await previewResponse).status()).toBe(200);
    await expect.poll(
      () =>
        memberPage
          .locator("canvas")
          .first()
          .evaluate((canvas) => (canvas as HTMLCanvasElement).width),
      { timeout: 30000 },
    ).toBeGreaterThan(0);

    const downloaded = await memberContext.request.post(
      `${appBaseURL}/api/resources/${attachedResourceId}/download`,
      { headers: { "x-csrf-token": await currentMemberCsrf() } },
    );
    expect(downloaded.status()).toBe(200);
    const downloadedBytes = await downloaded.body();
    expect(downloadedBytes).toEqual(content);
    expect(createHash("sha256").update(downloadedBytes).digest("hex")).toBe(
      createHash("sha256").update(content).digest("hex"),
    );
    expect(
      (
        await pool!.query<{ downloads: number }>(
          "SELECT downloads FROM public.resources WHERE id = $1",
          [attachedResourceId],
        )
      ).rows[0].downloads,
    ).toBe(1);

    const lostItemTitle = `Private form photo ${randomUUID()}`;
    let imageAssetIdFromForm = "";
    await ownerPage.unroute("**/api/resources");
    await ownerPage.route("**/api/lost-items", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as {
          item_image_url: string;
        };
        const id = body.item_image_url.match(
          /^\/api\/files\/([0-9a-f-]{36})$/i,
        )?.[1];
        if (!id) {
          throw new Error("Lost-item form did not submit a private asset reference");
        }
        imageAssetIdFromForm = id;
        const privateRead = await memberContext.request.get(
          `${appBaseURL}/api/files/${id}`,
        );
        expect(privateRead.status()).toBe(404);
        const deniedAttach = await memberContext.request.post(
          `${appBaseURL}/api/lost-items`,
          {
            headers: { "x-csrf-token": await currentMemberCsrf() },
            data: {
              title: "Unauthorized photo attachment",
              description: "Should not attach another user's upload",
              category: "other",
              location: "Test location",
              status: "lost",
              item_image_url: body.item_image_url,
            },
          },
        );
        expect(deniedAttach.status()).toBe(404);
      }
      await route.continue();
    });

    await ownerPage.setViewportSize({ width: 390, height: 844 });
    await ownerPage.goto(`${appBaseURL}/lost-and-found/post`);
    const imageDropZone = ownerPage.locator("label:has(#item-image)");
    const imageUploadInstructions = ownerPage.locator(
      "p:has(#item-image-limits)",
    );
    await expect(imageDropZone).toBeVisible();
    await expect(imageUploadInstructions).toBeVisible();
    const imageUploadLayout = await Promise.all([
      imageDropZone.evaluate((element) => ({
        width: element.clientWidth,
        scrollWidth: element.scrollWidth,
      })),
      imageUploadInstructions.evaluate((element) => ({
        width: element.clientWidth,
        scrollWidth: element.scrollWidth,
      })),
    ]);
    const viewportWidth = await ownerPage.evaluate(
      () => document.documentElement.clientWidth,
    );
    expect(imageUploadLayout[0].width).toBeLessThanOrEqual(viewportWidth);
    expect(imageUploadLayout[0].scrollWidth).toBeLessThanOrEqual(
      imageUploadLayout[0].width,
    );
    expect(imageUploadLayout[1].scrollWidth).toBeLessThanOrEqual(
      imageUploadLayout[1].width,
    );
    const photoUpload = ownerPage.waitForResponse(
      (response) =>
        response.url().endsWith("/api/upload") &&
        response.request().method() === "POST",
    );
    await ownerPage.locator('input[type="file"]').setInputFiles({
      name: "browser-uploaded-item.png",
      mimeType: "image/png",
      buffer: imageContent,
    });
    expect((await photoUpload).status()).toBe(200);
    await ownerPage.getByPlaceholder("e.g., Red Backpack, Samsung Galaxy Phone").fill(
      lostItemTitle,
    );
    await ownerPage
      .getByPlaceholder(
        "Describe the item in detail (color, brand, distinguishing features, etc.)",
      )
      .fill("Uploaded with the actual lost-item form");
    await ownerPage.getByRole("combobox").nth(0).click();
    await ownerPage.getByRole("option", { name: "Other" }).click();
    await ownerPage.getByRole("combobox").nth(1).click();
    await ownerPage.getByRole("option", { name: "Lost" }).click();
    await ownerPage
      .getByPlaceholder("Where was the item lost/found?")
      .fill("Campus library");
    await ownerPage.getByRole("button", { name: "Post Item" }).click();
    await expect(ownerPage).toHaveURL(/\/lost-and-found$/);

    const lostItem = await pool!.query<{
      id: string;
      item_image_url: string;
    }>(
      `SELECT id, item_image_url FROM public.lost_items
       WHERE title = $1 AND user_id = $2`,
      [lostItemTitle, userId],
    );
    expect(lostItem.rows).toHaveLength(1);
    expect(lostItem.rows[0].item_image_url).toBe(
      `/api/files/${imageAssetIdFromForm}`,
    );
    const attachedImage = await pool!.query<{
      status: string;
      owner_id: string;
      lost_item_id: string;
    }>(
      "SELECT status, owner_id, lost_item_id FROM public.file_assets WHERE id = $1",
      [imageAssetIdFromForm],
    );
    expect(attachedImage.rows[0]).toEqual({
      status: "active",
      owner_id: userId,
      lost_item_id: lostItem.rows[0].id,
    });

    if (process.env.PRIVATE_FILE_E2E_RESTART_APP === "true") {
      const composeProject = process.env.PRIVATE_FILE_E2E_COMPOSE_PROJECT;
      const composeEnvFile = process.env.PRIVATE_FILE_E2E_COMPOSE_ENV_FILE;
      if (!composeProject || !composeEnvFile) {
        throw new Error(
          "App restart verification requires an isolated Compose project and env file",
        );
      }
      execFileSync(
        "docker",
        [
          "compose",
          "--env-file",
          composeEnvFile,
          "-p",
          composeProject,
          "-f",
          "compose.yaml",
          "-f",
          ".compose.integration.yaml",
          "restart",
          "app",
        ],
        { cwd: process.cwd(), stdio: "inherit", timeout: 60_000 },
      );
      await expect
        .poll(
          async () => {
            try {
              return (
                await memberContext.request.get(`${appBaseURL}/api/health/ready`, {
                  timeout: 5000,
                })
              ).status();
            } catch {
              return 0;
            }
          },
          { timeout: 60_000 },
        )
        .toBe(200);
      const resourceAfterRestart = await memberContext.request.get(
        `${appBaseURL}/api/files/${resourceAssetId}`,
      );
      expect(resourceAfterRestart.status()).toBe(200);
      expect(await resourceAfterRestart.body()).toEqual(content);
      const imageAfterRestart = await memberContext.request.get(
        `${appBaseURL}/api/files/${imageAssetIdFromForm}`,
      );
      expect(imageAfterRestart.status()).toBe(200);
      expect(await imageAfterRestart.body()).toEqual(imageContent);
      const redownloaded = await memberContext.request.post(
        `${appBaseURL}/api/resources/${attachedResourceId}/download`,
        { headers: { "x-csrf-token": await currentMemberCsrf() } },
      );
      expect(redownloaded.status()).toBe(200);
      expect(createHash("sha256").update(await redownloaded.body()).digest("hex")).toBe(
        createHash("sha256").update(content).digest("hex"),
      );
    }

    const imageResponse = memberPage.waitForResponse((response) =>
      response.url().includes(`/api/files/${imageAssetIdFromForm}`),
    );
    const detailResponse = await memberPage.goto(
      `${appBaseURL}/lost-and-found/${lostItem.rows[0].id}`,
    );
    expect(detailResponse?.status()).toBe(200);
    expect((await imageResponse).status()).toBe(200);
    await expect(
      memberPage.getByRole("img", { name: lostItemTitle }),
    ).toBeVisible();

    await ownerContext.close();
    await memberContext.close();
  });
});
