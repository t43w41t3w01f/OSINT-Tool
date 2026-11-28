// Cloudflare-Worker als kostenlose Daten-Weiterleitung für die GitHub-Pages-Version.
// Nötig, weil adsb.lol, adsb.fi, airplanes.live und OpenSky keine Abrufe direkt aus fremden Webseiten erlauben (CORS).
//
// Variante A – mit dem GitHub-Repo verbunden (Workers Builds): wrangler.toml im Repo baut die Seite
// und diesen Worker gemeinsam; Seite und Weiterleitung laufen dann unter derselben Adresse, ohne Eintrag im Panel.
//
// Variante B – Code von Hand einfügen (einmalig, ca. 5 Minuten, kostenlos – Free-Plan: 100.000 Anfragen/Tag):
//  1. https://dash.cloudflare.com → Konto anlegen → "Workers & Pages" → "Create" → "Create Worker"
//  2. Namen vergeben (z. B. osint-proxy) → "Deploy" → "Edit code"
//  3. Diesen Dateiinhalt komplett einfügen → "Deploy"
//  4. Die Worker-Adresse (https://osint-proxy.<name>.workers.dev) im Globus unter
//     [ FLUGVERKEHR ] → "Proxy" eintragen.
// Nur die unten gelisteten Dienste werden weitergeleitet – kein offener Proxy.
<<<<<<< HEAD
// Zusätzlich: /cam?url=… für Kamerabilder und -streams (siehe camproxy.mjs).
// Wichtig: Diese Datei importiert camproxy.mjs. Beim Einfügen im Dashboard daher beide
// Dateien anlegen oder (empfohlen) über wrangler.toml / Workers Builds aus dem Repo deployen.

import { handleCam } from './camproxy.mjs';
=======
>>>>>>> origin/main

const ALLOWED_HOSTS = ['api.adsb.lol', 'api.airplanes.live', 'opendata.adsb.fi', 'opensky-network.org', 'api.adsbdb.com', 'api.planespotters.net'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isProxy = url.pathname === '/ping' || url.pathname === '/proxy/ping' || url.searchParams.has('url') && (url.pathname === '/' || url.pathname === '/proxy');
<<<<<<< HEAD
    // Kameras: /cam bzw. /proxy/cam?url=… (Bilder, Videos, HLS – nur Hosts aus der Kameraliste).
    // Die Kameraliste kommt aus den eigenen Assets, sonst von GitHub Pages.
    if (url.pathname === '/cam' || url.pathname === '/proxy/cam') {
      return handleCam(request, {
        selfBase: `${url.origin}${url.pathname}`,
        fetchList: env?.ASSETS ? () => env.ASSETS.fetch(new Request(`${url.origin}/data/cameras.json`)) : undefined,
      });
    }
=======
>>>>>>> origin/main
    // Alles andere: die Seite selbst (dist/), falls der Worker mit wrangler.toml aus dem Repo gebaut wurde
    if (!isProxy && env?.ASSETS) return env.ASSETS.fetch(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname.endsWith('/ping')) return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', ...CORS } });
    let target;
    try { target = new URL(url.searchParams.get('url')); } catch { return new Response('url fehlt', { status: 400, headers: CORS }); }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.includes(target.hostname)) return new Response('Ziel nicht erlaubt', { status: 403, headers: CORS });
    const up = await fetch(target, {
      method: request.method === 'POST' ? 'POST' : 'GET',
      body: request.method === 'POST' ? await request.text() : undefined,
      headers: { 'User-Agent': 'osint-globus/0.2 (cloudflare worker)', Accept: 'application/json', ...(request.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
    });
    const h = new Headers(CORS);
    h.set('Content-Type', up.headers.get('content-type') || 'application/json');
    h.set('Cache-Control', 'no-store');
    return new Response(up.body, { status: up.status, headers: h });
  },
};
