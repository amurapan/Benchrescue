import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const read = (path) => readFile(path, 'utf8');
const out = 'dist-web';
const digest = (s) => createHash('sha256').update(s).digest('hex');
const filename = (name, ext, s) => name + '-' + digest(s).slice(0, 12) + '.' + ext;
const media = 'docs/demo/revision';
const evidence = 'docs/evidence';

export function withWebNavigation(contents) {
  const start = contents.indexOf('<div className="project">'),
    end = contents.indexOf('</div>', start);
  assert(start > 0 && end > start && contents.slice(start, end).includes('Jira project'));
  return (
    "import {HostedNavigation} from '../../web/HostedNavigation';\n" +
    (contents.slice(0, start) + '<HostedNavigation/>' + contents.slice(end + 6))
      .replace(
        'Offline sandbox · Reload to reset · No Jira connection',
        'Sample data · Reload to reset · No Jira connection',
      )
      // In Planner this flag only hides external proposal import. The surrounding
      // app keeps review, manual approval and history enabled in the sample lab.
      .replace('preview={preview}', 'preview={true}')
      .replace(
        'Your recent applications in {projectKey} · Last 90 days',
        'Plans applied in this tab · Reload to reset',
      )
      .replace('Preview without creating issues', 'Open a separate practice run')
      .replace(
        'In the local sandbox, records stay in this browser.',
        'Review both assignments and the outage. Applying updates the sample in this tab. Reload to start again.',
      )
      .replace(
        'In Lab data, connect Jira tests to available equipment and qualified operators. Enter durations, release times, required deadlines or flexible targets, and prerequisites. Include setup in each duration. A project administrator can save changes.',
        'This sample starts with eight tests, two thermal chambers and one electrical bench. Lab data lets you change durations, deadlines and qualifications. Reload the page to restore the sample.',
      )
      .replace('Use Rovo and MCP', 'Rovo and MCP in the Jira app')
      .replace(
        'Ask BenchRescue Coordinator',
        'The public demo runs without a connection to Jira. In the installed app, ask BenchRescue Coordinator',
      )
      .replace('<footer>', '<footer className="sample-footer">')
      .replace(
        '<span>{snapshot.slotMinutes}-minute grid</span>',
        '<a className="small-only" href="/study" target="_blank" rel="noopener">Explore 234 scenarios</a><span>{snapshot.slotMinutes}-minute grid</span>',
      )
  );
}

const meta = `<link rel="icon" href="/mark.svg" type="image/svg+xml">
<meta name="description" content="Recover a lab schedule when a test chamber fails. Compare two plans, trace each move and try a working eight-test example.">
<meta property="og:title" content="BenchRescue · Lab outage planner">
<meta property="og:description" content="One chamber just failed. Can all eight tests still finish on time?">
<meta property="og:image" content="https://benchrescue.vercel.app/media/cover.png">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:image:alt" content="A thermal chamber has failed in the battery validation lab.">
<meta name="theme-color" content="#ffffff">`;

export async function writeSite({ js, css, notices }) {
  assert(!js.includes('@forge/bridge'));
  assert.equal(
    digest(await readFile(media + '/BenchRescue-Codegeist-2026.mp4')),
    '37f5184e83e173bb65072995f1d06193f755a5ad070f11dfeee90f9c977f56a7',
  );
  await rm(out, { force: true, recursive: true });
  await mkdir(join(out, 'media'), { recursive: true });
  await mkdir(join(out, 'assets'));
  const write = (file, body) => writeFile(join(out, file), body);
  const asset = async (name, ext, data) => {
    const url = 'assets/' + filename(name, ext, data);
    await write(url, data);
    return '/' + url;
  };
  const loader = await asset('planner', 'js', js),
    style = await asset('planner', 'css', css);
  await write(
    'index.html',
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">${meta}
<title>BenchRescue · Lab outage planner</title>
<link rel="stylesheet" href="${style}"><script defer src="${loader}"></script></head>
<body><div id="root"></div><noscript>The planner requires JavaScript. You can <a href="/video">watch the demo</a> without it.</noscript></body></html>`,
  );
  await write('licenses.txt', notices);
  await copyFile('public/mark.svg', join(out, 'mark.svg'));
  for (const [from, to] of [
    ['BenchRescue-Codegeist-2026.mp4', 'benchrescue.mp4'],
    ['BenchRescue-cover.png', 'cover.png'],
    ...['en', 'ru'].flatMap((lang) =>
      ['srt', 'vtt'].map((fmt) => ['BenchRescue.' + lang + '.' + fmt, lang + '.' + fmt]),
    ),
  ])
    await copyFile(join(media, from), join(out, 'media', to));
  for (const file of ['outage-study.json', 'outage-study.csv', 'outage-cross-check.json'])
    await copyFile(join(evidence, file), join(out, file));
  const plex = await asset(
    'plex-sans',
    'woff2',
    await readFile('public/fonts/ibm-plex-sans-latin-wght-normal.woff2'),
  );
  const videoJS = await asset('video', 'js', await read('web/video.js'));
  const videoCSS = await asset('video', 'css', (await read('web/video.css')).replace('PLEX_URL', plex));
  await write(
    'video.html',
    (await read('web/video.html'))
      .replace('<!-- META -->', meta)
      .replace('VIDEO_JS', videoJS)
      .replace('VIDEO_CSS', videoCSS),
  );
  for (const suffix of ['', '-ru']) {
    const input = await read(join(evidence, 'outage-study' + suffix + '.html'));
    const script = input.match(/<script>([\s\S]+?)<\/script>/);
    assert(script && script[1].includes('../BenchRescue-offline.html?case='));
    const runtime = await asset(
      'study' + suffix,
      'js',
      script[1]
        .replace('../BenchRescue-offline.html?case=', '/?case=')
        .replace('Try this outage offline →', 'Try this outage in the planner →'),
    );
    const page = input
      .replace(script[0], '<script defer src="' + runtime + '"></script>')
      .replace('href="outage-study-ru.html"', 'href="/study-ru"')
      .replace('href="outage-study.html"', 'href="/study"')
      .replace('<title>', meta + '<title>')
      .replace(
        '<header><b>BenchRescue</b>',
        '<header><a style="color:inherit;text-decoration:none" aria-label="BenchRescue · Planner" href="/"><b>BenchRescue</b></a>',
      )
      .replace('The offline sandbox loads', 'The browser demo loads')
      .replace('Откроется автономное приложение', 'Откроется приложение');
    await write('study' + suffix + '.html', page);
  }
  const paths = (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
  let size = 0;
  for (const f of paths) {
    const path = join(f.parentPath, f.name);
    const b = await readFile(path);
    size += b.length;
    if (/\.(?:js|css|html|csv|json|txt|svg)$/.test(f.name))
      assert(
        !/\.atlassian\.net\/jira\/apps\/|\/(?:home|Users)\/[\w.-]+\/|[?&]signature=|(?:VERCEL_OIDC|FORGE_API)_TOKEN|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(
          b.toString(),
        ),
        'Private data found in ' + path,
      );
  }
  assert(size < 100000000);
  console.log(paths.length, 'public files,', size, 'bytes. Client-side lab only.');
}
