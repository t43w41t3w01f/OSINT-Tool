#!/usr/bin/env node
// Prüft die freien Flug- und Schiffsdaten-Dienste so, wie der Browser sie nutzt (inkl. CORS-Freigabe für GitHub Pages).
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
  ['Digitraffic – Schiffe Ostsee (Änderungen)', 'GET', `https://meri.digitraffic.fi/api/ais/v1/locations?from=${Date.now() - 60000}`],
  ['Digitraffic – Schiffs-Stammdaten', 'GET', `https://meri.digitraffic.fi/api/ais/v1/vessels?from=${Date.now() - 600000}`],
  ['adsb.lol – Routen (POST)', 'POST', 'https://api.adsb.lol/api/0/routeset', { planes: [{ callsign: 'DLH400', lat: 50.03, lng: 8.57 }] }],
];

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
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      const n = (j.ac || j.aircraft || j.states || j.photos || j.features || (Array.isArray(j) ? j : null))?.length;
      r.info = `${n ?? ''} ${Object.keys(Array.isArray(j) ? j[0] || {} : j).slice(0, 6).join(',')}`.trim();
    } catch { r.info = text.slice(0, 60).replace(/\s+/g, ' '); }
    const rl = ['x-rate-limit-remaining', 'x-ratelimit-remaining'].map((h) => res.headers.get(h)).find(Boolean);
    if (rl) r.info += ` · Rest-Limit ${rl}`;
  } catch (e) {
    r.info = e.message;
  }
  r.ms = Date.now() - t0;
  rows.push(r);
  console.log(`${r.status}\t${r.cors}\t${r.ms}ms\t${name}\t${r.preflight}\t${r.info}`);
  await new Promise((res) => setTimeout(res, 1200)); // Limits respektieren
}

const md = [
  `### Flugdaten-Dienste ${PROXY ? `über Weiterleitung ${PROXY.includes('localhost') ? '(serve.mjs)' : '(Worker)'}` : `direkt (Origin ${ORIGIN})`}`, '',
  '| Dienst | HTTP | CORS | Preflight | ms | Info |', '|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.name} | ${r.status} | ${r.cors} | ${r.preflight} | ${r.ms} | ${String(r.info).replace(/\|/g, '/')} |`),
].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n');
