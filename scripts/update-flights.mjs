#!/usr/bin/env node
// Sammelt einen weltweiten Flugdaten-Schnappschuss für die Web-Version (GitHub Pages).
// Läuft in GitHub Actions: dort kommen die Server an alle Dienste, der Browser auf github.io nicht (CORS).
//
//   node scripts/update-flights.mjs <ausgabe.json> [--opensky]
//
// --opensky: ganze Welt von OpenSky holen (≈ 4 Credits), aber nur wenn der Zwischenspeicher älter als
// 14 min ist (anonym ca. 400 Credits/Tag). Sonst wird der zwischengespeicherte Stand weiterverwendet.
// Zusätzlich jedes Mal: Militär weltweit + 48 Drehkreuze à 250 NM über adsb.lol / adsb.fi
// (liefern Kennzeichen und Typ). Ergebnis: kompakte Datei mit einer Zeile pro Flugzeug.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { READSB, OPENSKY, HUBS, fromReadsb, fromOpenSky, list } from '../src/js/flights/providers.js';

const out = process.argv[2] || 'flights.json';
const useOpenSky = process.argv.includes('--opensky');
const CACHE = join(dirname(out), 'opensky-cache.json');
const UA = 'osint-globus/0.2 (+https://github.com/t43w41t3w01f/OSINT-Tool; github actions)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url, timeout = 30000) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const t0 = Date.now();
const nowS = () => Date.now() / 1000;
const byHex = new Map();
const stats = {};
const put = (it, prio) => {
  if (!it || !Number.isFinite(it.lat) || !Number.isFinite(it.lon)) return;
  it.fix = nowS() - (it.age || 0); // Zeitpunkt der Messung (Unix-Sekunden)
  const old = byHex.get(it.id);
  if (!old || it.fix > old.fix + 1 || prio > old.prio) byHex.set(it.id, { ...old, ...strip(it), prio });
  else byHex.set(it.id, { ...strip(it), ...old }); // ältere Messung: nur fehlende Felder ergänzen
};
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// 1) OpenSky (ganze Welt)
let cacheAge = Infinity;
try { cacheAge = nowS() - JSON.parse(await readFile(CACHE, 'utf8')).time; } catch { /* keiner da */ }
if (useOpenSky && cacheAge > 14 * 60) {
  try {
    const d = await getJSON(OPENSKY.all(), 45000);
    await writeFile(CACHE, JSON.stringify(d));
    stats.opensky = { ok: true, count: d.states?.length || 0, fresh: true };
  } catch (e) {
    stats.opensky = { ok: false, error: e.message };
  }
}
try {
  const d = JSON.parse(await readFile(CACHE, 'utf8'));
  for (const s of d.states || []) put(fromOpenSky(s, d.time), 0);
  stats.opensky = { ...stats.opensky, ok: true, count: d.states?.length || 0, time: d.time };
} catch { /* kein Zwischenstand */ }

// 2) Militär + Drehkreuze reihum über die readsb-Anbieter (jeder max. ~1 Anfrage/s)
const providers = READSB.filter((p) => p.id !== 'airplaneslive'); // sperrt Rechenzentrums-IPs
const jobs = [
  ...providers.map((p) => ({ p, url: p.mil(), kind: 'mil' })),
  ...HUBS.map((h, i) => ({ p: providers[i % providers.length], url: providers[i % providers.length].point(h[0], h[1], 250), kind: 'hub' })),
];
const lastCall = new Map();
await Promise.all(providers.map(async (p) => {
  for (const job of jobs.filter((j) => j.p === p)) {
    const wait = 1100 - (Date.now() - (lastCall.get(p.id) || 0));
    if (wait > 0) await sleep(wait);
    lastCall.set(p.id, Date.now());
    const st = (stats[p.id] ||= { ok: 0, fail: 0 });
    try {
      const d = await getJSON(job.url, 20000);
      for (const a of list(d)) {
        const it = fromReadsb(a, p.id);
        if (it && !it.tisb) put(it, 1);
      }
      st.ok++;
    } catch (e) {
      st.fail++; st.error = e.message;
      if (/429/.test(e.message)) await sleep(5000);
    }
  }
}));

// 3) kompakt schreiben
const FIELDS = ['hex', 'cs', 'reg', 'type', 'lat', 'lon', 'altFt', 'ground', 'gsKt', 'heading', 'vr', 'squawk', 'cat', 'mil', 'fix', 'src', 'country', 'emergency'];
const r = (v, d) => (Number.isFinite(v) ? +v.toFixed(d) : null);
const rows = [...byHex.values()].map((a) => [
  a.hex, a.cs || null, a.reg || null, a.type || null, r(a.lat, 4), r(a.lon, 4),
  a.altFt == null ? null : Math.round(a.altFt), a.ground ? 1 : 0, r(a.gsKt, 0), r(a.heading, 0), r(a.vr, 0),
  a.squawk || null, a.cat || null, a.mil ? 1 : 0, Math.round(a.fix), a.src, a.country || null, a.emergency || null,
]);
const data = { generated: new Date().toISOString(), t: Math.round(nowS()), sources: stats, fields: FIELDS, count: rows.length, ac: rows };
await writeFile(out, JSON.stringify(data));
console.log(`✓ ${rows.length} Flugzeuge in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${out}`, JSON.stringify(stats));
