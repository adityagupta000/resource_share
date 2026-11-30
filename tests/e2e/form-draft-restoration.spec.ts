import { expect, test } from "@playwright/test";

test("login restores the email draft but never restores the password", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 401, body: JSON.stringify({ error: "No session" }) }),
  );
  await page.goto("/auth/login");

  await page.getByLabel("Email").fill("draft@example.test");
  await page.getByLabel("Password").fill("NeverPersistThis-123!");
  await page.reload();

  await expect(page.getByLabel("Email")).toHaveValue("draft@example.test");
  await expect(page.getByLabel("Password")).toHaveValue("");
});
