/* Båtplan Kartplotter: service worker.
   App-filene lagres så appen starter uten nett. Kartruter fra Kartverket lagres i «tiles» første gang de vises,
   og hentes derfra senere (også uten nett). Mangler en kartrute uten nett, lages den av et grovere nivå som er lagret,
   så kartet blir uskarpt i stedet for tomt. Øk V når app-filene endres. */
const V = 'v5';
const SHELL = 'shell-' + V, TILES = 'tiles';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest', 'lib/leaflet.js', 'lib/leaflet.css',
  'data/routes.json', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'cache.kartverket.no') { e.respondWith(tile(req)); return; }
  if (url.origin === self.location.origin) { e.respondWith(shell(req, e)); return; }
  /* alt annet (værdata fra MET) går rett til nettet */
});
async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req.url, { ignoreVary: true, ignoreSearch: true });
  if (hit) return hit;
  try {
    const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (r.ok) c.put(req.url, r.clone());
    return r;
  } catch (err) {
    return (await upscale(c, req.url)) || new Response('', { status: 504, statusText: 'Uten nett' });
  }
}
/* uten nett: klipp ut riktig del av en lagret kartrute 1–4 nivåer opp, og forstørr den (lagres ikke) */
async function upscale(c, url) {
  const m = url.match(/\/(\d+)\/(\d+)\/(\d+)\.png$/);
  if (!m || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  const z = +m[1], y = +m[2], x = +m[3];
  for (let k = 1; k <= 4 && z - k >= 5; k++) {
    const px = x >> k, py = y >> k;
    const hit = await c.match(url.replace(/\/\d+\/\d+\/\d+\.png$/, `/${z - k}/${py}/${px}.png`), { ignoreVary: true, ignoreSearch: true });
    if (!hit) continue;
    try {
      const bmp = await createImageBitmap(await hit.blob());
      const sub = bmp.width / (1 << k), sx = (x - (px << k)) * sub, sy = (y - (py << k)) * sub;
      const cv = new OffscreenCanvas(256, 256), g = cv.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.drawImage(bmp, sx, sy, sub, sub, 0, 0, 256, 256);
      if (bmp.close) bmp.close();
      const blob = await cv.convertToBlob({ type: 'image/png' });
      return new Response(blob, { headers: { 'Content-Type': 'image/png', 'X-Kartplotter': 'forstorret-' + (z - k) } });
    } catch (err) { return null; }
  }
  return null;
}
async function shell(req, e) {
  const c = await caches.open(SHELL);
  const key = req.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : req;
  const hit = await c.match(key, { ignoreSearch: true });
  const net = fetch(req).then(r => { if (r.ok && r.type === 'basic') c.put(key, r.clone()); return r; });
  if (hit) { e.waitUntil(net.catch(() => { })); return hit; }
  return net.catch(() => new Response('Uten nett', { status: 503 }));
}
