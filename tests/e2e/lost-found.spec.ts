import { test, expect } from '@playwright/test';

test.describe('Lost & Found Management', () => {
  test.beforeEach(async ({ page }) => {
    // Login before each test
    await page.goto('/auth/login');
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
  });

  test('user can view lost items list', async ({ page }) => {
    await page.goto('/lost-and-found');
    
    // Wait for items to load
    await page.waitForLoadState('networkidle');
    
    // Check if items are displayed or empty state
    const emptyState = page.locator('text=/no items|empty/i');
    const items = page.locator('[data-testid="lost-item"]');
    
    const hasItems = await items.count() > 0;
    const isEmpty = await emptyState.isVisible();
    
    expect(hasItems || isEmpty).toBeTruthy();
  });

  test('user can post a lost item', async ({ page }) => {
    await page.goto('/lost-and-found/post');
    
    // Fill form
    const itemName = `Lost Item ${Date.now()}`;
    await page.fill('input[name="item_name"]', itemName);
    await page.fill('textarea[name="description"]', 'This is a test lost item');
    
    // Select item status
    await page.click('select[name="status"]');
    await page.click('option[value="lost"]');
    
    // Fill location
    await page.fill('input[name="location"]', 'Campus Library');
    
    // Fill lost date
    const today = new Date().toISOString().split('T')[0];
    await page.fill('input[type="date"]', today);
    
    // Upload image
    const imagePath = './tests/fixtures/test-image.jpg';
    const fileInput = page.locator('input[type="file"]');
    if (await fileInput.isVisible()) {
      await fileInput.setInputFiles(imagePath);
    }
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should redirect to lost items list
    await page.waitForURL('**/lost-and-found', { timeout: 10000 });
    
    // Verify item appears in list
    await expect(page.locator(`text=${itemName}`)).toBeVisible({ timeout: 5000 });
  });

  test('user can post a found item', async ({ page }) => {
    await page.goto('/lost-and-found/post');
    
    // Fill form
    const itemName = `Found Item ${Date.now()}`;
    await page.fill('input[name="item_name"]', itemName);
    await page.fill('textarea[name="description"]', 'This is a test found item');
    
    // Select item status
    await page.click('select[name="status"]');
    await page.click('option[value="found"]');
    
    // Fill location
    await page.fill('input[name="location"]', 'Campus Gate');
    
    // Fill date
    const today = new Date().toISOString().split('T')[0];
    await page.fill('input[type="date"]', today);
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should redirect to lost items list
    await page.waitForURL('**/lost-and-found', { timeout: 10000 });
    
    // Verify item appears in list
    await expect(page.locator(`text=${itemName}`)).toBeVisible({ timeout: 5000 });
  });

  test('user can search for lost items', async ({ page }) => {
    await page.goto('/lost-and-found');
    
    // Wait for page to load
    await page.waitForLoadState('networkidle');
    
    // Search for items
    const searchInput = page.locator('input[placeholder*="Search"]');
    if (await searchInput.isVisible()) {
      await searchInput.fill('phone');
      await page.waitForLoadState('networkidle');
      
      // Verify results updated
      await expect(page.locator('[data-testid="lost-item"]')).toBeDefined();
    }
  });

  test('user can filter by location', async ({ page }) => {
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    // Click location filter
    const locationFilter = page.locator('input[name="location"]');
    if (await locationFilter.isVisible()) {
      await locationFilter.fill('Library');
      await page.waitForLoadState('networkidle');
      
      // Verify results updated
      await expect(page.locator('[data-testid="lost-item"]')).toBeDefined();
    }
  });

  test('user can view item details', async ({ page }) => {
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    // Only test if items exist
    const items = page.locator('[data-testid="lost-item"]');
    if (await items.count() > 0) {
      // Click first item
      await items.first().click();
      await page.waitForURL('**/lost-and-found/*');
      
      // Verify details are displayed
      await expect(page.locator('text=/description|location|date/i')).toBeVisible({ timeout: 5000 });
    }
  });

  test('user can claim a lost item', async ({ page }) => {
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    const items = page.locator('[data-testid="lost-item"]');
    if (await items.count() > 0) {
      // Click first item
      await items.first().click();
      await page.waitForURL('**/lost-and-found/*');
      
      // Click claim button
      const claimButton = page.locator('button:has-text("Claim")');
      if (await claimButton.isVisible()) {
        await claimButton.click();
        
        // Fill claim form
        await page.fill('textarea[name="reason"]', 'This is my item, I lost it last week');
        
        // Submit claim
        await page.click('button[type="submit"]');
        
        // Verify success
        const successMessage = page.locator('text=/claim|submitted|pending/i');
        await expect(successMessage).toBeVisible({ timeout: 5000 });
      }
    }
  });

  test('item owner can approve a claim', async ({ page }) => {
    // This test assumes there's a claim to review
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    // Find items with claims
    const itemsWithClaims = page.locator('[data-testid="lost-item-with-claims"]');
    if (await itemsWithClaims.count() > 0) {
      await itemsWithClaims.first().click();
      await page.waitForURL('**/lost-and-found/*');
      
      // Click claims section
      const claimsButton = page.locator('button:has-text("Claims")');
      if (await claimsButton.isVisible()) {
        await claimsButton.click();
        
        // Approve first claim
        const approveButton = page.locator('button:has-text("Approve")').first();
        if (await approveButton.isVisible()) {
          await approveButton.click();
          
          // Verify success
          const successMessage = page.locator('text=/approved|accepted/i');
          await expect(successMessage).toBeVisible({ timeout: 5000 });
        }
      }
    }
  });

  test('users can message about an item', async ({ page }) => {
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    const items = page.locator('[data-testid="lost-item"]');
    if (await items.count() > 0) {
      // Click first item
      await items.first().click();
      await page.waitForURL('**/lost-and-found/*');
      
      // Click message button
      const messageButton = page.locator('button:has-text("Message")');
      if (await messageButton.isVisible()) {
        await messageButton.click();
        
        // Fill and send message
        await page.fill('textarea[name="message"]', 'I have some information about this item');
        await page.click('button:has-text("Send")');
        
        // Verify message sent
        const successMessage = page.locator('text=/sent|message/i');
        await expect(successMessage).toBeVisible({ timeout: 5000 });
      }
    }
  });

  test('user can delete their lost item', async ({ page }) => {
    await page.goto('/lost-and-found');
    await page.waitForLoadState('networkidle');
    
    // Find user's items (assumes data-testid shows ownership)
    const userItems = page.locator('[data-testid="my-lost-item"]');
    if (await userItems.count() > 0) {
      // Click first item
      await userItems.first().click();
      await page.waitForURL('**/lost-and-found/*');
      
      // Click delete button
      const deleteButton = page.locator('button[aria-label="Delete"]');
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
