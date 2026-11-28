// Freie Schiffsdaten (AIS):
//
//  - Fintraffic Digitraffic (Finnland, ohne Schlüssel): alle Schiffe in Ostsee/Finnischem Meerbusen.
//    Erst die komplette Liste, danach alle 10 s nur die Änderungen (?from=). Stammdaten (Name, Typ,
//    Ziel, ETA) einmal komplett, danach alle 10 Minuten die Änderungen.
//  - AISStream.io (weltweit, kostenloser Schlüssel): Live-WebSocket über den eigenen Cloudflare-Worker,
//    der den Schlüssel als Secret hält (proxy/ships.mjs). Abo = sichtbarer Ausschnitt.
import { proxy } from '../flights/providers.js';

/** Eigener Worker des Projekts – Standard, solange im Panel kein anderer eingetragen ist. */
export const DEFAULT_WORKER = 'https://osint-tool.blutsturz.workers.dev';
export const ais = { base: null, key: false }; // Worker mit /ais-Routen; key = AISStream-Schlüssel hinterlegt

/**
 * Sucht den Worker für Schiffsdaten: eingetragener Proxy → eigene Adresse (wenn die Seite selbst vom
 * Worker kommt) → Standard-Worker. Antwortet /ais/status, ist er es.
 */
export async function detectAis() {
  const cands = [];
  if (proxy.kind === 'custom' && proxy.base) cands.push(proxy.base);
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.protocol === 'https:') cands.push(location.origin);
  cands.push(DEFAULT_WORKER);
  for (const c of [...new Set(cands.map((b) => b.replace(/\/+$/, '').replace(/\/proxy$/, '')))]) {
    try {
      const r = await fetch(`${c}/ais/status`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (typeof j.aisstream !== 'boolean') continue;
      Object.assign(ais, { base: c, key: j.aisstream });
      return ais;
    } catch { /* nächster */ }
  }
  Object.assign(ais, { base: null, key: false });
  return ais;
}
const workerBase = () => ais.base || DEFAULT_WORKER;

const KN = 0.514444; // m/s

export const shipStatus = {
  digitraffic: { label: 'Digitraffic (Ostsee)', home: 'https://www.digitraffic.fi/en/marine-traffic/', state: 'idle', ok: 0, fail: 0, last: null, error: '', count: 0 },
  aisstream: { label: 'AISStream (weltweit)', home: 'https://aisstream.io', state: 'idle', ok: 0, fail: 0, last: null, error: '', count: 0, msgs: 0 },
};

// ------------------------------------------------------------ Digitraffic
const DT = 'https://meri.digitraffic.fi';
let dtViaProxy = false;

/** Digitraffic erlaubt normalerweise Browser-Abrufe. Falls nicht (CORS/Netz), über die Weiterleitung. */
export async function dtGet(path, timeout = 30000) {
  const direct = `${DT}${path}`;
  const viaProxy = () => {
    const base = proxy.base || workerBase();
    return `${base}?url=${encodeURIComponent(direct)}`;
  };
  const go = async (url) => {
    // ohne eigene Kopfzeilen, sonst verlangt der Browser eine CORS-Vorabfrage
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(timeout) });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    return res.json();
  };
  if (!dtViaProxy) {
    try { return await go(direct); } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      dtViaProxy = true; // Browser-Sperre → ab jetzt Weiterleitung
    }
  }
  return go(viaProxy());
}

/** GeoJSON-Feature von /api/ais/v1/locations → internes Format. */
export function fromDtLocation(f) {
  const p = f.properties || {};
  const [lon, lat] = f.geometry?.coordinates || [];
  const mmsi = String(f.mmsi ?? p.mmsi);
  const sog = Number.isFinite(p.sog) && p.sog < 102.3 ? p.sog : undefined;
  const cog = Number.isFinite(p.cog) && p.cog < 360 ? p.cog : undefined;
  const hdg = Number.isFinite(p.heading) && p.heading < 360 ? p.heading : undefined;
  const t = p.timestampExternal || Date.now();
  return {
    id: mmsi, mmsi, lat, lon,
    sog, cog, hdg, navStat: p.navStat,
    heading: hdg ?? cog,
    speed: (sog || 0) * KN,
    seen: t,
    age: Math.max(0, (Date.now() - t) / 1000),
    src: 'digitraffic',
  };
}

/** Stammdaten von /api/ais/v1/vessels → internes Format. */
export function fromDtVessel(v) {
  return {
    id: String(v.mmsi), mmsi: String(v.mmsi),
    name: clean(v.name), callSign: clean(v.callSign), imo: v.imo || undefined,
    shipType: v.shipType, draught: v.draught ? v.draught / 10 : undefined,
    destination: clean(v.destination), eta: etaFromPacked(v.eta),
    length: sum(v.referencePointA, v.referencePointB), width: sum(v.referencePointC, v.referencePointD),
  };
}

// ------------------------------------------------------------ AISStream
/** AISStream-Nachricht → { pos?, info? } im internen Format. */
export function fromAisStream(m) {
  const meta = m.MetaData || {};
  const mmsi = String(meta.MMSI ?? '');
  if (!/^\d{9}$/.test(mmsi)) return null;
  const body = m.Message?.[m.MessageType] || {};
  const t = parseAisTime(meta.time_utc) || Date.now();
  const out = { mmsi };
  const name = clean(meta.ShipName);
  if (['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport'].includes(m.MessageType)) {
    const lat = body.Latitude ?? meta.latitude, lon = body.Longitude ?? meta.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 91 && lon === 181)) return null;
    const sog = Number.isFinite(body.Sog) && body.Sog < 102.3 ? body.Sog : undefined;
    const cog = Number.isFinite(body.Cog) && body.Cog < 360 ? body.Cog : undefined;
    const hdg = Number.isFinite(body.TrueHeading) && body.TrueHeading < 360 ? body.TrueHeading : undefined;
    out.pos = {
      id: mmsi, mmsi, lat, lon, sog, cog, hdg,
      navStat: body.NavigationalStatus, classB: m.MessageType !== 'PositionReport' || undefined,
      heading: hdg ?? cog, speed: (sog || 0) * KN,
      seen: t, age: Math.max(0, (Date.now() - t) / 1000), name, src: 'aisstream',
    };
    if (m.MessageType === 'ExtendedClassBPositionReport') out.info = { id: mmsi, name: clean(body.Name) || name, shipType: body.Type, ...dims(body.Dimension) };
  } else if (m.MessageType === 'ShipStaticData') {
    out.info = {
      id: mmsi, name: clean(body.Name) || name, callSign: clean(body.CallSign), imo: body.ImoNumber || undefined,
      shipType: body.Type, destination: clean(body.Destination), eta: etaFromParts(body.Eta),
      draught: body.MaximumStaticDraught || undefined, ...dims(body.Dimension),
    };
  } else if (m.MessageType === 'StaticDataReport') {
    const a = body.ReportA || {}, b = body.ReportB || {};
    out.info = { id: mmsi, name: a.Valid ? clean(a.Name) : name, callSign: b.Valid ? clean(b.CallSign) : undefined, shipType: b.Valid ? b.ShipType : undefined, ...(b.Valid ? dims(b.Dimension) : {}) };
  } else return null;
  return out;
}

// ------------------------------------------------------------ Hilfen
const clean = (s) => {
  const t = String(s ?? '').replace(/@+$/g, '').replace(/\s+/g, ' ').trim();
  return t || undefined;
};
const sum = (a, b) => (a || b ? (a || 0) + (b || 0) : undefined);
const dims = (d) => (d ? { length: sum(d.A, d.B), width: sum(d.C, d.D) } : {});

function parseAisTime(s) {
  // "2024-05-01 12:34:56.123456789 +0000 UTC"
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(\.\d+)?/.exec(s || '');
  return m ? Date.parse(`${m[1]}T${m[2]}${m[3] ? m[3].slice(0, 4) : ''}Z`) : null;
}

/** ETA als Zeitpunkt im laufenden bzw. nächsten Jahr (AIS kennt kein Jahr). */
function etaDate(month, day, hour, minute) {
  if (!month || !day || month > 12 || day > 31 || hour > 23 || minute > 59) return undefined;
  const now = new Date();
  let d = Date.UTC(now.getUTCFullYear(), month - 1, day, hour, minute);
  if (d < Date.now() - 180 * 864e5) d = Date.UTC(now.getUTCFullYear() + 1, month - 1, day, hour, minute);
  return d;
}
function etaFromPacked(v) {
  if (!Number.isFinite(v) || v <= 0) return undefined;
  return etaDate((v >> 16) & 0xf, (v >> 11) & 0x1f, (v >> 6) & 0x1f, v & 0x3f);
}
const etaFromParts = (e) => (e ? etaDate(e.Month, e.Day, e.Hour, e.Minute) : undefined);

// ------------------------------------------------------------ Anzeige
export const NAV_STATUS = {
  0: 'In Fahrt (Maschine)', 1: 'Vor Anker', 2: 'Manövrierunfähig', 3: 'Manövrierbehindert', 4: 'Tiefgangbehindert',
  5: 'Festgemacht', 6: 'Auf Grund gelaufen', 7: 'Beim Fischen', 8: 'In Fahrt (Segel)', 11: 'Schleppt (achteraus)',
  12: 'Schiebt / schleppt längsseits', 14: 'AIS-SART / Notsignal', 15: 'Unbekannt',
};

/** AIS-Schiffstyp → Kategorie (Farbe, Filter) und deutscher Text. */
export function shipCategory(t) {
  if (!Number.isFinite(t) || t <= 0) return 'unknown';
  if (t === 30) return 'fishing';
  if (t >= 31 && t <= 34) return 'special';
  if (t === 35 || t === 55) return 'authority';
  if (t === 36 || t === 37) return 'pleasure';
  if (t >= 40 && t <= 49) return 'highspeed';
  if (t === 51) return 'sar';
  if (t >= 50 && t <= 59) return 'special';
  if (t >= 60 && t <= 69) return 'passenger';
  if (t >= 70 && t <= 79) return 'cargo';
  if (t >= 80 && t <= 89) return 'tanker';
  return 'other';
}

export const CATEGORIES = {
  cargo: { label: 'Fracht', color: '#00ff66' },
  tanker: { label: 'Tanker', color: '#ff5566' },
  passenger: { label: 'Passagier/Fähre', color: '#33aaff' },
  highspeed: { label: 'Schnellfähre', color: '#ffee33' },
  fishing: { label: 'Fischerei', color: '#ff9944' },
  special: { label: 'Schlepper/Lotse/Spezial', color: '#33e0e0' },
  sar: { label: 'Seenotrettung', color: '#ff33cc' },
  authority: { label: 'Militär/Behörde', color: '#ffcc00' },
  pleasure: { label: 'Segel/Sportboot', color: '#c38bff' },
  other: { label: 'Sonstige', color: '#9fbfaa' },
  unknown: { label: 'Unbekannt', color: '#6f8f78' },
};

const TYPE_TEXT = {
  20: 'Bodeneffektfahrzeug', 30: 'Fischereifahrzeug', 31: 'Schlepper', 32: 'Schlepper (groß)', 33: 'Bagger/Unterwasserarbeiten',
  34: 'Taucherschiff', 35: 'Militär', 36: 'Segelboot', 37: 'Sportboot', 40: 'Hochgeschwindigkeitsfahrzeug', 50: 'Lotsenboot',
  51: 'Such- und Rettungsschiff', 52: 'Schlepper', 53: 'Hafenversorger', 54: 'Umweltschutz', 55: 'Polizei/Behörde',
  58: 'Krankentransport', 59: 'Sonderfahrzeug', 60: 'Passagierschiff', 69: 'Passagierschiff', 70: 'Frachtschiff', 79: 'Frachtschiff',
  80: 'Tanker', 89: 'Tanker', 90: 'Sonstiges',
};
export function shipTypeText(t) {
  if (!Number.isFinite(t) || t <= 0) return undefined;
  if (TYPE_TEXT[t]) return TYPE_TEXT[t];
  const dec = Math.floor(t / 10) * 10;
  const hazard = { 1: ' (Gefahrgut A)', 2: ' (Gefahrgut B)', 3: ' (Gefahrgut C)', 4: ' (Gefahrgut D)' }[t % 10] || '';
  return (TYPE_TEXT[dec] || `Typ ${t}`) + (dec >= 40 && dec <= 80 && dec !== 50 ? hazard : '');
}

// Maritime Identification Digits (erste 3 Ziffern der MMSI) → Flaggenstaat (ISO 3166-1).
const MID = {
  201: 'AL', 202: 'AD', 203: 'AT', 204: 'PT', 205: 'BE', 206: 'BY', 207: 'BG', 208: 'VA', 209: 'CY', 210: 'CY', 211: 'DE', 212: 'CY', 213: 'GE', 214: 'MD', 215: 'MT', 216: 'AM', 218: 'DE', 219: 'DK', 220: 'DK',
  224: 'ES', 225: 'ES', 226: 'FR', 227: 'FR', 228: 'FR', 229: 'MT', 230: 'FI', 231: 'FO', 232: 'GB', 233: 'GB', 234: 'GB', 235: 'GB', 236: 'GI', 237: 'GR', 238: 'HR', 239: 'GR', 240: 'GR', 241: 'GR',
  242: 'MA', 243: 'HU', 244: 'NL', 245: 'NL', 246: 'NL', 247: 'IT', 248: 'MT', 249: 'MT', 250: 'IE', 251: 'IS', 252: 'LI', 253: 'LU', 254: 'MC', 255: 'PT', 256: 'MT', 257: 'NO', 258: 'NO', 259: 'NO',
  261: 'PL', 262: 'ME', 263: 'PT', 264: 'RO', 265: 'SE', 266: 'SE', 267: 'SK', 268: 'SM', 269: 'CH', 270: 'CZ', 271: 'TR', 272: 'UA', 273: 'RU', 274: 'MK', 275: 'LV', 276: 'EE', 277: 'LT', 278: 'SI', 279: 'RS',
  301: 'AI', 303: 'US', 304: 'AG', 305: 'AG', 306: 'CW', 307: 'AW', 308: 'BS', 309: 'BS', 310: 'BM', 311: 'BS', 312: 'BZ', 314: 'BB', 316: 'CA', 319: 'KY', 321: 'CR', 323: 'CU', 325: 'DM', 327: 'DO',
  329: 'GP', 330: 'GD', 331: 'GL', 332: 'GT', 334: 'HN', 336: 'HT', 338: 'US', 339: 'JM', 341: 'KN', 343: 'LC', 345: 'MX', 347: 'MQ', 348: 'MS', 350: 'NI', 351: 'PA', 352: 'PA', 353: 'PA', 354: 'PA',
  355: 'PA', 356: 'PA', 357: 'PA', 358: 'PR', 359: 'SV', 361: 'PM', 362: 'TT', 364: 'TC', 366: 'US', 367: 'US', 368: 'US', 369: 'US', 370: 'PA', 371: 'PA', 372: 'PA', 373: 'PA', 374: 'PA', 375: 'VC',
  376: 'VC', 377: 'VC', 378: 'VG', 379: 'VI', 401: 'AF', 403: 'SA', 405: 'BD', 408: 'BH', 410: 'BT', 412: 'CN', 413: 'CN', 414: 'CN', 416: 'TW', 417: 'LK', 419: 'IN', 422: 'IR', 423: 'AZ', 425: 'IQ',
  428: 'IL', 431: 'JP', 432: 'JP', 434: 'TM', 436: 'KZ', 437: 'UZ', 438: 'JO', 440: 'KR', 441: 'KR', 443: 'PS', 445: 'KP', 447: 'KW', 450: 'LB', 451: 'KG', 453: 'MO', 455: 'MV', 457: 'MN', 459: 'NP',
  461: 'OM', 463: 'PK', 466: 'QA', 468: 'SY', 470: 'AE', 471: 'AE', 472: 'TJ', 473: 'YE', 475: 'YE', 477: 'HK', 478: 'BA', 503: 'AU', 506: 'MM', 508: 'BN', 510: 'FM', 511: 'PW', 512: 'NZ', 514: 'KH',
  515: 'KH', 516: 'CX', 518: 'CK', 520: 'FJ', 523: 'CC', 525: 'ID', 529: 'KI', 531: 'LA', 533: 'MY', 536: 'MP', 538: 'MH', 540: 'NC', 542: 'NU', 544: 'NR', 546: 'PF', 548: 'PH', 553: 'PG', 555: 'PN',
  557: 'SB', 559: 'AS', 561: 'WS', 563: 'SG', 564: 'SG', 565: 'SG', 566: 'SG', 567: 'TH', 570: 'TO', 572: 'TV', 574: 'VN', 576: 'VU', 577: 'VU', 578: 'WF', 601: 'ZA', 603: 'AO', 605: 'DZ', 609: 'BI',
  610: 'BJ', 611: 'BW', 612: 'CF', 613: 'CM', 615: 'CG', 616: 'KM', 617: 'CV', 619: 'CI', 620: 'KM', 621: 'DJ', 622: 'EG', 624: 'ET', 625: 'ER', 626: 'GA', 627: 'GH', 629: 'GM', 630: 'GW', 631: 'GQ',
  632: 'GN', 633: 'BF', 634: 'KE', 636: 'LR', 637: 'LR', 638: 'SS', 642: 'LY', 644: 'LS', 645: 'MU', 647: 'MG', 649: 'ML', 650: 'MZ', 654: 'MR', 655: 'MW', 656: 'NE', 657: 'NG', 659: 'NA', 660: 'RE',
  661: 'RW', 662: 'SD', 663: 'SN', 664: 'SC', 666: 'SO', 667: 'SL', 668: 'ST', 669: 'SZ', 670: 'TD', 671: 'TG', 672: 'TN', 674: 'TZ', 675: 'UG', 676: 'CD', 677: 'TZ', 678: 'ZM', 679: 'ZW', 701: 'AR',
  710: 'BR', 720: 'BO', 725: 'CL', 730: 'CO', 735: 'EC', 740: 'FK', 745: 'GF', 750: 'GY', 755: 'PY', 760: 'PE', 765: 'SR', 770: 'UY', 775: 'VE',
};
export const mmsiCountry = (mmsi) => MID[String(mmsi).slice(0, 3)];
