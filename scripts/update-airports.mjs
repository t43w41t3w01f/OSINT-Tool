#!/usr/bin/env node
// Lädt die Flughafenliste von OurAirports (Public Domain) und schreibt data/airports.json.
// Enthalten: alle großen Flughäfen + mittlere mit Linienverkehr. Selten nötig (Liste ändert sich kaum).
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv';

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

const res = await fetch(URL);
if (!res.ok) throw new Error(`OurAirports: HTTP ${res.status}`);
const [head, ...rows] = parseCSV(await res.text());
const ix = Object.fromEntries(head.map((h, i) => [h, i]));
const out = [];
for (const r of rows) {
  const type = r[ix.type];
  const sched = r[ix.scheduled_service] === 'yes';
  const large = type === 'large_airport';
  if (!(large || (type === 'medium_airport' && sched))) continue;
  out.push([
    r[ix.icao_code] || r[ix.gps_code] || r[ix.ident],
    r[ix.iata_code] || '',
    r[ix.name],
    r[ix.municipality] || '',
    r[ix.iso_country],
    +Number(r[ix.latitude_deg]).toFixed(4),
    +Number(r[ix.longitude_deg]).toFixed(4),
    large ? 1 : 0,
    r[ix.wikipedia_link] || '',
  ]);
}
out.sort((a, b) => b[7] - a[7]);
const data = {
  generated: new Date().toISOString(),
  source: 'OurAirports (Public Domain) – ourairports.com',
  fields: ['icao', 'iata', 'name', 'city', 'country', 'lat', 'lon', 'large', 'wiki'],
  airports: out,
};
await writeFile(join(ROOT, 'data/airports.json'), JSON.stringify(data));
console.log(`✓ ${out.length} Flughäfen (${out.filter((a) => a[7]).length} groß) → data/airports.json`);
