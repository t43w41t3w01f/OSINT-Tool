#!/usr/bin/env node
/**
 * Sammelt öffentliche, offiziell freigegebene Kameras aus offenen Datenquellen
 * und schreibt sie normalisiert nach data/cameras.json.
 *
 * Läuft in GitHub Actions (alle 6 Stunden) und lokal mit `npm run update`.
 * Fällt eine Quelle aus, werden die Kameras dieser Quelle aus dem letzten
 * Stand (lokale Datei oder FALLBACK_URL) übernommen, damit nichts verschwindet.
 *
 * Kamera-Format:
 *   { id, name, lat, lon, country, source, type, url, still?, page?, refresh? }
 *   type: "image" (Standbild, wird neu geladen) | "mp4" | "hls" | "youtube" | "iframe" | "sg-lta" | "link"
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'cameras.json');
const CURATED = join(ROOT, 'data', 'curated.json');
const UA = 'osint-globus/0.1 (+https://github.com/t43w41t3w01f/OSINT-Tool)';
const TIMEOUT_MS = 30000;

async function getJson(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, 'Accept': 'application/json', ...headers },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function getText(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, ...headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

/** Führt fn für alle Elemente mit begrenzter Parallelität aus. */
async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const validCoord = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

// ---------------------------------------------------------------- Quellen

const SOURCES = {
  /** Finnland: Fintraffic Digitraffic Wetterkameras (offene Daten, CC BY 4.0) */
  async digitraffic() {
    const data = await getJson('https://tie.digitraffic.fi/api/weathercam/v1/stations', {
      'Digitraffic-User': 'osint-globus',
    });
    const out = [];
    for (const f of data.features || []) {
      const p = f.properties || {};
      const [lon, lat] = f.geometry?.coordinates || [];
      if (!validCoord(lat, lon) || p.collectionStatus === 'REMOVED_PERMANENTLY') continue;
      const presets = (p.presets || []).filter((x) => x.inCollection !== false);
      if (!presets.length) continue;
      const pr = presets[0];
      out.push({
        id: `fi-${pr.id}`,
        name: p.name || pr.id,
        lat, lon, country: 'FI',
        type: 'image',
        url: `https://weathercam.digitraffic.fi/${pr.id}.jpg`,
        refresh: 60,
        page: 'https://www.digitraffic.fi/en/road-traffic/',
      });
    }
    return out;
  },

  /** London: Transport for London JamCams (Open Data) – kurze MP4-Clips */
  async tfl() {
    const data = await getJson('https://api.tfl.gov.uk/Place/Type/JamCam');
    const out = [];
    for (const c of data || []) {
      const props = Object.fromEntries((c.additionalProperties || []).map((a) => [a.key, a.value]));
      if (props.available === 'false') continue;
      if (!validCoord(c.lat, c.lon)) continue;
      out.push({
        id: `tfl-${c.id}`,
        name: c.commonName || c.id,
        lat: c.lat, lon: c.lon, country: 'GB',
        type: props.videoUrl ? 'mp4' : 'image',
        url: props.videoUrl || props.imageUrl,
        still: props.imageUrl,
        refresh: 60,
        page: 'https://tfl.gov.uk/traffic/status/',
      });
    }
    return out.filter((c) => c.url);
  },

  /** Singapur: LTA Verkehrskameras über data.gov.sg – Bild-URLs werden live im Browser aufgelöst */
  async singapore() {
    const data = await getJson('https://api.data.gov.sg/v1/transport/traffic-images');
    const cams = data.items?.[0]?.cameras || [];
    return cams
      .filter((c) => validCoord(c.location?.latitude, c.location?.longitude))
      .map((c) => ({
        id: `sg-${c.camera_id}`,
        name: `LTA Kamera ${c.camera_id}`,
        lat: c.location.latitude, lon: c.location.longitude, country: 'SG',
        type: 'sg-lta',
        url: c.camera_id,
        refresh: 60,
        page: 'https://onemotoring.lta.gov.sg/content/onemotoring/home/driving/traffic_information/traffic-cameras.html',
      }));
  },

  /** New York City: NYC DOT Verkehrskameras (nahezu Echtzeit-Standbilder) */
  async nycdot() {
    const data = await getJson('https://webcams.nyctmc.org/api/cameras');
    return (data || [])
      .filter((c) => c.isOnline !== false && c.isOnline !== 'false')
      .map((c) => ({
        id: `nyc-${c.id}`,
        name: c.name || c.id,
        lat: num(c.latitude), lon: num(c.longitude), country: 'US',
        type: 'image',
        url: c.imageUrl || `https://webcams.nyctmc.org/api/cameras/${c.id}/image`,
        refresh: 3,
        page: 'https://webcams.nyctmc.org/',
      }))
      .filter((c) => validCoord(c.lat, c.lon));
  },

  /** Kalifornien: Caltrans CCTV (12 Distrikte) – teils HLS-Livestreams */
  async caltrans() {
    const out = [];
    const errors = [];
    for (let d = 1; d <= 12; d++) {
      const dd = String(d).padStart(2, '0');
      try {
        const data = await getJson(`https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${dd}.json`);
        for (const row of data.data || []) {
          const c = row.cctv || {};
          if (String(c.inService) !== 'true') continue;
          const loc = c.location || {};
          const lat = num(loc.latitude), lon = num(loc.longitude);
          if (!validCoord(lat, lon)) continue;
          const still = c.imageData?.static?.currentImageURL;
          const hls = c.imageData?.streamingVideoURL;
          const hasHls = hls && /^https?:/.test(hls) && /m3u8/i.test(hls);
          if (!hasHls && !(still && /^https?:/.test(still))) continue;
          out.push({
            id: `ca-${dd}-${c.index ?? out.length}`,
            name: [loc.route, loc.locationName].filter(Boolean).join(' · ') || `Caltrans D${dd}`,
            lat, lon, country: 'US',
            type: hasHls ? 'hls' : 'image',
            url: hasHls ? hls : still,
            still: still || undefined,
            refresh: 60,
            page: 'https://cwwp2.dot.ca.gov/vm/iframemap.htm',
          });
        }
      } catch (e) {
        errors.push(`D${dd}: ${e.message}`);
      }
    }
    if (!out.length) throw new Error(errors.join('; ') || 'keine Daten');
    return out;
  },

  /** Hongkong: Transport Department Verkehrskameras (data.gov.hk, offene Daten) */
  async hongkong() {
    const xml = await getText('https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.xml');
    const tag = (block, name) => (block.match(new RegExp(`<${name}>([^<]*)</${name}>`)) || [])[1]?.trim();
    const out = [];
    for (const block of xml.split(/<image>/).slice(1)) {
      const lat = num(tag(block, 'latitude')), lon = num(tag(block, 'longitude'));
      const key = tag(block, 'key');
      const url = tag(block, 'url') || (key && `https://tdcctv.data.one.gov.hk/${key}.JPG`);
      if (!validCoord(lat, lon) || !url) continue;
      out.push({
        id: `hk-${key}`,
        name: [tag(block, 'district'), tag(block, 'description')].filter(Boolean).join(' · ') || key,
        lat, lon, country: 'HK',
        type: 'image', url, refresh: 120,
        page: 'https://www.td.gov.hk/en/transport_in_hong_kong/its/its_achievements/traffic_snapshot_images/index.html',
      });
    }
    return out;
  },

  /** Neuseeland: Waka Kotahi NZTA Verkehrskameras (trafficnz.info) */
  async newzealand() {
    const data = await getJson('https://trafficnz.info/service/traffic/rest/4/cameras/all');
    // Struktur generisch durchsuchen: Objekte mit Koordinaten und Bild-URL
    const out = [];
    const walk = (o) => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      const lat = num(o.latitude ?? o.lat), lon = num(o.longitude ?? o.lon ?? o.lng);
      let img = o.imageUrl || o.imageURL || o.image || o.url;
      if (validCoord(lat, lon) && typeof img === 'string') {
        if (img.startsWith('/')) img = 'https://trafficnz.info' + img;
        if (/^https?:/.test(img)) {
          out.push({
            id: `nz-${o.id ?? o.name ?? out.length}`,
            name: [o.region?.name || o.region, o.name || o.description].filter((x) => typeof x === 'string').join(' · ') || `NZTA ${o.id}`,
            lat, lon, country: 'NZ',
            type: 'image', url: img, refresh: 60,
            page: 'https://www.journeys.nzta.govt.nz/traffic-cameras',
          });
        }
        return;
      }
      Object.values(o).forEach(walk);
    };
    walk(data);
    return out;
  },

  /**
   * Weltweit: Windy Webcams API v3 (kostenloser Schlüssel nötig, liegt nur als
   * GitHub-Secret WINDY_API_KEY vor und landet nie im Browser).
   */
  async windy() {
    const key = process.env.WINDY_API_KEY;
    if (!key) {
      console.log('  windy: kein WINDY_API_KEY gesetzt, Quelle übersprungen (optional)');
      return [];
    }
    const H = { 'x-windy-api-key': key };
    const base = 'https://api.windy.com/webcams/api/v3';
    const countries = await getJson(`${base}/countries?lang=de`, H);
    const codes = (Array.isArray(countries) ? countries : countries.countries || []).map((c) => c.code).filter(Boolean);
    if (!codes.length) throw new Error('keine Länderliste');
    const out = [];
    const seen = new Set();
    await pool(codes, 4, async (cc) => {
      for (let offset = 0; offset < 1000; offset += 50) {
        let data;
        try {
          data = await getJson(`${base}/webcams?lang=de&limit=50&offset=${offset}&countries=${cc}&include=location,player,urls`, H);
        } catch {
          break;
        }
        const cams = data.webcams || [];
        for (const w of cams) {
          const l = w.location || {};
          const lat = num(l.latitude), lon = num(l.longitude);
          if (!validCoord(lat, lon) || seen.has(w.webcamId) || (w.status && w.status !== 'active')) continue;
          seen.add(w.webcamId);
          const player = w.player?.live || w.player?.day;
          const page = w.urls?.detail || `https://www.windy.com/webcams/${w.webcamId}`;
          out.push({
            id: `windy-${w.webcamId}`,
            name: [l.city, w.title].filter(Boolean).join(' · ') || String(w.webcamId),
            lat, lon, country: l.country_code || cc,
            type: player ? 'iframe' : 'link',
            url: player || page,
            page,
          });
        }
        if (cams.length < 50 || offset + 50 >= (data.total ?? 0)) break;
      }
    });
    return out;
  },

  /** Deutschland: Autobahn GmbH des Bundes – Webcams (verkehr.autobahn.de) */
  async autobahn() {
    const { roads = [] } = await getJson('https://verkehr.autobahn.de/o/autobahn/');
    const out = [];
    const seen = new Set();
    for (const road of roads) {
      try {
        const data = await getJson(`https://verkehr.autobahn.de/o/autobahn/${encodeURIComponent(road.trim())}/services/webcam`);
        for (const w of data.webcam || []) {
          const lat = num(w.coordinate?.lat), lon = num(w.coordinate?.long);
          if (!validCoord(lat, lon) || seen.has(w.identifier)) continue;
          seen.add(w.identifier);
          const img = w.imageurl && /^https?:/.test(w.imageurl) ? w.imageurl : null;
          const link = w.linkurl && /^https?:/.test(w.linkurl) ? w.linkurl : null;
          if (!img && !link) continue;
          out.push({
            id: `de-${w.identifier}`,
            name: [road.trim(), w.title, w.subtitle].filter(Boolean).join(' · '),
            lat, lon, country: 'DE',
            type: img ? 'image' : 'link',
            url: img || link,
            refresh: 60,
            page: link || 'https://verkehr.autobahn.de/',
          });
        }
      } catch {
        /* einzelne Autobahn ohne Webcams/Fehler ignorieren */
      }
    }
    return out;
  },
};

export const SOURCE_META = {
  digitraffic: { label: 'Finnland · Digitraffic', license: 'CC BY 4.0 Fintraffic' },
  tfl: { label: 'London · TfL JamCams', license: 'TfL Open Data' },
  singapore: { label: 'Singapur · LTA', license: 'Singapore Open Data Licence' },
  nycdot: { label: 'New York · NYC DOT', license: 'NYC DOT' },
  caltrans: { label: 'Kalifornien · Caltrans', license: 'Caltrans' },
  autobahn: { label: 'Deutschland · Autobahn GmbH', license: 'Autobahn GmbH des Bundes' },
  hongkong: { label: 'Hongkong · Transport Dept.', license: 'DATA.GOV.HK' },
  newzealand: { label: 'Neuseeland · NZTA', license: 'Waka Kotahi NZTA' },
  windy: { label: 'Weltweit · Windy Webcams', license: 'Windy.com Webcams' },
  curated: { label: 'Kuratiert · Livestreams', license: 'jeweilige Betreiber' },
};

// ---------------------------------------------------------------- Ablauf

async function loadPrevious() {
  try {
    return JSON.parse(await readFile(OUT, 'utf8'));
  } catch {
    /* keine lokale Datei */
  }
  if (process.env.FALLBACK_URL) {
    try {
      return await getJson(process.env.FALLBACK_URL);
    } catch (e) {
      console.warn(`! Fallback nicht ladbar: ${e.message}`);
    }
  }
  return null;
}

async function loadCurated() {
  try {
    const raw = JSON.parse(await readFile(CURATED, 'utf8'));
    return (raw.cameras || [])
      .filter((c) => validCoord(c.lat, c.lon) && c.url && c.type)
      .map((c) => ({ ...c, id: c.id || `cur-${c.name}`, source: 'curated' }));
  } catch (e) {
    console.warn(`! curated.json nicht lesbar: ${e.message}`);
    return [];
  }
}

async function main() {
  const only = process.argv.slice(2);
  const prev = await loadPrevious();
  const prevBySource = {};
  for (const c of prev?.cameras || []) (prevBySource[c.source] ||= []).push(c);

  const sources = {};
  let cameras = [];
  const names = Object.keys(SOURCES).filter((n) => !only.length || only.includes(n));

  await Promise.all(
    names.map(async (name) => {
      const t0 = Date.now();
      try {
        const list = (await SOURCES[name]()).map((c) => ({ ...c, source: name }));
        // Leere Antwort nur dann als Fehler werten, wenn es vorher Kameras gab
        if (!list.length && prevBySource[name]?.length) throw new Error('0 Kameras geliefert');
        sources[name] = { ...SOURCE_META[name], status: 'ok', count: list.length, updated: new Date().toISOString() };
        cameras.push(...list);
        console.log(`✓ ${name.padEnd(12)} ${String(list.length).padStart(5)} Kameras  (${Date.now() - t0} ms)`);
      } catch (e) {
        const old = prevBySource[name] || [];
        const prevMeta = prev?.sources?.[name];
        sources[name] = {
          ...SOURCE_META[name],
          status: old.length ? 'stale' : 'error',
          count: old.length,
          error: String(e.message || e),
          updated: prevMeta?.updated || null,
        };
        cameras.push(...old);
        console.warn(`✗ ${name.padEnd(12)} Fehler: ${e.message} → ${old.length} alte Einträge übernommen`);
      }
    }),
  );

  const curated = await loadCurated();
  cameras.push(...curated);
  sources.curated = { ...SOURCE_META.curated, status: 'ok', count: curated.length, updated: new Date().toISOString() };

  // Doppelte IDs entfernen, Koordinaten runden (kleinere Datei)
  const seen = new Set();
  cameras = cameras
    .filter((c) => (seen.has(c.id) ? false : seen.add(c.id)))
    .map((c) => ({ ...c, lat: Math.round(c.lat * 1e5) / 1e5, lon: Math.round(c.lon * 1e5) / 1e5 }));

  const result = { generated: new Date().toISOString(), count: cameras.length, sources, cameras };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(result));
  console.log(`→ ${cameras.length} Kameras in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
