import { randomInt, randomUUID } from "node:crypto";
import { hash } from "argon2";
import { Pool } from "pg";
import { test, expect, type Page } from "@playwright/test";

const databaseFixtureEnabled =
  process.env.PHASE08_DATABASE_E2E === "true";
const testEmail = `browser-auth-${randomUUID()}@example.test`;
const testPassword = "Interview-Pass-123!";
let fixturePool: Pool | undefined;

async function signIn(page: Page, clientIp: string) {
  await page.route("**/api/auth/signin", (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-campusconnect-client-ip": clientIp,
      },
    }),
  );
  await page.locator('input[type="email"]').fill(testEmail);
  await page.locator('input[type="password"]').fill(testPassword);
  await page.getByRole("button", { name: /sign in/i }).click();
}

function getLocalTestOrigin(baseURL: string | undefined): string {
  if (!baseURL) {
    throw new Error("The redirect regression requires a local test origin.");
  }
  const origin = new URL(baseURL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
    throw new Error("The redirect regression requires a local test origin.");
  }
  return origin.origin;
}

test.describe("Authentication Flow", () => {
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({
      "x-campusconnect-client-ip": `198.51.100.${randomInt(1, 255)}`,
    });
  });

  test.beforeAll(async () => {
    if (!databaseFixtureEnabled) {
      return;
    }

    const requiredVariables = [
      "DB_HOST",
      "DB_NAME",
      "DB_USER",
      "DB_PASSWORD",
    ] as const;
    const missing = requiredVariables.filter(
      (name) => !process.env[name],
    );
    if (missing.length > 0) {
      throw new Error(
        `Authentication browser fixtures require ${missing.join(", ")}.`,
      );
    }

    fixturePool = new Pool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });

    await fixturePool.query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, $3, NOW(), $4)`,
      [
        randomUUID(),
        testEmail,
        await hash(testPassword),
        JSON.stringify({ name: "Browser Auth Student" }),
      ],
    );
  });

  test.afterAll(async () => {
    if (fixturePool) {
      await fixturePool.query("DELETE FROM auth.users WHERE email = $1", [
        testEmail,
      ]);
      await fixturePool.end();
    }
  });

  test("Get Started and Sign up links reach the registration page", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Get started", exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/sign-up$/);
    await expect(page.getByText("Create an account", { exact: true })).toBeVisible();
    const signUpHomeLink = page.getByRole("link", {
      name: "Return to home",
      exact: true,
    });
    await expect(signUpHomeLink).toHaveAttribute("href", "/");
    await signUpHomeLink.click();
    await expect(page).toHaveURL("/");

    await page.goto("/auth/login");
    const signInHomeLink = page.getByRole("link", {
      name: "Return to home",
      exact: true,
    });
    await expect(signInHomeLink).toHaveAttribute("href", "/");
    await signInHomeLink.click();
    await expect(page).toHaveURL("/");

    await page.goto("/auth/login");
    await page.getByRole("link", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/auth\/sign-up$/);
  });

  test("login form hydrates with a nonce-based script policy", async ({
    page,
  }) => {
    const cspViolations: string[] = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /content security policy|refused to execute/i.test(message.text())
      ) {
        cspViolations.push(message.text());
      }
    });
    const response = await page.goto("/auth/login");
    expect(response?.status()).toBe(200);
    const csp = response?.headers()["content-security-policy"] || "";
    const scriptSource = csp
      .split("; ")
      .find((directive) => directive.startsWith("script-src"));
    expect(scriptSource).toMatch(/'self' 'nonce-[^']+'/);
    expect(scriptSource).not.toContain("'unsafe-inline'");
    if (process.env.PLAYWRIGHT_EXPECT_PRODUCTION_CSP === "true") {
      expect(scriptSource).not.toContain("'unsafe-eval'");
      expect(csp).not.toContain("localhost");
    } else {
      expect(csp).toContain("'unsafe-eval'");
    }

    const nonce = csp.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    const inlineScriptNonces = await page
      .locator("script:not([src])")
      .evaluateAll((scripts) =>
        scripts
          .filter((script) => script.textContent?.trim())
          .map((script) => script.nonce),
      );
    expect(inlineScriptNonces.length).toBeGreaterThan(0);
    expect(inlineScriptNonces.every((scriptNonce) => scriptNonce === nonce)).toBe(
      true,
    );
    await page.route("**/api/auth/signin", (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "Synthetic login rejection" }),
      }),
    );
    await page.locator('input[type="email"]').fill("synthetic@example.test");
    await page.locator('input[type="password"]').fill("Synthetic-Password-123!");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByText("Synthetic login rejection")).toBeVisible();
    expect(cspViolations).toEqual([]);
  });

  test("user can login", async ({ page }) => {
    test.skip(
      !databaseFixtureEnabled,
      "requires the isolated PostgreSQL browser fixture",
    );

    await page.goto("/auth/login");
    await signIn(page, "198.51.100.40");
    await expect(page).toHaveURL(/\/dashboard(?:\/|$)/);
  });

  test("login preserves a same-origin redirectTo deep link", async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !databaseFixtureEnabled,
      "requires the isolated PostgreSQL browser fixture",
    );
    const origin = getLocalTestOrigin(baseURL);
    const requestedUrl = "/resources?category=notes&search=lecture#results";
    const redirectTo = "/resources?category=notes&search=lecture";

    await page.goto(requestedUrl);
    const loginUrl = new URL(page.url());
    expect(loginUrl.pathname).toBe("/auth/login");
    expect(loginUrl.searchParams.get("redirectTo")).toBe(redirectTo);
    expect(loginUrl.hash).toBe("#results");
    await signIn(page, "198.51.100.31");

    await expect(page).toHaveURL(new URL(requestedUrl, origin).href);
  });

  test("login sends a cross-origin redirectTo to the dashboard fallback", async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !databaseFixtureEnabled,
      "requires the isolated PostgreSQL browser fixture",
    );
    const origin = getLocalTestOrigin(baseURL);

    await page.goto(
      `/auth/login?${new URLSearchParams({
        redirectTo: "https://attacker.example/landing",
      }).toString()}`,
    );
    await signIn(page, "198.51.100.32");

    await expect(page).toHaveURL(new URL("/dashboard", origin).href);
  });

  test("user sees an error on invalid credentials", async ({ page }) => {
    await page.goto("/auth/login");
    await page.locator('input[type="email"]').fill("missing@example.test");
    await page.locator('input[type="password"]').fill("Wrong-Pass-123!");
    const rejectedLogin = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/auth/signin",
    );
    await page.getByRole("button", { name: /sign in/i }).click();
    expect((await rejectedLogin).status()).toBe(401);
    await expect(
      page
        .getByRole("region", { name: /^Notifications/ })
        .getByText("Invalid email or password", { exact: true }),
    ).toBeVisible();
  });

  test("user can request password recovery", async ({ page }) => {
    test.skip(
      !databaseFixtureEnabled,
      "requires the isolated PostgreSQL browser fixture",
    );

    await page.goto("/auth/forgot-password");
    await page.locator('input[type="email"]').fill(testEmail);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByText(
        /If an account exists for that email, a reset link has been sent\./,
      ),
    ).toBeVisible();
  });

  test("authenticated user can logout and loses protected access", async ({
    page,
    baseURL,
  }) => {
    test.skip(
      !databaseFixtureEnabled,
      "requires the isolated PostgreSQL browser fixture",
    );
    if (!baseURL) {
      throw new Error("PLAYWRIGHT_BASE_URL is required for the logout check.");
    }

    await page.goto("/auth/login");
    await signIn(page, "198.51.100.41");
    await expect(page).toHaveURL(/\/dashboard(?:\/|$)/);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/auth\/login/);
    const protectedResponse = await page.request.get(
      `${baseURL}/api/resources`,
    );
    expect(protectedResponse.status()).toBe(401);
  });

  test("unauthenticated user is redirected from dashboard", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});
