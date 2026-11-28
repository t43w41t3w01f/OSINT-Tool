#!/usr/bin/env node
// Prüft nach und nach, welche Kameras nicht mehr antworten, und schreibt
//   data/camhealth.json        – kleine Liste der Offline-Kameras (lädt der Browser)
//   data/camhealth-state.json  – Prüfstand aller Kameras (nur für den nächsten Lauf)
// Pro Lauf wird nur ein Teil geprüft (Zeitbudget), zuerst die am längsten ungeprüften.
// Bei 4 Läufen am Tag ist so jede Kamera etwa alle 1–2 Tage einmal dran.
// "Offline" erst nach 2 Fehlschlägen hintereinander (404/410/DNS) bzw. 3 bei anderen Fehlern,
// damit ein kurzer Aussetzer oder eine Sperre gegen Rechenzentren keine Kamera versteckt.
import { readFile, writeFile } from 'node:fs/promises';
import { UA } from './lib.mjs';

const DIR = new URL('../data/', import.meta.url);
const BUDGET_MS = Number(process.env.HEALTH_BUDGET_S || 240) * 1000;
const CONCURRENCY = Number(process.env.HEALTH_CONCURRENCY || 48);
const TIMEOUT = 9000;
const CHECKABLE = new Set(['image', 'mp4', 'hls', 'link']);
const PER_HOST = 4; // höchstens so viele gleichzeitige Abrufe je Server (Betreiber schonen)
const hostOf = (c) => { try { return new URL(c.type === 'link' ? c.url || c.page : c.url).hostname; } catch { return ''; } };

const readJson = async (name) => { try { return JSON.parse(await readFile(new URL(name, DIR), 'utf8')); } catch { return null; } };

async function previousState() {
  const local = await readJson('camhealth-state.json');
  if (local) return local;
  if (process.env.FALLBACK_HEALTH_URL) {
    try {
      const r = await fetch(process.env.FALLBACK_HEALTH_URL, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
    } catch { /* erster Lauf */ }
  }
  return { h: {} };
}

/** Ergebnis: 'ok' | HTTP-Status als Zahl | 'dns' | 'conn' | 'timeout' | 'type' */
async function probe(cam) {
  const url = cam.type === 'link' ? cam.url || cam.page : cam.url;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Range: 'bytes=0-2047', Accept: '*/*' },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    const type = r.headers.get('content-type') || '';
    ctrl.abort(); // Inhalt wird nicht gebraucht
    if (r.status >= 400) return r.status;
    // Bildkamera, die statt eines Bildes eine Webseite liefert (meist Fehlerseite)
    if (cam.type === 'image' && /text\/html/i.test(type)) return 'type';
    return 'ok';
  } catch (e) {
    const c = e.cause?.code || '';
    if (e.name === 'AbortError') return 'timeout';
    if (/ENOTFOUND/.test(c)) return 'dns';      // Server existiert nicht (mehr)
    if (/EAI_AGAIN/.test(c)) return 'dns-temp'; // Namensauflösung überlastet → nur vorübergehend
    return 'conn';
  } finally {
    clearTimeout(t);
  }
}

const hard = (res) => res === 404 || res === 410 || res === 'dns';

async function main() {
  const data = await readJson('cameras.json');
  const cams = (data?.cameras || []).filter((c) => CHECKABLE.has(c.type) && /^https?:/i.test(c.url || c.page || ''));
  const state = await previousState();
  const h = {};
  for (const c of cams) h[c.id] = state.h?.[c.id] || [0, 0, null]; // [geprüft (Minuten seit 1970), Fehler in Folge, letztes Ergebnis]
  const queue = cams.slice().sort((a, b) => h[a.id][0] - h[b.id][0]);

  const start = Date.now();
  let i = 0, checked = 0;
  const stats = {};
  const hosts = {};
  const busy = new Map();
  /** Nächste Kamera, deren Server gerade nicht ausgelastet ist (sucht ein Stück voraus). */
  const next = () => {
    for (let j = i; j < Math.min(queue.length, i + 400); j++) {
      const h = hostOf(queue[j]);
      if ((busy.get(h) || 0) < PER_HOST) {
        [queue[i], queue[j]] = [queue[j], queue[i]];
        busy.set(h, (busy.get(h) || 0) + 1);
        return { cam: queue[i++], h };
      }
    }
    return null;
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < queue.length && Date.now() - start < BUDGET_MS) {
      const n = next();
      if (!n) { await new Promise((r) => setTimeout(r, 50)); continue; }
      const { cam, h: host } = n;
      const res = await probe(cam);
      busy.set(host, busy.get(host) - 1);
      const prev = h[cam.id];
      h[cam.id] = [Math.round(Date.now() / 60000), res === 'ok' ? 0 : prev[1] + 1, res];
      stats[res] = (stats[res] || 0) + 1;
      if (res !== 'ok') { const k = `${res} ${host}`; hosts[k] = (hosts[k] || 0) + 1; }
      checked++;
    }
  }));

  const dead = cams.filter((c) => {
    const [, fails, res] = h[c.id];
    return (fails >= 2 && hard(res)) || fails >= 3;
  }).map((c) => c.id);
  const everChecked = Object.values(h).filter((x) => x[0] > 0).length;

  await writeFile(new URL('camhealth-state.json', DIR), JSON.stringify({ generated: new Date().toISOString(), h }));
  await writeFile(new URL('camhealth.json', DIR), JSON.stringify({
    generated: new Date().toISOString(),
    total: cams.length,
    checked: everChecked,
    dead,
  }));
  const s = ((Date.now() - start) / 1000).toFixed(0);
  console.log(`### Kamera-Prüfung\n\nIn diesem Lauf geprüft: ${checked} in ${s} s · insgesamt schon geprüft: ${everChecked}/${cams.length} · offline: ${dead.length}\n\nErgebnisse: ${JSON.stringify(stats)}\n\nHäufigste Fehler je Server: ${Object.entries(hosts).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${k}: ${v}`).join(' · ')}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
