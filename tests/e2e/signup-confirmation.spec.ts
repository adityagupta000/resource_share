import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";

type MailpitMessage = {
  ID?: string;
  To?: Array<{ Address?: string }>;
  Subject?: string;
};

async function waitForMessage(
  page: import("@playwright/test").Page,
  mailpitBaseURL: string,
  email: string,
  subject: RegExp,
  excludedIds: string[] = [],
): Promise<{ id: string; body: string }> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await page.request.get(
      `${mailpitBaseURL}/api/v1/messages?limit=50`,
    );
    if (!response.ok()) {
      throw new Error(`Mailpit returned HTTP ${response.status()}`);
    }

    const data = (await response.json()) as { messages?: MailpitMessage[] };
    const message = data.messages?.find(
      (candidate) =>
        Boolean(candidate.ID) &&
        !excludedIds.includes(candidate.ID!) &&
        subject.test(candidate.Subject || "") &&
        candidate.To?.some(
          (recipient) =>
            recipient.Address?.toLowerCase() === email.toLowerCase(),
        ),
    );
    if (message?.ID) {
      const detail = await page.request.get(
        `${mailpitBaseURL}/api/v1/message/${encodeURIComponent(message.ID)}`,
      );
      if (!detail.ok()) {
        throw new Error(`Mailpit message lookup returned HTTP ${detail.status()}`);
      }
      const content = (await detail.json()) as {
        Text?: string;
        HTML?: string;
      };
      return {
        id: message.ID,
        body: `${content.Text || ""}\n${content.HTML || ""}`,
      };
    }

    await page.waitForTimeout(1000);
  }

  throw new Error(`Timed out waiting for ${subject} email to ${email}`);
}

function extractAuthLink(body: string, route: "confirm" | "reset") {
  const path =
    route === "confirm"
      ? "/api/auth/confirm"
      : "/api/auth/reset-password/confirm";
  const link = body.match(
    new RegExp(`https?:[^\\s"'<>]+${path.replaceAll("/", "\\/")}\\?token=[a-f0-9]+`),
  )?.[0];
  if (!link) {
    throw new Error(`Email did not contain a ${route} link`);
  }
  return new URL(link.replaceAll("&amp;", "&"));
}

test("signup, resend, confirmation, reset and session revocation work through Mailpit", async ({
  page,
  browser,
  baseURL,
}) => {
  const mailpitBaseURL = process.env.MAILPIT_BASE_URL;
  test.skip(!mailpitBaseURL, "requires an isolated app and Mailpit stack");
  if (!mailpitBaseURL || !baseURL) {
    throw new Error("PLAYWRIGHT_BASE_URL and MAILPIT_BASE_URL are required");
  }

  const email = `release-${randomUUID()}@example.test`;
  const initialPassword = `Initial-Demo-123!${"x".repeat(140)}`;
  const resetPassword = "Reset-Demo-456!";
  const secondaryContext = await browser.newContext({ baseURL });
  await secondaryContext.setExtraHTTPHeaders({
    "x-campusconnect-client-ip": "198.51.100.78",
  });
  const secondaryPage = await secondaryContext.newPage();

  try {
    await page.setExtraHTTPHeaders({
      "x-campusconnect-client-ip": "198.51.100.77",
    });
    await page.goto("/");
    await page.getByRole("link", { name: "Get started", exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/sign-up$/);

    const logoResponse = await page.request.get(
      `${baseURL}/cam_logo.png`,
    );
    expect(logoResponse.status()).toBe(200);
    expect(logoResponse.headers()["content-type"]).toContain("image/png");

    await page.locator("#name").fill("Release Demo Student");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(initialPassword);
    await page.locator("#repeat-password").fill(initialPassword);
    const submit = page.getByRole("button", { name: "Create account" });
    await expect(submit).toBeEnabled();
    const signupResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/signup" &&
        response.request().method() === "POST",
    );
    await submit.click();
    const signup = await signupResponse;
    expect(signup.status(), await signup.text()).toBe(201);
    await expect(page).toHaveURL(/\/auth\/sign-up-success/);

    const firstEmail = await waitForMessage(
      page,
      mailpitBaseURL,
      email,
      /Confirm Your Email/i,
    );
    const firstLink = extractAuthLink(firstEmail.body, "confirm");
    expect(firstLink.origin).toBe(new URL(baseURL).origin);

    const resend = await page.request.post(
      `${baseURL}/api/auth/resend-confirmation`,
      {
        data: { email },
        headers: { "x-campusconnect-client-ip": "198.51.100.77" },
      },
    );
    expect(resend.status(), await resend.text()).toBe(200);
    const resendBody = await resend.json();
    expect(resendBody.success).toBe(true);

    const secondEmail = await waitForMessage(
      page,
      mailpitBaseURL,
      email,
      /Confirm Your Email/i,
      [firstEmail.id],
    );
    const secondLink = extractAuthLink(secondEmail.body, "confirm");
    expect(secondLink.searchParams.get("token")).not.toBe(
      firstLink.searchParams.get("token"),
    );

    await page.goto(firstLink.toString());
    await expect(
      page.getByRole("button", { name: "Confirm email and continue" }),
    ).toBeVisible();
    const firstConfirmGet = await page.request.get(firstLink.toString(), {
      maxRedirects: 0,
    });
    expect(firstConfirmGet.status()).toBe(307);
    const missingPassword = await page.request.post(
      `${baseURL}/api/auth/confirm?token=${encodeURIComponent(
        firstLink.searchParams.get("token") || "",
      )}`,
      {
        data: {},
        headers: { "x-campusconnect-client-ip": "198.51.100.77" },
      },
    );
    expect(missingPassword.status()).toBe(400);

    await page.goto(secondLink.toString());
    await expect(
      page.getByRole("button", { name: "Confirm email and continue" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Current password", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Reset it" }),
    ).toHaveAttribute("href", "/auth/forgot-password");
    await page
      .getByLabel("Current password", { exact: true })
      .fill("Wrong-Password-123!");
    await page.getByRole("button", { name: "Confirm email and continue" }).click();
    await expect(
      page.getByText(/password or confirmation link is invalid or expired/i),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/sign-up-success\?.*token=/);
    await page
      .getByLabel("Current password", { exact: true })
      .fill(initialPassword);
    await page.getByRole("button", { name: "Confirm email and continue" }).click();
    await expect(page).toHaveURL(/\/dashboard(?:\/|$)/);

    const duplicate = await page.request.post(`${baseURL}/api/auth/signup`, {
      data: {
        email,
        password: initialPassword,
        name: "Release Demo Student",
      },
      headers: { "x-campusconnect-client-ip": "198.51.100.77" },
    });
    expect(duplicate.status()).toBe(409);

    await secondaryPage.goto("/auth/login");
    await secondaryPage.route("**/api/auth/signin", (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          "x-campusconnect-client-ip": "198.51.100.78",
        },
      }),
    );
    await secondaryPage.locator('input[type="email"]').fill(email);
    await secondaryPage.locator('input[type="password"]').fill(initialPassword);
    await secondaryPage.getByRole("button", { name: /sign in/i }).click();
    await expect(secondaryPage).toHaveURL(/\/dashboard(?:\/|$)/);

    await page.goto("/auth/forgot-password");
    await page.locator('input[type="email"]').fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(
      page.getByText(
        "If an account exists for that email, a reset link has been sent.",
      ),
    ).toBeVisible();

    const resetEmail = await waitForMessage(
      page,
      mailpitBaseURL,
      email,
      /Reset Your Password/i,
    );
    const resetLink = extractAuthLink(resetEmail.body, "reset");
    expect(resetLink.origin).toBe(new URL(baseURL).origin);
    await page.goto(resetLink.toString());
    await page.getByLabel("New Password", { exact: true }).fill(resetPassword);
    await page
      .getByLabel("Confirm New Password", { exact: true })
      .fill(resetPassword);
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.getByText("Password reset successfully.")).toBeVisible();

    const reusedReset = await page.request.post(
      `${baseURL}/api/auth/reset-password/confirm`,
      {
        data: { token: resetLink.searchParams.get("token"), password: resetPassword },
        headers: { "x-campusconnect-client-ip": "198.51.100.77" },
      },
    );
    expect(reusedReset.status()).toBe(400);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/auth\/login/);
    await secondaryPage.goto("/dashboard");
    await expect(secondaryPage).toHaveURL(/\/auth\/login/);

    await secondaryPage.locator('input[type="email"]').fill(email);
    await secondaryPage.locator('input[type="password"]').fill(resetPassword);
    await secondaryPage.getByRole("button", { name: /sign in/i }).click();
    await expect(secondaryPage).toHaveURL(/\/dashboard(?:\/|$)/);

    await secondaryPage.getByRole("button", { name: "Sign out" }).click();
    await expect(secondaryPage).toHaveURL(/\/auth\/login/);
    const protectedResponse = await secondaryPage.request.get(
      `${baseURL}/api/resources`,
    );
    expect(protectedResponse.status()).toBe(401);
  } finally {
    await secondaryContext.close();
  }
});
