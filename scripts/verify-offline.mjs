/**
 * Integration check of the two bilingual experiment pages and their in-memory
 * planner. Requires a Chromium executable or the Playwright Chromium package.
 * No Jira session or connection is used.
 */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('..', import.meta.url));
const url = (p) => pathToFileURL(resolve(root, 'docs', p)).href;
const { cases: rows } = JSON.parse(await readFile(resolve(root, 'docs/evidence/outage-study.json'), 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.BENCHRESCUE_CHROMIUM });
const ctx = await browser.newContext({ offline: true, viewport: { width: 1440, height: 1000 } });
ctx.setDefaultTimeout(8000);
const errors = [];
ctx.on('page', (p) => {
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
});
ctx.on('request', (request) => {
  if (!/^(file|data|blob):/.test(request.url())) errors.push('Unexpected network request');
});
const checkPage = async (p, w) => {
  await p.setViewportSize({ width: w, height: 920 });
  await p.evaluate(() => document.fonts.ready.then(() => 1));
  assert(
    await p.evaluate(() => innerWidth + 1 >= document.documentElement.scrollWidth),
    'horizontal overflow at ' + w + 'px',
  );
};
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const planner = url('BenchRescue-offline.html');
try {
  const page = await ctx.newPage();
  await page.goto(planner);
  await page.waitForSelector('.calculate');
  for (const width of [1440, 960, 768, 390, 320, 1440]) await checkPage(page, width);
  await btn(page, 'Can I just switch equipment?').click();
  assert.match(await page.locator('.swap').innerText(), /BR-102/);
  await btn(page, 'Lock BR-101').click();
  await page.locator('.calculate').click();
  assert.match(await page.locator('body').innerText(), /What prevents a complete plan/);
  assert.equal(await btn(page, 'Review changes').count(), 0);
  await page.reload();
  await page.locator('.calculate').click();
  await btn(page, 'Trace moves').click();
  assert.match(await page.locator('.trace-origin').innerText(), /BR-101/);
  await btn(page, 'Next move').click();
  assert.match(await page.locator('.trace-info').innerText(), /09:00 → 11:00/);
  await btn(page, 'Review changes').click();
  const apply = btn(page, 'Apply to sandbox');
  assert.equal(await apply.isDisabled(), true);
  await page.getByRole('checkbox', { name: /I reviewed these assignments/ }).check();
  await apply.click();
  await page.getByRole('heading', { name: 'Applied & verified', exact: true }).waitFor();
  await btn(page, 'Activity').click();
  await btn(page, 'View applied plan').click();
  await page
    .locator('.trace')
    .first()
    .or(page.getByText(/Applied plan/).first())
    .first()
    .waitFor();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await page.reload();
  await page.locator('.ticket.conflict').waitFor();
  assert.equal(await page.locator('.receipt').count(), 0);
  console.log('Offline planner verified through approval, history, reload and reset.');
  const links = new Set();
  for (const locale of ['ru', 'en']) {
    await page.goto(url('evidence/outage-study' + (locale === 'ru' ? '-ru' : '') + '.html'));
    await page.locator('#detail ul li').first().waitFor();
    assert.match(await page.locator('#detail').innerText(), /BR-101[\s\S]*BR-102[\s\S]*11:00/);
    for (const width of [1440, 960, 768, 390, 320, 1440]) await checkPage(page, width);
    const reviewed = await page.evaluate(() => {
      const unique = [];
      for (const day of document.querySelectorAll('[data-day]')) {
        day.click();
        for (const dur of document.querySelectorAll('[data-dur]')) {
          dur.click();
          for (const slot of document.querySelectorAll('#grid button')) {
            slot.click();
            const detail = document.querySelector('#detail');
            const link = detail.querySelector('a.test');
            unique.push([
              day.dataset.day,
              +dur.dataset.dur,
              slot.dataset.id,
              slot.className,
              link.href,
              detail.textContent,
              detail.querySelectorAll('li').length,
              slot.getAttribute('aria-pressed'),
            ]);
          }
        }
      }
      document.querySelector('#reset').click();
      return unique;
    });
    assert.equal(reviewed.length, 330);
    const ids = new Set();
    for (const [date, dur, slot, type, link, detail, count, active] of reviewed) {
      const i = +new URL(link).searchParams.get('case') - 1;
      const row = rows[i];
      assert(row);
      assert.equal(link, planner + '?case=' + (i + 1));
      assert.equal(row.day, date);
      assert.equal(row.duration, dur);
      assert.equal(row.equipmentId + row.start, slot);
      assert.equal(row.outcome, type);
      assert.equal(row.flexible.changes.length, count);
      assert.equal(active, 'true');
      for (const item of [
        row.start,
        row.end,
        ...row.direct,
        ...row.dependent,
        ...row.flexible.changes.map((c) => c.test),
      ])
        assert(detail.includes(item), item);
      links.add(link);
      ids.add(i);
    }
    assert.equal(ids.size, 330);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-dur="60"]').click();
    await page.locator('#grid button').last().focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#detail').innerText(), /16:00–17:00/);
    await page.locator('#reset').click();
    assert.match(await page.locator('#detail').innerText(), /BR-101[\s\S]*BR-102/);
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log(locale, ids.size, 'selected cases and deep links verified.');
  }
  let clicked = 0;
  const list = Array.from(links);
  const worker = async () => {
    const p = await ctx.newPage();
    while (list.length) {
      const href = list.shift();
      const id = +new URL(href).searchParams.get('case') - 1,
        test = rows[id];
      await p.goto(href);
      const form = await p.locator('select[aria-label^="Outage 1"]').first();
      await form.waitFor();
      const inputs = await p
        .locator('select[aria-label^="Outage 1"]')
        .evaluateAll((items) => items.map((e) => e.value));
      assert.deepEqual(
        inputs,
        [test.equipmentId, String(test.startOffset), String(test.startOffset + test.duration)],
        href,
      );
      if (
        process.env.FULL_RECALC ||
        [0, 28, 45, 92, 150, 185, 198, 201, 219, 233, 234, 290, 329].includes(id)
      ) {
        await p.locator('.calculate').click();
        if (test.flexible.status === 'INFEASIBLE') {
          await p.getByRole('heading', { name: 'What prevents a complete plan' }).waitFor();
        } else {
          await p.getByRole('heading', { name: 'Compare plans' }).waitFor();
          const txt = await p.locator('.choice').first().innerText();
          assert(txt.includes(test.flexible.changeCount + ' change'), href + ' ' + txt);
        }
        clicked++;
      }
    }
    await p.close();
  };
  await Promise.all([worker(), worker()]);
  console.log(links.size, 'individually loaded planner states,', clicked, 'calculations checked.');
  assert.deepEqual(errors, []);
  console.log('No browser errors or outgoing network requests.');
} catch (e) {
  console.error(errors.slice(0, 4));
  throw e;
} finally {
  await browser.close();
}
