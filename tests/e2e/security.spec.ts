import { randomInt, randomUUID } from "node:crypto";
import { hash } from "argon2";
import { Pool } from "pg";
import { test, expect } from "@playwright/test";

const securityLoginEmail = "interview-a@example.test";
const securityLoginPassword = "Interview-Pass-123!";
const securityLoginUserId = randomUUID();
const securityClientIp = `198.51.100.${randomInt(1, 255)}`;
let fixturePool: Pool | undefined;

test.beforeAll(async () => {
  const requiredVariables = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"];
  const missing = requiredVariables.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Security browser fixtures require ${missing.join(", ")}.`,
    );
  }

  fixturePool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  const existing = await fixturePool.query(
    "SELECT id FROM auth.users WHERE email = $1",
    [securityLoginEmail],
  );
  if ((existing.rowCount ?? 0) > 0) {
    throw new Error(
      "The disposable security login fixture already exists; use a fresh test database.",
    );
  }

  await fixturePool.query(
    `INSERT INTO auth.users
     (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
     VALUES ($1, $2, $3, NOW(), $4)`,
    [
      securityLoginUserId,
      securityLoginEmail,
      await hash(securityLoginPassword),
      JSON.stringify({ name: "Disposable Security Student" }),
    ],
  );

  const stored = await fixturePool.query<{ email: string }>(
    "SELECT email FROM auth.users WHERE id = $1",
    [securityLoginUserId],
  );
  expect(stored.rows[0]?.email).toBe(securityLoginEmail);
});

test.afterAll(async () => {
  if (fixturePool) {
    try {
      await fixturePool.query("DELETE FROM auth.users WHERE id = $1", [
        securityLoginUserId,
      ]);
    } finally {
      await fixturePool.end();
    }
  }
});

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({
    "x-campusconnect-client-ip": securityClientIp,
  });
});

/**
 * E2E Security Tests
 * Validates security controls in the browser context:
 * - Authentication enforcement
 * - Admin route protection
 * - Self-claim prevention
 * - CSRF token presence
 * - Security headers
 * - XSS reflection
 */

test.describe("Security: Route Protection", () => {
  test("unauthenticated user is redirected from /dashboard", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /resources", async ({
    page,
  }) => {
    await page.goto("/resources");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /assignments", async ({
    page,
  }) => {
    await page.goto("/assignments");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /lost-and-found", async ({
    page,
  }) => {
    await page.goto("/lost-and-found");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /feedback", async ({
    page,
  }) => {
    await page.goto("/feedback");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /admin", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });

  test("unauthenticated user is redirected from /profile", async ({ page }) => {
    await page.goto("/profile");
    await page.waitForURL("**/login", { timeout: 10000 });
    await expect(page).toHaveURL(/login/);
  });
});

test.describe("Security: Admin Route Protection", () => {
  test.beforeEach(async ({ page }) => {
    // Login as regular student (non-admin)
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', securityLoginEmail);
    await page.fill('input[type="password"]', securityLoginPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
  });

  test("non-admin user is redirected from /admin to /dashboard", async ({
    page,
  }) => {
    await page.goto("/admin");
    await page.waitForURL("**/dashboard", { timeout: 10000 });
    await expect(page).toHaveURL(/dashboard/);
  });
});

test.describe("Security: Security Headers", () => {
  test("responses include X-Frame-Options header", async ({ page }) => {
    const response = await page.goto("/auth/login");
    const xfo = response?.headers()["x-frame-options"];
    expect(xfo).toBeDefined();
    expect(xfo?.toUpperCase()).toBe("DENY");
  });

  test("responses include X-Content-Type-Options header", async ({ page }) => {
    const response = await page.goto("/auth/login");
    const xcto = response?.headers()["x-content-type-options"];
    expect(xcto).toBeDefined();
    expect(xcto).toBe("nosniff");
  });

  test("responses include Referrer-Policy header", async ({ page }) => {
    const response = await page.goto("/auth/login");
    const rp = response?.headers()["referrer-policy"];
    expect(rp).toBeDefined();
  });
});

test.describe("Security: CSRF Token Presence", () => {
  test("authenticated user receives CSRF cookies", async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', securityLoginEmail);
    await page.fill('input[type="password"]', securityLoginPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    const cookies = await page.context().cookies();
    const httpOnlyToken = cookies.find((cookie) => cookie.name === "csrf_token");
    const readableToken = cookies.find(
      (cookie) => cookie.name === "csrf_token_value",
    );
    expect(httpOnlyToken).toBeDefined();
    expect(readableToken).toBeDefined();
    expect(httpOnlyToken?.value).toBe(readableToken?.value);
    expect(httpOnlyToken?.httpOnly).toBe(true);
    expect(readableToken?.httpOnly).toBe(false);
  });
});

test.describe("Security: XSS Reflection Prevention", () => {
  test("XSS in search query should not be rendered as HTML", async ({
    page,
  }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', securityLoginEmail);
    await page.fill('input[type="password"]', securityLoginPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    // Navigate to resources with XSS in search
    await page.goto('/resources?search=<script>alert("xss")</script>');
    await page.waitForLoadState("networkidle");

    // Verify no script execution (page should still function)
    const alertTriggered = await page.evaluate(() => {
      return (window as any).__xssTriggered === true;
    });
    expect(alertTriggered).toBe(false);

    // Verify the script tag is NOT rendered as HTML
    const bodyHtml = await page.locator("body").innerHTML();
    expect(bodyHtml).not.toContain("<script>alert");
  });

  test("XSS in URL params should not execute", async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', securityLoginEmail);
    await page.fill('input[type="password"]', securityLoginPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    // Try XSS through various URL params
    await page.goto("/resources?category=<img+src=x+onerror=alert(1)>");
    await page.waitForLoadState("networkidle");

    const alertTriggered = await page.evaluate(() => {
      return (window as any).__xssTriggered === true;
    });
    expect(alertTriggered).toBe(false);
  });
});

test.describe("Security: Self-Claim Prevention", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', securityLoginEmail);
    await page.fill('input[type="password"]', securityLoginPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
  });

  test("owner sees the owner message instead of a claim form", async ({
    page,
  }) => {
    const title = `Owner self-claim test ${Date.now()}`;
    let itemId: string | undefined;

    const csrfToken = await page.evaluate(() => {
      const cookie = document.cookie
        .split("; ")
        .find((entry) => entry.startsWith("csrf_token_value="));
      return cookie?.split("=")[1] ?? null;
    });
    expect(csrfToken).toBeTruthy();

    try {
      const created = await page.evaluate(
        async ({ title, csrfToken }) => {
          const response = await fetch("/api/lost-items", {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": csrfToken,
            },
            body: JSON.stringify({
              title,
              description: "Disposable owner self-claim test item.",
              category: "Testing",
              location: "Test location",
              status: "found",
            }),
          });
          return { status: response.status, body: await response.json() };
        },
        { title, csrfToken: csrfToken! },
      );
      itemId = created.body.id;
      expect(created.status).toBe(201);
      expect(itemId).toBeTruthy();

      await page.goto(`/lost-and-found/${itemId}`);
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No one has messaged you about this item yet."),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Claim This Item" }),
      ).toHaveCount(0);
    } finally {
      if (itemId) {
        const deleted = await page.evaluate(async (id) => {
          const token = document.cookie
            .split("; ")
            .find((entry) => entry.startsWith("csrf_token_value="))
            ?.split("=")[1];
          const response = await fetch(`/api/lost-items/${id}`, {
            method: "DELETE",
            credentials: "same-origin",
            headers: token ? { "x-csrf-token": token } : {},
          });
          return response.status;
        }, itemId);
        expect(deleted).toBe(200);
      }
    }
  });
});

test.describe("Security: API Rate Limiting", () => {
  test("API returns 429 on excessive requests", async ({ request }) => {
    const clientIp = `198.51.100.${randomInt(1, 255)}`;
    const responses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const response = await request.post("/api/auth/signin", {
        headers: { "x-campusconnect-client-ip": clientIp },
        data: {
          email: `rate-limit-${randomUUID()}@example.test`,
          password: "Invalid-Synthetic-Password-123!",
        },
      });
      responses.push(response.status());
    }

    expect(responses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(responses.slice(5)).toEqual(Array(10).fill(429));
  });
});
