#!/usr/bin/env node
// Prüft die freien Flugdaten- und Erddaten-Dienste so, wie der Browser sie nutzt (inkl. CORS-Freigabe für GitHub Pages).
// Läuft im GitHub-Workflow und schreibt eine Tabelle in die Zusammenfassung. Schlägt nie fehl.
import { appendFile } from 'node:fs/promises';

const ORIGIN = process.env.CHECK_ORIGIN || 'https://example.github.io';
const UA = 'osint-globus-check/1.0 (+github actions)';
const PROXY = process.env.PROXY_BASE || ''; // z. B. http://localhost:8080/proxy → Abruf über die Weiterleitung
const via = (u) => (PROXY ? `${PROXY}?url=${encodeURIComponent(u)}` : u);
const CHECKS = [
  ['adsb.lol – Umkreis', 'GET', 'https://api.adsb.lol/v2/point/50.03/8.57/100'],
  ['adsb.lol – Militär', 'GET', 'https://api.adsb.lol/v2/mil'],
  ['airplanes.live – Umkreis', 'GET', 'https://api.airplanes.live/v2/point/50.03/8.57/100'],
  ['airplanes.live – Militär', 'GET', 'https://api.airplanes.live/v2/mil'],
  ['adsb.fi – Umkreis', 'GET', 'https://opendata.adsb.fi/api/v2/lat/50.03/lon/8.57/dist/100'],
  ['adsb.fi – Militär', 'GET', 'https://opendata.adsb.fi/api/v2/mil'],
  ['OpenSky – Welt (anonym)', 'GET', 'https://opensky-network.org/api/states/all?extended=1'],
  ['adsbdb – Route', 'GET', 'https://api.adsbdb.com/v0/callsign/DLH400'],
  ['adsbdb – Flugzeug', 'GET', 'https://api.adsbdb.com/v0/aircraft/3C6444'],
  ['planespotters – Foto', 'GET', 'https://api.planespotters.net/pub/photos/hex/3C6444'],
  ['adsb.lol – Routen (POST)', 'POST', 'https://api.adsb.lol/api/0/routeset', { planes: [{ callsign: 'DLH400', lat: 50.03, lng: 8.57 }] }],
];
// Erddaten (Satelliten, Naturereignisse, Wetter) – nur direkt, die laufen nie über die Weiterleitung
const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const EARTH = [
  ['USGS – Erdbeben (Woche)', 'GET', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson'],
  ['NASA EONET – Ereignisse', 'GET', 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=45'],
  ['RainViewer – Radar-Index', 'GET', 'https://api.rainviewer.com/public/weather-maps.json'],
  ...['VIIRS_NOAA20', 'VIIRS_NOAA21', 'VIIRS_SNPP', 'MODIS_Aqua', 'MODIS_Terra'].map((l) =>
    [`NASA GIBS – ${l}`, 'GET', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l}_CorrectedReflectance_TrueColor/default/${y}/GoogleMapsCompatible_Level9/2/1/2.jpg`]),
  ['CelesTrak – Raumstationen', 'GET', 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json'],
];
if (!PROXY) CHECKS.push(...EARTH);
try {
  const rv = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
  const f = rv.radar?.past?.at(-1);
  if (f && !PROXY) CHECKS.push(['RainViewer – Radar-Kachel', 'GET', `${rv.host}${f.path}/256/3/4/2/2/1_1.png`]);
} catch { /* steht dann in der Tabelle */ }

const rows = [];
for (const [name, method, url, body] of CHECKS) {
  const t0 = Date.now();
  let r = { name, status: '–', cors: '–', preflight: '', info: '' };
  try {
    if (method === 'POST') {
      const pf = await fetch(via(url), { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type', 'User-Agent': UA } });
      r.preflight = `${pf.status} ${pf.headers.get('access-control-allow-origin') || 'kein ACAO'} / ${pf.headers.get('access-control-allow-headers') || '-'}`;
    }
    const res = await fetch(via(url), {
      method, headers: { Origin: ORIGIN, 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    });
    r.status = res.status;
    r.cors = res.headers.get('access-control-allow-origin') || 'FEHLT';
    const ctype = res.headers.get('content-type') || '';
    if (/^image\//.test(ctype)) { r.info = `${ctype} ${(await res.arrayBuffer()).byteLength} B`; throw null; }
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      const n = (j.ac || j.aircraft || j.states || j.photos || j.features || j.events || j.radar?.past || (Array.isArray(j) ? j : null))?.length;
      r.info = `${n ?? ''} ${Object.keys(Array.isArray(j) ? j[0] || {} : j).slice(0, 6).join(',')}`.trim();
    } catch { r.info = text.slice(0, 60).replace(/\s+/g, ' '); }
    const rl = ['x-rate-limit-remaining', 'x-ratelimit-remaining'].map((h) => res.headers.get(h)).find(Boolean);
    if (rl) r.info += ` · Rest-Limit ${rl}`;
  } catch (e) {
    if (e) r.info = e.message;
  }
  r.ms = Date.now() - t0;
  rows.push(r);
  console.log(`${r.status}\t${r.cors}\t${r.ms}ms\t${name}\t${r.preflight}\t${r.info}`);
  await new Promise((res) => setTimeout(res, 1200)); // Limits respektieren
}

const md = [
  `### Datendienste ${PROXY ? 'über Weiterleitung (serve.mjs)' : `direkt (Origin ${ORIGIN})`}`, '',
  '| Dienst | HTTP | CORS | Preflight | ms | Info |', '|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.name} | ${r.status} | ${r.cors} | ${r.preflight} | ${r.ms} | ${String(r.info).replace(/\|/g, '/')} |`),
].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n');
