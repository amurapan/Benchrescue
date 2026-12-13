import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('a coordinator edits constraints through the form and the result responds', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Lab & test data', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lab data' })).toBeVisible();
  await page.getByLabel('BR-101 deadline', { exact: true }).selectOption('30');
  await page.getByRole('button', { name: 'Save lab data', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Outage planner' })).toBeVisible();
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'What prevents a complete plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toHaveCount(0);
});
test('malformed imported JSON cannot crash or replace the lab configuration', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Lab & test data', exact: true }).click();
  await page.getByRole('button', { name: 'Open JSON editor' }).click();
  await page.getByRole('textbox', { name: 'Full lab configuration JSON' }).fill('{"jobs":"malformed"}');
  await page.getByRole('button', { name: 'Use this JSON' }).click();
  await expect(page.getByText(/file does not match the lab schema/)).toBeVisible();
  await expect(page.getByLabel('BR-101 duration')).toHaveValue('60');
  expect(errors).toEqual([]);
  const invalidZone = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('benchrescue.local.v1')!);
    return { ...state['workspace:BR'], timezone: 'Mars/Olympus' };
  });
  await page.getByRole('textbox', { name: 'Full lab configuration JSON' }).fill(JSON.stringify(invalidZone));
  await page.getByRole('button', { name: 'Use this JSON' }).click();
  await expect(page.getByText(/Use a valid IANA time zone/)).toBeVisible();
  await expect(page.getByLabel('BR-101 duration')).toHaveValue('60');
  expect(errors).toEqual([]);
});
test('data editor and confirmation modal have accessible names and contrast', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Lab & test data', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lab data' })).toBeVisible();
  let result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(
    result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })),
  ).toEqual([]);
  await page.screenshot({ path: 'docs/screenshots/06-lab-data.png', fullPage: true });
  await page.getByRole('button', { name: 'Recovery planner', exact: true }).click();
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(
    result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })),
  ).toEqual([]);
});

test('an old agent proposal cannot be rendered against a changed lab', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toBeVisible();
  const planId = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('benchrescue.local.v1')!);
    return (Object.values(state) as { id?: string; fingerprint?: string }[]).find(
      (v) => v.fingerprint && v.id,
    )!.id!;
  });
  await page.getByRole('button', { name: 'Lab & test data', exact: true }).click();
  await page.getByLabel('BR-101 deadline', { exact: true }).selectOption('90');
  await page.getByRole('button', { name: 'Save lab data', exact: true }).click();
  await page.getByRole('button', { name: 'Open proposal' }).click();
  await page.getByPlaceholder('Paste proposal ID').fill(planId);
  await page.getByRole('button', { name: 'Load proposal', exact: false }).click();
  await expect(page.getByRole('alert')).toContainText('lab has changed since this proposal');
  await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('skills can be typed continuously and retain comma separators', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Lab & test data' }).click();
  await page.getByRole('button', { name: 'Edit BR-101 constraints' }).click();
  const field = page.getByLabel('BR-101 required skills');
  await field.press('End');
  await field.pressSequentially(', electrical, thermal');
  await field.blur();
  await expect(field).toHaveValue('thermal, electrical');
  await page.getByRole('button', { name: 'Equipment & people' }).click();
  await page.locator('summary').filter({ hasText: 'Maya Singh' }).click();
  const skills = page.getByLabel('Maya Singh qualifications');
  await skills.press('End');
  await skills.pressSequentially(', humidity');
  await skills.blur();
  await expect(skills).toHaveValue('thermal, electrical, humidity');
  await expect(page.getByLabel('Maya Singh humidity valid until')).toBeVisible();
});
