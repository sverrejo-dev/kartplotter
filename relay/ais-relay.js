/* AIS-relé for Båtplan Kartplotter: en gratis Cloudflare Worker.
   Henter Kystverkets åpne AIS-data fra BarentsWatch og gir dem videre til kartplotteren på iPad-en.
   Det trengs fordi innloggingen hos BarentsWatch bare godtar kall fra deres egne nettsider, ikke fra en app i nettleseren.

   Oppsett (stegene står også i kartplotteren under Meny → Innstillinger → Skipstrafikk):
   1. Lag en AIS-klient på barentswatch.no/minside.
   2. Lag en Worker i Cloudflare og lim inn hele denne fila.
   3. Legg inn to hemmeligheter under Settings → Variables and Secrets:
        BW_ID      klient-ID-en fra BarentsWatch (ser ut som epost@eksempel.no:klientnavn)
        BW_SECRET  hemmeligheten til klienten
      Valgfritt:
        KEY        et eget passord. Legg det da bak adressen i kartplotteren: https://…workers.dev/?k=passordet
        ORIGIN     f.eks. https://brukernavn.github.io, så svarer reléet bare den nettsiden
   Åpne adressen til workeren i Safari for å sjekke at den virker.

   Data: © Kystverket og BarentsWatch, Norsk lisens for offentlige data (NLOD).
   Fritidsbåter under 45 m og fiskebåter under 15 m er ikke med i de åpne dataene. */

const TOKEN_URL = 'https://id.barentswatch.no/connect/token';
const AIS_URL = 'https://live.ais.barentswatch.no/v1/latest/combined';
let token = null, tokenUntil = 0;

async function getToken(env, fresh) {
  if (!fresh && token && Date.now() < tokenUntil) return token;
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.BW_ID, client_secret: env.BW_SECRET, scope: 'ais' })
  });
  if (!r.ok) throw Object.assign(new Error('token'), { status: r.status });
  const j = await r.json();
  token = j.access_token;
  tokenUntil = Date.now() + Math.max(60, (j.expires_in || 3600) - 120) * 1000;
  return token;
}

/* siste posisjon for hvert skip i et rektangel [vest, sør, øst, nord], meldinger fra de siste 30 minuttene */
async function latest(env, box) {
  const [w, s, e, n] = box;
  const body = JSON.stringify({
    modelType: 'Full', modelFormat: 'Json',
    since: new Date(Date.now() - 30 * 60e3).toISOString(),
    geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }
  });
  for (let k = 0; k < 2; k++) {
    const r = await fetch(AIS_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + await getToken(env, k > 0), 'Content-Type': 'application/json' },
      body
    });
    if (r.status === 401 && k === 0) continue;             // utløpt innlogging: hent ny og prøv én gang til
    if (!r.ok) throw Object.assign(new Error('ais'), { status: r.status });
    return r.json();
  }
  throw Object.assign(new Error('ais'), { status: 401 });
}

const trim = s => (typeof s === 'string' ? s.trim() : '');

export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.ORIGIN || '*', 'Vary': 'Origin' };
    const out = (o, status = 200) => new Response(JSON.stringify(o), {
      status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors }
    });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    if (req.method !== 'GET') return out({ error: 'method' }, 405);
    const u = new URL(req.url);
    if (u.pathname === '/favicon.ico') return new Response(null, { status: 404 });
    if (env.KEY && u.searchParams.get('k') !== env.KEY) return out({ error: 'key' }, 403);
    if (!env.BW_ID || !env.BW_SECRET) return out({ error: 'config' }, 500);

    const q = u.searchParams.get('bbox');
    if (!q) {                                                // selvtest når adressen åpnes i Safari
      try { await getToken(env, true); return out({ ok: true, msg: 'AIS-reléet virker, og BarentsWatch godtar innloggingen. Lim inn adressen i kartplotteren.' }); }
      catch (err) { return out({ error: 'token', status: err.status || 0 }, 502); }
    }
    const box = q.split(',').map(Number);
    if (box.length !== 4 || box.some(v => !isFinite(v)) || box[2] <= box[0] || box[3] <= box[1] || box[2] - box[0] > 2.5 || box[3] - box[1] > 1.25) {
      return out({ error: 'bbox' }, 400);
    }
    try {
      const list = await latest(env, box);
      const v = (Array.isArray(list) ? list : [])
        .filter(x => x && isFinite(x.latitude) && isFinite(x.longitude) && x.mmsi)
        .map(x => ({
          m: x.mmsi, n: trim(x.name), la: x.latitude, lo: x.longitude,
          s: x.speedOverGround, c: x.courseOverGround, h: x.trueHeading, t: x.msgtime,
          ty: x.shipType, l: x.shipLength || (x.dimensionA || 0) + (x.dimensionB || 0) || null, b: x.shipWidth || (x.dimensionC || 0) + (x.dimensionD || 0) || null, d: trim(x.destination), ns: x.navigationalStatus, cs: trim(x.callSign)
        }));
      return out({ t: new Date().toISOString(), v });
    } catch (err) {
      return out({ error: err.message === 'token' ? 'token' : 'ais', status: err.status || 0 }, 502);
    }
  }
};
