import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('search-input')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('match-count')).toHaveText('1,000,000');
}

test.describe('search', () => {
  test('filters a million lines and highlights matches', async ({ page }) => {
    await ready(page);
    await page.keyboard.press('/');
    await expect(page.getByTestId('search-input')).toBeFocused();
    await page.keyboard.type('failed password');
    await expect(page.getByTestId('match-count')).not.toHaveText('1,000,000');
    const count = Number((await page.getByTestId('match-count').textContent())!.replace(/,/g, ''));
    expect(count).toBeGreaterThan(1000);
    await expect(page.locator('[data-row] mark').first()).toHaveText(/failed password/i);
  });

  test('shows an inline error for an invalid regex', async ({ page }) => {
    await ready(page);
    await page.getByTestId('regex-toggle').click();
    await page.getByTestId('search-input').fill('(root');
    await expect(page.getByTestId('search-error')).toBeVisible();
  });

  test('j, k and Enter open the detail panel', async ({ page }) => {
    await ready(page);
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await page.keyboard.press('k');
    await expect(page.locator('[data-row="0"]')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('detail-panel')).toContainText('Line 1 of 1,000,000');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('detail-panel')).toHaveCount(0);
  });
});

test.describe('performance lab', () => {
  test('switches between optimized and naive rendering', async ({ page }) => {
    await ready(page);
    await page.getByTestId('lab-toggle').click();
    await expect(page.getByTestId('perf-lab')).toBeVisible();

    const virtualRows = await page.locator('[data-row]').count();
    expect(virtualRows).toBeLessThan(200);

    await page.getByTestId('mode-naive').click();
    await expect(page.getByTestId('naive-warning')).toBeVisible();
    await expect(page.locator('[data-row]')).toHaveCount(20_000, { timeout: 30_000 });

    await page.getByTestId('mode-optimized').click();
    await expect(page.getByTestId('naive-warning')).toHaveCount(0);
    await expect.poll(() => page.locator('[data-row]').count()).toBeLessThan(200);
  });

  test('runs the search benchmark', async ({ page }) => {
    await ready(page);
    await page.getByTestId('lab-toggle').click();
    await page.getByTestId('run-bench').click();
    await expect(page.getByTestId('bench-table').locator('tbody tr')).toHaveCount(3, { timeout: 30_000 });
  });
});

test.describe('live mode', () => {
  test('appends lines without moving the scroll position', async ({ page }) => {
    await ready(page);
    const scroller = page.getByTestId('log-scroll');
    await scroller.evaluate((el) => (el.scrollTop = 2400));
    const before = await scroller.evaluate((el) => el.scrollTop);

    await page.getByTestId('live-toggle').click();
    await expect(page.getByTestId('row-count')).not.toHaveText('1,000,000 lines', { timeout: 5_000 });
    await expect(page.getByText(/new lines?/)).toBeVisible();
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(before);

    await page.getByRole('button', { name: 'Jump to latest' }).click();
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 40))
      .toBe(true);
    await page.getByTestId('live-toggle').click();
  });
});
