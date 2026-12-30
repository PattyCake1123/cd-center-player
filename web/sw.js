/* SPDX-License-Identifier: GPL-3.0-or-later
   Service worker: saves the player itself so it opens with no connection.
   (Your music isn't here; it's in the browser's database, see cdfile.js.)
   Bump VERSION when you add files. */
const PREFIX = 'cdplayer-', VERSION = PREFIX + 'v6';
const SHELL = ['./', 'manifest.webmanifest', 'style.css', 'logo.js', 'cdfile.js', 'tags.js', 'share.js', 'player.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'fonts/fonts.css', 'fonts/inter-latin.woff2', 'fonts/pixelify-sans-latin.woff2', 'fonts/press-start-2p-latin.woff2']; // other alphabets are saved the first time they're used

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('.json')) return; // shelves are never saved here
  const font = url.pathname.endsWith('.woff2');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION), saved = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (font && saved) return saved;
    try { // newest version when online, saved copy when not
      const res = await fetch(req, req.mode === 'navigate' ? {} : { cache: 'no-cache' });
      if (res.ok) e.waitUntil(cache.put(req, res.clone()));
      return res;
    } catch { return saved || (req.mode === 'navigate' ? cache.match('./') : Response.error()); }
  })());
});
