// Zusatzinfos zu einem Flugzeug: Route, Halter, Foto, Registrierungsland.
// Alle Dienste kostenlos und ohne Schlüssel; Ergebnisse werden im Speicher gecacht.
import { getJSON } from './providers.js';

const cache = new Map();
const once = (key, fn) => {
  if (!cache.has(key)) cache.set(key, fn().catch((e) => { setTimeout(() => cache.delete(key), 60e3); throw e; }));
  return cache.get(key);
};

const ap = (a) => a && ({
  iata: a.iata_code || a.iata, icao: a.icao_code || a.icao, name: a.name,
  city: a.municipality || a.location, country: a.country_name || a.countryiso2,
  lat: Number(a.latitude ?? a.lat), lon: Number(a.longitude ?? a.lon),
});

/** Route über adsbdb.com, ersatzweise adsb.lol routeset. → { origin, destination, airline } | null */
export function route(callsign, lat, lon) {
  const cs = String(callsign || '').trim().toUpperCase();
  if (!cs) return Promise.resolve(null);
  return once('route:' + cs, async () => {
    try {
      const d = await getJSON(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`, { timeout: 8000 });
      const r = d?.response?.flightroute;
      if (r) return { origin: ap(r.origin), destination: ap(r.destination), airline: r.airline?.name, src: 'adsbdb.com' };
    } catch { /* Ersatzquelle versuchen */ }
    const d = await getJSON('https://api.adsb.lol/api/0/routeset', {
      method: 'POST', timeout: 8000, body: { planes: [{ callsign: cs, lat: lat || 0, lng: lon || 0 }] },
    });
    const r = Array.isArray(d) ? d[0] : null;
    if (!r || !r._airports?.length || r.plausible === 0) return null;
    return { origin: ap(r._airports[0]), destination: ap(r._airports[r._airports.length - 1]), airline: r.airline_code, src: 'adsb.lol' };
  });
}

/** Mehrere Routen auf einmal (für die Flughafen-Ansicht). → Map callsign → { from, to } */
export async function routesBatch(planes) {
  const todo = planes.filter((p) => p.cs).slice(0, 100);
  if (!todo.length) return new Map();
  const d = await getJSON('https://api.adsb.lol/api/0/routeset', {
    method: 'POST', timeout: 10000, body: { planes: todo.map((p) => ({ callsign: p.cs, lat: p.lat, lng: p.lon })) },
  });
  const out = new Map();
  for (const r of Array.isArray(d) ? d : []) {
    if (!r?._airports?.length) continue;
    out.set(r.callsign, { from: ap(r._airports[0]), to: ap(r._airports[r._airports.length - 1]) });
  }
  return out;
}

/** Stammdaten über adsbdb.com → { type, manufacturer, reg, owner, ownerCountry, photo } */
export function aircraft(hex) {
  return once('ac:' + hex, async () => {
    const d = await getJSON(`https://api.adsbdb.com/v0/aircraft/${hex}`, { timeout: 8000 });
    const a = d?.response?.aircraft;
    if (!a) return null;
    return {
      type: a.type, icaoType: a.icao_type, manufacturer: a.manufacturer, reg: a.registration,
      owner: a.registered_owner, ownerCountry: a.registered_owner_country_name,
      photo: a.url_photo_thumbnail || a.url_photo, photoLink: a.url_photo,
    };
  });
}

/** Foto über planespotters.net (Fotograf und Link müssen angezeigt werden). */
export function photo(hex) {
  return once('ph:' + hex, async () => {
    const d = await getJSON(`https://api.planespotters.net/pub/photos/hex/${hex}`, { timeout: 8000 });
    const p = d?.photos?.[0];
    if (!p) return null;
    return { src: p.thumbnail_large?.src || p.thumbnail?.src, link: p.link, by: p.photographer };
  });
}

/** Flugzeug weltweit per Rufzeichen, Kennzeichen oder Hex suchen (readsb-Anbieter). */
export async function findAircraft(q, providers, fromReadsb, listOf) {
  const t = q.trim().toUpperCase().replace(/\s+/g, '');
  const kinds = /^[0-9A-F]{6}$/.test(t) ? ['hex', 'callsign', 'reg'] : t.includes('-') ? ['reg', 'callsign'] : ['callsign', 'reg'];
  for (const p of providers) {
    for (const k of kinds) {
      try {
        const d = await getJSON(p[k](k === 'hex' ? t.toLowerCase() : t), { timeout: 8000 });
        const found = listOf(d).map((a) => fromReadsb(a, p.id)).filter(Boolean);
        if (found.length) return found;
      } catch { /* nächster Anbieter */ }
    }
  }
  return [];
}

// ------------------------------------------------------------ Registrierungsland aus ICAO-Adresse
// Auszug der ICAO-Adressblöcke (Annex 10, Bd. III). [start, ende, ISO-Code, Name]
const BLOCKS = [
  [0x008000, 0x00ffff, 'ZA', 'Südafrika'], [0x010000, 0x017fff, 'EG', 'Ägypten'], [0x020000, 0x027fff, 'MA', 'Marokko'],
  [0x064000, 0x064fff, 'NG', 'Nigeria'], [0x06a000, 0x06a3ff, 'QA', 'Katar'], [0x0a0000, 0x0a7fff, 'DZ', 'Algerien'],
  [0x0ac000, 0x0acfff, 'CO', 'Kolumbien'], [0x0d0000, 0x0d7fff, 'MX', 'Mexiko'],
  [0x100000, 0x1fffff, 'RU', 'Russland'], [0x300000, 0x33ffff, 'IT', 'Italien'], [0x340000, 0x37ffff, 'ES', 'Spanien'],
  [0x380000, 0x3bffff, 'FR', 'Frankreich'], [0x3c0000, 0x3fffff, 'DE', 'Deutschland'], [0x400000, 0x43ffff, 'GB', 'Vereinigtes Königreich'],
  [0x440000, 0x447fff, 'AT', 'Österreich'], [0x448000, 0x44ffff, 'BE', 'Belgien'], [0x450000, 0x457fff, 'BG', 'Bulgarien'],
  [0x458000, 0x45ffff, 'DK', 'Dänemark'], [0x460000, 0x467fff, 'FI', 'Finnland'], [0x468000, 0x46ffff, 'GR', 'Griechenland'],
  [0x470000, 0x477fff, 'HU', 'Ungarn'], [0x478000, 0x47ffff, 'NO', 'Norwegen'], [0x480000, 0x487fff, 'NL', 'Niederlande'],
  [0x488000, 0x48ffff, 'PL', 'Polen'], [0x490000, 0x497fff, 'PT', 'Portugal'], [0x498000, 0x49ffff, 'CZ', 'Tschechien'],
  [0x4a0000, 0x4a7fff, 'RO', 'Rumänien'], [0x4a8000, 0x4affff, 'SE', 'Schweden'], [0x4b0000, 0x4b7fff, 'CH', 'Schweiz'],
  [0x4b8000, 0x4bffff, 'TR', 'Türkei'], [0x4c0000, 0x4c7fff, 'RS', 'Serbien'], [0x4c8000, 0x4c83ff, 'CY', 'Zypern'],
  [0x4ca000, 0x4cafff, 'IE', 'Irland'], [0x4cc000, 0x4ccfff, 'IS', 'Island'], [0x4d0000, 0x4d03ff, 'LU', 'Luxemburg'],
  [0x4d2000, 0x4d23ff, 'MT', 'Malta'], [0x501c00, 0x501fff, 'HR', 'Kroatien'], [0x502c00, 0x502fff, 'LV', 'Lettland'],
  [0x503c00, 0x503fff, 'LT', 'Litauen'], [0x505c00, 0x505fff, 'SK', 'Slowakei'], [0x506c00, 0x506fff, 'SI', 'Slowenien'],
  [0x508000, 0x50ffff, 'UA', 'Ukraine'], [0x510000, 0x5103ff, 'BY', 'Belarus'], [0x511000, 0x5113ff, 'EE', 'Estland'],
  [0x700000, 0x700fff, 'AF', 'Afghanistan'], [0x710000, 0x717fff, 'SA', 'Saudi-Arabien'], [0x718000, 0x71ffff, 'KR', 'Südkorea'],
  [0x728000, 0x72ffff, 'IQ', 'Irak'], [0x730000, 0x737fff, 'IR', 'Iran'], [0x738000, 0x73ffff, 'IL', 'Israel'],
  [0x740000, 0x747fff, 'JO', 'Jordanien'], [0x750000, 0x757fff, 'MY', 'Malaysia'], [0x758000, 0x75ffff, 'PH', 'Philippinen'],
  [0x760000, 0x767fff, 'PK', 'Pakistan'], [0x768000, 0x76ffff, 'SG', 'Singapur'], [0x770000, 0x777fff, 'LK', 'Sri Lanka'],
  [0x778000, 0x77ffff, 'SY', 'Syrien'], [0x780000, 0x7bffff, 'CN', 'China'], [0x7c0000, 0x7fffff, 'AU', 'Australien'],
  [0x800000, 0x83ffff, 'IN', 'Indien'], [0x840000, 0x87ffff, 'JP', 'Japan'], [0x880000, 0x887fff, 'TH', 'Thailand'],
  [0x888000, 0x88ffff, 'VN', 'Vietnam'], [0x896000, 0x896fff, 'AE', 'Vereinigte Arabische Emirate'], [0x899000, 0x8993ff, 'TW', 'Taiwan'],
  [0x8a0000, 0x8a7fff, 'ID', 'Indonesien'], [0xa00000, 0xafffff, 'US', 'USA'], [0xc00000, 0xc3ffff, 'CA', 'Kanada'],
  [0xc80000, 0xc87fff, 'NZ', 'Neuseeland'], [0xe00000, 0xe3ffff, 'AR', 'Argentinien'], [0xe40000, 0xe7ffff, 'BR', 'Brasilien'],
  [0xe80000, 0xe80fff, 'CL', 'Chile'],
];

export function hexCountry(hex) {
  const n = parseInt(hex, 16);
  if (!Number.isFinite(n)) return null;
  for (const [a, b, iso, name] of BLOCKS) if (n >= a && n <= b) return { iso, name };
  return null;
}

export const flag = (iso) => (iso ? String.fromCodePoint(...[...iso].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '');
