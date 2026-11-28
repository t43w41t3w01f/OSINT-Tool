#!/usr/bin/env node
// Baut die statische Seite nach dist/ (für GitHub Pages, lokalen Start und späteres Desktop-Paket).
import { cp, rm, mkdir, access, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const exists = (p) => access(p).then(() => true, () => false);

await rm(DIST, { recursive: true, force: true });
await mkdir(join(DIST, 'lib'), { recursive: true });
await cp(join(ROOT, 'src'), DIST, { recursive: true });
await cp(join(ROOT, 'data'), join(DIST, 'data'), { recursive: true });
await cp(join(ROOT, 'node_modules/cesium/Build/Cesium'), join(DIST, 'lib/cesium'), { recursive: true });
await cp(join(ROOT, 'node_modules/hls.js/dist/hls.min.js'), join(DIST, 'lib/hls.min.js'));

if (!(await exists(join(DIST, 'data/cameras.json')))) {
  console.warn('! data/cameras.json fehlt – erst `npm run update` ausführen. Es wird eine leere Liste ausgeliefert.');
  await writeFile(join(DIST, 'data/cameras.json'), JSON.stringify({ generated: null, count: 0, sources: {}, cameras: [] }));
}
await writeFile(join(DIST, '.nojekyll'), '');
console.log('✓ Build fertig: dist/');
