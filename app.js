/* Båtplan Kartplotter: GPS-kartplotter for iPad, laget for en Nordkapp Noblesse 25 med hjemmehavn i Mandal.
   Sjøkart: Kartverket (sjokartraster, CC BY 4.0). Vær: MET Norge. Ruter: Båtplan Mandal.
   Skip (AIS): Kystverket og BarentsWatch (NLOD), via et lite relé brukeren setter opp selv. */
'use strict';
const VER = '1.2';
const $ = s => document.querySelector(s);
const NM = 1852, KN = 1.943844;                    // meter per nautisk mil, m/s -> knop
const BOAT = { n: 'Nordkapp Noblesse 25', cruise: 28, wOk: 7, wMax: 12, hOk: .7, hMax: 1.5 };
const RIVER = [58.0262, 7.4566];                  // rutene starter i Mandalselva
const homeP = () => st.home || RIVER;              // egen hjemmehavn lagres bare på iPad-en
const TILE = 'https://cache.kartverket.no/v1/wmts/1.0.0/sjokartraster/default/webmercator/{z}/{y}/{x}.png';
const tileUrl = (z, x, y) => TILE.replace('{z}', z).replace('{y}', y).replace('{x}', x);
const QS = new URLSearchParams(location.search);

/* ---------- tilstand ---------- */
const DEF = { mode: 'auto', follow: true, ahead: true, autoZoom: true, remind: true, vec: 6, cruise: BOAT.cruise,
  ly: { led: true, ferry: true, dest: true, track: true, wx: true, ais: true }, nav: null, mob: null, anchor: null, last: null, packs: {}, zoom: 14, seen: false,
  aisUrl: '', aisWarn: true, news: '' };
const st = Object.assign({}, DEF, safeJSON(localStorage.getItem('plotter-v1'), {}));
st.ly = Object.assign({}, DEF.ly, st.ly);
function safeJSON(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem('plotter-v1', JSON.stringify(st)); } catch (e) { } }, 300); }

let R = null;                 // ruter fra Båtplan
let fix = null;               // siste posisjon {p, acc, t, sog, cog}
let prev = null, sogS = null, cogS = null, rot = 0;
let started = false, demo = null, watchId = null, gpsErr = null;
let wx = safeJSON(localStorage.getItem('plotter-wx'), null);
let wl = null, ac = null, alarmT = null, dl = null, notice = null, updReady = false, locked = false;
let tab = 'nav', pin = null, pendingHome = false;

/* turlogg: [lat, lon, unix-sek, fart] */
let track = safeJSON(localStorage.getItem('plotter-track'), []);
if (track.length && Date.now() / 1000 - track[track.length - 1][2] > 12 * 3600) {
  localStorage.setItem('plotter-track-prev', JSON.stringify(track)); track = [];
}
let trackSaveT = 0;
function saveTrack() { clearTimeout(trackSaveT); trackSaveT = setTimeout(() => { try { localStorage.setItem('plotter-track', JSON.stringify(track)); } catch (e) { } }, 4000); }
/* lagre alt med en gang: før appen legges bort eller lastes på nytt */
function flush() {
  clearTimeout(saveT); clearTimeout(trackSaveT);
  try { localStorage.setItem('plotter-v1', JSON.stringify(st)); localStorage.setItem('plotter-track', JSON.stringify(track)); } catch (e) { }
}

/* ---------- geometri ---------- */
const ER = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function dist(a, b) {
  const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
  return 2 * ER * Math.asin(Math.min(1, Math.sqrt(h)));
}
function brg(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
function project(a, b, m) {
  const d = m / ER, t = rad(b), la = rad(a[0]), lo = rad(a[1]);
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
  const lo2 = lo + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [deg(la2), deg(lo2)];
}
const angd = (a, b) => ((a - b + 540) % 360) - 180;          // a minus b, -180..180
function xy(o, p) { return [rad(p[1] - o[1]) * ER * Math.cos(rad(o[0])), rad(p[0] - o[0]) * ER]; }
/* posisjon p mot strekket a->b: t = andel langs strekket, xte = meter til siden (+ = styrbord for ruta) */
function seg(a, b, p) {
  const B = xy(a, b), P = xy(a, p), L2 = B[0] ** 2 + B[1] ** 2 || 1, L = Math.sqrt(L2);
  return { t: (P[0] * B[0] + P[1] * B[1]) / L2, xte: -(B[0] * P[1] - B[1] * P[0]) / L, len: L };
}
function segDist(a, b, p) { const s = seg(a, b, p); return s.t <= 0 ? dist(p, a) : s.t >= 1 ? dist(p, b) : Math.abs(s.xte); }
function pathLen(path) { let m = 0; for (let k = 0; k < path.length - 1; k++) m += dist(path[k], path[k + 1]); return m; }

/* ---------- formatering ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dec = (v, n) => v.toFixed(n).replace('.', ',');
const d3 = b => String(Math.round(b) % 360).padStart(3, '0') + '°';
function nmParts(m) {
  if (m < 185) return [String(Math.round(m / 5) * 5), 'm'];
  const n = m / NM; return [n < 10 ? dec(n, 2) : n < 100 ? dec(n, 1) : String(Math.round(n)), 'nm'];
}
const fmtDist = m => nmParts(m).join(' ');
const hhmm = t => new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });
function dur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return '<1 min';
  if (m < 60) return m + ' min';
  return Math.floor(m / 60) + ' t' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
}
function dm(v, pos, neg, w) {
  const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
  return String(d).padStart(w, '0') + '°' + dec(m, 3).padStart(6, '0') + '′' + (v >= 0 ? pos : neg);
}
const fmtPos = p => [dm(p[0], 'N', 'S', 2), dm(p[1], 'Ø', 'V', 3)];
const DIRS = ['nord', 'nordøst', 'øst', 'sørøst', 'sør', 'sørvest', 'vest', 'nordvest'];
const DIRK = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
const dirIx = d => Math.round(((d % 360) + 360) % 360 / 45) % 8;
const C16 = ['N', 'NNØ', 'NØ', 'ØNØ', 'Ø', 'ØSØ', 'SØ', 'SSØ', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
const c16 = d => C16[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];

/* ---------- sol (etter suncalc) ---------- */
function sunTimes(date, lat, lng) {
  const dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, e = rad(23.4397), J0 = 0.0009;
  const toDays = d => d.valueOf() / dayMs - 0.5 + J1970 - J2000;
  const fromJ = j => new Date((j + 0.5 - J1970) * dayMs);
  const lw = rad(-lng), phi = rad(lat), d = toDays(date);
  const n = Math.round(d - J0 - lw / (2 * Math.PI));
  const ds = J0 + lw / (2 * Math.PI) + n;
  const M = rad(357.5291 + 0.98560028 * ds);
  const C = rad(1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad(102.9372) + Math.PI;
  const dec_ = Math.asin(Math.sin(e) * Math.sin(L));
  const Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const at = h => {
    const c = (Math.sin(rad(h)) - Math.sin(phi) * Math.sin(dec_)) / (Math.cos(phi) * Math.cos(dec_));
    if (c < -1 || c > 1) return null;
    const w = Math.acos(c), a = J0 + (w + lw) / (2 * Math.PI) + n;
    const Jset = J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    return [fromJ(Jnoon - (Jset - Jnoon)), fromJ(Jset)];
  };
  const s = at(-0.833), c = at(-6), nau = at(-12);
  return { rise: s && s[0], set: s && s[1], dawn: c && c[0], dusk: c && c[1], nDawn: nau && nau[0], nDusk: nau && nau[1] };
}
function sunNow() {
  const p = fix ? fix.p : st.last || homeP(), now = new Date();
  return { now, ...sunTimes(now, p[0], p[1]), tom: sunTimes(new Date(now.getTime() + 864e5), p[0], p[1]) };
}
/* auto: dagmodus mens sola er oppe, ellers skumring. Rødt nattlys velger du selv. */
function autoMode() {
  const s = sunNow(), t = s.now;
  if (!s.rise) return 'dag';
  return t >= s.rise && t < s.set ? 'dag' : 'skumring';
}
function isDark() { const s = sunNow(); return !!s.nDusk && (s.now >= s.nDusk || s.now < s.nDawn); }
function applyMode() {
  const m = st.mode === 'auto' ? autoMode() : st.mode;
  if (document.body.dataset.mode !== m) { document.body.dataset.mode = m; drawBoat(); }
  const ic = { dag: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
    skumring: '<path d="M3 17h18M6 21h12"/><path d="M7 17a5 5 0 0 1 10 0" fill="none"/><path d="M12 4v3M4.9 8.9l1.6 1.6M19.1 8.9l-1.6 1.6"/>',
    natt: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>' }[m];
  $('#bLight').innerHTML = `<svg viewBox="0 0 24 24">${ic}</svg>` + (st.mode === 'auto' ? '<em class="auto">A</em>' : '');
}

/* ---------- kart ---------- */
const map = L.map('map', { zoomControl: false, minZoom: 5, maxZoom: 18, zoomSnap: 1, inertia: true, worldCopyJump: false })
  .setView(st.last || homeP(), st.zoom || 13);
map.attributionControl.setPrefix(false);
const chart = L.tileLayer(TILE, { maxNativeZoom: 17, maxZoom: 18, minZoom: 5, crossOrigin: true, keepBuffer: 3, className: 'chart',
  attribution: 'Sjøkart © <a href="https://kartverket.no">Kartverket</a> · Vær © MET Norge · AIS © Kystverket' }).addTo(map);
let tileHintAt = 0;
chart.on('tileerror', () => {
  if (navigator.onLine || !started || Date.now() - tileHintAt < 90e3) return;
  tileHintAt = Date.now();
  toast('Dette området er ikke lastet ned i så mye detalj. Zoom ut, eller last ned kart under Meny → Offline-kart når du har nett.', 7000);
});
map.createPane('routes').style.zIndex = 420;
map.createPane('boat').style.zIndex = 640;
map.createPane('wx').style.zIndex = 410;                 // vind og bølger: under ruta
map.createPane('ais').style.zIndex = 630;                // skip: over ruta, under båten
const lyLed = L.layerGroup(), lyFerry = L.layerGroup(), lyDest = L.layerGroup(), lyHome = L.layerGroup().addTo(map);
const lyWx = L.layerGroup(), lyAis = L.layerGroup(), lyAisVec = L.layerGroup();
const lyTrack = L.polyline([], { color: '#1f4bff', weight: 3.5, opacity: .85, interactive: false });
const lyRoute = L.layerGroup().addTo(map), lyVec = L.layerGroup().addTo(map), lyAnchor = L.layerGroup().addTo(map), lyMob = L.layerGroup().addTo(map), lyPin = L.layerGroup().addTo(map);
const accCircle = L.circle(RIVER, { radius: 10, stroke: false, fillColor: '#1f4bff', fillOpacity: .12, interactive: false });
/* båten sett ovenfra: mørkt skrog med hvit kant og oransje frontrute/motor, synlig både på sjø, land og oransje rute */
const BOATSVG = `<svg viewBox="0 0 56 56"><rect class="motor" x="24.2" y="48.5" width="7.6" height="6.5" rx="2"/><path class="hull" d="M28 3c7.2 8.4 11.5 18.8 11.5 30.6V46a5 5 0 0 1-5 5h-13a5 5 0 0 1-5-5V33.6C16.5 21.8 20.8 11.4 28 3z"/><path class="glass" d="M20.3 29h15.4l-2.1 7.2H22.4z"/></svg>`;
const boat = L.marker(RIVER, { icon: L.divIcon({ className: '', html: `<div class="boat still">${BOATSVG}</div>`, iconSize: [56, 56], iconAnchor: [28, 28] }), pane: 'boat', interactive: false, keyboard: false });

function drawOverlays() {
  if (!R) return;
  lyLed.clearLayers(); lyFerry.clearLayers(); lyDest.clearLayers(); lyHome.clearLayers();
  for (const f of R.farled) L.polyline(f.p, { color: '#7b2ff7', weight: f.t === 'H' ? 3 : 2.5, opacity: .55, dashArray: f.t === 'H' ? null : '6 6', interactive: false }).addTo(lyLed);
  L.polyline(R.ferry, { color: '#d61f69', weight: 3, opacity: .6, dashArray: '2 8', lineCap: 'round', interactive: false }).addTo(lyFerry);
  for (const d of R.dest) {
    const e = d.path[d.path.length - 1];
    L.marker(e, { icon: L.divIcon({ className: '', html: `<div class="dlab"><i>${esc(d.dir)}</i>${esc(d.n)}</div>`, iconSize: null, iconAnchor: [0, 0] }) })
      .on('click', ev => { L.DomEvent.stop(ev); destCard(d); }).addTo(lyDest);
  }
  L.marker(homeP(), { icon: L.divIcon({ className: '', html: '<div class="homem"><svg viewBox="0 0 24 24"><path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/></svg></div>', iconSize: [34, 34], iconAnchor: [17, 17] }) })
    .on('click', ev => { L.DomEvent.stop(ev); pinCard(L.latLng(homeP()), 'Hjemmehavna', st.home ? 'Lagret på denne iPad-en' : 'Mandal sentrum. Lagre din egen under Innstillinger.'); }).addTo(lyHome);
  layers();
  drawRoute();
}
function layers() {
  const z = map.getZoom();
  const want = [[lyLed, st.ly.led], [lyFerry, st.ly.ferry], [lyDest, st.ly.dest && z >= 10], [lyTrack, st.ly.track]];
  for (const [l, on] of want) { if (on && !map.hasLayer(l)) l.addTo(map); if (!on && map.hasLayer(l)) map.removeLayer(l); }
}
map.on('zoomend', () => { panning = false; layers(); st.zoom = map.getZoom(); save(); scaleBar(); drawAis(); });
map.on('moveend', () => { scaleBar(); wxView(); });

/* aktiv rute: tilbakelagt del grå, resten oransje med hvit kant */
function drawRoute() {
  lyRoute.clearLayers();
  const n = st.nav; if (!n) return;
  const i = Math.max(1, Math.min(n.i, n.path.length - 1));
  const done = n.path.slice(0, i), todo = n.path.slice(i - 1);
  if (done.length > 1) L.polyline(done, { pane: 'routes', color: '#7d879c', weight: 4, opacity: .75, dashArray: '1 8', lineCap: 'round', interactive: false }).addTo(lyRoute);
  L.polyline(todo, { pane: 'routes', color: '#fff', weight: 10, opacity: .9, interactive: false }).addTo(lyRoute);
  L.polyline(todo, { pane: 'routes', color: '#ff6a2b', weight: 5.5, opacity: 1, interactive: false }).addTo(lyRoute);
  n.path.forEach((p, k) => {
    if (k < i) return;
    const cls = k === n.path.length - 1 ? 'end' : k === i ? 'next' : '';
    const sz = cls === 'end' ? 26 : cls === 'next' ? 24 : 16;
    L.marker(p, { pane: 'routes', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="wpm ${cls}"></div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }) }).addTo(lyRoute);
  });
}

/* nautisk målestokk */
function scaleBar() {
  const s = map.getSize(), y = s.y / 2;
  const a = map.containerPointToLatLng([0, y]), b = map.containerPointToLatLng([100, y]);
  const mpp = dist([a.lat, a.lng], [b.lat, b.lng]) / 100; if (!mpp) return;
  const maxNm = 130 * mpp / NM; let v = .01;
  for (const x of [.01, .02, .05, .1, .2, .25, .5, 1, 2, 5, 10, 20, 50]) if (x <= maxNm) v = x;
  $('#scale i').style.width = Math.round(v * NM / mpp) + 'px';
  $('#scale span').textContent = v < .1 ? Math.round(v * NM) + ' m' : String(v).replace('.', ',') + ' nm';
}

/* ---------- følg båten og auto-zoom ---------- */
let panning = false, progUntil = 0, azCand = null;
const prog = () => { progUntil = Date.now() + 1500; };      // zoom som appen gjør selv, ikke brukeren
map.on('dragstart', () => { if (st.follow) { st.follow = false; save(); followUi(); } });
map.on('zoomstart', () => {
  panning = true;
  if (Date.now() > progUntil && started && st.follow && st.autoZoom && fix) {
    st.autoZoom = false; save(); zoomUi(); azCand = null;
    toast('Auto-zoom er av fordi du zoomet selv. Trykk AUTO for å slå den på igjen.', 5000);
  }
});
function followUi() {
  $('#bFollow').classList.toggle('on', st.follow);
  $('#bRefollow').hidden = st.follow || !fix || !$('#card').hidden;
}
function zoomUi() { const b = $('#bAuto'); b.classList.toggle('on', !!st.autoZoom); b.setAttribute('aria-pressed', String(!!st.autoZoom)); }
/* zoom etter fart: havn og elv 16, sakte 15, planing 14, marsjfart 13 (ca. 4 nm foran båten) */
const azTarget = v => v < 4 ? 16 : v < 11 ? 15 : v < 21 ? 14 : 13;
function azCap() {                                            // uten nett: ikke dypere enn kartene som er lastet ned
  if (navigator.onLine) return 17;
  const b = PACKS.mandal.parts[0][0], p = fix && fix.p;
  return p && st.packs.mandal && p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3] ? 16 : 14;
}
const azWant = () => Math.min(azTarget(fix.sog), azCap());
function autoZoom() {                                         // nytt nivå først når farten har holdt seg i 8 sekunder
  if (!st.autoZoom || !st.follow || !fix || st.mob || panning) { azCand = null; return null; }
  const want = azWant(), now = Date.now();
  if (want === map.getZoom()) { azCand = null; return null; }
  if (!azCand || azCand.z !== want) { azCand = { z: want, t: now }; return null; }
  if (now - azCand.t < 8000) return null;
  azCand = null; return want;
}
let fwait = false;
function followTo(anim = true, zz = null) {
  if (!fix || !st.follow) return;
  /* mens kartet zoomer: flytt til båten når zoomen er ferdig, ellers blir kartet stående til neste GPS-posisjon */
  if (panning || map._animatingZoom) { if (!fwait) { fwait = true; map.once('zoomend', () => { fwait = false; followTo(anim, zz); }); } return; }
  const z = zz != null ? zz : map.getZoom(), s = map.getSize();
  const top = 64, bot = $('#inst').offsetHeight + 16, visH = Math.max(100, s.y - top - bot);
  let bx = s.x / 2, by = top + visH / 2;
  const side = !$('#sheet').hidden && matchMedia('(orientation:landscape)').matches ? Math.min(472, s.x) : 0;
  bx -= side / 2;
  if (st.ahead && fix.sog > 3 && fix.cog != null) {
    const r = Math.min(s.x - side, visH) * .27;
    bx -= Math.sin(rad(fix.cog)) * r; by += Math.cos(rad(fix.cog)) * r;
  }
  const c = map.unproject(map.project(fix.p, z).add([s.x / 2 - bx, s.y / 2 - by]), z);
  if (z !== map.getZoom()) { prog(); map.setView(c, z, { animate: anim }); }
  else map.panTo(c, { animate: anim, duration: .9, easeLinearity: 1, noMoveStart: true });
}
function refollow() {
  st.follow = true; save(); followUi(); azCand = null;
  if (!fix) { toast('Venter på GPS-posisjon'); return; }
  let z = map.getZoom();
  if (st.autoZoom) z = azWant(); else if (z < 12) z = 14;
  followTo(true, z);
}

/* ---------- posisjon ---------- */
function onPos(pos) {
  const c = pos.coords, p = [c.latitude, c.longitude], t = pos.timestamp || Date.now();
  let sog = c.speed != null && c.speed >= 0 ? c.speed * KN : null;
  let cog = c.heading != null && !isNaN(c.heading) && c.heading >= 0 ? c.heading : null;
  if (sog != null && sog > 70) sog = null;                    // over 70 kn er ikke ekte for denne båten
  if (prev) {
    const dt = (t - prev.t) / 1000, d = dist(prev.p, p);
    if (dt > .4) {
      const v = d / dt * KN;
      if (sog == null && v > 70) { sogS = cogS = null; }       // hopp i posisjonen, f.eks. etter GPS-brudd
      else { if (sog == null) sog = v; if (cog == null && d > 4) cog = brg(prev.p, p); }
    }
  }
  if (sog != null) sogS = sogS == null ? sog : sogS + .4 * (sog - sogS);
  if (cog != null) cogS = cogS == null ? cog : (cogS + .5 * angd(cog, cogS) + 360) % 360;
  prev = { p, t };
  fix = { p, acc: c.accuracy || 0, t, sog: sogS || 0, cog: (sogS || 0) >= .8 ? cogS : null };
  gpsErr = null;
  st.last = [+p[0].toFixed(5), +p[1].toFixed(5)]; save();
  if (st.mob && !st.mob.p) { st.mob.p = p; drawMob(); }
  addTrack();
  if (pendingHome) { pendingHome = false; startHome(); }
  advance();
  checkAnchor();
  drawBoat();
  followTo(true, autoZoom());
  render();
  nightHint();
  if (wx == null || Date.now() - wx.t > 30 * 60e3 || dist(wx.p, p) > 10e3) loadWx();
  if (!nc || Date.now() - nc.t > 10 * 60e3 || dist(nc.p, p) > 4e3) loadNow();
}
function addTrack() {
  const l = track[track.length - 1];
  if (fix.acc > 60) return;
  const d = l ? dist([l[0], l[1]], fix.p) : 1e9, dt = l ? fix.t / 1000 - l[2] : 1e9;
  if (d > 15 || (dt > 60 && d > 5)) {
    track.push([+fix.p[0].toFixed(6), +fix.p[1].toFixed(6), Math.round(fix.t / 1000), +fix.sog.toFixed(1)]);
    if (track.length > 40000) track.splice(0, track.length - 40000);
    lyTrack.addLatLng(fix.p); saveTrack();
  }
}
function drawBoat() {
  if (!fix) return;
  boat.setLatLng(fix.p); if (!map.hasLayer(boat)) boat.addTo(map);
  accCircle.setLatLng(fix.p).setRadius(Math.max(5, fix.acc)); if (!map.hasLayer(accCircle)) accCircle.addTo(map);
  const el = boat.getElement() && boat.getElement().querySelector('.boat');
  if (el) {
    if (fix.cog != null) rot += angd(fix.cog, ((rot % 360) + 360) % 360);
    el.classList.toggle('still', fix.cog == null);
    el.querySelector('svg').style.transform = `rotate(${rot}deg)`;
  }
  lyVec.clearLayers();
  if (st.vec && fix.cog != null && fix.sog > 1.5) {
    const perMin = fix.sog * NM / 60, end = project(fix.p, fix.cog, perMin * st.vec);
    L.polyline([fix.p, end], { color: document.body.dataset.mode === 'dag' ? '#0b1630' : '#e9efff', weight: 3, opacity: .9, interactive: false }).addTo(lyVec);
    for (let k = 1; k <= st.vec; k++) L.circleMarker(project(fix.p, fix.cog, perMin * k), { radius: k === st.vec ? 5 : 3, weight: 2, color: '#0b1630', fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(lyVec);
  }
  const tgt = target();
  if (tgt) L.polyline([fix.p, tgt.p], { color: tgt.kind === 'mob' ? '#f0384d' : '#ff6a2b', weight: 3, dashArray: '4 8', opacity: .95, interactive: false }).addTo(lyVec);
}
let nightHinted = false;
function nightHint() {
  if (nightHinted || st.mode !== 'auto' || !fix || fix.sog < 3 || demo || !isDark()) return;
  nightHinted = true; toast('Det er mørkt. Trykk på lys-knappen til månen vises, så får du rødt nattlys.', 7000);
}

function startGps() {
  if (!('geolocation' in navigator)) { gpsErr = 'Denne enheten har ikke GPS i nettleseren'; render(); return; }
  if (watchId != null) return;
  watchId = navigator.geolocation.watchPosition(onPos, e => {
    gpsErr = e.code === 1 ? 'denied' : e.code === 3 ? null : 'GPS-signal mangler'; render();
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 60000 });
}
function stopGps() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }

/* ---------- demo: kjører ruta til Ny-Hellesund ---------- */
function startDemo() {
  if (!R) return;
  stopGps(); stopDemo(true);
  const d = R.dest.find(x => x.id === 'nyh'), path = d.path;
  const cum = [0]; for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + dist(path[k - 1], path[k]));
  const total = cum[cum.length - 1], X = Math.max(1, Math.min(60, +QS.get('x') || 1));
  const at = s => {
    s = Math.max(0, Math.min(total, s)); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
    const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1);
    return [path[k - 1][0] + (path[k][0] - path[k - 1][0]) * f, path[k - 1][1] + (path[k][1] - path[k - 1][1]) * f];
  };
  demo = { s: 0, v: 0, X, at, total };
  aisReset();
  sogS = cogS = prev = null; fix = null;
  startNav(d.n, path, d.id, true);
  st.follow = true; followUi();
  $('#cDemo').hidden = false;
  const tick = () => {
    if (!demo) return;
    const want = demo.s < 1100 || total - demo.s < 600 ? 6 : st.cruise;   // 5–6 knop i elva og inn til havna
    demo.v += Math.max(-1.5, Math.min(1.2, want - demo.v));
    demo.s = Math.min(total, demo.s + demo.v / KN * demo.X);
    const p = at(demo.s), ahead = at(demo.s + 40);
    const jit = () => (Math.random() - .5) * 0.00002;
    onPos({ coords: { latitude: p[0] + jit(), longitude: p[1] + jit(), accuracy: 4, speed: demo.v / KN, heading: brg(p, ahead) }, timestamp: Date.now() });
    if (demo.s >= total) { demo.v = 0; }
  };
  tick(); demo.timer = setInterval(tick, 1000);
  toast('Demo: båten kjører planlagt rute til Ny-Hellesund');
}
function stopDemo(quiet) {
  if (!demo) return;
  clearInterval(demo.timer); demo = null; $('#cDemo').hidden = true;
  aisReset(); drawAis(); renderLyp();
  if (!quiet) { fix = null; prev = sogS = cogS = null; map.removeLayer(boat); map.removeLayer(accCircle); lyVec.clearLayers(); stopNav(true); startGps(); render(); toast('Demo avsluttet. Bruker iPad-ens GPS.'); }
}

/* ---------- navigasjon ---------- */
function nearestLeg(path, p) {
  let best = 1, bd = Infinity;
  for (let k = 0; k < path.length - 1; k++) { const d = segDist(path[k], path[k + 1], p); if (d < bd + .5) { bd = Math.min(bd, d); best = k + 1; } }
  return { i: best, d: bd };
}
function withHome(path) {
  if (!st.home) return path;
  if (dist(path[0], RIVER) < 300) path = [st.home].concat(path);
  if (dist(path[path.length - 1], RIVER) < 300) path = path.concat([st.home]);
  return path;
}
function startNav(name, path, id, quiet) {
  path = withHome(path).map(p => [p[0], p[1]]);
  const from = fix ? fix.p : null;
  const nl = from ? nearestLeg(path, from) : { i: 1, d: 0 };
  st.nav = { id, name, path, i: nl.i, len: pathLen(path), fresh: !from };
  notice = null; save(); drawRoute(); closeCard(); render(); clock();
  if (!quiet) toast(`Navigerer til ${name}`);
  if (from && nl.d > 900) say(`Du er ${fmtDist(nl.d)} fra ruta. Følg sjøkartet inn til den.`);
}
function stopNav(quiet) { st.nav = null; save(); drawRoute(); lyVec.clearLayers(); drawBoat(); render(); clock(); if (!quiet) toast('Navigering avsluttet'); }
function reverseNav() { if (!st.nav) return; const n = st.nav; startNav(n.name.startsWith('Tilbake: ') ? n.name.slice(9) : 'Tilbake: ' + n.name, n.path.slice().reverse(), n.id + '-r'); }
function advance() {
  const n = st.nav; if (!n || !fix) return;
  let moved = false;
  if (n.fresh) { n.i = nearestLeg(n.path, fix.p).i; n.fresh = false; moved = true; }
  while (n.i < n.path.length) {
    const a = n.path[n.i - 1], b = n.path[n.i], last = n.i === n.path.length - 1;
    const d = dist(fix.p, b), s = seg(a, b, fix.p);
    const r = last ? 60 : Math.max(70, fix.sog / KN * 6);
    if (d < r || (!last && s.t > 1 && Math.abs(s.xte) < 400)) { n.i++; moved = true; } else break;
  }
  if (n.i >= n.path.length) { arrive(); return; }
  if (moved) { save(); drawRoute(); beep(1320, .07, .2); }
}
function arrive() {
  const n = st.nav; st.nav = null; save(); drawRoute();
  notice = { kind: 'arrive', name: n.name, path: n.path, id: n.id, until: Date.now() + 10 * 60e3 };
  beep(880, .12, .3); setTimeout(() => beep(1320, .2, .3), 160);
  render();
}
function navInfo() {
  const n = st.nav; if (!n || !fix) return null;
  const wp = n.path[n.i], a = n.path[n.i - 1], dtw = dist(fix.p, wp);
  let dtg = dtw; for (let k = n.i; k < n.path.length - 1; k++) dtg += dist(n.path[k], n.path[k + 1]);
  const s = seg(a, wp, fix.p);
  return { wp, dtw, dtg, btw: brg(fix.p, wp), xte: s.t > 0 && s.t < 1 ? s.xte : 0, last: n.i === n.path.length - 1 };
}
function target() {
  if (st.mob && st.mob.p) return { kind: 'mob', p: st.mob.p };
  if (st.nav) return { kind: 'nav', p: st.nav.path[st.nav.i] };
  return null;
}
function homeRoute() {
  const here = fix ? fix.p : st.last || homeP();
  let best = null;
  const paths = R.dest.map(d => d.path).concat(...R.tours.map(t => t.legs.filter(Boolean).map(l => l.path)));
  for (const P of paths) {
    const startsHome = dist(P[0], RIVER) < 300, endsHome = dist(P[P.length - 1], RIVER) < 300;
    if (!startsHome && !endsHome) continue;
    P.forEach((q, k) => { const d = dist(here, q); if (!best || d < best.d) best = { d, sub: startsHome ? P.slice(0, k + 1).reverse() : P.slice(k) }; });
  }
  if (!best) return { path: [here, homeP()], d: dist(here, homeP()), direct: true };
  let path = best.d < 40 ? best.sub : [here].concat(best.sub);
  if (st.home && dist(path[path.length - 1], st.home) > 30) path = path.concat([st.home]);
  if (path.length < 2) return { path: [here, homeP()], d: dist(here, homeP()), direct: true };
  return { path, d: best.d, direct: false };
}
function startHome() {
  if (!R) { toast('Rutene er ikke lastet ennå'); return; }
  const hr = homeRoute(); startNav('Hjem til Mandal', hr.path, 'home');
  if (hr.d > 900) say('Første strekk er en rett linje inn til kjent rute. Sjekk sjøkartet.');
}
/* hvor langt og lenge hjem, og når du senest bør dra for å være i havn før solnedgang */
function homeInfo() {
  if (!R || !fix) return null;
  const dHome = dist(fix.p, homeP());
  if (dHome < 400) return { dHome };
  const len = pathLen(homeRoute().path), ms = len / NM / st.cruise * 3600e3, s = sunNow();
  return { dHome, len, ms, set: s.set, latest: s.set ? s.set.getTime() - ms - 15 * 60e3 : null };
}
const speedFor = () => fix && fix.sog > 3 ? fix.sog : st.cruise;
function steer(btw) {
  if (!fix || fix.cog == null || fix.sog < 1.5) return { rot: btw, big: 'Styr ' + d3(btw), small: 'Peiling fra der du er', abs: true };
  const d = angd(btw, fix.cog);
  if (Math.abs(d) < 6) return { rot: 0, big: 'Rett fram', small: 'Kurs ' + d3(btw), ok: true };
  return { rot: d, big: `${Math.round(Math.abs(d))}° ${d > 0 ? 'styrbord' : 'babord'}`, small: 'Styr mot ' + d3(btw) };
}

/* ---------- MOB ---------- */
let mobPend = null;
function mobDown(e) {
  e.preventDefault(); unlockAudio();
  if (st.mob) { openMobCard(); return; }
  mobPend = { p: fix ? fix.p : null, t: Date.now(), t0: performance.now() };
  $('#bMob').classList.add('holding');
  const step = () => {
    if (!mobPend) return;
    const k = Math.min(1, (performance.now() - mobPend.t0) / 900);
    $('#bMob').style.setProperty('--p', k);
    if (k >= 1) { commitMob(); return; }
    mobPend.raf = requestAnimationFrame(step);
  };
  step();
}
function mobUp() {
  if (!mobPend) return;
  cancelAnimationFrame(mobPend.raf); mobPend = null;
  $('#bMob').classList.remove('holding'); $('#bMob').style.setProperty('--p', 0);
  toast('Hold inne MOB-knappen i ett sekund for å merke posisjonen');
}
function commitMob() {
  const m = mobPend; mobPend = null;
  $('#bMob').classList.remove('holding'); $('#bMob').style.setProperty('--p', 0);
  if (locked) setLock(false, true);
  st.mob = { p: m.p, t: m.t }; save(); flush();
  beep(1000, .25, .6); setTimeout(() => beep(1000, .25, .6), 350);
  closeCard(); closeSheet();
  drawMob(); drawBoat(); render(); clock();
  if (st.mob.p && fix) { st.follow = false; followUi(); map.fitBounds(L.latLngBounds([fix.p, st.mob.p]).pad(.6), { maxZoom: 16 }); }
}
function drawMob() {
  lyMob.clearLayers();
  if (st.mob && st.mob.p) L.marker(st.mob.p, { icon: L.divIcon({ className: '', html: '<div class="mobm">MOB</div>', iconSize: [52, 52], iconAnchor: [26, 26] }), interactive: false }).addTo(lyMob);
}
let mobEndArm = 0;
function endMob() {
  if (Date.now() - mobEndArm > 3000) { mobEndArm = Date.now(); toast('Trykk «Avslutt» en gang til for å avslutte MOB'); return; }
  st.mob = null; save(); drawMob(); drawBoat(); render(); toast('MOB avsluttet');
}
function openMobCard() { if (st.mob && st.mob.p) { st.follow = false; followUi(); map.setView(st.mob.p, Math.max(map.getZoom(), 15)); } }

/* ---------- ankervakt ---------- */
function setAnchor() {
  if (!fix) { toast('Venter på GPS-posisjon'); return; }
  st.anchor = { p: fix.p, r: st.anchorR || 40, t: Date.now(), max: 0 }; save(); unlockAudio(); drawAnchor(); render(); renderSheet();
  toast('Ankervakt på. La appen være åpen og skjermen på.');
}
function stopAnchor() { st.anchor = null; save(); drawAnchor(); render(); renderSheet(); stopAlarm(); }
function drawAnchor() {
  lyAnchor.clearLayers(); const a = st.anchor; if (!a) return;
  const out = fix && dist(fix.p, a.p) > a.r;
  L.circle(a.p, { radius: a.r, color: out ? '#f0384d' : '#11b46a', weight: 3, fillOpacity: .08, interactive: false }).addTo(lyAnchor);
  L.marker(a.p, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="anc"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 13a7 7 0 0 0 14 0M8 10h8"/></svg></div>', iconSize: [40, 40], iconAnchor: [20, 20] }) }).addTo(lyAnchor);
}
function checkAnchor() {
  const a = st.anchor; if (!a || !fix) return;
  const d = dist(fix.p, a.p); a.max = Math.max(a.max || 0, d); a.now = d;
  drawAnchor();
  if (d > a.r && fix.acc < 50 && !(a.snooze > Date.now())) alarm('Ankervakt', `Båten er ${Math.round(d)} m fra ankeret. Grensen er ${a.r} m.`, 'anchor');
}

/* ---------- lyd og alarm ---------- */
function unlockAudio() {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    resumeAudio();
    const o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.0001; o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + .05);
  } catch (e) { }
}
function resumeAudio() { if (ac && ac.state === 'suspended') { const r = ac.resume(); if (r && r.catch) r.catch(() => { }); } }
function beep(f = 880, d = .18, v = .5) {
  if (!ac) return;
  try {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .02);
  } catch (e) { }
}
let alarmKind = null;
function alarm(title, text, kind) {
  $('#alTitle').textContent = title; $('#alText').textContent = text;
  if (!$('#alarm').hidden) return;
  $('#alarm').hidden = false; alarmKind = kind;
  clearInterval(alarmT); alarmT = setInterval(() => { beep(988, .22, .7); setTimeout(() => beep(740, .22, .7), 260); }, 900);
}
function stopAlarm() {
  clearInterval(alarmT); alarmT = null; $('#alarm').hidden = true;
  if (alarmKind === 'anchor' && st.anchor) { st.anchor.snooze = Date.now() + 120e3; save(); toast('Alarmen kommer igjen om 2 minutter hvis båten fortsatt er utenfor'); }
  if (alarmKind === 'gps' && st.anchor) { st.anchor.gpsSnooze = Date.now() + 300e3; }
  alarmKind = null;
}

/* ---------- skjerm våken ---------- */
let wakeTry = 0;
async function wake() {
  wakeTry = Date.now();
  if (!('wakeLock' in navigator) || wl) { chips(); return; }
  try { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; chips(); }); } catch (e) { wl = null; }
  chips();
}
/* lyd og skjermlås krever et trykk på iPad: hent dem ved første berøring hvis appen startet av seg selv */
function gesture() {
  if (!ac || ac.state !== 'running') unlockAudio();
  if (started && !wl && Date.now() - wakeTry > 4000) wake();
}
['pointerdown', 'touchend', 'keydown'].forEach(ev => document.addEventListener(ev, gesture, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { flush(); return; }
  if (started) { wake(); resumeAudio(); loadAis(); gridLoad(); loadNow(); }
});
window.addEventListener('pagehide', flush);

/* ---------- vær fra MET ---------- */
let wxBusy = false;
async function loadWx(force) {
  if (wxBusy || !navigator.onLine) return;
  const p = fix ? fix.p : st.last || homeP();
  if (!force && wx && Date.now() - wx.t < 30 * 60e3 && dist(wx.p, p) < 10e3) return;
  wxBusy = true;
  const q = (la, lo) => `lat=${la.toFixed(3)}&lon=${lo.toFixed(3)}`;
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
  try {
    const base = 'https://api.met.no/weatherapi/';
    let [f, o, a] = await Promise.all([get(`${base}locationforecast/2.0/complete?${q(p[0], p[1])}`), get(`${base}oceanforecast/2.0/complete?${q(p[0], p[1])}`), get(`${base}metalerts/2.0/current.json?${q(p[0], p[1])}`)]);
    if (!o) o = await get(`${base}oceanforecast/2.0/complete?${q(p[0] - .035, p[1])}`);
    if (!f) throw new Error('ingen prognose');
    const waves = {};
    if (o) for (const s of o.properties.timeseries) waves[s.time] = s.data.instant.details;
    const rows = f.properties.timeseries.filter(s => new Date(s.time) > Date.now() - 3600e3).slice(0, 12).map(s => {
      const d = s.data.instant.details, n1 = s.data.next_1_hours, w = waves[s.time] || {};
      return { t: s.time, ws: d.wind_speed, wg: d.wind_speed_of_gust, wd: d.wind_from_direction, temp: d.air_temperature,
        pr: n1 ? n1.details.precipitation_amount : null, sym: n1 ? n1.summary.symbol_code : '', hs: w.sea_surface_wave_height, hd: w.sea_surface_wave_from_direction, sst: w.sea_water_temperature };
    });
    const alerts = a && a.features ? a.features.map(x => ({ title: x.properties.title || x.properties.eventAwarenessName, lvl: x.properties.awareness_level || '', instr: x.properties.instruction || '' })) : [];
    wx = { t: Date.now(), p, rows, alerts };
    localStorage.setItem('plotter-wx', JSON.stringify(wx));
  } catch (e) { /* prøver igjen senere */ }
  wxBusy = false; render(); if (tab === 'wx') renderSheet();
}
const lvl = (v, ok, max) => v == null ? '' : v <= ok ? 'var(--go)' : v < max ? 'var(--maybe)' : 'var(--no)';
function wxNow() { if (!wx || !wx.rows.length) return null; const now = Date.now(); let r = wx.rows[0]; for (const x of wx.rows) if (new Date(x.t) <= now) r = x; return r; }

/* ---------- vær akkurat nå: MET nowcast (målinger og radar, oppdateres hvert femte minutt) ---------- */
const MET = 'https://api.met.no/weatherapi/';
const lvN = (v, ok, max) => v == null ? 0 : v <= ok ? 0 : v < max ? 1 : 2;      // 0 fint, 1 krevende, 2 for mye for båten
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
let nc = safeJSON(localStorage.getItem('plotter-nc'), null), ncBusy = false;
async function loadNow(force) {
  if (ncBusy || !navigator.onLine) return;
  const p = fix ? fix.p : st.last || homeP();
  if (!force && nc && Date.now() - nc.t < 9 * 60e3 && dist(nc.p, p) < 4e3) return;
  ncBusy = true;
  try {
    const j = await fetch(`${MET}nowcast/2.0/complete?lat=${p[0].toFixed(3)}&lon=${p[1].toFixed(3)}`).then(r => r.ok ? r.json() : null);
    const ts = j && j.properties && j.properties.timeseries;
    if (ts && ts.length && ts[0].data.instant.details.wind_speed != null) {
      const d = ts[0].data.instant.details;
      nc = { t: Date.now(), p, ws: d.wind_speed, wd: d.wind_from_direction, wg: d.wind_speed_of_gust, temp: d.air_temperature,
        radar: j.properties.meta && j.properties.meta.radar_coverage, rain: ts.map(s => [Date.parse(s.time), s.data.instant.details.precipitation_rate]) };
      localStorage.setItem('plotter-nc', JSON.stringify(nc));
    }
  } catch (e) { /* prøver igjen om ti minutter */ }
  ncBusy = false; render(); if (tab === 'wx') renderSheet();
}
/* nowcast gjelder der den ble hentet, og bare en stund */
function ncNow() {
  if (!nc || Date.now() - nc.t > 40 * 60e3) return null;
  return dist(nc.p, fix ? fix.p : st.last || homeP()) < 8e3 ? nc : null;
}
function rainTxt(n) {
  if (!n || !n.rain || n.radar === 'no coverage') return '';
  const now = Date.now(), r = n.rain.filter(x => x[0] >= now - 4 * 60e3 && x[1] != null);
  if (!r.length) return '';
  const wet = x => x[1] >= .1, kind = v => v >= 4 ? 'kraftig regn' : v >= 1 ? 'regn' : 'litt regn';
  if (wet(r[0])) { const dry = r.find(x => !wet(x)); return cap(kind(r[0][1])) + (dry ? ` nå · opphold om ${dur(dry[0] - now)}` : ' nå og videre'); }
  const w = r.find(wet);
  return w ? `${cap(kind(Math.max(...r.filter(wet).map(x => x[1]))))} om ${dur(w[0] - now)}` : `Opphold til minst ${hhmm(r[r.length - 1][0])}`;
}

/* ---------- vind og bølger i kartet: et rutenett av MET-punkter over det du ser på ----------
   Punktene ligger fast (0,01° nord–sør og 0,02° øst–vest ved zoom 14, dobbelt så glissent for hvert nivå ut),
   så det som er hentet, brukes igjen når kartet flyttes. Havmodellen svarer med nærmeste sjøpunkt:
   ligger det langt unna, er punktet på land og vises ikke. */
let grid = new Map(safeJSON(localStorage.getItem('plotter-grid'), []));
let wxH = 0, wxHT = 0, gq = [], gRun = 0, gSig = '', gSaveT = 0, gViewT = 0, drawWxT = 0;
const gIn = new Set(), gFail = new Map(), WXH = [0, 1, 2, 3, 6];
const gkey = (la, lo) => la.toFixed(3) + ',' + lo.toFixed(3);
function gridPts() {
  const z = map.getZoom(); if (z < 9) return [];
  const b = map.getBounds().pad(.08), k = 2 ** Math.max(0, 14 - z);
  let dy = .01 * k, dx = .02 * k;
  while ((b.getNorth() - b.getSouth()) / dy * ((b.getEast() - b.getWest()) / dx) > 48) { dy *= 2; dx *= 2; }
  const out = [];
  for (let i = Math.ceil(b.getSouth() / dy); i * dy <= b.getNorth(); i++)
    for (let j = Math.ceil(b.getWest() / dx); j * dx <= b.getEast(); j++) out.push([+(i * dy).toFixed(3), +(j * dx).toFixed(3)]);
  return out;
}
/* svar: data, false (ingen data her) eller null (nettfeil, prøv igjen) */
const getJ = u => fetch(u).then(r => r.ok ? r.json() : r.status >= 400 && r.status < 500 ? false : null).catch(() => null);
const series = (ts, f) => { const t0 = Date.now() - 2 * 3600e3; return ts.filter(s => Date.parse(s.time) >= t0).slice(0, 12).map(f); };
async function gridFetch(la, lo) {
  const q = `lat=${la}&lon=${lo}`, k = gkey(la, lo);
  const [f, o] = await Promise.all([getJ(`${MET}locationforecast/2.0/compact?${q}`), getJ(`${MET}oceanforecast/2.0/complete?${q}`)]);
  if (f === false) { grid.set(k, { t: Date.now(), w: [], o: null, sea: false }); return true; }
  if (!f || o === null) return false;
  const g = { t: Date.now(), w: series(f.properties.timeseries, s => { const d = s.data.instant.details; return [Date.parse(s.time), d.wind_speed, d.wind_from_direction]; }), o: null, sea: false };
  if (o && o.geometry) {
    const c = o.geometry.coordinates;
    g.sea = dist([la, lo], [c[1], c[0]]) < 1500;
    if (g.sea) g.o = series(o.properties.timeseries, s => { const d = s.data.instant.details; return [Date.parse(s.time), d.sea_surface_wave_height, d.sea_surface_wave_from_direction]; });
  }
  grid.set(k, g);
  return true;
}
function gridLoad() {
  if (!st.ly.wx || !started || !navigator.onLine || document.hidden) return;
  const now = Date.now(), c = map.getCenter(), cc = [c.lat, c.lng];
  gq = gridPts().filter(([la, lo]) => {
    const k = gkey(la, lo), g = grid.get(k);
    if (gIn.has(k) || gFail.get(k) > now - 120e3) return false;
    return !g || now - g.t > (g.sea === false ? 7 * 864e5 : 50 * 60e3);
  }).sort((a, b) => dist(a, cc) - dist(b, cc));
  while (gRun < 4 && gq.length) gridWorker();
  drawWx();
}
async function gridWorker() {
  gRun++;
  while (gq.length) {
    const [la, lo] = gq.shift(), k = gkey(la, lo);
    if (gIn.has(k)) continue;
    gIn.add(k);
    let ok = false;
    try { ok = await gridFetch(la, lo); } catch (e) { }
    gIn.delete(k);
    if (!ok) gFail.set(k, Date.now());
    drawWxSoon();
  }
  gRun--;
  if (!gRun) { gridSave(); drawWx(); renderLyp(); }
}
function drawWxSoon() { if (!drawWxT) drawWxT = setTimeout(() => { drawWxT = 0; drawWx(); }, 250); }
function gridSave() {
  clearTimeout(gSaveT);
  gSaveT = setTimeout(() => {
    const now = Date.now();
    const keep = [...grid].filter(([, g]) => now - g.t < (g.sea === false ? 7 * 864e5 : 12 * 3600e3)).sort((a, b) => b[1].t - a[1].t).slice(0, 400);
    grid = new Map(keep);
    try { localStorage.setItem('plotter-grid', JSON.stringify(keep)); } catch (e) { }
  }, 2000);
}
function wxView() { drawWx(); clearTimeout(gViewT); gViewT = setTimeout(gridLoad, 700); }
const near = (arr, t) => { let b = null; for (const r of arr || []) if (!b || Math.abs(r[0] - t) < Math.abs(b[0] - t)) b = r; return b && Math.abs(b[0] - t) <= 90 * 60e3 ? b : null; };
const wxT = () => Math.floor(Date.now() / 3600e3) * 3600e3 + wxH * 3600e3;     // hel time som vises
const ARROW = '<path d="M12 2.5 18.5 20 12 16.2 5.5 20z"/>';
function drawWx() {
  const on = st.ly.wx && started;
  $('#wxLeg').hidden = !on;
  if (!on) { if (map.hasLayer(lyWx)) map.removeLayer(lyWx); gSig = ''; return; }
  if (!map.hasLayer(lyWx)) lyWx.addTo(map);
  const t = wxT(), items = [];
  let pend = 0;
  for (const [la, lo] of gridPts()) {
    const g = grid.get(gkey(la, lo));
    if (!g) { pend++; continue; }
    if (g.sea === false) continue;
    const w = near(g.w, t); if (!w || w[1] == null) continue;
    items.push([la, lo, w, near(g.o, t)]);
  }
  wxLegend(items.length, pend);
  const sig = t + '|' + items.map(x => `${x[0]},${x[1]},${x[2][1]},${x[2][2]},${x[3] ? x[3][1] : ''}`).join('|');
  if (sig === gSig) return;
  gSig = sig;
  lyWx.clearLayers();
  for (const [la, lo, w, o] of items) {
    const hs = o && o[1] != null ? o[1] : null;
    const lv = Math.max(lvN(w[1], BOAT.wOk, BOAT.wMax), lvN(hs, BOAT.hOk, BOAT.hMax));
    const html = `<div class="wxm l${lv}"><i><svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(w[2] + 180)}deg)">${ARROW}</svg></i><b>${Math.round(w[1])}</b>${hs != null ? `<span>${dec(hs, 1)}</span>` : ''}</div>`;
    L.marker([la, lo], { pane: 'wx', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html, iconSize: null }) }).addTo(lyWx);
  }
}
function wxLegend(n, pend) {
  const z = map.getZoom(), tb = $('#wxTime'), next = WXH[(WXH.indexOf(wxH) + 1) % WXH.length];
  tb.innerHTML = `<b>${wxH ? hhmm(wxT()) : 'Nå'}</b><small>${next ? '+' + next + ' t ▸' : 'tilbake ▸'}</small>`;
  tb.classList.toggle('fut', wxH > 0);
  tb.setAttribute('aria-label', wxH ? `Viser prognose for klokka ${hhmm(wxT())}. Trykk for ${next ? next + ' timer fram' : 'nå'}.` : 'Viser nå. Trykk for prognose en time fram.');
  let msg = '<i class="l0"></i>fint<i class="l1"></i>krevende<i class="l2"></i>for mye';
  if (z < 9) msg = 'Zoom inn for å se';
  else if (!n && pend && navigator.onLine) msg = 'Henter fra MET …';
  else if (!n && !navigator.onLine) msg = 'Trenger nett første gang';
  const m = $('#wxMsg'); if (m.innerHTML !== msg) m.innerHTML = msg;
}
function setWxH(h) {
  wxH = h; clearTimeout(wxHT);
  if (wxH) wxHT = setTimeout(() => { wxH = 0; drawWx(); renderLyp(); }, 5 * 60e3);      // tilbake til nå etter fem minutter
  drawWx(); renderLyp();
}
/* vind og bølger i nærmeste punkt som er hentet (til kortet når du holder fingeren på kartet) */
function wxAt(p) {
  let best = null, bd = 2500;
  for (const [k, g] of grid) {
    if (g.sea === false || !g.w.length) continue;
    const q = k.split(',').map(Number), d = dist(p, q);
    if (d < bd) { bd = d; best = g; }
  }
  const t = wxT(), w = best && near(best.w, t);
  return w ? { w, o: near(best.o, t), t } : null;
}

/* ---------- skipstrafikk (AIS): Kystverkets åpne data via BarentsWatch og et lite relé (relay/ais-relay.js) ---------- */
const ships = new Map();                           // mmsi -> {m, n, p, s, c, h, t, ty, l, d, ns, mk, cpa, dng}
let aisT = 0, aisLast = 0, aisErr = null, aisBusy = false, aisFails = 0, aisWarnM = null, aisDemo = null, aisSel = null;
const aisOk = {}, aisBeep = {};
const SHIPCAT = t => t === 30 ? 'fiske' : (t >= 31 && t <= 35) || (t >= 50 && t <= 59) ? 'spes' : t === 36 || t === 37 ? 'fritid'
  : t >= 40 && t <= 49 ? 'hurtig' : t >= 60 && t <= 69 ? 'pass' : t >= 70 && t <= 79 ? 'last' : t >= 80 && t <= 89 ? 'tank' : 'annet';
const SHIPKIND = { 30: 'Fiskefartøy', 31: 'Slepefartøy', 32: 'Slepefartøy', 33: 'Mudringsfartøy', 34: 'Dykkerfartøy', 35: 'Militært fartøy', 36: 'Seilbåt', 37: 'Fritidsbåt',
  50: 'Losbåt', 51: 'Redningsfartøy', 52: 'Slepebåt', 53: 'Havnefartøy', 54: 'Oljevernfartøy', 55: 'Kystvakt eller politi', 58: 'Ambulansebåt' };
const shipKind = t => SHIPKIND[t] || { hurtig: 'Hurtigbåt', pass: 'Passasjerskip', last: 'Lasteskip', tank: 'Tankskip', spes: 'Arbeidsfartøy' }[SHIPCAT(t)] || 'Fartøy';
const nice = s => String(s || '').trim().toLowerCase().replace(/(^|[\s(./])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const aisActive = () => !!(st.ly.ais && started && (demo || st.aisUrl));
const moving = v => v.s >= .7 && v.c != null;
const shipAge = v => (Date.now() - v.t) / 1000;
const shipLive = v => shipAge(v) < (moving(v) ? 900 : 3600);
/* der skipet er nå: siste posisjon framskrevet med fart og kurs (høyst tre minutter) */
function shipPos(v, now = Date.now()) {
  const age = Math.min(180, Math.max(0, (now - v.t) / 1000));
  return moving(v) ? project(v.p, v.c, v.s / KN * age) : v.p;
}
function upsertShip(x) {
  if (!x || !x.m || !isFinite(x.la) || !isFinite(x.lo)) return;
  const t = Date.parse(x.t) || Date.now();
  let v = ships.get(x.m);
  if (v && v.t > t) return;                                  // vi har en nyere melding
  if (!v) { v = { m: x.m }; ships.set(x.m, v); }
  v.n = nice(x.n) || 'MMSI ' + x.m; v.p = [+x.la, +x.lo]; v.t = t;
  v.s = x.s != null && x.s >= 0 && x.s < 102 ? +x.s : 0;
  v.c = x.c != null && x.c >= 0 && x.c < 360 ? +x.c : null;
  v.h = x.h != null && x.h >= 0 && x.h < 360 ? +x.h : null;
  v.ty = +x.ty || 0; v.l = +x.l || 0; v.d = String(x.d || '').trim(); v.ns = x.ns;
}
/* område å spørre om: det du ser på, og minst 6 nm rundt båten */
function aisBox() {
  const b = map.getBounds().pad(.3), c = fix ? fix.p : [map.getCenter().lat, map.getCenter().lng];
  let s = Math.min(b.getSouth(), c[0] - .1), n = Math.max(b.getNorth(), c[0] + .1), w = Math.min(b.getWest(), c[1] - .19), e = Math.max(b.getEast(), c[1] + .19);
  if (n - s > 1) { s = c[0] - .5; n = c[0] + .5; }
  if (e - w > 2) { w = c[1] - 1; e = c[1] + 1; }
  return [w, s, e, n];
}
async function aisFetch() {
  if (!st.aisUrl || aisBusy) return;
  aisBusy = true; aisLast = Date.now();
  try {
    const u = new URL(st.aisUrl);
    u.searchParams.set('bbox', aisBox().map(v => v.toFixed(3)).join(','));
    let r, j = null;
    try { r = await fetch(u.href, { cache: 'no-store', credentials: 'omit' }); } catch (e) { throw new Error('net'); }
    try { j = await r.json(); } catch (e) { throw new Error('nojson'); }
    if (!r.ok || !j || !Array.isArray(j.v)) throw new Error(j && j.error ? j.error : 'http');
    if (!demo) for (const x of j.v) upsertShip(x);
    aisT = Date.now(); aisErr = null; aisFails = 0;
  } catch (e) { aisErr = e.message || 'net'; aisFails++; }
  aisBusy = false;
  aisPrune(); drawAis(); aisCheck(); chips(); renderLyp(); aisStat();
}
function loadAis() {
  if (!aisActive() || document.hidden) return;
  if (demo) { demoShips(); drawAis(); renderLyp(); return; }
  if (navigator.onLine) aisFetch();
}
const AIS_ERR = { net: 'Får ikke kontakt med reléet. Sjekk adressen, nettet og at workeren er publisert (Deploy).',
  nojson: 'Reléet svarer, men ikke med AIS-data. Er koden limt inn og publisert (Deploy)?',
  key: 'Feil passord: legg ?k=passordet bak adressen.', config: 'BW_ID og BW_SECRET mangler i Cloudflare.',
  token: 'BarentsWatch godtar ikke klient-ID-en eller hemmeligheten. Sjekk BW_ID og BW_SECRET.',
  ais: 'BarentsWatch svarer ikke akkurat nå. Prøver igjen.', bbox: 'Reléet forsto ikke forespørselen. Er det den nyeste koden?', http: 'Reléet svarte med en feil.' };
const aisErrTxt = e => AIS_ERR[e] || String(e);
function aisStatTxt() {
  if (!st.aisUrl) return 'Ikke satt opp ennå.';
  if (aisErr) return 'Virker ikke: ' + aisErrTxt(aisErr);
  if (aisT) return `Virker. ${[...ships.values()].filter(shipLive).length} skip i området, oppdatert ${hhmm(aisT)}.`;
  return 'Lagret. Henter skip når kartet er i gang.';
}
function aisStat() { const e = $('#aisStat'); if (e) { e.textContent = aisStatTxt(); e.className = aisErr ? 'bad' : aisT ? 'ok' : ''; } }
function aisPrune() {
  for (const [m, v] of ships) if (shipAge(v) > (moving(v) ? 1200 : 3600)) { if (v.mk) lyAis.removeLayer(v.mk); ships.delete(m); }
}
function aisReset() {
  for (const v of ships.values()) if (v.mk) lyAis.removeLayer(v.mk);
  ships.clear(); lyAisVec.clearLayers(); aisDemo = null; aisWarnM = null; aisT = 0; aisErr = null; aisFails = 0; aisLast = 0;
}
/* nærmeste passering (CPA) og når (TCPA), regnet med rett kurs og fast fart for begge */
const vel = (sog, cog) => { if (!sog || cog == null) return [0, 0]; const s = sog / KN, c = rad(cog); return [Math.sin(c) * s, Math.cos(c) * s]; };
function cpaTo(v) {
  if (!fix) return null;
  const P = xy(fix.p, shipPos(v)), a = vel(fix.sog, fix.cog), b = vel(moving(v) ? v.s : 0, v.c);
  const dv = [b[0] - a[0], b[1] - a[1]], dv2 = dv[0] ** 2 + dv[1] ** 2;
  const t = dv2 < 1e-4 ? 0 : Math.max(0, -(P[0] * dv[0] + P[1] * dv[1]) / dv2);
  return { now: Math.hypot(P[0], P[1]), d: Math.hypot(P[0] + dv[0] * t, P[1] + dv[1] * t), t };
}
const AIS_CPA = 370, AIS_TCPA = 360;                        // 0,2 nm innen 6 minutter
function aisCheck() {
  let worst = null;
  for (const v of ships.values()) {
    const c = v.cpa = cpaTo(v);
    v.dng = !!(st.aisWarn && c && v.s >= 3 && moving(v) && shipAge(v) < 180 && c.t > 0 && c.t < AIS_TCPA && c.d < AIS_CPA && c.now < 6000);
    if (v.dng && !(aisOk[v.m] > Date.now()) && (!worst || c.t < worst.cpa.t)) worst = v;
  }
  const m = worst ? worst.m : null;
  if (m === aisWarnM) return;
  aisWarnM = m;
  if (m != null && !(aisBeep[m] > Date.now() - 10 * 60e3)) {
    aisBeep[m] = Date.now();
    beep(1175, .12, .45); setTimeout(() => beep(1175, .12, .45), 190); setTimeout(() => beep(1568, .22, .45), 380);
  }
  render();
}
function shipIcon(cls, label, sz) {
  const sym = cls.includes(' still') ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M12 1.5 19 22.5H5z"/></svg>';
  return L.divIcon({ className: '', html: `<div class="${cls}" style="--sz:${sz}px">${sym}${label ? `<span class="sl">${label}</span>` : ''}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] });
}
function drawAis() {
  if (!aisActive()) { for (const l of [lyAis, lyAisVec]) if (map.hasLayer(l)) map.removeLayer(l); return; }
  for (const l of [lyAisVec, lyAis]) if (!map.hasLayer(l)) l.addTo(map);
  const now = Date.now(), z = map.getZoom(), mins = st.vec || 6;
  lyAisVec.clearLayers();
  for (const v of ships.values()) {
    if (!shipLive(v)) { if (v.mk) { lyAis.removeLayer(v.mk); v.mk = null; } continue; }
    const p = shipPos(v, now), mv = moving(v), cat = SHIPCAT(v.ty);
    const label = z >= 12 && (mv || z >= 14) ? `${esc(v.n)}${mv ? `<small>${dec(v.s, 0)} kn</small>` : ''}` : '';
    const cls = `ship c-${cat}${mv ? '' : ' still'}${v.dng ? ' dng' : ''}${mv && shipAge(v) > 180 ? ' old' : ''}`;
    const sz = v.l > 150 ? 36 : v.l > 60 ? 31 : v.l > 20 ? 26 : 22, key = cls + '|' + label + '|' + sz;
    if (!v.mk) {
      const m = v.m;
      v.mk = L.marker(p, { pane: 'ais', keyboard: false, icon: shipIcon(cls, label, sz) }).on('click', ev => { L.DomEvent.stop(ev); shipCard(m); }).addTo(lyAis);
      v.key = key;
    } else {
      v.mk.setLatLng(p);
      if (v.key !== key) { v.mk.setIcon(shipIcon(cls, label, sz)); v.key = key; }
    }
    const el = v.mk.getElement(), sv = el && el.querySelector('svg');
    if (sv && mv) sv.style.transform = `rotate(${Math.round(v.h != null ? v.h : v.c)}deg)`;
    if (mv && v.s >= 1.5) L.polyline([p, project(p, v.c, v.s / KN * 60 * mins)], { pane: 'ais', className: `aisv c-${cat}${v.dng ? ' dng' : ''}`, weight: 2.5, interactive: false }).addTo(lyAisVec);
  }
}
function aisTick() {
  if (!aisActive()) { if (aisWarnM != null) { aisWarnM = null; render(); } return; }
  if (demo) demoShips();
  else if (Date.now() - aisLast > (aisWarnM != null ? 8e3 : 15e3)) loadAis();
  drawAis(); aisCheck(); shipCardLive();
}
function shipCardHtml(v) {
  const p = shipPos(v), c = v.cpa || cpaTo(v), age = shipAge(v), d = fix ? dist(fix.p, p) : null, mv = moving(v);
  let cb = '–', cs = '';
  if (c && (mv || (fix && fix.sog > 1))) {
    if (c.t > 0 && c.t < 3 * 3600) { cb = fmtDist(c.d); cs = 'om ' + dur(c.t * 1000); }
    else { cb = 'Nå'; cs = 'går fra hverandre'; }
  }
  const state = v.ns === 1 ? 'ligger for anker' : v.ns === 5 ? 'ligger fortøyd' : v.ns === 7 ? 'fisker' : mv ? `kurs ${d3(v.c)} ${c16(v.c)}` : 'ligger stille';
  return `<button class="x" type="button" data-act="close" aria-label="Lukk">×</button>
    <h3><span class="sdot c-${SHIPCAT(v.ty)}"></span>${esc(v.n)}</h3>
    <div class="k">${esc(shipKind(v.ty))}${v.l ? ' · ' + v.l + ' m' : ''}${v.d ? ' · skal til ' + esc(v.d) : ''}</div>
    <div class="big3"><div><span>Avstand</span><b>${d != null ? fmtDist(d) : '–'}</b></div><div><span>Fart</span><b>${dec(v.s, v.s < 10 ? 1 : 0)} kn</b></div><div><span>Nærmest</span><b>${cb}</b>${cs ? `<em>${cs}</em>` : ''}</div></div>
    ${v.dng ? `<p class="warn dng">Kan passere ${fmtDist(c.d)} unna om ${dur(c.t * 1000)}. Hold utkikk og vik i god tid.</p>` : ''}
    <p>${cap(state)}${d != null ? ` · peiling ${d3(brg(fix.p, p))}` : ''} · siste melding for ${age < 90 ? Math.round(age) + ' s' : dur(age * 1000)} siden · MMSI ${v.m}${String(v.m).startsWith('999') ? ' (demo)' : ''}</p>`;
}
function shipCard(m) {
  const v = ships.get(m); if (!v) return;
  pin = null; lyPin.clearLayers(); closeLyp();
  if (!$('#sheet').hidden) closeSheet();
  showCard(shipCardHtml(v)); aisSel = m;
}
function shipCardLive() {
  if (aisSel == null) return;
  const v = ships.get(aisSel), c = $('#card');
  if (!v || c.hidden) { aisSel = null; return; }
  c.innerHTML = shipCardHtml(v);
}
/* demo: tre skip i fart og en redningsskøyte som ligger stille. Losbåten kommer mot deg i leia. */
function demoShips() {
  const now = Date.now();
  if (!aisDemo) {
    aisDemo = { t: now, s: Math.min(demo.total - 400, 7600) };
    const iso = new Date(now).toISOString();
    [{ m: 999000001, n: 'DEMO LASTESKIP', la: 57.962, lo: 7.72, s: 11.5, c: 262, ty: 70, l: 118, d: 'ROTTERDAM' },
      { m: 999000002, n: 'DEMO HURTIGBÅT', la: 57.938, lo: 7.36, s: 24, c: 82, ty: 40, l: 34, d: 'KRISTIANSAND' },
      { m: 999000003, n: 'DEMO REDNINGSSKØYTE', la: 58.001, lo: 7.48, s: 0, ty: 51, l: 17, ns: 1 },
      { m: 999000004, n: 'DEMO LOSBÅT', la: 58, lo: 7.5, s: 14, c: 270, ty: 50, l: 16, d: 'MANDAL' }]
      .forEach(x => upsertShip(Object.assign({ t: iso }, x)));
  }
  const dt = (now - aisDemo.t) / 1000 * demo.X; aisDemo.t = now;
  for (const v of ships.values()) {
    if (v.m === 999000004) {
      aisDemo.s = Math.max(300, aisDemo.s - v.s / KN * dt);
      const a = demo.at(aisDemo.s), b = demo.at(aisDemo.s - 40), c = brg(a, b);
      v.p = project(a, (c + 90) % 360, 110); v.c = c; v.h = Math.round(c);
      if (aisDemo.s <= 300) v.s = 0;
    } else if (moving(v)) v.p = project(v.p, v.c, v.s / KN * dt);
    v.t = now;
  }
}

/* ---------- kartlag: vind og bølger, skip og de faste lagene ---------- */
const WINDSVG = '<svg viewBox="0 0 24 24"><path d="M3 8.5h10.5a3 3 0 1 0-3-3"/><path d="M3 12.5h15a3 3 0 1 1-3 3"/><path d="M3 16.5h6"/></svg>';
const SHIPSVG = '<svg viewBox="0 0 24 24"><path d="M3.5 14.5 5.5 20h13l2-5.5z"/><path d="M6.5 14.5V9h11v5.5"/><path d="M10.5 9V5h3v4"/></svg>';
function openLyp() {
  closeCard(); if (!$('#sheet').hidden) closeSheet();
  $('#lyp').hidden = false; $('#bLayers').classList.add('on'); $('#bLayers').setAttribute('aria-expanded', 'true'); renderLyp();
}
function closeLyp() { $('#lyp').hidden = true; $('#bLayers').classList.remove('on'); $('#bLayers').setAttribute('aria-expanded', 'false'); }
function renderLyp() {
  const el = $('#lyp'); if (el.hidden) return;
  const sw = (id, on, label) => `<button type="button" class="sw${on ? ' on' : ''}" data-act="tog" data-id="${id}" role="switch" aria-checked="${on}" aria-label="${label}"></button>`;
  const n = [...ships.values()].filter(shipLive).length;
  let aisSub;
  if (demo) aisSub = `${n} demo-skip rundt båten`;
  else if (!st.aisUrl) aisSub = 'Trenger et gratis oppsett først';
  else if (aisErr) aisSub = aisErrTxt(aisErr);
  else if (aisT) aisSub = `${n} skip i området · oppdatert ${hhmm(aisT)}`;
  else aisSub = st.ly.ais ? 'Henter …' : 'Av';
  const pts = grid.size ? [...grid.values()].reduce((a, g) => Math.max(a, g.t), 0) : 0;
  el.innerHTML = `<button class="x" type="button" data-act="lypclose" aria-label="Lukk">×</button><h3>Kartlag</h3>
    <div class="lrow"><div class="lic">${WINDSVG}</div><div class="lt"><b>Vind og bølger</b><span>MET Norge${pts ? ' · hentet ' + hhmm(pts) : ''}</span></div>${sw('wx', st.ly.wx, 'Vind og bølger')}</div>
    ${st.ly.wx ? `<div class="seg lseg">${WXH.map(h => `<button type="button" class="${h === wxH ? 'on' : ''}" data-act="wxh" data-id="${h}">${h ? '+' + h + ' t' : 'Nå'}</button>`).join('')}</div>
      <div class="lleg"><span class="l0"><i></i>Fint for båten</span><span class="l1"><i></i>Krevende</span><span class="l2"><i></i>For mye</span></div>
      <p class="lnote">Pila viser hvor vinden blåser. Tallene er vind i m/s og bølgehøyde i meter. Gult fra ${BOAT.wOk} m/s eller ${dec(BOAT.hOk, 1)} m, rødt fra ${BOAT.wMax} m/s eller ${dec(BOAT.hMax, 1)} m.</p>` : ''}
    <div class="lrow"><div class="lic">${SHIPSVG}</div><div class="lt"><b>Skipstrafikk (AIS)</b><span>${esc(aisSub)}</span></div>${st.aisUrl || demo ? sw('ais', st.ly.ais, 'Skipstrafikk') : ''}</div>
    ${!st.aisUrl && !demo ? '<div class="btnrow lbtn"><button class="btn small" type="button" data-act="aissetup">Sett opp skip</button><button class="btn small sec" type="button" data-act="demo">Se demo</button></div>' : ''}
    ${st.ly.ais && (st.aisUrl || demo) ? '<p class="lnote">Ferjer, lasteskip, losbåter og andre skip med AIS. Fritidsbåter under 45 m er ikke med. Trykk på et skip for detaljer.</p>' : ''}
    <div class="lgrid">${[['led', 'Farleder'], ['ferry', 'Ferjerute'], ['dest', 'Turmål'], ['track', 'Spor']].map(([id, l]) => `<div class="lmini"><span>${l}</span>${sw(id, st.ly[id], l)}</div>`).join('')}</div>`;
}
/* hent og tegn alt som hører til kartlagene, etter en endring */
function syncLayers() { layers(); drawWx(); gridLoad(); drawAis(); if (aisActive()) loadAis(); else aisCheck(); renderLyp(); }
/* koden til reléet, rett til utklippstavla (Safari krever at det skjer i selve trykket) */
async function copyRelay() {
  const url = 'relay/ais-relay.js';
  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': fetch(url).then(r => r.text()).then(t => new Blob([t], { type: 'text/plain' })) })]);
    } else await navigator.clipboard.writeText(await (await fetch(url)).text());
    toast('Koden er kopiert. Lim den inn i Cloudflare.', 4000);
  } catch (e) { window.open(url, '_blank'); toast('Koden er åpnet i et nytt vindu. Merk alt og kopier.', 5000); }
}

/* ---------- visning ---------- */
/* GPS-merket vises alltid; de andre bare når noe er galt */
function chips() {
  const g = $('#cGps'), age = fix ? (Date.now() - fix.t) / 1000 : null;
  let cls = '', txt = 'Venter på GPS';
  if (demo) { cls = 'ok'; txt = 'Demo-GPS'; }
  else if (gpsErr === 'denied') { cls = 'bad'; txt = 'GPS ikke tillatt'; }
  else if (fix && age > 20) { cls = 'bad'; txt = `GPS borte ${age > 90 ? Math.round(age / 60) + ' min' : Math.round(age) + ' s'}`; }
  else if (fix) { cls = fix.acc < 20 ? 'ok' : fix.acc < 100 ? 'warn' : 'bad'; txt = `GPS ±${Math.round(fix.acc)} m`; }
  else if (gpsErr) { cls = 'warn'; txt = gpsErr; }
  g.className = 'chip ' + cls; g.lastElementChild.textContent = txt;
  $('#cNet').hidden = navigator.onLine;
  $('#cWake').hidden = !started || !!wl;
  $('#cAis').hidden = !(aisActive() && !demo && (aisFails >= 2 || (aisT && navigator.onLine && Date.now() - aisT > 120e3)));
  if (st.anchor && fix && age > 60 && !demo && !(st.anchor.gpsSnooze > Date.now())) alarm('Mistet GPS', 'Ankervakta får ikke posisjon. Sjekk iPad-en og båten.', 'gps');
}
function clock() {
  const s = sunNow(), now = s.now;
  $('#clk').textContent = hhmm(now);
  let txt = '', soon = false;
  if (!s.rise) txt = '';
  else if (now < s.rise) txt = `Sola opp ${hhmm(s.rise)} · om ${dur(s.rise - now)}`;
  else if (now < s.set) { txt = `Sola ned ${hhmm(s.set)} · om ${dur(s.set - now)}`; soon = s.set - now < 3600e3; }
  else if (s.dusk && now < s.dusk) { txt = `Skumring til ${hhmm(s.dusk)}`; soon = true; }
  else txt = `Mørkt · sola opp ${hhmm(s.tom.rise || s.rise)}`;
  const el = $('#sun'); el.textContent = txt; el.classList.toggle('soon', soon);
  /* «dra hjem senest»: når du er ute og sola er oppe, og ikke allerede på vei hjem */
  const hl = $('#homeLn');
  const hi = started && !st.mob && !(st.nav && st.nav.id === 'home') ? homeInfo() : null;
  if (hi && hi.latest && hi.dHome > 1000 && now < s.set) {
    const left = hi.latest - now;
    hl.textContent = left > 0 ? `Dra hjem senest ${hhmm(hi.latest)}` : 'Dra hjem nå for å rekke lyset';
    hl.className = left < 0 ? 'late' : left < 30 * 60e3 ? 'soon' : '';
    hl.hidden = false;
    const day = now.toDateString();
    if (st.remind && left < 10 * 60e3 && st.remindDay !== day && !notice) {
      st.remindDay = day; save();
      notice = { kind: 'home', set: s.set.getTime(), ms: hi.ms, until: Date.now() + 20 * 60e3 };
      beep(880, .15, .35); setTimeout(() => beep(1175, .22, .35), 230);
      render();
    }
  } else hl.hidden = true;
}
function cell(l, v, unit, s, cls = '', act = '') {
  return `<div class="cell ${cls}${act ? ' tap' : ''}"${act ? ` data-act="${act}"` : ''}><div class="l">${l}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
}
function render() {
  chips();
  const h = [];
  let progress = null;
  const moving = fix && fix.cog != null;
  h.push(cell('Fart', fix ? dec(fix.sog, 1) : '–', 'kn', fix ? (fix.sog < .8 ? 'ligger stille' : `${Math.round(fix.sog / KN * 3.6)} km/t`) : 'venter på GPS'));
  h.push(cell('Kurs', moving ? d3(fix.cog) : '–', moving ? c16(fix.cog) : '', moving ? 'over grunn' : 'trenger fart'));
  const m = st.mob && st.mob.p && fix ? st.mob : null;
  if (m) {
    const d = dist(fix.p, m.p), b = brg(fix.p, m.p), sv = steer(b);
    h.push(steerCell(sv, 'Til MOB'));
    const [v, u] = nmParts(d);
    h.push(cell('Mann over bord', v, u, `${d3(b)} · merket for ${dur(Date.now() - m.t).replace('<1 min', 'under 1 min')} siden`, 'mobc wide'));
  } else if (st.nav && fix) {
    const ni = navInfo(), sv = steer(ni.btw);
    if (Math.abs(ni.xte) > 40 && !sv.abs) sv.small = `${Math.round(Math.abs(ni.xte))} m ${ni.xte > 0 ? 'styrbord' : 'babord'} for ruta`;
    h.push(steerCell(sv, ni.last ? 'Styr mot målet' : 'Styr mot neste punkt'));
    const spd = speedFor(), [v1, u1] = nmParts(ni.dtw);
    h.push(cell(ni.last ? 'Til målet' : 'Neste punkt', v1, u1, `${d3(ni.btw)} · ${dur(ni.dtw / NM / spd * 3600e3)}`));
    const [v2, u2] = nmParts(ni.dtg), ms = ni.dtg / NM / spd * 3600e3, eta = Date.now() + ms, sun = sunNow();
    const late = !!sun.set && sun.now < sun.set && eta > sun.set.getTime();
    const sub = fix.sog > 3 ? `ETA ${hhmm(eta)} · ${late ? 'i mørket' : dur(ms)}` : late ? `${dur(ms)} · framme i mørket` : `${dur(ms)} ved ${st.cruise} kn`;
    h.push(cell('Mål · ' + esc(st.nav.name), v2, u2, sub, late ? 'late' : '', 'nav'));
    progress = Math.max(0, Math.min(1, 1 - ni.dtg / (st.nav.len || 1)));
  } else {
    h.push(homeCell());
    h.push(wxCell());
    const pp = fix ? fmtPos(fix.p) : null;
    h.push(`<div class="cell tap" data-act="pos"><div class="l">Posisjon</div><div class="v pos">${pp ? pp[0] + '<br>' + pp[1] : '–'}</div></div>`);
  }
  if (progress != null) h.push(`<div class="prog" aria-hidden="true"><i style="width:${(progress * 100).toFixed(1)}%"></i></div>`);
  const inst = $('#inst');
  inst.innerHTML = h.join('');
  if (inst._down) { const t = inst.querySelector(`[data-act="${inst._down.act}"]`); if (t) t.classList.add('down'); }
  banner(); followUi(); liveSheet();
}
/* vær der båten er: vind fra nowcast når den finnes, bølger fra prognosen. Prikken viser hva det betyr for båten. */
function wxCell() {
  const w = wxNow(), n = ncNow();
  if (!w && !n) return cell('Vær her', '–', '', navigator.onLine ? 'henter fra MET…' : 'trenger nett', '', 'wx');
  const ws = n ? n.ws : w.ws, wd = n ? n.wd : w.wd, hs = w ? w.hs : null;
  const lv = Math.max(lvN(ws, BOAT.wOk, BOAT.wMax), lvN(hs, BOAT.hOk, BOAT.hMax));
  return cell('Vær her', Math.round(ws), 'm/s', hs != null ? `fra ${DIRK[dirIx(wd)]} · ${dec(hs, 1)} m sjø` : `fra ${DIRS[dirIx(wd)]}`, `wxc l${lv}`, 'wx');
}
const HOMESVG = '<svg viewBox="0 0 24 24"><path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/></svg>';
const GOSVG = '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
/* Hjem-feltet: ett trykk gir rute hjem. Ligger båten hjemme, foreslås et turmål i stedet. */
function homeCell() {
  const hi = homeInfo();
  if (!hi) return cell('Hjem til Mandal', '–', '', R ? 'venter på GPS' : 'laster ruter…', 'wide');
  if (hi.dHome < 400) return `<div class="cell wide homec tap" data-act="nav"><div class="hic">${GOSVG}</div><div class="t"><div class="l">Hvor skal vi?</div><b>Velg tur</b><span>${R.dest.length} turmål fra Båtplan</span></div></div>`;
  const [v, u] = nmParts(hi.len);
  return `<div class="cell wide homec tap" data-act="home"><div class="hic">${HOMESVG}</div><div class="t"><div class="l">Hjem til Mandal</div><div class="v">${v}<small>${u}</small></div><div class="s">${dur(hi.ms)} · trykk for rute</div></div></div>`;
}
function steerCell(sv, label) {
  return `<div class="cell wide steer${sv.ok ? ' ok' : ''}"><div class="arr"><svg viewBox="0 0 24 24" style="transform:rotate(${sv.rot}deg)"><path d="M12 2 20 20 12 15.5 4 20z"/></svg></div><div class="t"><div class="l">${label}</div><b>${sv.big}</b><span>${sv.small}</span></div></div>`;
}
let bannerHtml = null;
function banner() {
  const b = $('#banner');
  let html = '', cls = '';
  if (st.mob) {
    cls = 'mobb';
    const pp = st.mob.p ? fmtPos(st.mob.p).join('  ') : 'venter på GPS-posisjon';
    html = `<div class="bt"><b>MANN OVER BORD</b><span>Ring 112 eller VHF kanal 16 · ${pp}</span></div><button type="button" data-act="mobshare">Del posisjon</button><button type="button" data-act="mobend">Avslutt</button>`;
  } else if (aisWarnM != null && ships.get(aisWarnM) && ships.get(aisWarnM).cpa) {
    const v = ships.get(aisWarnM), c = v.cpa;
    cls = 'aisb';
    html = `<div class="bt"><b>Skip nærmer seg: ${esc(v.n)}</b><span>Kan passere ${fmtDist(c.d)} unna om ${dur(c.t * 1000)} · ${dec(v.s, 0)} kn · ${esc(shipKind(v.ty).toLowerCase())}</span></div><button type="button" data-act="aisview">Vis</button><button type="button" data-act="aisok">OK</button>`;
  } else if (st.anchor) {
    const a = st.anchor, out = a.now > a.r;
    cls = out ? 'alarmb' : '';
    html = `<div class="bt"><b>Ankervakt ${out ? '– utenfor sirkelen!' : 'på'}</b><span>${a.now != null ? Math.round(a.now) + ' m fra ankeret' : 'venter på posisjon'} · grense ${a.r} m · mest ${Math.round(a.max || 0)} m</span></div><button type="button" data-act="anchortab">Juster</button><button type="button" data-act="anchorstop">Stopp</button>`;
  } else if (notice && notice.until > Date.now()) {
    if (notice.kind === 'home') html = `<div class="bt"><b>Snart tid for å dra hjem</b><span>Sola går ned ${hhmm(notice.set)}. Hjem tar ca. ${dur(notice.ms)} ved ${st.cruise} kn.</span></div><button class="pri" type="button" data-act="home">Naviger hjem</button><button type="button" data-act="noticeoff">OK</button>`;
    else html = `<div class="bt"><b>Framme: ${esc(notice.name)}</b><span>God tur i land! Ruta tilbake ligger klar når du skal videre.</span></div><button type="button" data-act="backroute">Rute tilbake</button><button type="button" data-act="noticeoff">OK</button>`;
  } else if (updReady) {
    html = '<div class="bt"><b>Ny versjon av kartplotteren</b><span>Ruta, sporet og innstillingene tas vare på.</span></div><button class="pri" type="button" data-act="reload">Oppdater nå</button><button type="button" data-act="updlater">Senere</button>';
  }
  b.hidden = !html; b.className = cls; if (html !== bannerHtml) { b.innerHTML = html; bannerHtml = html; }
}
function tripStats() {
  let m = 0, move = 0, max = 0;
  for (let k = 1; k < track.length; k++) {
    const a = track[k - 1], b = track[k], dt = b[2] - a[2];
    if (dt > 900) continue;
    const d = dist([a[0], a[1]], [b[0], b[1]]); m += d; if (d / Math.max(dt, 1) * KN > 1.5) move += dt * 1000;
    max = Math.max(max, b[3] || 0);
  }
  return { nm: m / NM, move, max, start: track.length ? track[0][2] * 1000 : null, avg: move ? m / NM / (move / 3600e3) : 0 };
}

/* ---------- kort nederst (punkt i kartet, turmål, tilbud om kart) ---------- */
let cardT = 0;
function showCard(html) {
  aisSel = null;
  const c = $('#card'); c.innerHTML = html; c.hidden = false; followUi();
  clearTimeout(cardT); cardT = setTimeout(closeCard, 45e3);          // forsvinner av seg selv etter 45 s
}
$('#card').addEventListener('pointerdown', () => { clearTimeout(cardT); cardT = setTimeout(closeCard, 45e3); });
/* vis punktene i den delen av kartet som ikke er dekket av banner, kort, knapper og instrumenter */
function fitFree(pts, maxZoom = 15) {
  const H = innerHeight, W = innerWidth, box = sel => { const e = $(sel); const r = e && !e.hidden && e.getBoundingClientRect(); return r && r.height ? r : null; };
  const top = Math.max(0, ...['#top', '#banner'].map(box).filter(Boolean).map(r => r.bottom)) + 16;
  const low = H - Math.min(H, ...['#card', '#inst'].map(box).filter(Boolean).map(r => r.top)) + 16;
  const sd = box('#side'), right = sd ? W - sd.left + 12 : 24;
  if (H - top - low < 120) map.fitBounds(L.latLngBounds(pts).pad(.3), { maxZoom });   // for lite plass: bruk hele kartet
  else map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [24, top], paddingBottomRight: [right, low], maxZoom });
}
function closeCard() { clearTimeout(cardT); $('#card').hidden = true; lyPin.clearLayers(); pin = null; aisSel = null; followUi(); }
function pinCard(ll, title, sub) {
  pin = [ll.lat, ll.lng];
  lyPin.clearLayers();
  if (!title) L.marker(pin, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="pinm"></div>', iconSize: [30, 30], iconAnchor: [15, 30] }) }).addTo(lyPin);
  const from = fix ? fix.p : st.last || homeP(), d = dist(from, pin), b = brg(from, pin), spd = speedFor();
  const pp = fmtPos(pin);
  showCard(`<button class="x" type="button" data-act="close" aria-label="Lukk">×</button>
    <h3>${esc(title || 'Valgt punkt')}</h3><div class="k">${esc(sub || pp.join('  '))}</div>
    <div class="big3"><div><span>Avstand</span><b>${fmtDist(d)}</b></div><div><span>Kurs dit</span><b>${d3(b)}</b></div><div><span>Tid</span><b>${dur(d / NM / spd * 3600e3)}</b></div></div>
    ${wxLine(pin)}<p>${fix ? 'Fra der båten er nå' : 'Fra hjemmehavna (ingen GPS ennå)'}, rett linje, ved ${dec(spd, 0)} kn.</p>
    <p class="warn">«Naviger hit» lager en rett linje. Sjekk sjøkartet for grunner, skjær og land underveis.</p>
    <div class="row"><button class="btn" type="button" data-act="gohere">Naviger hit</button><button class="btn sec" type="button" data-act="sharepin">Del posisjon</button></div>`);
}
/* vind og bølger der du holdt fingeren, fra rutenettet i kartet */
function wxLine(p) {
  const a = wxAt(p); if (!a) return '';
  const w = a.w, hs = a.o && a.o[1] != null ? a.o[1] : null, lv = Math.max(lvN(w[1], BOAT.wOk, BOAT.wMax), lvN(hs, BOAT.hOk, BOAT.hMax));
  return `<p class="wxl l${lv}"><i></i>Vind ${Math.round(w[1])} m/s fra ${DIRS[dirIx(w[2])]}${hs != null ? ` · bølger ${dec(hs, 1)} m` : ''}${wxH ? ` · prognose kl. ${hhmm(a.t)}` : ''}</p>`;
}
function destCard(d) {
  pin = null; lyPin.clearLayers();
  const spd = st.cruise;
  showCard(`<button class="x" type="button" data-act="close" aria-label="Lukk">×</button>
    <h3>${esc(d.n)}</h3><div class="k">${esc(d.kind)} · ${esc(d.dir)} fra Mandal</div>
    <div class="big3"><div><span>Rute</span><b>${dec(d.nm, 1)} nm</b></div><div><span>Tid</span><b>${dur(d.nm / spd * 3600e3)}</b></div><div><span>Fart</span><b>${spd} kn</b></div></div>
    <p>${esc(d.txt)}</p>
    <div class="row"><button class="btn" type="button" data-act="dest" data-id="${esc(d.id)}">Naviger hit langs ruta</button></div>`);
}
/* første gang: tilby å laste ned kart, så det virker der det ikke er dekning */
function offerOffline() {
  if (demo || dl || !navigator.onLine || Object.keys(st.packs).length || st.offAsk > Date.now() - 7 * 864e5) return;
  if (!$('#card').hidden || !$('#sheet').hidden || st.nav || st.mob || st.anchor || locked) return;
  pin = null; lyPin.clearLayers();
  showCard(`<button class="x" type="button" data-act="offno" aria-label="Lukk">×</button>
    <h3>Last ned sjøkart før turen</h3><div class="k">Da virker kartet også der det ikke er dekning</div>
    <p>Mandal og nærområdet, detaljert helt inn til bryggene: ca. ${Math.round(estMB(packList('mandal')))} MB. Gjør det gjerne på wifi. Du kan bruke kartet mens det lastes ned.</p>
    <div class="row"><button class="btn" type="button" data-act="offyes">Last ned nå</button><button class="btn sec" type="button" data-act="offno">Senere</button></div>`);
}

/* ---------- hold fingeren på kartet: avstand, kurs og tid dit ---------- */
const mapEl = map.getContainer(), press = $('#press');
const lp = { id: null, x: 0, y: 0, t0: 0, raf: 0, at: 0, fired: false };
function lpCancel() { cancelAnimationFrame(lp.raf); lp.id = null; press.classList.remove('on'); press.style.setProperty('--p', 0); }
mapEl.addEventListener('pointerdown', e => {
  lp.fired = false;
  if (lp.id != null) { lpCancel(); return; }                             // to fingre: zoom, ikke punkt
  if ((e.pointerType === 'mouse' && e.button !== 0) || locked) return;
  if (e.target.closest('.leaflet-marker-icon,.leaflet-control')) return;
  lp.id = e.pointerId; lp.x = e.clientX; lp.y = e.clientY; lp.t0 = performance.now();
  press.style.left = e.clientX + 'px'; press.style.top = e.clientY + 'px';
  const step = () => {
    if (lp.id == null) return;
    const ms = performance.now() - lp.t0;
    if (ms > 150) { press.classList.add('on'); press.style.setProperty('--p', Math.min(1, (ms - 150) / 450)); }
    if (ms >= 600) { lpFire(); return; }
    lp.raf = requestAnimationFrame(step);
  };
  lp.raf = requestAnimationFrame(step);
});
mapEl.addEventListener('pointermove', e => { if (e.pointerId === lp.id && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpCancel(); });
['pointerup', 'pointercancel'].forEach(ev => mapEl.addEventListener(ev, e => { if (e.pointerId === lp.id) lpCancel(); }));
function lpFire() {
  const r = mapEl.getBoundingClientRect(), ll = map.containerPointToLatLng([lp.x - r.left, lp.y - r.top]);
  lpCancel(); lp.at = Date.now(); lp.fired = true;
  if (!$('#sheet').hidden) closeSheet();
  pinCard(ll); beep(1320, .04, .12);
}
map.on('contextmenu', e => {                                            // høyreklikk på PC, langt trykk på Android
  if (locked) return;
  if (lp.id != null) { lpFire(); return; }
  if (Date.now() - lp.at > 1500) pinCard(e.latlng);
});
let tapHints = 0;
map.on('click', () => {
  if (lp.fired) { lp.fired = false; return; }                            // slippet etter et langt trykk
  if (!$('#lyp').hidden) { closeLyp(); return; }
  if (!$('#sheet').hidden) { closeSheet(); return; }
  if (!$('#card').hidden) { closeCard(); return; }
  if (tapHints++ < 2) toast('Hold fingeren på kartet for å se avstand og kurs dit');
});

/* ---------- lås mot sjøsprøyt og regn ---------- */
const SH_OPEN = 'M8 11V8a4 4 0 0 1 7.7-1.6', SH_SHUT = 'M8 11V8a4 4 0 0 1 8 0v3';
const bLock = $('#bLock');
function setLock(on, quiet) {
  locked = on; document.body.classList.toggle('locked', on);
  $('#cLock').hidden = !on; bLock.classList.toggle('on', on);
  bLock.querySelector('.shackle').setAttribute('d', on ? SH_SHUT : SH_OPEN);
  bLock.setAttribute('aria-label', on ? 'Låst. Hold inne i ett sekund for å låse opp.' : 'Lås skjermen for berøring');
  if (on) {
    lpCancel(); closeCard(); closeLyp(); if (!$('#sheet').hidden) closeSheet();
    if (fix && !st.follow) refollow();
    if (!quiet) toast('Låst mot sjøsprøyt. MOB virker fortsatt. Hold hengelåsen inne for å låse opp.', 5000);
  } else if (!quiet) toast('Låst opp');
}
let lkHold = null, lkDone = 0;
function lkEnd(msg) {
  if (!lkHold) return;
  cancelAnimationFrame(lkHold.raf); lkHold = null; bLock.classList.remove('holding'); bLock.style.setProperty('--p', 0);
  if (msg) toast(msg);
}
bLock.addEventListener('pointerdown', e => {
  if (!locked) return;
  e.preventDefault(); lkHold = { t0: performance.now() }; bLock.classList.add('holding');
  const step = () => {
    if (!lkHold) return;
    const k = Math.min(1, (performance.now() - lkHold.t0) / 1000); bLock.style.setProperty('--p', k);
    if (k >= 1) { lkEnd(); lkDone = Date.now(); setLock(false); return; }
    lkHold.raf = requestAnimationFrame(step);
  };
  step();
});
bLock.addEventListener('pointerup', () => lkEnd('Hold hengelåsen inne i ett sekund for å låse opp'));
['pointerleave', 'pointercancel'].forEach(ev => bLock.addEventListener(ev, () => lkEnd()));
bLock.addEventListener('click', () => { if (!locked && Date.now() - lkDone > 800) setLock(true); });
bLock.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- meny ---------- */
function openSheet(t) {
  if (t) tab = t;
  closeLyp();
  $('#sheet').hidden = false; closeCard(); renderSheet();
  setTimeout(() => followTo(), 50);
}
function closeSheet() { $('#sheet').hidden = true; setTimeout(() => followTo(), 50); }
function renderSheet() {
  if ($('#sheet').hidden) return;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  const body = $('#shBody');
  body.innerHTML = ({ nav: sNav, wx: sWx, log: sLog, anchor: sAnchor, off: sOff, set: sSet })[tab]();
  if (tab === 'off') storageInfo();
  if (tab === 'wx' && (!wx || Date.now() - wx.t > 30 * 60e3)) loadWx(true);
}
function liveSheet() {
  if ($('#sheet').hidden) return;
  if (tab === 'anchor' && st.anchor) { const e = $('#anNow'); if (e) e.textContent = st.anchor.now != null ? Math.round(st.anchor.now) + ' m' : '–'; const m = $('#anMax'); if (m) m.textContent = Math.round(st.anchor.max || 0) + ' m'; }
  if (tab === 'nav' && st.nav) { const e = $('#navLeft'), ni = navInfo(); if (e && ni) e.textContent = `${fmtDist(ni.dtg)} igjen · punkt ${st.nav.i} av ${st.nav.path.length - 1}`; }
  if (tab === 'anchor' && !st.anchor) { const b = $('#anSet'); if (b) b.disabled = !fix; }
}
function sNav() {
  let h = '';
  if (st.nav) {
    const ni = navInfo();
    h += `<div class="active-nav"><div class="k">Aktiv rute</div><b>${esc(st.nav.name)}</b><div id="navLeft" class="k">${ni ? `${fmtDist(ni.dtg)} igjen · punkt ${st.nav.i} av ${st.nav.path.length - 1}` : `${fmtDist(st.nav.len)} totalt`}</div>
      <div class="row"><button class="btn small sec" type="button" data-act="rev">Snu ruta</button><button class="btn small sec" type="button" data-act="showroute">Vis hele ruta</button><button class="btn small red" type="button" data-act="stopnav">Avslutt</button></div></div>`;
  }
  const hr = R ? homeRoute() : null;
  h += `<h2>Hjem</h2><button class="item" type="button" data-act="home"><span class="dir home">${HOMESVG}</span><span class="tx"><b>Hjem til Mandal</b><span>${hr ? `${fmtDist(pathLen(hr.path))} langs kjent rute · ${dur(pathLen(hr.path) / NM / st.cruise * 3600e3)} ved ${st.cruise} kn` : ''}</span></span><span class="go">Start</span></button>`;
  if (!R) return h;
  h += '<h2>Turmål fra Båtplan</h2>';
  for (const d of R.dest.slice().sort((a, b) => a.nm - b.nm)) {
    const on = st.nav && st.nav.id === d.id;
    h += `<button class="item${on ? ' active' : ''}" type="button" data-act="dest" data-id="${esc(d.id)}"><span class="dir">${esc(d.dir)}</span><span class="tx"><b>${esc(d.n)}</b><span>${dec(d.nm, 1)} nm · ${dur(d.nm / st.cruise * 3600e3)} · ${esc(d.kind)}</span></span><span class="go">Start</span></button>`;
  }
  h += '<h2>Flerdagsturer</h2>';
  for (const t of R.tours) {
    h += `<p><b class="kbd">${esc(t.n)}</b> · ${t.days} dager</p>`;
    t.legs.forEach((l, j) => {
      if (!l) { h += `<p>Dag ${j + 1}: hviledag i havn</p>`; return; }
      h += `<button class="item" type="button" data-act="leg" data-id="${esc(t.id)}:${j}"><span class="dir">${j + 1}</span><span class="tx"><b>${esc(l.fr)} → ${esc(l.to)}</b><span>${dec(l.nm, 1)} nm · ${dur(l.nm / st.cruise * 3600e3)}</span></span><span class="go">Start</span></button>`;
    });
  }
  h += '<p class="note">Tips: Hold fingeren på kartet for å se avstand, kurs og tid til et punkt. Derfra kan du også velge «Naviger hit».</p>';
  return h;
}
function sWx() {
  const n = ncNow(), w = wx ? wxNow() : null;
  if (!n && !w) return `<h2>Vær her nå</h2><p class="note">${navigator.onLine ? 'Henter vær fra MET…' : 'Trenger nett for å hente vær. Siste prognose vises når den er hentet én gang.'}</p>`;
  const ws = n ? n.ws : w.ws, wd = n ? n.wd : w.wd, wg = n ? n.wg : w.wg, temp = n ? n.temp : w.temp, hs = w ? w.hs : null, rain = rainTxt(n);
  const lv = Math.max(lvN(ws, BOAT.wOk, BOAT.wMax), lvN(hs, BOAT.hOk, BOAT.hMax));
  let h = `<h2>Akkurat nå der båten er</h2>
    <div class="wxnow l${lv}"><div class="arrow"><svg viewBox="0 0 24 24" style="transform:rotate(${wd + 180}deg)"><path d="M12 2 19 20 12 16 5 20z"/></svg></div><div><b>${Math.round(ws)} m/s fra ${DIRS[dirIx(wd)]}</b><span>kast ${wg != null ? Math.round(wg) + ' m/s' : '–'} · ${hs != null ? 'bølger ' + dec(hs, 1) + ' m' : 'bølger: ingen data her'} · ${Math.round(temp)} °C${w && w.sst != null ? ' · sjø ' + Math.round(w.sst) + ' °C' : ''}</span>${rain ? `<span class="rain">${esc(rain)}</span>` : ''}</div></div>
    <p>${n ? `Vind, temperatur og regn fra MET sine målinger og værradar, oppdatert ${hhmm(n.t)}.${hs != null ? ' Bølger fra havmodellen.' : ''}` : `Fra prognosen, oppdatert ${hhmm(wx.t)}.`}</p>`;
  if (wx) {
    for (const a of wx.alerts) h += `<div class="alert">⚠︎ ${esc(a.title)}${a.instr ? `<br><small>${esc(a.instr)}</small>` : ''}</div>`;
    h += `<h2>Neste timer</h2><table class="wx"><tr><th>Kl.</th><th>Vind</th><th>Kast</th><th>Bølger</th><th>Regn</th></tr>`;
    for (const r of wx.rows) {
      if (new Date(r.t) < Date.now() - 3600e3) continue;
      h += `<tr><td>${hhmm(r.t)}</td><td><span class="dot" style="background:${lvl(r.ws, BOAT.wOk, BOAT.wMax)}"></span>${Math.round(r.ws)} ${DIRK[dirIx(r.wd)]}</td><td>${r.wg != null ? Math.round(r.wg) : '–'}</td><td>${r.hs != null ? `<span class="dot" style="background:${lvl(r.hs, BOAT.hOk, BOAT.hMax)}"></span>${dec(r.hs, 1)} m` : '–'}</td><td>${r.pr ? dec(r.pr, 1) + ' mm' : '–'}</td></tr>`;
    }
    const age = Date.now() - wx.t;
    h += `</table><p>Fargene bruker grensene for ${BOAT.n}: grønt under ${BOAT.wOk} m/s og ${dec(BOAT.hOk, 1)} m, rødt fra ${BOAT.wMax} m/s eller ${dec(BOAT.hMax, 1)} m. Vind i m/s, bølger er signifikant bølgehøyde.</p>
      <p>Prognosen er oppdatert ${hhmm(wx.t)}${age > 3 * 3600e3 ? ' (gammel prognose)' : ''}.</p>`;
  }
  h += `<p class="note">Vind og bølger rundt båten vises også i kartet. Trykk på «Nå» nede til venstre for å se 1–6 timer fram.</p>
    <div class="btnrow"><button class="btn sec" type="button" data-act="wxreload">Oppdater nå</button></div>`;
  return h;
}
function sLog() {
  const s = tripStats();
  let h = `<h2>Denne turen</h2><div class="stats">
    <div><span>Distanse</span><b>${dec(s.nm, 1)} nm</b></div><div><span>Tid underveis</span><b>${s.move ? dur(s.move) : '–'}</b></div>
    <div><span>Snittfart</span><b>${s.avg ? dec(s.avg, 1) + ' kn' : '–'}</b></div><div><span>Toppfart</span><b>${s.max ? dec(s.max, 1) + ' kn' : '–'}</b></div></div>
    <p>${s.start ? 'Startet ' + new Date(s.start).toLocaleString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'Sporet starter når båten beveger seg.'} · ${track.length} punkter lagret på iPad-en.</p>
    <div class="btnrow"><button class="btn" type="button" data-act="gpx"${track.length < 2 ? ' disabled' : ''}>Eksporter GPX</button><button class="btn sec" type="button" data-act="newtrip">Ny tur</button></div>
    <p>GPX kan åpnes i de fleste kartapper, og i Båtplan senere. En ny tur startes også av seg selv etter 12 timer uten bevegelse.</p>`;
  if (localStorage.getItem('plotter-track-prev')) h += `<div class="btnrow"><button class="btn sec small" type="button" data-act="gpxprev">Eksporter forrige tur</button></div>`;
  return h;
}
function sAnchor() {
  const a = st.anchor, r = a ? a.r : st.anchorR || 40;
  let h = '<h2>Ankervakt</h2>';
  if (a) h += `<div class="stats"><div><span>Fra ankeret nå</span><b id="anNow">${a.now != null ? Math.round(a.now) + ' m' : '–'}</b></div><div><span>Lengst unna</span><b id="anMax">${Math.round(a.max || 0)} m</b></div></div>`;
  else h += '<p>Varsler med lyd og blinkende skjerm hvis båten driver ut av sirkelen. Trykk «Slipp anker her» i det ankeret treffer bunnen.</p>';
  h += `<div class="rngv" style="margin-top:14px"><span>Radius</span><b id="anR">${r} m</b></div><input class="rng" id="anRange" type="range" min="15" max="150" step="5" value="${r}">
    <p>Tommelfingerregel: lengden på kjettingen/tauet du har ute, pluss båtlengden (ca. 8 m).</p>`;
  h += a ? '<div class="btnrow"><button class="btn red" type="button" data-act="anchorstop">Stopp ankervakt</button><button class="btn sec" type="button" data-act="anchorhere">Flytt ankeret hit</button></div>'
    : `<div class="btnrow"><button class="btn" id="anSet" type="button" data-act="anchorset"${fix ? '' : ' disabled'}>Slipp anker her</button></div>`;
  h += '<p class="note">Ankervakta virker bare mens appen er åpen og skjermen er på. Koble iPad-en til strøm og skru opp volumet.</p>';
  return h;
}
const PACKS = {
  mandal: { n: 'Mandal og nærområdet', sub: 'Fra Svinør til Høllen, detaljert helt inn til bryggene', parts: [[[57.95, 7.30, 58.08, 7.75], 8, 16], [[58.015, 7.44, 58.035, 7.48], 17, 17]] },
  kyst: { n: 'Kysten Lindesnes–Lillesand', sub: 'Oversiktskart for lengre turer og flerdagsturer', parts: [[[57.92, 6.95, 58.25, 8.45], 8, 14]] }
};
const KB = { 8: 44, 9: 44, 10: 44, 11: 44, 12: 44, 13: 44, 14: 39, 15: 22, 16: 10.5, 17: 7 };
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => { const r = rad(lat); return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
function tiles(b, z0, z1) {
  const out = [];
  for (let z = z0; z <= z1; z++) {
    const x0 = lon2x(b[1], z), x1 = lon2x(b[3], z), y0 = lat2y(b[2], z), y1 = lat2y(b[0], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]);
  }
  return out;
}
const packList = k => [].concat(...PACKS[k].parts.map(([b, z0, z1]) => tiles(b, z0, z1)));
const estMB = list => list.reduce((s, t) => s + (KB[t[0]] || 40), 0) / 1024;
function viewList() {
  const b = map.getBounds(), z = map.getZoom(), bb = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
  let top = Math.min(17, z + 3), list;
  do { list = tiles(bb, Math.max(5, Math.min(z, 8)), top); top--; } while (list.length > 9000 && top >= z);
  return list;
}
function sOff() {
  let h = '<h2>Kart uten nett</h2><p>Kart du har sett på lagres av seg selv. Last ned områdene under hjemme på wifi, så virker kartet også der det ikke er dekning. Zoomer du inn forbi det som er lastet ned, viser appen et forstørret, grovere kart.</p>';
  if (dl) {
    h += `<div class="pack"><b>Laster ned: ${esc(dl.name)}</b><div class="bar"><i id="dlBar" style="width:${Math.round(dl.done / dl.n * 100)}%"></i></div><span id="dlTxt"></span><button class="btn sec small" type="button" data-act="dlstop">Avbryt</button></div>`;
  }
  for (const [k, p] of Object.entries(PACKS)) {
    const list = packList(k), done = st.packs[k];
    h += `<div class="pack"><b>${esc(p.n)}</b><span>${esc(p.sub)}</span><span>${list.length.toLocaleString('nb-NO')} kartruter · ca. ${Math.round(estMB(list))} MB${done ? ' · lastet ned ' + new Date(done).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' }) : ''}</span>
      <button class="btn${done ? ' sec' : ''}" type="button" data-act="dl" data-id="${k}"${dl ? ' disabled' : ''}>${done ? 'Oppdater' : 'Last ned'}</button></div>`;
  }
  const vl = viewList();
  h += `<div class="pack"><b>Det du ser på kartet nå</b><span>Med 3 nivåer ekstra detalj · ${vl.length.toLocaleString('nb-NO')} kartruter · ca. ${Math.max(1, Math.round(estMB(vl)))} MB</span>
    <button class="btn sec" type="button" data-act="dlview"${dl ? ' disabled' : ''}>Last ned utsnittet</button></div>`;
  h += `<h2>Lagring</h2><p id="stoInfo">Regner …</p><div class="btnrow"><button class="btn sec small" type="button" data-act="dlclear">Slett lagrede kart</button></div>
    <p class="note">Viktig på iPad: Last ned kartene <b>inne i appen</b> på Hjem-skjermen, ikke i Safari. De to har hver sin lagring.</p>`;
  return h;
}
async function storageInfo() {
  const el = $('#stoInfo'); if (!el) return;
  let txt = '';
  try { const c = await caches.open('tiles'); const n = (await c.keys()).length; txt = `${n.toLocaleString('nb-NO')} kartruter lagret`; } catch (e) { txt = 'Lagring ikke tilgjengelig'; }
  try { const e = await navigator.storage.estimate(); txt += ` · ${Math.round(e.usage / 1048576)} MB brukt av ${Math.round(e.quota / 1073741824)} GB tilgjengelig`; } catch (e) { }
  if ($('#stoInfo')) $('#stoInfo').textContent = txt;
}
async function download(list, name, key) {
  if (dl) return;
  if (!navigator.onLine) { toast('Trenger nett for å laste ned kart'); return; }
  try { navigator.storage.persist().catch(() => { }); } catch (e) { }
  const cache = await caches.open('tiles'), viaSw = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  dl = { name, n: list.length, done: 0, fail: 0, bytes: 0, abort: false, t0: Date.now() };
  renderSheet();
  let i = 0;
  const show = () => {
    const b = $('#dlBar'), t = $('#dlTxt'); if (!b || !dl) return;
    b.style.width = Math.round(dl.done / dl.n * 100) + '%';
    const rate = dl.done / Math.max(1, (Date.now() - dl.t0) / 1000), left = (dl.n - dl.done) / Math.max(rate, .1);
    t.textContent = `${dl.done.toLocaleString('nb-NO')} av ${dl.n.toLocaleString('nb-NO')} · ${Math.round(dl.bytes / 1048576)} MB · ${left > 90 ? 'ca. ' + dur(left * 1000) + ' igjen' : 'snart ferdig'}${dl.fail ? ' · ' + dl.fail + ' feilet' : ''}`;
  };
  const iv = setInterval(show, 300);
  const worker = async () => {
    while (dl && !dl.abort && i < list.length) {
      const [z, x, y] = list[i++], u = tileUrl(z, x, y);
      try {
        if (!(await cache.match(u))) {
          const r = await fetch(u, { mode: 'cors', credentials: 'omit' });
          if (r.ok) { if (!viaSw) await cache.put(u, r.clone()); dl.bytes += (await r.arrayBuffer()).byteLength; }
          else if (r.status !== 404) dl.fail++;
        }
      } catch (e) { dl.fail++; }
      dl.done++;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  clearInterval(iv);
  const res = dl; dl = null;
  if (!res.abort) { if (key) { st.packs[key] = Date.now(); save(); } toast(res.fail ? `Ferdig, men ${res.fail} kartruter feilet. Prøv «Oppdater» igjen.` : `Ferdig: ${res.name} er lagret for bruk uten nett`); }
  else toast('Nedlasting avbrutt. Det som er lastet ned, er tatt vare på.');
  renderSheet();
}
const HELP = `<ul class="help">
  <li><b>Følg båten</b> (siktet): kartet går med båten og ser fremover i fartsretningen. Dra i kartet for å se deg rundt, og trykk «Følg båten» for å komme tilbake.</li>
  <li><b>AUTO</b> mellom + og −: zoomer ut når det går fort og inn i havna. Zoomer du selv, slås den av til du trykker AUTO igjen.</li>
  <li><b>Hold fingeren på kartet</b> for avstand, kurs og tid til et punkt, og for «Naviger hit».</li>
  <li><b>Hjem-feltet</b> nederst: trykk for å navigere hjem langs kjent rute. Øverst til høyre står når du senest bør dra for å være i havn før solnedgang.</li>
  <li><b>Hengelåsen</b> låser kart og knapper mot sjøsprøyt og regn. MOB virker fortsatt. Hold hengelåsen inne i ett sekund for å låse opp.</li>
  <li><b>MOB:</b> hold inne den røde knappen i ett sekund. Posisjonen lagres i det du trykker.</li>
  <li><b>Lys-knappen:</b> A betyr automatisk dag og skumring etter sola. Trykk til månen vises for rødt nattlys.</li>
  <li><b>Lag-knappen</b> (to lag over hverandre): vind og bølger i kartet, skipstrafikk og de andre kartlagene.</li>
  <li><b>Vind og bølger:</b> pila viser hvor vinden blåser, tallene er m/s og meter. Grønt er fint for båten, gult krevende og rødt for mye. Trykk på «Nå» nede til venstre for prognosen 1, 2, 3 eller 6 timer fram. Etter fem minutter går den tilbake til nå.</li>
  <li><b>Skip (AIS):</b> trykk på et skip for navn, fart og hvor nær det kommer. Kan et skip i fart passere nærmere enn 0,2 nm (370 m) innen 6 minutter, piper appen og viser en melding øverst.</li>
</ul>`;
function sSet() {
  const seg = (act, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" data-act="${act}" data-id="${v}">${l}</button>`).join('')}</div>`;
  const tog = (id, on, b, s) => `<div class="tog"><div><b>${b}</b><span>${s}</span></div><button type="button" class="sw${on ? ' on' : ''}" data-act="tog" data-id="${id}" role="switch" aria-checked="${on}" aria-label="${b}"></button></div>`;
  return `<h2>Lys</h2>${seg('mode', st.mode, [['auto', 'Auto'], ['dag', 'Dag'], ['skumring', 'Skumring'], ['natt', 'Natt']])}
    <p>Auto bytter mellom dag og skumring etter sola. Natt gir rødt lys som bevarer nattsynet; slå det på når det er mørkt, og skru ned lysstyrken på iPad-en.</p>
    <h2>Båt</h2><div class="rngv"><span>Marsjfart for ${BOAT.n}</span><b id="crV">${st.cruise} kn</b></div><input class="rng" id="crRange" type="range" min="5" max="40" step="1" value="${st.cruise}">
    <p>Brukes til tid og ETA når båten ligger stille, og til «dra hjem senest». Underveis brukes farten fra GPS-en.</p>
    <h2>Fartsvektor</h2>${seg('vec', st.vec, [[0, 'Av'], [3, '3 min'], [6, '6 min'], [10, '10 min']])}
    <p>Linja foran båten viser hvor du er om så mange minutter med samme kurs og fart. Prikkene er hvert minutt.</p>
    <h2>Kart</h2>
    ${tog('autoZoom', st.autoZoom, 'Auto-zoom etter fart', 'Zoomer ut når det går fort og inn i havna. Slås av når du zoomer selv.')}
    ${tog('ahead', st.ahead, 'Se fremover', 'Båten flyttes bakover på skjermen, så du ser mer av det som kommer')}
    ${tog('led', st.ly.led, 'Farleder', 'Hovedled og biled fra Kystverket (lilla)')}
    ${tog('ferry', st.ly.ferry, 'Ferjerute', 'Kristiansand–Hirtshals (rosa, stiplet)')}
    ${tog('dest', st.ly.dest, 'Turmål', 'Stedene fra Båtplan')}
    ${tog('track', st.ly.track, 'Spor', 'Der båten har gått på denne turen (blå)')}
    ${tog('wx', st.ly.wx, 'Vind og bølger', 'Piler med vind og bølgehøyde fra MET i kartet')}
    ${tog('ais', st.ly.ais, 'Skipstrafikk (AIS)', st.aisUrl ? 'Skip med AIS i kartet' : 'Krever oppsett, se under')}
    <h2>Varsler</h2>
    ${tog('remind', st.remind, 'Påminnelse om å dra hjem', 'Pip og melding 10 minutter før du bør dra for å være i havn før solnedgang')}
    <h2 id="aisSec">Skipstrafikk (AIS)</h2>
    <p>Skip fra Kystverkets åpne AIS-data: ferjer, hurtigbåter, lasteskip, tankskip, losbåter, redningsskøyter og fiskebåter over 15 m. Fritidsbåter under 45 m er ikke med, så hold alltid utkikk.</p>
    <label class="fld"><span>Adressen til AIS-reléet ditt</span><input id="aisUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://ais-rele.dittnavn.workers.dev" value="${esc(st.aisUrl || '')}"></label>
    <div class="btnrow"><button class="btn" type="button" data-act="aissave">Lagre og test</button>${st.aisUrl ? '<button class="btn sec" type="button" data-act="aisclear">Fjern</button>' : ''}</div>
    <p id="aisStat" class="${aisErr ? 'bad' : aisT ? 'ok' : ''}">${esc(aisStatTxt())}</p>
    ${tog('aisWarn', st.aisWarn, 'Varsle om skip som kommer nær', 'Pip og melding når et skip i fart kan passere nærmere enn 0,2 nm innen 6 minutter')}
    <details class="guide"${st.aisUrl ? '' : ' open'}><summary>Slik setter du det opp (gratis, ca. 10 minutter)</summary><ol>
      <li><b>BarentsWatch:</b> Gå til barentswatch.no/minside og lag en bruker. Registrer en ny klient og velg typen <b>AIS-klient</b>. Ta vare på klient-ID-en (ser ut som e-post:navn) og hemmeligheten du lager.</li>
      <li><b>Cloudflare:</b> Lag en gratis konto på dash.cloudflare.com. Velg Workers &amp; Pages → Create → Worker, kall den for eksempel «ais-rele» og trykk Deploy.</li>
      <li>Trykk <b>Edit code</b>, slett alt som står der, og lim inn koden fra knappen under. Trykk Deploy.<div class="btnrow"><button class="btn small sec" type="button" data-act="aiscopy">Kopier koden</button></div></li>
      <li>I workeren: <b>Settings → Variables and Secrets → Add</b>. Lag to av typen Secret: <b>BW_ID</b> med klient-ID-en og <b>BW_SECRET</b> med hemmeligheten. Trykk Deploy.</li>
      <li>Åpne adressen til workeren (slutter på workers.dev) i Safari. Står det «AIS-reléet virker», limer du adressen inn over og trykker <b>Lagre og test</b>.</li>
    </ol><p>Adressen lagres bare på denne iPad-en. Hemmeligheten ligger bare hos Cloudflare. Mellomleddet trengs fordi BarentsWatch ikke slipper nettsider rett inn.</p></details>
    <h2>Hjemmehavn</h2><p>${st.home ? 'Lagret på denne iPad-en: ' + fmtPos(st.home).join('  ') + '. Rutene hjem ender her.' : 'Rutene starter og slutter i Mandalselva. Ligg ved brygga hjemme og trykk under, så går rutene helt hjem.'}</p>
    <div class="btnrow"><button class="btn sec" type="button" data-act="sethome"${fix ? '' : ' disabled'}>Sett hjemmehavn der båten er nå</button>${st.home ? '<button class="btn sec" type="button" data-act="clearhome">Fjern</button>' : ''}</div>
    <h2>Slik virker det</h2>${HELP}
    <h2>Demo</h2><div class="btnrow">${demo ? '<button class="btn sec" type="button" data-act="demostop">Avslutt demo</button>' : '<button class="btn sec" type="button" data-act="demo">Start demo</button>'}</div>
    <h2>Om</h2><p>Båtplan Kartplotter ${VER}. Sjøkart © Kartverket. Vær og bølger © MET Norge. Farleder © Kystverket. Skipstrafikk © Kystverket og BarentsWatch (NLOD). Kurs og peilinger er rettvisende (misvisning ved Mandal er rundt 3° øst).</p>
    <p class="note">Et hjelpemiddel, ikke godkjent navigasjonsutstyr. Følg sjøkart, sjømerker og godt sjømannskap. Ha alltid VHF og redningsvester om bord.</p>`;
}

/* ---------- deling og eksport ---------- */
async function share(text, title) {
  try { if (navigator.share) { await navigator.share({ title, text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Posisjonen er kopiert'); } catch (e) { toast(text); }
}
function gpx(tr, name) {
  const pts = tr.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2] * 1000).toISOString()}</time></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Båtplan Kartplotter" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc(name)}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
}
async function exportGpx(tr) {
  if (tr.length < 2) return;
  const day = new Date(tr[0][2] * 1000), iso = day.toISOString().slice(0, 10);
  const file = new File([gpx(tr, 'Båttur ' + day.toLocaleDateString('nb-NO'))], `battur-${iso}.gpx`, { type: 'application/gpx+xml' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Båttur' }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}

/* ---------- små ting ---------- */
let toastT = 0;
function toast(t, ms = 3200) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms); }
function say(t) { setTimeout(() => toast(t, 6000), 3300); }
const rootStyle = document.documentElement.style;
new ResizeObserver(() => { rootStyle.setProperty('--instH', $('#inst').offsetHeight + 'px'); scaleBar(); }).observe($('#inst'));
new ResizeObserver(() => rootStyle.setProperty('--topH', $('#top').offsetHeight + 'px')).observe($('#top'));

/* ---------- knapper ---------- */
$('#bFollow').onclick = () => { if (st.follow) { st.follow = false; save(); followUi(); } else refollow(); };
$('#bRefollow').onclick = refollow;
$('#bZin').onclick = () => map.zoomIn();
$('#bZout').onclick = () => map.zoomOut();
$('#bAuto').onclick = () => {
  st.autoZoom = !st.autoZoom; save(); zoomUi(); azCand = null;
  if (st.autoZoom && st.follow && fix) followTo(true, azWant());
  toast(st.autoZoom ? 'Auto-zoom på: zoomer ut når det går fort og inn i havna' : 'Auto-zoom av');
};
$('#bLight').onclick = () => {
  const order = ['auto', 'dag', 'skumring', 'natt'], next = order[(order.indexOf(st.mode) + 1) % 4];
  st.mode = next; save(); applyMode(); drawBoat(); if (tab === 'set') renderSheet();
  toast({ auto: 'Lys: automatisk dag og skumring etter sola', dag: 'Dagmodus: høy kontrast i sollys', skumring: 'Skumringsmodus: dempet skjerm', natt: 'Nattmodus: rødt lys bevarer nattsynet' }[next]);
};
$('#bMenu').onclick = () => { $('#sheet').hidden ? openSheet() : closeSheet(); };
$('#bLayers').onclick = () => { $('#lyp').hidden ? openLyp() : closeLyp(); };
$('#wxInfo').onclick = () => openLyp();
$('#wxTime').onclick = () => {
  setWxH(WXH[(WXH.indexOf(wxH) + 1) % WXH.length]);
  toast(wxH ? `Vind og bølger: prognose for kl. ${hhmm(wxT())}` : 'Vind og bølger nå');
};
$('#cAis').onclick = () => { toast('Skipstrafikk: ' + aisErrTxt(aisErr || 'net'), 7000); };
$('#bClose').onclick = closeSheet;
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderSheet(); $('#shBody').scrollTop = 0; });
$('#bMob').addEventListener('pointerdown', mobDown);
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#bMob').addEventListener(ev, mobUp));
$('#bMob').addEventListener('contextmenu', e => e.preventDefault());
$('#alStop').onclick = stopAlarm;
$('#cGps').onclick = () => {
  if (gpsErr === 'denied') toast('Gi tilgang: Innstillinger → Personvern → Stedstjenester → Kartplotter/Safari-nettsteder → «Mens appen er i bruk» og «Nøyaktig posisjon» på', 9000);
  else if (fix) pinCard(L.latLng(fix.p), 'Her er båten', fmtPos(fix.p).join('  '));
  else toast('Venter på GPS. Under åpen himmel tar det vanligvis under ett minutt.');
};
$('#cDemo').onclick = () => stopDemo();
$('#cNet').onclick = () => toast('Uten nett: viser lagrede kart. Last ned områder under Meny → Offline-kart når du har nett.', 5000);
$('#cWake').onclick = () => { wake().then(() => toast(wl ? 'Skjermen holdes våken mens appen er åpen' : 'Får ikke holde skjermen våken. Sett Innstillinger → Skjerm og lysstyrke → Autolås → Aldri.', 7000)); };
window.addEventListener('online', () => { chips(); loadWx(); loadNow(); gridLoad(); loadAis(); });
window.addEventListener('offline', chips);
document.addEventListener('gesturestart', e => e.preventDefault());

/* Instrumentene og banneret tegnes på nytt hvert sekund. Et trykk teller når fingeren slippes
   på samme knapp, selv om den er tegnet på nytt imens, og et lite streif med fingeren teller ikke. */
const zones = [$('#inst'), $('#banner')];
const unpress = el => { el._down = null; el.querySelectorAll('.down').forEach(x => x.classList.remove('down')); };
zones.forEach(el => el.addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-act]');
  el._down = b ? { act: b.dataset.act, id: b.dataset.id, x: e.clientX, y: e.clientY } : null;
  if (b) b.classList.add('down');
}));
/* slippet fanges i hele dokumentet, så knappen ikke blir hengende inne om fingeren dras ut av feltet */
document.addEventListener('pointerup', e => {
  for (const el of zones) {
    const d = el._down; if (!d) continue;
    unpress(el);
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 24) continue;
    const hit = document.elementFromPoint(e.clientX, e.clientY), t = hit && hit.closest('[data-act]');
    if (t && el.contains(t) && t.dataset.act === d.act) act(d.act, d.id);
  }
}, true);
document.addEventListener('pointercancel', () => zones.forEach(unpress), true);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.closest('#inst,#banner') && e.detail !== 0) return;          // berøring tas av tapZone; tastatur går hit
  act(b.dataset.act, b.dataset.id);
});
function act(act, id) {
  switch (act) {
    case 'close': closeCard(); break;
    case 'gohere': if (pin) { const p = pin; startNav('Valgt punkt', [fix ? fix.p : st.last || homeP(), p], 'pin'); } break;
    case 'sharepin': if (pin) share(`Posisjon: ${fmtPos(pin).join(' ')}\nhttps://maps.apple.com/?ll=${pin[0].toFixed(5)},${pin[1].toFixed(5)}&q=Posisjon`, 'Posisjon'); break;
    case 'dest': { const d = R && R.dest.find(x => x.id === id); if (d) { startNav(d.n, d.path, d.id); closeSheet(); } break; }
    case 'leg': { const [tid, j] = id.split(':'), t = R && R.tours.find(x => x.id === tid), l = t && t.legs[+j]; if (l) { startNav(`${l.fr} → ${l.to}`, l.path, id); closeSheet(); } break; }
    case 'home': if (notice && notice.kind === 'home') notice = null; startHome(); closeSheet(); break;
    case 'rev': reverseNav(); renderSheet(); break;
    case 'stopnav': stopNav(); renderSheet(); break;
    case 'showroute': if (st.nav) { st.follow = false; followUi(); closeSheet(); map.fitBounds(L.latLngBounds(st.nav.path).pad(.15)); } break;
    case 'nav': openSheet('nav'); break;
    case 'wx': openSheet('wx'); break;
    case 'log': openSheet('log'); break;
    case 'pos': if (fix) pinCard(L.latLng(fix.p), 'Her er båten', fmtPos(fix.p).join('  ')); break;
    case 'wxreload': loadWx(true); loadNow(true); toast('Henter vær…'); break;
    case 'gpx': exportGpx(track); break;
    case 'gpxprev': exportGpx(safeJSON(localStorage.getItem('plotter-track-prev'), [])); break;
    case 'newtrip':
      if (track.length > 1 && !confirm('Starte en ny tur? Den nåværende turen kan eksporteres som «forrige tur» etterpå.')) break;
      if (track.length > 1) localStorage.setItem('plotter-track-prev', JSON.stringify(track));
      track = []; lyTrack.setLatLngs([]); localStorage.setItem('plotter-track', '[]'); renderSheet(); render(); break;
    case 'anchorset': setAnchor(); break;
    case 'anchorhere': if (fix && st.anchor) { st.anchor.p = fix.p; st.anchor.max = 0; save(); drawAnchor(); render(); renderSheet(); } break;
    case 'anchorstop': stopAnchor(); break;
    case 'anchortab': openSheet('anchor'); break;
    case 'mobend': endMob(); break;
    case 'mobshare': if (st.mob && st.mob.p) share(`MANN OVER BORD ${new Date(st.mob.t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}\nPosisjon: ${fmtPos(st.mob.p).join(' ')}\n(${st.mob.p[0].toFixed(5)}, ${st.mob.p[1].toFixed(5)})`, 'MOB'); break;
    case 'backroute': if (notice) { startNav('Tilbake fra ' + notice.name, notice.path.slice().reverse(), notice.id + '-r'); notice = null; render(); } break;
    case 'noticeoff': notice = null; render(); break;
    case 'reload': flush(); location.reload(); break;
    case 'updlater': updReady = false; render(); toast('Den nye versjonen tas i bruk neste gang appen åpnes'); break;
    case 'offyes': closeCard(); openSheet('off'); download(packList('mandal'), PACKS.mandal.n, 'mandal'); break;
    case 'offno': st.offAsk = Date.now(); save(); closeCard(); toast('Du finner nedlastingen under Meny → Offline-kart'); break;
    case 'dl': download(packList(id), PACKS[id].n, id); break;
    case 'dlview': download(viewList(), 'Utsnitt'); break;
    case 'dlstop': if (dl) dl.abort = true; break;
    case 'dlclear': if (confirm('Slette alle lagrede kart på denne iPad-en?')) caches.delete('tiles').then(() => { st.packs = {}; save(); renderSheet(); toast('Lagrede kart er slettet'); }); break;
    case 'mode': st.mode = id; save(); applyMode(); drawBoat(); renderSheet(); break;
    case 'vec': st.vec = +id; save(); drawBoat(); renderSheet(); break;
    case 'tog':
      if (id in st.ly) st.ly[id] = !st.ly[id]; else st[id] = !st[id];
      save(); syncLayers(); zoomUi(); azCand = null; followTo(); renderSheet(); clock(); break;
    case 'demo': closeSheet(); closeLyp(); startDemo(); break;
    case 'lypclose': closeLyp(); break;
    case 'wxh': setWxH(+id); break;
    case 'aissetup': closeLyp(); openSheet('set'); setTimeout(() => { const e = $('#aisSec'); if (e) e.scrollIntoView({ block: 'start' }); }, 60); break;
    case 'aissave': aisSave(); break;
    case 'aisclear': st.aisUrl = ''; save(); aisReset(); syncLayers(); chips(); renderSheet(); toast('AIS-adressen er fjernet fra denne iPad-en'); break;
    case 'aiscopy': copyRelay(); break;
    case 'aisview': {
      const v = ships.get(aisWarnM); if (!v) break;
      const p = shipPos(v); st.follow = false; followUi();
      shipCard(v.m);
      if (fix) fitFree([fix.p, p]); else map.setView(p, 14);
      break;
    }
    case 'aisok': if (aisWarnM != null) aisOk[aisWarnM] = Date.now() + 10 * 60e3; aisWarnM = null; render(); break;
    case 'sethome': if (fix) { st.home = [+fix.p[0].toFixed(5), +fix.p[1].toFixed(5)]; save(); drawOverlays(); renderSheet(); render(); toast('Hjemmehavna er lagret på denne iPad-en'); } break;
    case 'clearhome': st.home = null; save(); drawOverlays(); renderSheet(); render(); break;
    case 'demostop': stopDemo(); renderSheet(); break;
  }
}
function aisSave() {
  const v = (($('#aisUrl') || {}).value || '').trim();
  if (!v) { toast('Lim inn adressen til AIS-reléet først'); return; }
  let u; try { u = new URL(v); } catch (e) { toast('Det ser ikke ut som en nettadresse. Den skal starte med https://'); return; }
  if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) { toast('Adressen må starte med https://'); return; }
  st.aisUrl = u.href; st.ly.ais = true; save(); flush();
  if (!demo) aisReset();
  const e = $('#aisStat'); if (e) { e.textContent = 'Tester …'; e.className = ''; }
  const go = () => {
    if (aisBusy) { setTimeout(go, 300); return; }
    aisFetch().then(() => {
      syncLayers(); renderSheet();
      toast(aisErr ? 'AIS virker ikke ennå. Se meldingen under adressen.' : `AIS virker: ${[...ships.values()].filter(shipLive).length} skip i området`, 4500);
    });
  };
  go();
}
document.addEventListener('input', e => {
  if (e.target.id === 'crRange') { st.cruise = +e.target.value; $('#crV').textContent = st.cruise + ' kn'; save(); render(); clock(); }
  if (e.target.id === 'anRange') { const r = +e.target.value; $('#anR').textContent = r + ' m'; st.anchorR = r; if (st.anchor) { st.anchor.r = r; drawAnchor(); } save(); render(); }
});

/* rute fra lenke i Båtplan: ?rute=nyh, ?rute=east:0 (etappe) eller ?rute=hjem */
function routeFromLink(r) {
  if (r === 'hjem') { if (fix) startHome(); else pendingHome = true; return; }
  const d = R.dest.find(x => x.id === r); if (d) { startNav(d.n, d.path, d.id); return; }
  const [tid, j] = r.split(':'), t = R.tours.find(x => x.id === tid), l = t && t.legs[+j];
  if (l) startNav(`${l.fr} → ${l.to}`, l.path, r); else toast('Fant ikke ruta fra lenken');
}

/* ---------- oppstart ---------- */
function begin(withDemo) {
  if (started) return;
  started = true; $('#start').hidden = true;
  unlockAudio(); wake();
  try { navigator.storage.persist().catch(() => { }); } catch (e) { }
  if (withDemo && R) startDemo(); else startGps();
  const r = QS.get('rute');
  if (r && !withDemo && R) {
    routeFromLink(r);
    const u = new URL(location.href); u.searchParams.delete('rute'); history.replaceState(null, '', u.pathname + u.search);
  }
  if (st.follow && !fix) { prog(); map.setView(st.last || homeP(), Math.max(map.getZoom(), 13)); }
  loadWx(); loadNow(); syncLayers(); chips();
  if (!withDemo) setTimeout(offerOffline, 4000);
  if (st.news !== VER) { st.news = VER; save(); setTimeout(() => toast('Nytt: vind og bølger i kartet, og skipstrafikk. Trykk på lag-knappen til høyre.', 7000), 2500); }
}
$('#bStart').onclick = () => { unlockAudio(); st.seen = true; save(); ready.then(() => begin(false)); };
$('#bDemo').onclick = () => { unlockAudio(); st.seen = true; save(); ready.then(() => begin(true)); };
{
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('#stHint').hidden = !(ios && !standalone);
}

const ready = fetch('data/routes.json').then(r => r.json()).then(d => {
  R = d; drawOverlays(); drawMob(); drawAnchor(); render();
  if (track.length) lyTrack.setLatLngs(track.map(p => [p[0], p[1]]));
}).catch(() => toast('Fant ikke rutene fra Båtplan'));
applyMode(); zoomUi(); clock(); render(); scaleBar();
/* etter første gang starter appen rett i kartet */
if (st.seen) { $('#start').hidden = true; ready.then(() => begin(false)); }
setInterval(() => { clock(); chips(); if (st.mode === 'auto') applyMode(); if (st.mob && fix) render(); if (notice && notice.until < Date.now()) { notice = null; render(); } }, 1000);
setInterval(() => { if (started) { loadWx(); loadNow(); gridLoad(); } }, 10 * 60e3);
setInterval(() => { if (started) drawWx(); }, 60e3);           // ny hel time: nye piler
setInterval(aisTick, 2000);

/* ny versjon: last inn med en gang hvis båten ikke er midt i noe, ellers spør i banneret */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => { });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    const idle = !st.nav && !st.mob && !st.anchor && !dl && !demo && !locked && $('#sheet').hidden && $('#card').hidden && $('#lyp').hidden && $('#alarm').hidden;
    if (idle) { flush(); location.reload(); } else { updReady = true; render(); }
  });
}
