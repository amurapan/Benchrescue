/** All runs use the explicitly excluded rehearsal profile and an offline context. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('..', import.meta.url));
const url = pathToFileURL(resolve(root, 'docs/submission/BenchRescue-exercise.html')).href;
const b = await chromium.launch({ executablePath: process.env.BENCHRESCUE_CHROMIUM });
const ctx = await b.newContext({
  offline: true,
  viewport: { width: 1366, height: 900 },
  reducedMotion: 'reduce',
});
const page = await ctx.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 120));
});
ctx.on('request', (request) => {
  if (!/^(file|blob|data):/.test(request.url())) errors.push('Unexpected network request');
});
const button = (name) => page.getByRole('button', { name, exact: true });
const snap = async (name) => {
  if (process.env.CAPTURE)
    await page.screenshot({ path: '.local/film/exercise-' + name + '.jpg', quality: 86, fullPage: true });
};
const width = async (w) => {
  await page.setViewportSize({ width: w, height: 900 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'overflow at ' + w,
  );
};
const check = async (label) => {
  for (const w of [1366, 920, 768, 390, 320, 1366]) await width(w);
  await snap(label);
};
const runs = ['A', 'B', 'C', 'D', 'A', 'C'];
const results = [];
try {
  for (const [i, g] of runs.entries()) {
    await page.goto(url + '?group=' + g);
    await page.locator('.profile').waitFor();
    if (!i) await check('start');
    assert(await button('Start task 1').isDisabled());
    await page.getByLabel('Your scheduling experience').selectOption('rehearsal');
    await page.getByLabel(/already seen/).selectOption('yes');
    assert.equal(await page.getByLabel(/Order group/).inputValue(), g);
    assert(await button('Start task 1').isDisabled());
    await page.getByRole('checkbox').check();
    const steps = [];
    for (const n of [1, 2]) {
      await button('Start task ' + n).click();
      await page.locator('.exercise-title').waitFor();
      const T = (await page.locator('.exercise-title strong').innerText()).startsWith('Thermal');
      const method = (await page.locator('#planner-area').count()) ? 'planner' : 'manual';
      steps.push((T ? 'T' : 'E') + '-' + method);
      if (i === 4) await button(n === 1 ? 'I cannot decide' : 'No plan is possible').click();
      else {
        if (method === 'manual') {
          if (!i) await check('worksheet');
          if (i !== 5) {
            if (T) {
              await page.getByLabel('BR-101 equipment').selectOption('chamber-b');
              await page.getByLabel('BR-102 start').selectOption('120');
            } else {
              await page.getByLabel('BR-103 start').selectOption('120');
              await page.getByLabel('BR-105 start').selectOption('180');
            }
          }
        } else {
          await page.locator('.calculate').waitFor();
          if (!i) await check('planner');
          await page.locator('.calculate').click();
          if (!i) {
            await page.locator('.choice').first().waitFor();
            await check('compare');
          }
        }
        await button('Review changes').click();
        if (i === 0 && n === 1) {
          await button('Go back').click();
          await button('Review changes').click();
          await snap('confirm');
        }
      }
      await button('Record decision').click();
    }
    await page.getByRole('heading', { name: 'Two decisions' }).waitFor();
    if (!i) await check('results');
    const d = page.waitForEvent('download');
    await button('Download my results').click();
    const download = await d;
    const data = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(data.role, 'rehearsal');
    assert.equal(data.group, g);
    assert.equal(data.protocol, 'benchrescue-worksheet-v1');
    assert.deepEqual(
      data.results.map((r) => r.task + '-' + r.method),
      steps,
    );
    assert.equal(new Set(data.results.map((r) => r.method)).size, 2);
    assert.equal(new Set(data.results.map((r) => r.task)).size, 2);
    if (i < 4) assert(data.results.every((r) => r.correct && r.changes === 2 && r.assignments.length === 8));
    if (i === 4)
      assert(
        data.results.every((r) => !r.correct) &&
          data.results[0].decision === 'unsure' &&
          data.results[1].decision === 'impossible',
      );
    if (i === 5)
      assert(
        !data.results[0].correct &&
          data.results[0].findings.includes('EQUIPMENT_OUTAGE') &&
          data.results[1].correct,
      );
    results.push(steps.join('/'));
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await download.delete();
    await button('Clear and restart').click();
    await page.locator('.profile').waitFor();
    assert(await button('Start task 1').isDisabled());
    console.log(
      g,
      steps,
      i < 4
        ? 'valid schedules'
        : i === 4
          ? 'declined and infeasible claims checked'
          : 'bad manual plan detected',
    );
  }
  assert.equal(new Set(results).size, 4);
  assert.deepEqual(errors, []);
  console.log(
    'Six excluded rehearsal runs only. Verified consent, scoring, downloads, no external requests or retained data.',
  );
} finally {
  await b.close();
}
