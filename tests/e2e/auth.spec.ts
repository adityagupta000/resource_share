import { test, expect } from '@playwright/test';

test.describe('Authentication Flow', () => {
  test('user can sign up', async ({ page }) => {
    await page.goto('/auth/sign-up');
    
    // Check if page loaded
    await expect(page).toHaveTitle(/Sign Up/);
    
    // Fill signup form
    await page.fill('input[name="email"]', `testuser${Date.now()}@example.com`);
    await page.fill('input[name="password"]', 'SecurePass123!');
    await page.fill('input[name="confirmPassword"]', 'SecurePass123!');
    await page.fill('input[name="name"]', 'Test User');
    
    // Select semester and branch
    await page.click('select[name="semester"]');
    await page.click('option[value="4"]');
    
    await page.click('select[name="branch"]');
    await page.click('option[value="CSE"]');
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should redirect to success page
    await page.waitForURL('**/sign-up-success', { timeout: 10000 });
    await expect(page).toHaveURL(/sign-up-success/);
  });

  test('user can login', async ({ page }) => {
    // Use pre-created test user
    const testEmail = 'e2e-test@example.com';
    const testPassword = 'TestPass123!';
    
    await page.goto('/auth/login');
    
    // Fill login form
    await page.fill('input[type="email"]', testEmail);
    await page.fill('input[type="password"]', testPassword);
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should redirect to dashboard
    await page.waitForURL('**/dashboard', { timeout: 10000 });
    await expect(page).toHaveURL(/dashboard/);
  });

  test('user sees error on invalid credentials', async ({ page }) => {
    await page.goto('/auth/login');
    
    // Fill with invalid credentials
    await page.fill('input[type="email"]', 'nonexistent@example.com');
    await page.fill('input[type="password"]', 'wrongpassword');
    
    // Submit form
    await page.click('button[type="submit"]');
    
    // Should see error message
    const errorMessage = page.locator('text=/invalid|error|incorrect/i');
    await expect(errorMessage).toBeVisible({ timeout: 5000 });
  });

  test('user can reset password', async ({ page }) => {
    await page.goto('/auth/forgot-password');
    
    // Enter email
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    
    // Submit
    await page.click('button[type="submit"]');
    
    // Should see success message
    const successMessage = page.locator('text=/email.*sent|check.*inbox/i');
    await expect(successMessage).toBeVisible({ timeout: 5000 });
  });

  test('authenticated user can logout', async ({ page }) => {
    // First login
    await page.goto('/auth/login');
    await page.fill('input[type="email"]', 'e2e-test@example.com');
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard');
    
    // Now logout - click user menu or logout button
    await page.click('button[aria-label="Menu"]');
    await page.click('text=Logout');
    
    // Should redirect to login
    await page.waitForURL('**/login', { timeout: 5000 });
    await expect(page).toHaveURL(/login/);
  });

  test('unauthenticated user redirected from dashboard', async ({ page }) => {
    // Try accessing dashboard without auth
    await page.goto('/dashboard');
    
    // Should redirect to login
    await page.waitForURL('**/login', { timeout: 5000 });
    await expect(page).toHaveURL(/login/);
  });
});
