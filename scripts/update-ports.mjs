#!/usr/bin/env node
// Lädt Häfen aus zwei offenen Quellen und schreibt data/ports.json. Selten nötig (ändert sich kaum).
//  - Natural Earth "ports" (Public Domain): ~1.100 wichtige Seehäfen → immer sichtbar
//  - UN/LOCODE (UNECE, frei nutzbar) über datasets/un-locode: alle Orte mit Funktion "Hafen"
//    und Koordinaten → kleinere Häfen, erst beim Heranzoomen sichtbar
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_ports.geojson';
const LOCODE = 'https://raw.githubusercontent.com/datasets/un-locode/main/data/code-list.csv';

function parseCSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** "5333N 00958E" → [53.55, 9.9667] */
function coord(s) {
  const m = /^(\d{2})(\d{2})([NS])\s+(\d{3})(\d{2})([EW])$/.exec(String(s).trim());
  if (!m) return null;
  const lat = (+m[1] + +m[2] / 60) * (m[3] === 'S' ? -1 : 1);
  const lon = (+m[4] + +m[5] / 60) * (m[6] === 'W' ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

const km = (a, b) => {
  const r = Math.PI / 180;
  const x = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
};

const get = async (u) => {
  const r = await fetch(u, { headers: { 'User-Agent': 'osint-globus/0.3 (+github actions)' } });
  if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
  return r.text();
};

const ne = JSON.parse(await get(NE)).features;
const [head, ...rows] = parseCSV(await get(LOCODE));
const ix = Object.fromEntries(head.map((h, i) => [h, i]));

// UN/LOCODE: Funktion an Stelle 1 = Hafen; Status XX = als ungültig markiert
const lo = [];
for (const r of rows) {
  if ((r[ix.Function] || '')[0] !== '1' || r[ix.Status] === 'XX') continue;
  const c = coord(r[ix.Coordinates]);
  if (!c) continue;
  lo.push({ name: r[ix.Name], country: r[ix.Country], code: `${r[ix.Country]}${r[ix.Location]}`, lat: c[0], lon: c[1] });
}

// Grobes Raster für schnelle Umkreissuche
const grid = new Map();
const cell = (lat, lon) => `${Math.floor(lat)},${Math.floor(lon)}`;
for (const p of lo) {
  const k = cell(p.lat, p.lon);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(p);
}
const near = (lat, lon) => {
  const out = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get(cell(lat + i, lon + j)) || []));
  return out;
};

const out = [];
const used = new Set();
for (const f of ne) {
  const [lon, lat] = f.geometry.coordinates;
  // passenden LOCODE-Eintrag suchen: gleicher Name bevorzugt, sonst nächster innerhalb 25 km
  const cands = near(lat, lon).map((p) => ({ p, d: km([lat, lon], [p.lat, p.lon]) })).filter((x) => x.d < 25);
  const name = f.properties.name || '';
  const best = cands.find((x) => x.p.name.toLowerCase() === name.toLowerCase()) || cands.sort((a, b) => a.d - b.d)[0];
  if (best) used.add(best.p.code);
  out.push([name || best?.p.name || 'Hafen', best?.p.country || '', best?.p.code || '', +lat.toFixed(4), +lon.toFixed(4), 1, f.properties.website || '']);
}
const bigPts = out.map((r) => [r[3], r[4]]);
for (const p of lo) {
  if (used.has(p.code)) continue;
  if (near(p.lat, p.lon).length && bigPts.some((b) => Math.abs(b[0] - p.lat) < 0.1 && Math.abs(b[1] - p.lon) < 0.15 && km(b, [p.lat, p.lon]) < 4)) continue;
  out.push([p.name, p.country, p.code, +p.lat.toFixed(4), +p.lon.toFixed(4), 0, '']);
}

const data = {
  generated: new Date().toISOString(),
  source: 'Natural Earth (Public Domain) · UN/LOCODE (UNECE) via github.com/datasets/un-locode',
  fields: ['name', 'country', 'locode', 'lat', 'lon', 'large', 'web'],
  ports: out,
};
await writeFile(join(ROOT, 'data/ports.json'), JSON.stringify(data));
console.log(`✓ ${out.length} Häfen (${out.filter((p) => p[5]).length} groß) → data/ports.json`);
