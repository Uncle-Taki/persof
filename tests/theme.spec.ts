import { test, expect } from '@playwright/test';

test.describe('Theme System & Dark Mode', () => {
  test('defaults to system preference when no stored preference exists', async ({
    page,
  }) => {
    // 1. Dark OS preference
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/?mode=demo');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // 2. Light OS preference
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/?mode=demo');
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('pre-paint script prevents light flash when dark preference is stored', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('perso.theme', 'dark');
    });
    await page.goto('/?mode=demo', { waitUntil: 'commit' });
    const isDarkAtCommit = await page.evaluate(() =>
      document.documentElement.classList.contains('dark') &&
      document.documentElement.getAttribute('data-theme') === 'dark'
    );
    expect(isDarkAtCommit).toBe(true);
  });

  test('header toggle button cycles through themes and updates DOM and storage', async ({
    page,
  }) => {
    await page.goto('/?mode=demo');
    const headerToggle = page.locator('[data-testid="header-theme-toggle"]');
    await expect(headerToggle).toBeVisible();

    // Initial is system. Clicking cycles to dark.
    await headerToggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    let stored = await page.evaluate(() => localStorage.getItem('perso.theme'));
    expect(stored).toBe('dark');

    // Next click cycles to light
    await headerToggle.click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    stored = await page.evaluate(() => localStorage.getItem('perso.theme'));
    expect(stored).toBe('light');

    // Next click cycles back to system
    await headerToggle.click();
    stored = await page.evaluate(() => localStorage.getItem('perso.theme'));
    expect(stored).toBe('system');
  });

  test('theme selection persists across reload', async ({ page }) => {
    await page.goto('/?mode=demo');
    const headerToggle = page.locator('[data-testid="header-theme-toggle"]');

    // Cycle to dark
    await headerToggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Reload page and verify theme remains dark
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const stored = await page.evaluate(() => localStorage.getItem('perso.theme'));
    expect(stored).toBe('dark');
  });

  test('settings page provides full Light, Dark, and System selector', async ({
    page,
  }) => {
    await page.goto('/?mode=demo');

    // Navigate to Settings
    const settingsNavBtn = page.getByRole('button', { name: /تنظیمات|Settings/i }).first();
    await settingsNavBtn.click();

    const systemCard = page.locator('[data-testid="theme-option-system"]');
    const lightCard = page.locator('[data-testid="theme-option-light"]');
    const darkCard = page.locator('[data-testid="theme-option-dark"]');

    await expect(systemCard).toBeVisible();
    await expect(lightCard).toBeVisible();
    await expect(darkCard).toBeVisible();

    // Select Dark
    await darkCard.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('perso.theme'))).toBe('dark');

    // Select Light
    await lightCard.click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('perso.theme'))).toBe('light');

    // Select System
    await systemCard.click();
    expect(await page.evaluate(() => localStorage.getItem('perso.theme'))).toBe('system');
  });

  test('system mode dynamically tracks OS theme changes while explicit override does not', async ({
    page,
  }) => {
    await page.goto('/?mode=demo');
    // Ensure system is selected
    await page.evaluate(() => localStorage.setItem('perso.theme', 'system'));
    await page.reload();

    // OS goes dark
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);

    // OS goes light
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // Now set explicit Dark
    await page.locator('[data-testid="header-theme-toggle"]').click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // OS goes light, but user explicitly chose dark, so app remains dark
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  test('live workspace login page contains theme control and preserves theme', async ({
    page,
  }) => {
    await page.goto('/');
    const loginToggle = page.locator('[data-testid="login-theme-toggle"]');
    await expect(loginToggle).toBeVisible();

    // Click toggle to activate dark mode
    await loginToggle.click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('.live-login')).toBeVisible();

    // Reload login page
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('.live-login')).toBeVisible();
  });

  test('responsive viewport checks in dark mode at desktop and mobile sizes', async ({
    page,
  }) => {
    // Desktop Viewport
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => localStorage.setItem('perso.theme', 'dark'));
    await page.goto('/?mode=demo');

    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Mobile Viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await page.reload();
    await expect(page.locator('nav[aria-label]')).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/dark/);
  });
});
