import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('main planning flow meets automated WCAG A/AA checks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Find recovery options' })).toBeEnabled();
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })),
  ).toEqual([]);
});
