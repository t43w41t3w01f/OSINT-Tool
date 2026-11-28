// Freie Flugdaten-Anbieter (ADS-B), alle ohne API-Schlüssel und direkt aus dem Browser abrufbar.
//
//  - adsb.lol, airplanes.live, adsb.fi: readsb-Format, Abfrage per Umkreis (max. 250 NM),
//    Limit je Anbieter ca. 1 Anfrage/Sekunde. Werden reihum genutzt und fallen gegenseitig aus.
//  - OpenSky Network (anonym): ganze Welt in einer Anfrage, aber nur ca. 400 Credits/Tag
//    pro IP (eine Weltabfrage kostet 4). Deshalb nur für die Globus-Ansicht, alle paar Minuten.

const FT = 0.3048;
const KT = 0.514444;

export const READSB = [
  {
    id: 'adsblol', label: 'adsb.lol', home: 'https://adsb.lol',
    point: (lat, lon, nm) => `https://api.adsb.lol/v2/point/${lat}/${lon}/${nm}`,
    hex: (h) => `https://api.adsb.lol/v2/hex/${h}`,
    callsign: (c) => `https://api.adsb.lol/v2/callsign/${c}`,
    reg: (r) => `https://api.adsb.lol/v2/reg/${r}`,
    mil: () => 'https://api.adsb.lol/v2/mil',
  },
  {
    id: 'airplaneslive', label: 'airplanes.live', home: 'https://airplanes.live',
    point: (lat, lon, nm) => `https://api.airplanes.live/v2/point/${lat}/${lon}/${nm}`,
    hex: (h) => `https://api.airplanes.live/v2/hex/${h}`,
    callsign: (c) => `https://api.airplanes.live/v2/callsign/${c}`,
    reg: (r) => `https://api.airplanes.live/v2/reg/${r}`,
    mil: () => 'https://api.airplanes.live/v2/mil',
  },
  {
    id: 'adsbfi', label: 'adsb.fi', home: 'https://adsb.fi',
    point: (lat, lon, nm) => `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${nm}`,
    hex: (h) => `https://opendata.adsb.fi/api/v2/hex/${h}`,
    callsign: (c) => `https://opendata.adsb.fi/api/v2/callsign/${c}`,
    reg: (r) => `https://opendata.adsb.fi/api/v2/registration/${r}`,
    mil: () => 'https://opendata.adsb.fi/api/v2/mil',
  },
];

/** Große Luftverkehrs-Drehkreuze [lat, lon] – Ersatz, wenn keine Weltabfrage möglich ist. */
export const HUBS = [
  [50.0, 8.6], [51.5, -0.4], [48.9, 2.5], [52.3, 4.8], [40.5, -3.6], [41.8, 12.3], [41.2, 28.8], [55.8, 37.5], [47.4, 8.6],
  [59.6, 17.9], [52.2, 21.0], [37.9, 23.9], [25.2, 55.4], [25.3, 51.6], [28.6, 77.1], [19.1, 72.9], [1.4, 103.9], [13.7, 100.7],
  [22.3, 114.0], [31.2, 121.6], [40.1, 116.6], [35.6, 139.8], [37.5, 126.8], [-33.9, 151.2], [-37.7, 144.8], [-26.1, 28.2],
  [30.1, 31.4], [6.5, 3.3], [-1.3, 36.9], [40.7, -73.8], [41.9, -87.8], [33.6, -84.4], [32.9, -97.0], [39.8, -104.7],
  [34.0, -118.4], [37.6, -122.4], [47.4, -122.3], [25.8, -80.3], [43.7, -79.6], [45.5, -73.7], [19.4, -99.1], [-23.4, -46.5],
  [4.7, -74.1], [-34.8, -58.5], [-12.0, -77.1], [21.3, -157.9], [61.2, -150.0], [64.1, -21.9],
];

export const OPENSKY = {
  id: 'opensky', label: 'OpenSky Network', home: 'https://opensky-network.org',
  all: () => 'https://opensky-network.org/api/states/all?extended=1',
};

/**
 * Schnappschuss für die Web-Version: GitHub Actions (.github/workflows/flights.yml) sammelt alle
 * 2 Minuten OpenSky + adsb.lol + adsb.fi und legt das Ergebnis auf den Zweig "flight-data".
 * Abruf über die GitHub-API (CORS erlaubt, nur 60 s Puffer, 60 Abrufe/h je IP; unveränderte Antworten
 * per ETag/304 zählen nicht). Ersatzweg raw.githubusercontent.com puffert bis zu 5 min.
 */
const REPO = 't43w41t3w01f/OSINT-Tool';
export const SNAPSHOT = {
  id: 'snapshot', label: 'GitHub-Schnappschuss', home: `https://github.com/${REPO}/tree/flight-data`,
  api: `https://api.github.com/repos/${REPO}/contents/flights.json?ref=flight-data`,
  raw: `https://raw.githubusercontent.com/${REPO}/flight-data/flights.json`,
  every: 120, // s – Ziel-Abstand zwischen zwei Schnappschüssen (für den Zähler)
};

/** Holt den Schnappschuss; fällt bei API-Limit (403/429) auf raw.githubusercontent.com zurück. */
let snapApiBlockedUntil = 0;
export async function fetchSnapshot() {
  if (Date.now() > snapApiBlockedUntil) {
    try {
      const res = await fetch(SNAPSHOT.api, { headers: { Accept: 'application/vnd.github.raw' }, cache: 'no-cache', signal: AbortSignal.timeout(30000) });
      if (res.ok) return await res.json();
      if (res.status === 403 || res.status === 429) {
        const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
        snapApiBlockedUntil = reset > Date.now() ? reset : Date.now() + 15 * 60e3;
      } else throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (e.name === 'TimeoutError') throw new Error('Zeitüberschreitung');
      if (!(e instanceof TypeError)) throw e;
    }
  }
  return getJSON(SNAPSHOT.raw, { timeout: 30000 });
}

/** Zeile aus flights.json (fields + ac) → internes Format. */
export function fromSnapshot(row, fields, nowS = Date.now() / 1000) {
  const a = {};
  fields.forEach((f, i) => { if (row[i] !== null && row[i] !== undefined) a[f] = row[i]; });
  if (!a.hex || !Number.isFinite(a.lat) || !Number.isFinite(a.lon)) return null;
  const ground = a.ground === 1;
  const altFt = ground ? 0 : a.altFt ?? null;
  return {
    id: a.hex, hex: a.hex, cs: a.cs, reg: a.reg, type: a.type,
    lat: a.lat, lon: a.lon, altFt, ground, alt: Math.max(0, (altFt || 0) * FT),
    gsKt: a.gsKt, speed: Number.isFinite(a.gsKt) ? a.gsKt * KT : 0,
    heading: a.heading, vr: a.vr, squawk: a.squawk, cat: a.cat, mil: a.mil === 1,
    emergency: a.emergency, country: a.country,
    age: Math.max(0, nowS - (a.fix || nowS)),
    src: a.src,
  };
}

/** Laufzeitstatus je Anbieter (fürs Panel). */
export const status = Object.fromEntries([...READSB, OPENSKY, SNAPSHOT].map((p) => [p.id, {
  label: p.label, home: p.home, state: 'idle', ok: 0, fail: 0, last: null, error: '', blockedUntil: 0, nextFree: 0,
}]));

// ------------------------------------------------------------ Weiterleitung (CORS)
// adsb.lol, adsb.fi, airplanes.live und OpenSky senden keine CORS-Freigabe für fremde Seiten.
// Lokal (start.cmd / npm start) leitet der mitgelieferte Server weiter, auf GitHub Pages ein
// optionaler eigener Cloudflare-Worker (proxy/cloudflare-worker.js). Ohne Weiterleitung wird direkt versucht.
const NEEDS_PROXY = ['api.adsb.lol', 'api.airplanes.live', 'opendata.adsb.fi', 'opensky-network.org'];
export const proxy = { base: null, kind: 'none' }; // kind: none | local | custom

const PROXY_KEY = 'osint.proxy';
export function savedProxy() { try { return localStorage.getItem(PROXY_KEY) || ''; } catch { return ''; } }

/** Ermittelt die Weiterleitung: eigene URL aus den Einstellungen, sonst lokaler Server, sonst keine. */
export async function detectProxy() {
  const custom = savedProxy().trim().replace(/\/+$/, '');
  const tryPing = async (base) => {
    try {
      const r = await fetch(`${base}/ping`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      return r.ok && (await r.json()).ok === true;
    } catch { return false; }
  };
  // Immer unter /proxy ansprechen: Auf einem Worker mit statischen Dateien würde die Wurzel "/" sonst
  // von index.html beantwortet, bevor der Worker-Code läuft.
  const customBase = custom ? custom.replace(/\/proxy$/, '') + '/proxy' : '';
  if (customBase && (await tryPing(customBase))) Object.assign(proxy, { base: customBase, kind: 'custom' });
  else if (await tryPing(new URL('proxy', location.href).href.replace(/\/$/, ''))) Object.assign(proxy, { base: new URL('proxy', location.href).href, kind: 'local' });
  else Object.assign(proxy, { base: null, kind: custom ? 'custom-failed' : 'none' });
  return proxy;
}

export function setProxy(url) {
  try { if (url) localStorage.setItem(PROXY_KEY, url); else localStorage.removeItem(PROXY_KEY); } catch { /* egal */ }
  return detectProxy();
}

function route(url) {
  if (!proxy.base) return url;
  const host = new URL(url).hostname;
  return NEEDS_PROXY.includes(host) ? `${proxy.base}?url=${encodeURIComponent(url)}` : url;
}

export async function getJSON(rawUrl, { timeout = 12000, method = 'GET', body } = {}) {
  const url = route(rawUrl);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctl.signal, method, cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Zeitüberschreitung');
    if (e instanceof TypeError) throw new Error('blockiert/offline (CORS oder Netz)');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Anfrage mit Statusbuchhaltung und Sperre nach Fehlern (exponentiell). */
export async function track(id, fn) {
  const s = status[id];
  s.nextFree = performance.now() + 1100;
  try {
    const r = await fn();
    s.ok++; s.state = 'ok'; s.last = Date.now(); s.error = ''; s.streak = 0;
    return r;
  } catch (e) {
    s.fail++; s.streak = (s.streak || 0) + 1; s.error = e.message;
    s.state = 'error';
    const wait = e.status === 429 ? 60e3 : Math.min(300e3, 5e3 * 2 ** (s.streak - 1));
    s.blockedUntil = performance.now() + wait;
    throw e;
  }
}

export const available = (id) => {
  const s = status[id];
  const now = performance.now();
  return now >= s.blockedUntil && now >= s.nextFree;
};

// ------------------------------------------------------------ Normalisierung

/** readsb-Datensatz → internes Format. */
export function fromReadsb(a, src) {
  const lat = a.lat ?? a.lastPosition?.lat;
  const lon = a.lon ?? a.lastPosition?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const ground = a.alt_baro === 'ground';
  const altFt = ground ? 0 : (Number.isFinite(a.alt_baro) ? a.alt_baro : Number.isFinite(a.alt_geom) ? a.alt_geom : null);
  const hex = String(a.hex || '').toLowerCase();
  const tisb = hex.startsWith('~');
  return {
    id: hex.replace('~', ''),
    hex: hex.replace('~', ''),
    cs: (a.flight || '').trim() || undefined,
    reg: a.r || undefined,
    type: a.t || undefined,
    desc: a.desc || undefined,
    owner: a.ownOp || undefined,
    year: a.year || undefined,
    lat, lon,
    altFt, ground,
    alt: Math.max(0, (altFt || 0) * FT),
    gsKt: Number.isFinite(a.gs) ? a.gs : undefined,
    speed: Number.isFinite(a.gs) ? a.gs * KT : 0,
    heading: a.track ?? a.true_heading ?? a.mag_heading ?? undefined,
    vr: a.baro_rate ?? a.geom_rate ?? undefined,
    squawk: a.squawk || undefined,
    cat: a.category || undefined,
    emergency: a.emergency && a.emergency !== 'none' ? a.emergency : undefined,
    mil: !!(a.dbFlags & 1),
    tisb,
    mach: a.mach, ias: a.ias, tas: a.tas, navAlt: a.nav_altitude_mcp, navHdg: a.nav_heading,
    rssi: a.rssi, messages: a.messages,
    age: Number(a.seen_pos ?? a.seen ?? 0),
    src,
  };
}

const OS_CAT = { 2: 'A1', 3: 'A2', 4: 'A3', 5: 'A4', 6: 'A5', 7: 'A6', 8: 'A7', 9: 'B1', 10: 'B4', 11: 'B6', 14: 'B6', 15: 'B7' };

/** OpenSky-Zustandsvektor → internes Format. */
export function fromOpenSky(s, respTime) {
  const [icao, cs, country, tPos, , lon, lat, baroAlt, onGround, vel, track, vrate, , geoAlt, squawk, , , cat] = s;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const altM = Number.isFinite(baroAlt) ? baroAlt : Number.isFinite(geoAlt) ? geoAlt : null;
  const skew = Math.max(0, Math.min(30, Date.now() / 1000 - respTime));
  return {
    id: icao, hex: icao,
    cs: (cs || '').trim() || undefined,
    country: country || undefined,
    lat, lon,
    ground: !!onGround,
    altFt: onGround ? 0 : altM !== null ? altM / FT : null,
    alt: Math.max(0, altM || 0),
    gsKt: Number.isFinite(vel) ? vel / KT : undefined,
    speed: vel || 0,
    heading: track ?? undefined,
    vr: Number.isFinite(vrate) ? vrate / FT * 60 : undefined,
    squawk: squawk || undefined,
    cat: OS_CAT[cat],
    emergency: squawk === '7700' ? 'general' : squawk === '7600' ? 'nordo' : squawk === '7500' ? 'unlawful' : undefined,
    age: tPos ? respTime - tPos + skew : 0,
    src: 'opensky',
  };
}

export const list = (d) => d?.ac || d?.aircraft || [];
