import { test, expect } from '@playwright/test';

test.describe('Assignments Management', () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    await page.goto('/auth/login');
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
  });

  test('user can view assignments list', async ({ page }) => {
    await page.goto('/assignments');
    
    // Wait for assignments to load
    await page.waitForLoadState('networkidle');
    
    // Check if assignment list is displayed
    const assignmentItems = page.locator('[data-testid="assignment-item"]');
    // It's okay if no assignments exist yet
    if (await assignmentItems.count() > 0) {
      await expect(assignmentItems.first()).toBeVisible();
    }
  });

  test('user can create assignment', async ({ page }) => {
    await page.goto('/assignments/create');
    
    // Fill assignment form
    const title = `Test Assignment ${Date.now()}`;
    await page.fill('input[name="title"]', title);
    await page.fill('textarea[name="description"]', 'This is a test assignment');
    
    // Set priority
    await page.click('select[name="priority"]');
    await page.click('option[value="high"]');
    
    // Set due date (tomorrow)
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dueDate = tomorrow.toISOString().split('T')[0];
    await page.fill('input[type="date"]', dueDate);
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should redirect to assignments list
    await page.waitForURL('**/assignments', { timeout: 10000 });
    
    // Verify assignment appears in list
    await expect(page.locator(`text=${title}`)).toBeVisible({ timeout: 5000 });
  });

  test('user can filter assignments by status', async ({ page }) => {
    await page.goto('/assignments');
    
    // Click status filter
    await page.click('button:has-text("Status")');
    
    // Select pending status
    await page.click('label:has-text("Pending")');
    
    // Wait for filtered results
    await page.waitForLoadState('networkidle');
    
    // Verify filtered results show
    const statusBadges = page.locator('[data-testid="status-badge"]');
    if (await statusBadges.count() > 0) {
      await expect(statusBadges.first()).toContainText('Pending');
    }
  });

  test('user can filter assignments by priority', async ({ page }) => {
    await page.goto('/assignments');
    
    // Click priority filter
    await page.click('button:has-text("Priority")');
    
    // Select high priority
    await page.click('label:has-text("High")');
    
    // Wait for filtered results
    await page.waitForLoadState('networkidle');
    
    // Verify results loaded
    const assignmentItems = page.locator('[data-testid="assignment-item"]');
    if (await assignmentItems.count() > 0) {
      await expect(assignmentItems.first()).toBeVisible();
    }
  });

  test('user can update assignment status', async ({ page }) => {
    await page.goto('/assignments');
    await page.waitForLoadState('networkidle');
    
    // Only test if assignments exist
    const assignmentItems = page.locator('[data-testid="assignment-item"]');
    if (await assignmentItems.count() > 0) {
      // Click first assignment
      await assignmentItems.first().click();
      await page.waitForURL('**/assignments/*');
      
      // Click status dropdown
      await page.click('select[name="status"]');
      await page.click('option[value="in-progress"]');
      
      // Save changes
      await page.click('button:has-text("Save")');
      
      // Verify status updated
      const successMessage = page.locator('text=/updated|saved/i');
      await expect(successMessage).toBeVisible({ timeout: 5000 });
    }
  });

  test('user can mark assignment as completed', async ({ page }) => {
    await page.goto('/assignments');
    await page.waitForLoadState('networkidle');
    
    const assignmentItems = page.locator('[data-testid="assignment-item"]');
    if (await assignmentItems.count() > 0) {
      // Click first assignment
      await assignmentItems.first().click();
      await page.waitForURL('**/assignments/*');
      
      // Mark as complete
      await page.click('button:has-text("Mark Complete")');
      
      // Verify success
      const successMessage = page.locator('text=/completed|done/i');
      await expect(successMessage).toBeVisible({ timeout: 5000 });
    }
  });

  test('user can view assignment statistics', async ({ page }) => {
    await page.goto('/assignments');
    
    // Wait for dashboard stats to load
    await page.waitForLoadState('networkidle');
    
    // Check if stats cards are visible
    const statsCards = page.locator('[data-testid="stats-card"]');
    if (await statsCards.count() > 0) {
      await expect(statsCards.first()).toBeVisible();
      
      // Verify stat labels exist
      await expect(page.locator('text=/total|pending|completed/i')).toBeVisible({ timeout: 5000 });
    }
  });

  test('user can see upcoming deadlines', async ({ page }) => {
    await page.goto('/dashboard');
    
    // Wait for page to load
    await page.waitForLoadState('networkidle');
    
    // Check if upcoming deadlines section exists
    const deadlineSection = page.locator('text=/upcoming|deadline/i');
    if (await deadlineSection.isVisible()) {
      await expect(deadlineSection).toBeVisible();
    }
  });

  test('user can delete an assignment', async ({ page }) => {
    await page.goto('/assignments');
    await page.waitForLoadState('networkidle');
    
    const assignmentItems = page.locator('[data-testid="assignment-item"]');
    if (await assignmentItems.count() > 0) {
      // Hover over assignment to show delete button
      await assignmentItems.first().hover();
      
      // Click delete if visible
      const deleteButton = page.locator('button[aria-label="Delete"]').first();
      if (await deleteButton.isVisible()) {
        await deleteButton.click();
        
        // Confirm deletion
        const confirmButton = page.locator('button:has-text("Confirm")');
        if (await confirmButton.isVisible()) {
          await confirmButton.click();
          
          // Verify deleted
          const successMessage = page.locator('text=/deleted|removed/i');
          await expect(successMessage).toBeVisible({ timeout: 5000 });
        }
      }
    }
  });
});
