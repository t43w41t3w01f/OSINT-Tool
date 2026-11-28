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

export const OPENSKY = {
  id: 'opensky', label: 'OpenSky Network', home: 'https://opensky-network.org',
  all: () => 'https://opensky-network.org/api/states/all?extended=1',
};

/** Laufzeitstatus je Anbieter (fürs Panel). */
export const status = Object.fromEntries([...READSB, OPENSKY].map((p) => [p.id, {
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
<<<<<<< HEAD
  if (custom && (await tryPing(custom))) Object.assign(proxy, { base: custom, kind: 'custom' });
=======
  // Immer unter /proxy ansprechen: Auf einem Worker mit statischen Dateien würde die Wurzel "/" sonst
  // von index.html beantwortet, bevor der Worker-Code läuft.
  const customBase = custom ? custom.replace(/\/proxy$/, '') + '/proxy' : '';
  if (customBase && (await tryPing(customBase))) Object.assign(proxy, { base: customBase, kind: 'custom' });
>>>>>>> origin/main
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
