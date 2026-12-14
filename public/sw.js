// My Teacher's service worker: it lets the app be installed, and lets it open
// with no connection.
// - The page, its scripts and the browser libraries come from the server
//   whenever it answers, so a new version shows up straight away. A copy of
//   each is kept here and used only when the server can't be reached.
// - Data (everything under /api) never passes through here: the page keeps its
//   own copy (sync.js), and books kept for offline in the mt-books cache.
// Raise VERSION when this file changes what it keeps: the old copies are then dropped.
const VERSION = 1;
const SHELL = `mt-shell-v${VERSION}`, FONTS = `mt-fonts-v${VERSION}`;
// Kept as soon as the app is installed, so it opens offline from the start.
const PRECACHE = [
  '/', '/style.css', '/app.js', '/practice.js', '/plan.js', '/books.js', '/sync.js', '/manifest.webmanifest', '/icons/icon.svg',
  '/vendor/katex/katex.min.css', '/vendor/katex/katex.min.js', '/vendor/katex/contrib/auto-render.min.js', '/vendor/mathjs/math.js',
];
// Fetched at install too, but the app still installs if one of them fails:
// the PDF reader (for books kept for offline) and KaTeX's fonts (for maths).
const FONT_FILES = ['AMS-Regular', 'Caligraphic-Bold', 'Caligraphic-Regular', 'Fraktur-Bold', 'Fraktur-Regular', 'Main-Bold', 'Main-BoldItalic', 'Main-Italic', 'Main-Regular', 'Math-BoldItalic', 'Math-Italic', 'SansSerif-Bold', 'SansSerif-Italic', 'SansSerif-Regular', 'Script-Regular', 'Size1-Regular', 'Size2-Regular', 'Size3-Regular', 'Size4-Regular', 'Typewriter-Regular'];
const EXTRA = ['/vendor/pdfjs/pdf.min.mjs', '/vendor/pdfjs/pdf.worker.min.mjs', ...FONT_FILES.map((f) => `/vendor/katex/fonts/KaTeX_${f}.woff2`)];
// Kept too, the first time they are used: anything else from vendor, and the icons.
const keep = (p) => PRECACHE.includes(p) || p.startsWith('/vendor/') || p.startsWith('/icons/');

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then(async (c) => {
        await c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })));
        await Promise.allSettled(EXTRA.map((u) => c.add(new Request(u, { cache: 'reload' }))));
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mt-') && ![SHELL, FONTS, 'mt-books'].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return;
    // The app has one page; modules are #m-... on it.
    if (req.mode === 'navigate') {
      if (url.pathname === '/' || url.pathname === '/index.html') e.respondWith(serverFirst(e, '/'));
      return;
    }
    if (keep(url.pathname)) e.respondWith(serverFirst(e, url.pathname));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com') e.respondWith(keptFirst(e, FONTS, true));
  else if (url.hostname === 'fonts.gstatic.com') e.respondWith(keptFirst(e, FONTS, false));
});

// From the server, keeping a copy; the copy only when the server can't be reached.
async function serverFirst(e, key) {
  try {
    const res = await fetch(e.request);
    if (res.ok && res.type === 'basic' && !res.redirected) {
      const copy = res.clone();
      e.waitUntil(caches.open(SHELL).then((c) => c.put(key, copy)));
    }
    return res;
  } catch (err) {
    const kept = await (await caches.open(SHELL)).match(key);
    if (kept) return kept;
    throw err;
  }
}

// The kept copy if there is one, else from the server. Font files never change;
// the fonts stylesheet is refreshed in the background for next time.
async function keptFirst(e, name, refresh) {
  const cache = await caches.open(name);
  const get = () =>
    fetch(e.request).then((res) => {
      // A stylesheet linked from another site comes back opaque: its status can't be read.
      if (res.ok || res.type === 'opaque') {
        const copy = res.clone();
        e.waitUntil(cache.put(e.request, copy));
      }
      return res;
    });
  const kept = await cache.match(e.request);
  if (!kept) return get();
  if (refresh) e.waitUntil(get().catch(() => {}));
  return kept;
}
