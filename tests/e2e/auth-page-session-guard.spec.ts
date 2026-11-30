import { expect, test } from "@playwright/test";

test("direct auth URLs and browser Back remain available for an invalid session", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 401, body: JSON.stringify({ error: "Invalid session" }) }),
  );

  await page.goto("/auth/login");
  await expect(page.getByText("Welcome back", { exact: true })).toBeVisible();
  await page.goto("/auth/sign-up");
  await expect(page.getByText("Create an account", { exact: true })).toBeVisible();
  await page.goBack();

  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(page.getByText("Welcome back", { exact: true })).toBeVisible();
});
