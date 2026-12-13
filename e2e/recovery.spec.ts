import { test, expect } from '@playwright/test';
test('complete recovery, explicit approval, read-back, persistence, and history', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Outage planner' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find recovery options' })).toBeEnabled();
  await page.screenshot({ path: 'docs/screenshots/01-current.png', fullPage: true });
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toBeVisible();
  await expect(page.getByText('Independent validation passed', { exact: false })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/02-recovery.png', fullPage: true });
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  const apply = page.getByRole('button', { name: 'Apply to sandbox', exact: true });
  await expect(apply).toBeDisabled();
  await page.getByRole('checkbox', { name: /I reviewed these assignments/ }).check();
  await page.screenshot({ path: 'docs/screenshots/03-review.png' });
  await apply.click();
  await expect(page.getByRole('heading', { name: 'Applied & verified', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await expect(page.getByText('Schedule written and read back from the source.')).toHaveCount(2);
  await page.reload();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Applied & verified', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
test('a frozen affected test produces infeasibility instead of an invented schedule', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Lock BR-101', exact: true }).click();
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'What prevents a complete plan' })).toBeVisible();
  await expect(page.getByText(/BR-101 has no eligible start/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'docs/screenshots/04-infeasible.png', fullPage: true });
});
test('changing outage inputs invalidates prior proposals and changes the computed outcome', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit outage' }).click();
  await page.getByRole('button', { name: 'Add equipment outage' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'What prevents a complete plan' })).toBeVisible();
});
test('mobile layout keeps the recovery controls usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Find recovery options' })).toBeEnabled();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  const calculateWidth = (await page.getByRole('button', { name: 'Find recovery options' }).boundingBox())!
    .width;
  expect(calculateWidth).toBeGreaterThan(280);
  await page.getByRole('button', { name: 'Find recovery options' }).click();
  await expect(page.getByRole('heading', { name: 'Compare plans' })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/05-mobile.png', fullPage: true });
});

test('a simple swap conflicts, the verified plan explains the displaced test, the dependency stays', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Can I just switch equipment?' }).click();
  await expect(page.locator('.swap')).toContainText('BR-102 uses Thermal chamber B at that time.');
  await page.locator('.calculate').click();
  const choices = page.locator('.choice');
  await expect(choices.first()).toContainText('2 changes');
  await expect(choices.first()).toContainText('540 min total wait');
  await expect(choices.last()).toContainText('4 changes');
  await expect(choices.last()).toContainText('360 min total wait');
  await expect(page.locator('.preserved')).toContainText('BR-103');
  await expect(page.locator('.why-row').last()).toContainText('BR-101 uses Thermal chamber B');
  await page.getByRole('button', { name: 'Before', exact: true }).click();
  await expect(page.locator('.ticket.conflict')).toContainText('BR-101');
  await page.getByRole('button', { name: 'Proposed', exact: true }).click();
  await expect(page.locator('.ticket.moved')).toHaveCount(2);
  await choices.last().click();
  await expect(page.locator('.why-row')).toHaveCount(4);
  await page.getByRole('button', { name: 'Review changes' }).click();
  await expect(page.locator('.compare-row')).toHaveCount(4);
  await expect(page.locator('.calendar-change')).toContainText('Thermal chamber A');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('.receipt')).toHaveCount(0);
});
test('changing to the second day corrects an end that would precede the start and retains a valid interval', async ({
  page,
}) => {
  await page.goto('/');
  const start = page.getByLabel('Outage 1 start');
  await start.selectOption('1440');
  await expect(page.getByLabel('Outage 1 end')).toHaveValue('1620');
  await expect(page.locator('.ticket.conflict')).toContainText('BR-107');
  await page.locator('.ticket.conflict').click();
  await expect(page.locator('.inspection')).toContainText('Maya Singh');
});
test('the temporary example can calculate and preview but never applies or persists', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How it works' }).click();
  const original = await page.evaluate(() => localStorage.getItem('benchrescue.local.v1'));
  await page.getByRole('button', { name: 'Preview without creating issues' }).click();
  await expect(page.locator('.preview-note')).toContainText('Temporary example');
  await page.locator('.calculate').click();
  await page.getByRole('button', { name: 'Review changes' }).click();
  await expect(page.locator('.compare-row')).toHaveCount(2);
  await expect(page.locator('dialog input[type=checkbox]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /apply to/i })).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Exit preview' }).click();
  await expect(page.getByRole('heading', { name: 'How to recover a schedule' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('benchrescue.local.v1'))).toEqual(original);
});
test('trace moves explains both before and after and leaves the selected plan unchanged', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.calculate').click();
  await page.getByRole('button', { name: 'Trace moves' }).click();
  await expect(page.locator('.trace-origin')).toContainText('BR-101');
  await expect(page.locator('.trace-target')).toContainText('BR-101');
  await expect(page.locator('.move-path .draw')).toHaveAttribute('d', /^M /);
  await page.getByRole('button', { name: 'Next move' }).click();
  await expect(page.locator('.trace-info')).toContainText('09:00 → 11:00');
  await expect(page.locator('.trace-info')).toContainText('BR-101 uses Thermal chamber B');
  await page.getByRole('button', { name: 'All changes' }).click();
  await expect(page.locator('.trace-origin')).toHaveCount(0);
  await expect(page.locator('.ticket.moved')).toHaveCount(2);
});

test('the move arrow connects the correct ticket edges under a scaled embed', async ({ page }) => {
  await page.setViewportSize({ width: 2672, height: 2256 });
  await page.goto('/');
  await page.evaluate(() => {
    document.documentElement.style.zoom = '2';
  });
  await page.locator('.calculate').click();
  await page.getByRole('button', { name: 'Trace moves' }).click();
  for (const direction of ['vertical', 'horizontal']) {
    const edges = await page.locator('.move-path .draw').evaluate((path) => {
      const start = document.querySelector('.trace-origin')!.getBoundingClientRect();
      const end = document.querySelector('.trace-target')!.getBoundingClientRect();
      const mark = path as SVGPathElement;
      const map = (length: number) => mark.getPointAtLength(length).matrixTransform(mark.getScreenCTM()!);
      const a = map(0),
        b = map(mark.getTotalLength());
      return {
        fromX: a.x - (start.left + start.width / 2),
        toX: b.x - (end.left + end.width / 2),
        fromBottom: a.y - start.bottom,
        fromTop: a.y - start.top,
        toTop: b.y - end.top,
      };
    });
    expect(Math.abs(edges.fromX)).toBeLessThan(direction === 'vertical' ? 3 : 45);
    expect(Math.abs(edges.toX)).toBeLessThan(direction === 'vertical' ? 3 : 45);
    expect(Math.abs(direction === 'vertical' ? edges.fromBottom : edges.fromTop)).toBeLessThan(8);
    expect(Math.abs(edges.toTop)).toBeLessThan(9);
    if (direction === 'vertical') await page.getByRole('button', { name: 'Next move' }).click();
  }
});

test('an applied schedule is read-only, rechecks access and remains separate from the current lab', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.calculate').click();
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Apply to sandbox' }).click();
  await page.getByRole('heading', { name: 'Applied & verified' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  const initial = await page.evaluate(() => localStorage.getItem('benchrescue.local.v1'));
  const open = page.getByRole('button', { name: 'View applied plan' });
  await open.click();
  const section = page.getByRole('region', { name: 'Applied plan snapshot' });
  await section.getByRole('button', { name: 'Before' }).click();
  await expect(section.locator('.conflict')).toHaveCount(1);
  await section.getByRole('button', { name: 'Trace moves' }).click();
  await expect(section.locator('.trace-origin')).toContainText('BR-101');
  await section.getByRole('button', { name: 'Next move' }).click();
  await expect(section.locator('.trace-target')).toContainText('BR-102');
  await section.getByRole('button', { name: 'Applied', exact: true }).click();
  await section.locator('.ticket.moved').first().click();
  await expect(section.locator('.inspection')).toBeVisible();
  await expect(section.locator('.lock-button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Review changes|Apply to|Find recovery/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide applied plan' }).click();
  expect(await page.evaluate(() => localStorage.getItem('benchrescue.local.v1'))).toEqual(initial);
  await page.evaluate(() => {
    const key = 'benchrescue.local.v1';
    const data = JSON.parse(localStorage.getItem(key)!);
    delete data['issue:BR-103'];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await open.click();
  await expect(page.getByRole('alert')).toContainText('original schedule is unavailable');
  await expect(section).toHaveCount(0);
});
