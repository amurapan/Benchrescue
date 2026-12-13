/**
 * Smoke-test the actual production pages in an anonymous browser.
 * With no URL this runs a local preview of dist-web. No Jira access is used.
 */
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const config = JSON.parse(await readFile('vercel.json', 'utf8'));
const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
const local = process.argv[2]
  ? null
  : await preview({
      configFile: false,
      appType: 'mpa',
      publicDir: false,
      build: { outDir: 'dist-web' },
      preview: { host: '127.0.0.1', port: 0, headers },
    });
const origin = new URL(process.argv[2] || local.resolvedUrls.local[0]).origin;
const browser = await chromium.launch({ executablePath: process.env.BENCHRESCUE_CHROMIUM });
const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1366, height: 900 } });
ctx.setDefaultTimeout(20000);
const errors = [];
ctx.on('request', (r) => {
  if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
    errors.push('Unexpected request to ' + new URL(r.url()).origin);
  if (r.method() !== 'GET' && r.method() !== 'HEAD') errors.push('Unexpected ' + r.method());
});
ctx.on('response', (r) => {
  if (r.status() >= 400) errors.push([r.url(), r.status()]);
});
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 240));
});
const go = async (path) => {
  const response = await p.goto(path, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, path);
  assert.match(response.headers()['content-security-policy'] ?? '', /script-src 'self'/);
  assert.equal(new URL(p.url()).origin, origin);
};
const btn = (name) => p.getByRole('button', { name, exact: true });
const layout = async (label) => {
  for (const width of [1366, 1024, 925, 801, 768, 650, 390, 320, 1366]) {
    await p.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const info = await p.evaluate(async () => {
      await document.fonts.ready;
      const end = document.querySelector('.hosted-nav a.film-link');
      return { page: document.documentElement.scrollWidth, nav: end?.getBoundingClientRect().right ?? 0 };
    });
    assert(
      info.page <= width + 1 && info.nav <= width + 1,
      label + ' overflows at ' + width + ': ' + JSON.stringify(info),
    );
    if (process.env.WEB_SCREENSHOTS && (width === 1366 || width === 390)) {
      await mkdir(process.env.WEB_SCREENSHOTS, { recursive: true });
      await p.screenshot({
        path: process.env.WEB_SCREENSHOTS + '/' + label + '-' + width + '.png',
        fullPage: true,
      });
    }
  }
};
try {
  await go('/');
  await p.locator('.calculate').waitFor();
  assert.equal(await p.locator('.film-link').getAttribute('href'), '/video');
  assert.equal(await p.locator('.more-cases').getAttribute('href'), '/study');
  assert.match(await p.locator('footer').innerText(), /No Jira connection/);
  assert.equal(await btn('Open proposal').count(), 0);
  await layout('planner');
  await p.locator('.calculate').click();
  await btn('Trace moves').click();
  await btn('Next move').click();
  assert.match(await p.locator('.trace-info').innerText(), /09:00 → 11:00/);
  await btn('Review changes').click();
  const apply = btn('Apply to sandbox');
  assert(await apply.isDisabled());
  await p.getByRole('checkbox', { name: /I reviewed these assignments/ }).check();
  await apply.click();
  await p.getByRole('heading', { name: 'Applied & verified', exact: true }).waitFor();
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  await p.reload();
  await p.locator('.ticket.conflict').first().waitFor();
  assert.equal(await p.locator('.receipt').count(), 0);
  console.log('Planner: trace, explicit approval, verified application and reset.');
  for (const path of ['/study', '/study-ru']) {
    await go(path);
    await p.locator('#detail a[data-scope=all]').waitFor();
    assert.equal(await p.locator('#detail tbody tr').count(), 3);
    assert.equal(
      await p.locator('#detail tbody tr td:nth-child(2)').nth(0).getAttribute('data-status'),
      'INFEASIBLE',
    );
    await layout(path.slice(1));
    const links = await p.evaluate(() => {
      const result = new Set();
      for (const d of document.querySelectorAll('[data-day]')) {
        d.click();
        for (const duration of document.querySelectorAll('[data-dur]')) {
          duration.click();
          for (const slot of document.querySelectorAll('#grid button')) {
            slot.click();
            result.add(
              new URL(document.querySelector('#detail a[data-scope=all]').href).origin +
                new URL(document.querySelector('#detail a[data-scope=all]').href).pathname +
                new URL(document.querySelector('#detail a[data-scope=all]').href).search,
            );
          }
        }
      }
      return [...result];
    });
    assert.deepEqual(
      new Set(links),
      new Set(Array.from({ length: 330 }, (_, i) => origin + '/?case=' + (i + 1))),
    );
    console.log(
      path,
      links.length,
      'distinct interactive outage links and 3 adjacent comparison cases verified.',
    );
  }
  await go('/?case=159&scope=direct');
  await p.locator('.calculate').waitFor();
  const moveScope = p.getByLabel('Which tests may move?');
  assert.equal(await moveScope.inputValue(), 'direct');
  assert.match(await p.locator('.move-scope [aria-live]').innerText(), /BR-101[\s\S]*BR-102/);
  await p.locator('.calculate').click();
  await p.getByRole('heading', { name: 'What prevents a complete plan' }).waitFor();
  assert.equal(await btn('Review changes').count(), 0);
  await moveScope.selectOption('all');
  await p.locator('.calculate').click();
  await btn('Review changes').waitFor();
  assert.match(await p.locator('.choice').first().innerText(), /2 changes/);
  await p.locator('.test-list summary').click();
  await p.getByLabel('Lock BR-103').click();
  await moveScope.selectOption('direct');
  assert.match(await p.locator('.move-scope [aria-live]').innerText(), /BR-101[\s\S]*BR-105/);
  assert.equal(
    await p.locator('.test-list').getByRole('button', { name: 'Unlock BR-103' }).getAttribute('aria-pressed'),
    'true',
  );
  await moveScope.selectOption('all');
  await p.locator('.calculate').click();
  await p.getByRole('heading', { name: 'What prevents a complete plan' }).waitFor();
  console.log('Move policies: direct-only infeasible, all-unlocked recovery, and manual locks preserved.');
  await go('/?case=159');
  await p.locator('.calculate').waitFor();
  assert.deepEqual(
    await p.locator('select[aria-label^="Outage 1"]').evaluateAll((els) => els.map((el) => el.value)),
    ['electrical', '60', '120'],
  );
  await p.locator('.calculate').click();
  await btn('Review changes').waitFor();
  for (const lang of ['ru', 'en']) {
    await go('/video' + (lang === 'ru' ? '?lang=ru' : ''));
    await p.waitForFunction(() => document.querySelector('video').readyState >= 1);
    await p.waitForFunction(() => document.querySelector('#transcript').childElementCount > 0);
    assert.equal(await p.locator('html').getAttribute('lang'), lang);
    assert.equal(await p.locator('#transcript button').count(), 68);
    const meta = await p
      .locator('video')
      .evaluate((v) => [v.videoWidth, v.videoHeight, Math.floor(v.duration)]);
    assert.deepEqual(meta, [1920, 1080, 178]);
    await layout('film-' + lang);
    await p.locator('[data-frame="2564"]').click();
    await p.waitForFunction(() => {
      const v = document.querySelector('video');
      return !v.paused && !v.seeking && v.currentTime > 85.5 && v.readyState >= 2;
    });
    await p.locator('[data-frame="2564"][aria-current="true"]').waitFor();
    if (lang === 'ru')
      await p.waitForFunction(() => /[а-яА-Я]/.test(document.querySelector('#translation').textContent));
    await p.locator('video').evaluate((v) => v.pause());
    console.log('Film', lang, meta.join(' × '), 'with transcript and chapter seek.');
  }
  assert.deepEqual(errors, []);
  console.log('Verified ' + origin + ' without a signed-in session.');
} finally {
  if (errors.length) console.error(errors.slice(0, 5));
  await browser.close();
  if (local) await local.close();
}
