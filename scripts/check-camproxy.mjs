#!/usr/bin/env node
// Prüft die Kamera-Weiterleitung gegen echte Kameras (im Workflow).
// Erwartet einen laufenden Server (npm run serve) und eine erzeugte data/cameras.json.
// CAM_PROXY_BASE: Basis der Route, z. B. http://localhost:8080/proxy oder https://<worker>.workers.dev
import { readFile } from 'node:fs/promises';

const BASE = (process.env.CAM_PROXY_BASE || 'http://localhost:8080/proxy').replace(/\/+$/, '');
const data = JSON.parse(await readFile(new URL('../data/cameras.json', import.meta.url), 'utf8'));

const pick = (fn, n) => data.cameras.filter(fn).sort(() => Math.random() - 0.5).slice(0, n);
const groups = {
  'HLS-Livestreams': pick((c) => c.type === 'hls', 8),
  'http-Bilder (auf https blockiert)': pick((c) => c.type === 'image' && /^http:/.test(c.url), 8),
  'https-Bilder': pick((c) => c.type === 'image' && /^https:/.test(c.url), 6),
  'MP4-Clips': pick((c) => c.type === 'mp4', 3),
};

async function direct(url) {
  try {
    const r = await fetch(url, { headers: { Origin: 'https://t43w41t3w01f.github.io' }, signal: AbortSignal.timeout(15000) });
    return `${r.status} CORS=${r.headers.get('access-control-allow-origin') || '-'}`;
  } catch (e) { return `ERR ${e.cause?.code || e.message}`; }
}

async function via(url) {
  try {
    const r = await fetch(`${BASE}/cam?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(20000) });
    const type = r.headers.get('content-type') || '';
    let extra = '';
    if (/mpegurl/i.test(type)) {
      const body = await r.text();
      const next = body.split('\n').find((l) => l && !l.startsWith('#'));
      if (next) {
        const r2 = await fetch(next.trim(), { signal: AbortSignal.timeout(20000) });
        const t2 = r2.headers.get('content-type') || '';
        extra = ` → nächste Stufe ${r2.status} ${t2}`;
        if (/mpegurl/i.test(t2)) {
          const seg = (await r2.text()).split('\n').find((l) => l && !l.startsWith('#'));
          if (seg) { const r3 = await fetch(seg.trim(), { signal: AbortSignal.timeout(20000) }); extra += ` → Segment ${r3.status} ${r3.headers.get('content-type')}`; }
        }
      }
    } else {
      await r.arrayBuffer();
    }
    return `${r.status} ${type}${extra}`;
  } catch (e) { return `ERR ${e.message}`; }
}

let ok = 0, total = 0;
for (const [name, cams] of Object.entries(groups)) {
  console.log(`\n### ${name}`);
  for (const c of cams) {
    const [d, p] = await Promise.all([direct(c.url), via(c.url)]);
    total++;
    if (/^2\d\d/.test(p)) ok++;
    console.log(`- [${c.source}] ${c.name.slice(0, 50)}\n    direkt: ${d}\n    Worker: ${p}`);
  }
}
console.log(`\nÜber die Weiterleitung erfolgreich: ${ok}/${total}`);
