// حفر ودفن: lets the game be installed as an app, and play against the computer without internet.
// Online, every file is fetched fresh from the server (so an update shows at once) and a copy is kept on the phone.
// Without internet, the kept copy is used. Online play, accounts and rooms always go to the server and are never kept.
const CACHE = 'eb-offline-3'; /* (23 Dec, batch 106) the phrases grew to 224 */ // round 359: a new name, so a phone still holding an old copy of the game throws it away
const CORE = ['/', '/shots.js', '/sounds.js', '/manifest.json', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/privacy.html'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => fetch(u, { cache: 'no-cache' }).then(r => { if (r.ok) return c.put(u, r) }).catch(() => {}))))) });
// round 360: phones stayed on an old game for days. When this helper replaces an older one, every open page of the game is asked "are you a current page?".
// A current page answers; a page that does not answer within a few seconds is an old game and is loaded again from the server (once, at this change only).
const KNOWN = new Set();
self.addEventListener('message', e => { try { if (e.data && e.data.eb === 'new360' && e.source && e.source.id) KNOWN.add(e.source.id) } catch (x) {} });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(async ks => {
  const old = ks.filter(k => k.startsWith('eb-offline-') && k !== CACHE); await Promise.all(old.map(k => caches.delete(k))); await self.clients.claim();
  if (old.length) { try {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); cs.forEach(c => { try { c.postMessage({ eb: 'who360' }) } catch (x) {} });
    await new Promise(r => setTimeout(r, 5000));
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) { if (!KNOWN.has(c.id)) { try { c.navigate(c.url).catch(() => {}) } catch (x) {} } } // not waited for: the page's request is answered only after this step has finished
  } catch (x) {} }
})));
const OFFLINE = () => new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#2a0507;color:#f2d27a;font-family:sans-serif;display:grid;place-items:center;height:100vh;text-align:center;margin:0"><div><h1>حفر ودفن</h1><p>ما في اتصال بالإنترنت.<br>افتح اللعبة مرة وحدة وإنت متصل، وبعدها تقدر تلعب ضد الكمبيوتر بدون نت.</p></div>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
// fresh from the network, keep a copy; if there is no network, the copy
async function fresh(req, key) {
  const c = await caches.open(CACHE);
  // round 359 (owner's Galaxy kept showing a weeks-old game): the game's own page is asked from the server itself, never from the browser's own store of old pages
  try { const r = await (key ? fetch(new URL(req.url).pathname, { cache: 'no-store', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' }).catch(() => fetch(req))); if (r && r.ok && r.type !== 'opaqueredirect') c.put(key || req, r.clone()); return r }
  catch (e) { const hit = await c.match(key || req, { ignoreSearch: !!key }); if (hit) return hit; throw e }
}
// fonts never change: the kept copy first
async function kept(req) { const c = await caches.open(CACHE); const hit = await c.match(req); if (hit) return hit; const r = await fetch(req); if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r }
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    if (u.pathname.startsWith('/api/') || u.pathname === '/rooms' || u.pathname === '/health') return; // live data: never kept
    if (u.pathname.startsWith('/music/') || u.pathname.startsWith('/sounds/m8_') || req.headers.has('range')) return; // (24 Dec, sounds) the music is big and is asked for in parts: straight from the server, never kept here
    if (req.mode === 'navigate') { e.respondWith(fresh(req, u.pathname === '/' || u.pathname === '/index.html' ? '/' : null).catch(OFFLINE)); return } // any address of the game (a room link too) opens the kept game
    e.respondWith(fresh(req)); return;
  }
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') { e.respondWith(kept(req).catch(() => new Response('', { status: 504 }))); return }
});
