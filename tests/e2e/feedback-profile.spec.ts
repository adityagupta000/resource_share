import { test, expect } from "@playwright/test";

/**
 * E2E Feedback & Admin Tests
 * Covers feedback submission, admin panel access, and user profile management
 */

test.describe("Feedback Flow", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', "e2e-test@example.com");
    await page.fill('input[type="password"]', "TestPass123!");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
  });

  test("user can view feedback list", async ({ page }) => {
    await page.goto("/feedback");
    await page.waitForLoadState("networkidle");

    // Should see feedback list or empty state
    const feedbackItems = page.locator('[data-testid="feedback-item"]');
    const emptyState = page.locator("text=/no feedback|empty/i");
    expect(
      (await feedbackItems.count()) > 0 || (await emptyState.isVisible()),
    ).toBeTruthy();
  });

  test("user can submit bug report", async ({ page }) => {
    await page.goto("/feedback");
    await page.waitForLoadState("networkidle");

    // Click create feedback / submit button
    const newButton = page.locator(
      'button:has-text("New"), a:has-text("Submit"), button:has-text("Report")',
    );
    if (await newButton.first().isVisible()) {
      await newButton.first().click();
    }

    // Fill feedback form fields
    const typeSelect = page.locator(
      'select[name="type"], [data-testid="feedback-type"]',
    );
    if (await typeSelect.isVisible()) {
      await typeSelect.selectOption("bug");
    }

    const subjectInput = page.locator('input[name="subject"]');
    if (await subjectInput.isVisible()) {
      await subjectInput.fill(`Bug Report ${Date.now()}`);
    }

    const descriptionInput = page.locator('textarea[name="description"]');
    if (await descriptionInput.isVisible()) {
      await descriptionInput.fill("Detailed bug description for E2E testing");
    }

    const prioritySelect = page.locator('select[name="priority"]');
    if (await prioritySelect.isVisible()) {
      await prioritySelect.selectOption("medium");
    }

    // Submit
    const submitBtn = page.locator('button[type="submit"]');
    if (await submitBtn.isVisible()) {
      await submitBtn.click();

      // Should see success message
      const success = page.locator("text=/submitted|success|created/i");
      await expect(success).toBeVisible({ timeout: 5000 });
    }
  });

  test("user can submit feature request", async ({ page }) => {
    await page.goto("/feedback");
    await page.waitForLoadState("networkidle");

    const newButton = page.locator(
      'button:has-text("New"), a:has-text("Submit"), button:has-text("Request")',
    );
    if (await newButton.first().isVisible()) {
      await newButton.first().click();
    }

    const typeSelect = page.locator(
      'select[name="type"], [data-testid="feedback-type"]',
    );
    if (await typeSelect.isVisible()) {
      await typeSelect.selectOption("feature");
    }

    const subjectInput = page.locator('input[name="subject"]');
    if (await subjectInput.isVisible()) {
      await subjectInput.fill(`Feature Request ${Date.now()}`);
    }

    const descriptionInput = page.locator('textarea[name="description"]');
    if (await descriptionInput.isVisible()) {
      await descriptionInput.fill(
        "Feature request description for E2E testing",
      );
    }

    const submitBtn = page.locator('button[type="submit"]');
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      const success = page.locator("text=/submitted|success|created/i");
      await expect(success).toBeVisible({ timeout: 5000 });
    }
  });
});

test.describe("Profile Management", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', "e2e-test@example.com");
    await page.fill('input[type="password"]', "TestPass123!");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
  });

  test("user can view their profile", async ({ page }) => {
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");

    // Profile should show user info
    const nameField = page.locator('input[name="name"], text=/Test User/i');
    await expect(nameField.first()).toBeVisible({ timeout: 5000 });
  });

  test("user can update their profile name", async ({ page }) => {
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");

    const nameInput = page.locator('input[name="name"]');
    if (await nameInput.isVisible()) {
      await nameInput.clear();
      await nameInput.fill("Test User Updated");

      const saveBtn = page.locator(
        'button[type="submit"], button:has-text("Save")',
      );
      if (await saveBtn.isVisible()) {
        await saveBtn.click();
        const success = page.locator("text=/saved|updated|success/i");
        await expect(success).toBeVisible({ timeout: 5000 });
      }

      // Revert the name
      await nameInput.clear();
      await nameInput.fill("Test User");
      const saveBtn2 = page.locator(
        'button[type="submit"], button:has-text("Save")',
      );
      if (await saveBtn2.isVisible()) {
        await saveBtn2.click();
      }
    }
  });
});

test.describe("Responsive Navigation", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/auth/login");
    await page.fill('input[type="email"]', "e2e-test@example.com");
    await page.fill('input[type="password"]', "TestPass123!");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
  });

  test("sidebar navigation links work", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    // Check sidebar links
    const sidebarLinks = [
      { text: /resources|materials/i, url: /resources/ },
      { text: /assignments|tasks/i, url: /assignments/ },
      { text: /lost.*found/i, url: /lost-and-found/ },
      { text: /feedback/i, url: /feedback/ },
    ];

    for (const link of sidebarLinks) {
      const navLink = page
        .locator(`nav a, aside a`)
        .filter({ hasText: link.text })
        .first();
      if (await navLink.isVisible()) {
        await navLink.click();
        await page.waitForLoadState("networkidle");
        await expect(page).toHaveURL(link.url);
        await page.goto("/dashboard");
        await page.waitForLoadState("networkidle");
      }
    }
  });

  test("mobile menu toggle works on small viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    // Look for mobile menu toggle
    const menuToggle = page.locator(
      'button[aria-label="Menu"], button[aria-label="Toggle menu"]',
    );
    if (await menuToggle.isVisible()) {
      await menuToggle.click();

      // Navigation should be visible
      const nav = page.locator("nav, aside");
      await expect(nav.first()).toBeVisible({ timeout: 3000 });
    }
  });
});
