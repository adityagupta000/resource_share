import { expect, test } from "@playwright/test";

test("general authentication failures use the bottom-right 3-second toast", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 401, body: JSON.stringify({ error: "No session" }) }),
  );
  await page.route("**/api/auth/signin", (route) =>
    route.fulfill({
      status: 503,
      body: JSON.stringify({ error: "Login failed. Please try again." }),
    }),
  );
  await page.goto("/auth/login");
  await page.getByLabel("Email").fill("student@example.test");
  await page.getByLabel("Password").fill("Incorrect-Password-123!");

  const startedAt = Date.now();
  await page.getByRole("button", { name: "Sign in" }).click();

  const toast = page.locator("[data-sonner-toast]").filter({
    hasText: /failed|unexpected|network/i,
  });
  await expect(toast).toBeVisible();
  const toaster = page.locator("[data-sonner-toaster]");
  await expect(toaster).toHaveAttribute("data-x-position", "right");
  await expect(toaster).toHaveAttribute("data-y-position", "bottom");

  await expect(toast).toBeHidden({ timeout: 6000 });
  const elapsedMs = Date.now() - startedAt;
  expect(elapsedMs).toBeGreaterThanOrEqual(2500);
  expect(elapsedMs).toBeLessThan(5000);
});
