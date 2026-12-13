/**
 * Produce a single offline rehearsal file from the actual React interface.
 * This separate bundle has no Forge transport. It substitutes an in-memory
 * store, embeds licensed fonts, and can prefill one of the experiment's outages.
 * It never imports the study's results. It calculates when the visitor asks.
 */
import { build } from 'esbuild';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const web = process.argv.includes('--web') ? await import('../web/production.mjs') : null;
const read = (file) => readFile(file, 'utf8');
const logo = 'data:image/svg+xml;base64,' + (await readFile('public/mark.svg')).toString('base64');
const raw = await read('docs/evidence/outage-study.json');
const check = JSON.parse(await read('docs/evidence/outage-cross-check.json'));
assert.equal(createHash('sha256').update(raw).digest('hex'), check.sourceSHA256);
const inputs = JSON.parse(raw).cases.map(({ equipmentId, startOffset, duration }) => [
  equipmentId,
  startOffset,
  duration,
]);
assert.equal(inputs.length, 330);
const standalone = {
  name: 'offline-only',
  setup(b) {
    b.onResolve({ filter: /^\/fonts\// }, (args) => ({ path: join(process.cwd(), 'public', args.path) }));
    b.onLoad({ filter: /src\/ui\/client\.ts$/ }, async ({ path }) => {
      let contents = await read(path);
      const marker = contents.indexOf('  const { invoke, view, router }');
      assert(marker > 0 && contents.includes('preview || window.self === window.top'));
      contents =
        contents
          .slice(0, marker)
          .replace('if (preview || window.self === window.top)', '')
          .replace('preview ? new MemoryStore() : undefined', 'new MemoryStore()') + '\n}';
      assert(!contents.includes('@forge/') && contents.includes('localService(new MemoryStore())'));
      return { contents, loader: 'ts' };
    });
    b.onLoad({ filter: /src\/ui\/(main|Review)\.tsx$/ }, async ({ path }) => {
      let contents = (await read(path)).replaceAll('./mark.svg', logo);
      if (path.endsWith('main.tsx')) {
        assert(contents.includes('setScenario(sampleOutage());'));
        contents = contents
          .replace(
            'setScenario(sampleOutage());',
            `{
          const scenario=sampleOutage();
          const num=new URLSearchParams(window.location.search).get('case');
          if (!preview && num && /^[1-9][0-9]{0,2}$/.test(num)) {
            const row=${JSON.stringify(inputs)}[Number(num)-1];
            if(row) {
              scenario.outages=[{equipmentId:row[0],start:row[1],end:row[1]+row[2]}];
              const requested = new URLSearchParams(window.location.search).get('scope');
              if (requested === 'direct'||requested === 'chain') setScope(requested);
            }
          }
          setScenario(scenario);
        }`,
          )
          .replace(
            'Synthetic sandbox · Changes stay in this browser',
            'Offline sandbox · Reload to reset · No Jira connection',
          );
        if (web) contents = web.withWebNavigation(contents);
      }
      return { contents, loader: 'tsx' };
    });
  },
};
const pilot = process.argv.includes('--pilot');
const result = await build({
  entryPoints: [pilot ? 'scripts/pilot/trial.tsx' : 'src/ui/main.tsx'],
  bundle: true,
  platform: 'browser',
  target: ['chrome112', 'firefox115', 'safari16.4'],
  jsx: 'automatic',
  format: 'iife',
  outfile: 'bundle.js',
  minify: true,
  legalComments: 'inline',
  write: false,
  metafile: true,
  plugins: [standalone],
  loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const js = result.outputFiles.find((a) => a.path.endsWith('.js')).text;
const css = result.outputFiles.find((a) => a.path.endsWith('.css')).text;
const files = Object.keys(result.metafile.inputs);
assert(files.includes('src/core/solver.ts') && files.includes('src/core/validate.ts'));
assert(!files.some((a) => a.includes('@forge/') || a.includes('adapters/forge')));
assert(!js.includes('outage-study.json') && !js.includes('wider-change-required'));
assert(!css.includes('/fonts/'));
const packages = [
  ...new Set(files.map((a) => a.match(/^(.*?node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean)),
].sort();
assert(packages.some((p) => p.endsWith('/react')));
const notices = [];
for (const path of packages) {
  const info = JSON.parse(await read(join(path, 'package.json')));
  const license = (await readdir(path)).find((a) => /^(license|licence)(\..*)?$/i.test(a));
  if (!license) throw Error('Missing license for ' + path);
  notices.push(info.name + ' ' + info.version + '\n' + (await read(join(path, license))));
}
for (const font of ['sans', 'mono'])
  notices.push('IBM Plex ' + font + '\n' + (await read('public/fonts/LICENSE-' + font + '.txt')));
if (web) {
  await web.writeSite({ js, css, notices: notices.join('\n\n') });
} else {
  const receipt = notices.join('\n\n').replace(/<\/script/gi, '<\\/script');
  const hash = createHash('sha256').update(js).digest('base64');
  assert(!/<\/script/i.test(js));
  const output = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BenchRescue · ${pilot ? 'Offline scheduling exercise' : 'Offline sandbox'}</title><link rel="icon" href="${logo}">
<style>${css}</style></head><body>
<div id="root"></div><noscript>Open this offline example in a modern browser with JavaScript enabled. No Jira connection is required.</noscript>
<script>${js}</script>
<script type="text/plain" id="licenses">${receipt}</script>
</body></html>`;
  await writeFile(
    pilot ? 'docs/submission/BenchRescue-exercise.html' : 'docs/BenchRescue-offline.html',
    output,
  );
  console.log(
    pilot ? 'Exercise' : 'Offline sandbox',
    Buffer.byteLength(output),
    'bytes. Licenses included:',
    packages,
  );
}
