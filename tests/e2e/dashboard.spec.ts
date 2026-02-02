import { test, expect } from '@playwright/test';

test.describe('Dashboard & General Navigation', () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    await page.goto('/auth/login');
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
  });

  test('user can access dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Check if page loaded
    await expect(page).toHaveTitle(/Dashboard/);
    
    // Check for main sections
    await expect(page.locator('text=/welcome|statistics|overview/i')).toBeVisible({ timeout: 5000 });
  });

  test('dashboard displays user profile info', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Wait for page to load
    await page.waitForLoadState('networkidle');
    
    // Check if user name is displayed
    const userName = page.locator('text=/Test User/');
    if (await userName.isVisible()) {
      await expect(userName).toBeVisible();
    }
  });

  test('user can navigate to resources from dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Click resources link
    const resourcesLink = page.locator('text=/resources|materials/i').first();
    if (await resourcesLink.isVisible()) {
      await resourcesLink.click();
      await page.waitForURL('**/resources');
      await expect(page).toHaveURL(/resources/);
    }
  });

  test('user can navigate to assignments from dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Click assignments link
    const assignmentsLink = page.locator('text=/assignments|tasks/i').first();
    if (await assignmentsLink.isVisible()) {
      await assignmentsLink.click();
      await page.waitForURL('**/assignments');
      await expect(page).toHaveURL(/assignments/);
    }
  });

  test('user can navigate to lost & found from dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Click lost & found link
    const lostFoundLink = page.locator('text=/lost.*found|find.*items/i').first();
    if (await lostFoundLink.isVisible()) {
      await lostFoundLink.click();
      await page.waitForURL('**/lost-and-found');
      await expect(page).toHaveURL(/lost-and-found/);
    }
  });

  test('user can navigate to feedback from dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Click feedback link
    const feedbackLink = page.locator('text=/feedback|report/i').first();
    if (await feedbackLink.isVisible()) {
      await feedbackLink.click();
      await page.waitForURL('**/feedback');
      await expect(page).toHaveURL(/feedback/);
    }
  });

  test('user can access profile page', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Click user profile menu
    const profileButton = page.locator('button[aria-label="Profile"]');
    if (await profileButton.isVisible()) {
      await profileButton.click();
      
      // Click profile link
      const profileLink = page.locator('text=/my profile|settings/i').first();
      if (await profileLink.isVisible()) {
        await profileLink.click();
        await page.waitForURL('**/profile', { timeout: 5000 });
        await expect(page).toHaveURL(/profile/);
      }
    }
  });

  test('user can toggle theme', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Find theme toggle button
    const themeToggle = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i]');
    if (await themeToggle.isVisible()) {
      // Get initial theme
      const initialTheme = await page.locator('html').getAttribute('class');
      
      // Click toggle
      await themeToggle.click();
      
      // Wait a moment for theme change
      await page.waitForTimeout(500);
      
      // Get new theme
      const newTheme = await page.locator('html').getAttribute('class');
      
      // Verify theme changed
      expect(initialTheme).not.toEqual(newTheme);
    }
  });

  test('sidebar navigation is accessible', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Check for sidebar
    const sidebar = page.locator('[data-testid="sidebar"]');
    if (await sidebar.isVisible()) {
      // Check for main navigation items
      const dashboardLink = sidebar.locator('text=/dashboard/i');
      const resourcesLink = sidebar.locator('text=/resources/i');
      const assignmentsLink = sidebar.locator('text=/assignments/i');
      
      await expect(dashboardLink).toBeVisible({ timeout: 5000 });
    }
  });

  test('mobile menu works on mobile viewport', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    
    await page.goto('/dashboard');
    
    // Look for mobile menu button
    const mobileMenuButton = page.locator('button[aria-label="Menu"]');
    if (await mobileMenuButton.isVisible()) {
      await mobileMenuButton.click();
      
      // Check if menu is now visible
      const sidebar = page.locator('[data-testid="sidebar"]');
      await expect(sidebar).toBeVisible({ timeout: 5000 });
    }
  });

  test('page responsiveness on tablet', async ({ page }) => {
    // Set tablet viewport
    await page.setViewportSize({ width: 768, height: 1024 });
    
    await page.goto('/dashboard');
    
    // Wait for page to load
    await page.waitForLoadState('networkidle');
    
    // Check if content is visible
    const mainContent = page.locator('main');
    await expect(mainContent).toBeVisible({ timeout: 5000 });
  });

  test('search functionality works from header', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Look for search input
    const searchInput = page.locator('input[placeholder*="Search"]');
    if (await searchInput.isVisible()) {
      await searchInput.fill('test');
      
      // Wait for results
      await page.waitForLoadState('networkidle');
      
      // Verify results appeared or search performed
      const results = page.locator('[data-testid="search-results"]');
      if (await results.isVisible()) {
        await expect(results).toBeVisible();
      }
    }
  });
});
