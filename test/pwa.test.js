// The installable app: manifest, icons and service worker.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../lib/app.js';

let server, base, dataDir;
const get = (p) => fetch(base + p);

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'my-teacher-pwa-'));
  await new Promise((r) => { server = createApp({ dataDir }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('the page links the manifest and the icons', async () => {
  const html = await (await get('/')).text();
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<meta name="theme-color"/);
  for (const [, href] of html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)) assert.equal((await get(href)).status, 200, href);
});

test('the manifest is installable: name, start page, standalone and PNG icons of the right sizes', async () => {
  const res = await get('/manifest.webmanifest');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/manifest\+json/);
  const m = await res.json();
  assert.equal(m.name, 'My Teacher');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  for (const want of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === want && i.purpose === 'any'), want);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const icon of m.icons) {
    const r = await get(icon.src);
    assert.equal(r.status, 200, icon.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await r.arrayBuffer());
    assert.equal(png.toString('latin1', 1, 4), 'PNG');
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
});

test('the service worker is served, and every file it keeps at install exists', async () => {
  const res = await get('/sw.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  const sw = await res.text();
  const list = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(list, 'PRECACHE list');
  const urls = [...list[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.ok(urls.includes('/') && urls.includes('/app.js'));
  // One missing file and the browser refuses to install the worker.
  for (const u of urls) assert.equal((await get(u)).status, 200, u);
  // Data is never cached by the worker.
  assert.match(sw, /startsWith\('\/api\/'\)\) return;/);
});
