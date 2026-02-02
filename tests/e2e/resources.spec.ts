import { test, expect } from '@playwright/test';

test.describe('Resource Management', () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    await page.goto('/auth/login');
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
  });

  test('user can view resources list', async ({ page }) => {
    await page.goto('/resources');
    
    // Wait for resources to load
    await page.waitForLoadState('networkidle');
    
    // Check if resource list is displayed
    const resourceItems = page.locator('[data-testid="resource-item"]');
    await expect(resourceItems.first()).toBeVisible({ timeout: 5000 });
  });

  test('user can search resources', async ({ page }) => {
    await page.goto('/resources');
    
    // Search for a resource
    await page.fill('input[placeholder*="Search"]', 'notes');
    
    // Wait for search results
    await page.waitForLoadState('networkidle');
    
    // Should display filtered results
    const resourceItems = page.locator('[data-testid="resource-item"]');
    await expect(resourceItems.first()).toBeVisible({ timeout: 5000 });
  });

  test('user can filter resources by category', async ({ page }) => {
    await page.goto('/resources');
    
    // Click category filter
    await page.click('button:has-text("Category")');
    
    // Select category
    await page.click('label:has-text("Notes")');
    
    // Wait for filtered results
    await page.waitForLoadState('networkidle');
    
    // Verify resources are showing
    const resourceItems = page.locator('[data-testid="resource-item"]');
    await expect(resourceItems.first()).toBeVisible({ timeout: 5000 });
  });

  test('user can filter resources by semester', async ({ page }) => {
    await page.goto('/resources');
    
    // Click semester filter
    await page.click('select[name="semester"]');
    await page.click('option[value="4"]');
    
    // Wait for filtered results
    await page.waitForLoadState('networkidle');
    
    // Verify resources are showing
    const resourceItems = page.locator('[data-testid="resource-item"]');
    await expect(resourceItems.first()).toBeVisible({ timeout: 5000 });
  });

  test('user can view resource details', async ({ page }) => {
    await page.goto('/resources');
    
    // Wait for resources to load
    await page.waitForLoadState('networkidle');
    
    // Click first resource
    await page.click('[data-testid="resource-item"]');
    
    // Should navigate to resource detail page
    await page.waitForURL('**/resources/*');
    
    // Check if details are displayed
    await expect(page.locator('text=/Download|Rate|Share/i')).toBeVisible({ timeout: 5000 });
  });

  test('user can download resource', async ({ page }) => {
    await page.goto('/resources');
    await page.waitForLoadState('networkidle');
    
    // Click first resource
    await page.click('[data-testid="resource-item"]');
    await page.waitForURL('**/resources/*');
    
    // Handle download
    const downloadPromise = page.waitForEvent('download');
    await page.click('button:has-text("Download")');
    const download = await downloadPromise;
    
    // Verify download started
    expect(download).toBeTruthy();
  });

  test('user can rate a resource', async ({ page }) => {
    await page.goto('/resources');
    await page.waitForLoadState('networkidle');
    
    // Click first resource
    await page.click('[data-testid="resource-item"]');
    await page.waitForURL('**/resources/*');
    
    // Click 5-star rating
    await page.click('[data-testid="star-rating-5"]');
    
    // Verify rating was saved
    const successMessage = page.locator('text=/rated|thanks|saved/i');
    await expect(successMessage).toBeVisible({ timeout: 5000 });
  });

  test('user can upload resource', async ({ page }) => {
    await page.goto('/resources/upload');
    
    // Fill form
    await page.fill('input[name="title"]', `Test Resource ${Date.now()}`);
    await page.fill('textarea[name="description"]', 'This is a test resource');
    
    // Select category
    await page.click('select[name="category"]');
    await page.click('option[value="notes"]');
    
    // Select semester and branch
    await page.click('select[name="semester"]');
    await page.click('option[value="4"]');
    
    await page.click('select[name="branch"]');
    await page.click('option[value="CSE"]');
    
    // Upload file
    const filePath = './tests/fixtures/sample.pdf';
    await page.locator('input[type="file"]').setInputFiles(filePath);
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should show success message
    const successMessage = page.locator('text=/uploaded|success/i');
    await expect(successMessage).toBeVisible({ timeout: 10000 });
  });

  test('user can pagination through resources', async ({ page }) => {
    await page.goto('/resources');
    await page.waitForLoadState('networkidle');
    
    // Check if pagination exists
    const nextButton = page.locator('button:has-text("Next")');
    
    if (await nextButton.isVisible()) {
      await nextButton.click();
      await page.waitForLoadState('networkidle');
      
      // Verify new page loaded
      await expect(page.locator('[data-testid="resource-item"]').first()).toBeVisible({ timeout: 5000 });
    }
  });
});
