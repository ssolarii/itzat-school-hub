import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';

const destination = 'https://sol.run.place/shifty/';
const output = new URL('../legacy-dist/', import.meta.url);
const shells = {};
for (const page of ['index.html', 'schedule.html', 'chat.html', 'privacy.html', '404.html']) {
  const target = new URL(['schedule.html', 'chat.html', 'privacy.html'].includes(page) ? page : '', destination);
  shells[page] = `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Schedule Assistant has moved</title><link rel="canonical" href="${target}">
  <script>const target = new URL(${JSON.stringify(target.href)}); target.search = location.search; target.searchParams.set("moved", "1"); target.hash = location.hash; location.replace(target.href);</script>
  <noscript><meta http-equiv="refresh" content="0; url=${target}?moved=1"></noscript>
  </head><body><p>Schedule Assistant has moved. <a href="${target}?moved=1">Open Schedule Assistant</a>.</p></body></html>`;
}

// Old installed apps can still receive pushes and direct users to the new site.
const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const build = createHash('sha256').update(worker).update(JSON.stringify(shells)).digest('hex').slice(0,16);
const script = worker
  .replace('__BUILD_ID__', build)
  .replace('__BUILD_ASSETS__', '[]')
  .replace('__BUILD_SHELLS__', () => JSON.stringify(shells))
  + "\nself.addEventListener('install', event => event.waitUntil(self.skipWaiting()));\n";
await mkdir(output, {recursive: true});
await Promise.all([
  ...Object.entries(shells).map(([page, html]) => writeFile(new URL(page, output), html)),
  writeFile(new URL('sw.js', output), script)
]);
