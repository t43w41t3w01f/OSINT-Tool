#!/usr/bin/env node
// Lädt Bahndaten (OMM) aller aktiven Satelliten von CelesTrak und schreibt data/satellites.json.
// Die Position wird erst im Browser berechnet (satellite.js, SGP4), daher reicht eine Aktualisierung alle 6 h.
// CelesTrak bittet darum, dieselben Daten höchstens alle 2 h abzurufen – der Workflow läuft alle 6 h.
// Schlägt der Abruf fehl, bleibt der letzte veröffentlichte Stand (FALLBACK_SAT_URL) erhalten.
import { writeFile, readFile } from 'node:fs/promises';
import { getJson } from './lib.mjs';

const OUT = new URL('../data/satellites.json', import.meta.url);
const BASE = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=json&GROUP=';
// Reihenfolge = Vorrang bei der Einordnung
const GROUPS = [
  ['stations', 'station'],
  ['gnss', 'gnss'],
  ['weather', 'weather'],
  ['science', 'science'],
  ['active', null],
];
const FIELDS = ['EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'];

function categorize(name, fromGroup) {
  if (fromGroup) return fromGroup;
  if (/^STARLINK/i.test(name)) return 'starlink';
  if (/^ONEWEB/i.test(name)) return 'oneweb';
  return 'other';
}

async function previous() {
  try { return JSON.parse(await readFile(OUT, 'utf8')); } catch { /* keine lokale Datei */ }
  if (process.env.FALLBACK_SAT_URL) {
    try { return await getJson(process.env.FALLBACK_SAT_URL); } catch (e) { console.warn(`Alter Stand nicht ladbar: ${e.message}`); }
  }
  return null;
}

async function main() {
  const cat = new Map(); // NORAD → Kategorie
  const all = new Map(); // NORAD → OMM
  const errors = [];
  for (const [group, label] of GROUPS) {
    try {
      let list;
      for (let attempt = 1; ; attempt++) {
        try { list = await getJson(BASE + group, {}, { timeout: 60000 }); break; } catch (e) {
          const why = e.cause?.code || e.cause?.message || e.message;
          if (attempt >= (errors.length ? 1 : 3)) throw new Error(why); // nach einem Totalausfall nicht ewig warten
          console.warn(`CelesTrak ${group}: Versuch ${attempt} fehlgeschlagen (${why}), neuer Versuch in 20 s`);
          await new Promise((r) => setTimeout(r, 20000));
        }
      }
      if (!Array.isArray(list)) throw new Error('keine Liste');
      for (const o of list) {
        all.set(o.NORAD_CAT_ID, o);
        if (!cat.has(o.NORAD_CAT_ID) && label) cat.set(o.NORAD_CAT_ID, label);
      }
      console.log(`CelesTrak ${group}: ${list.length}`);
    } catch (e) {
      errors.push(`${group}: ${e.message}`);
      console.warn(`CelesTrak ${group} fehlgeschlagen: ${e.message}`);
    }
  }

  if (all.size < 1000) {
    const prev = await previous();
    if (prev?.sats?.length) {
      prev.status = 'stale';
      prev.error = errors.join('; ');
      await writeFile(OUT, JSON.stringify(prev));
      console.warn(`Nur ${all.size} Satelliten geladen – alter Stand (${prev.sats.length}) bleibt.`);
      return;
    }
    if (!all.size) {
      await writeFile(OUT, JSON.stringify({ generated: null, status: 'error', error: errors.join('; '), fields: FIELDS, sats: [] }));
      console.warn('Keine Satellitendaten.');
      return;
    }
  }

  // Kompakt: [Name, NORAD, COSPAR-ID, Kategorie, ...FIELDS]
  const sats = [...all.values()].map((o) => [
    o.OBJECT_NAME, o.NORAD_CAT_ID, o.OBJECT_ID, categorize(o.OBJECT_NAME, cat.get(o.NORAD_CAT_ID)),
    ...FIELDS.map((f) => (f === 'EPOCH' ? o[f] : Number(o[f]))),
  ]);
  const counts = {};
  sats.forEach((s) => (counts[s[3]] = (counts[s[3]] || 0) + 1));
  await writeFile(OUT, JSON.stringify({
    generated: new Date().toISOString(),
    status: errors.length ? 'partial' : 'ok',
    error: errors.join('; ') || undefined,
    source: 'CelesTrak (celestrak.org)',
    fields: FIELDS,
    counts,
    sats,
  }));
  console.log(`✓ ${sats.length} Satelliten → data/satellites.json`, counts);
}

main().catch((e) => { console.error(e); process.exit(1); });
