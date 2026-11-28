// Schiffsdaten im Cloudflare-Worker: Weiterleitung des AISStream.io-Livestreams (WebSocket).
//
// AISStream liefert weltweite AIS-Positionen kostenlos, braucht aber einen API-Schlüssel, der nicht
// im Browser landen darf. Der Browser verbindet sich deshalb mit dem Worker (wss://…/ais/stream),
// schickt sein Abo (sichtbarer Ausschnitt, Nachrichtentypen) und der Worker setzt den Schlüssel ein.
// Der Schlüssel liegt als Secret AISSTREAM_API_KEY im Cloudflare-Dashboard, nie im Repository.
//
// Routen:
//   GET /ais/status   → {"aisstream":true|false}   (ist ein Schlüssel hinterlegt?)
//   GET /ais/stream   → WebSocket-Weiterleitung an wss://stream.aisstream.io/v0/stream

const UPSTREAM = 'https://stream.aisstream.io/v0/stream';
const ALLOWED_TYPES = new Set(['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport', 'ShipStaticData', 'StaticDataReport']);
const MAX_BOXES = 8;
const MAX_MSG = 4096;

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });
}

/** Prüft das Abo des Browsers und baut die Nachricht für AISStream (mit Schlüssel). null = ungültig. */
export function buildSubscription(raw, key) {
  if (typeof raw !== 'string' || raw.length > MAX_MSG) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  const boxes = Array.isArray(m?.BoundingBoxes) ? m.BoundingBoxes.slice(0, MAX_BOXES) : null;
  if (!boxes?.length) return null;
  const okPt = (p) => Array.isArray(p) && p.length === 2 && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  if (!boxes.every((b) => Array.isArray(b) && b.length === 2 && okPt(b[0]) && okPt(b[1]))) return null;
  const sub = { APIKey: key, BoundingBoxes: boxes };
  const types = Array.isArray(m.FilterMessageTypes) ? m.FilterMessageTypes.filter((t) => ALLOWED_TYPES.has(t)) : [];
  sub.FilterMessageTypes = types.length ? types : [...ALLOWED_TYPES];
  if (Array.isArray(m.FiltersShipMMSI)) sub.FiltersShipMMSI = m.FiltersShipMMSI.slice(0, 50).map(String).filter((s) => /^\d{9}$/.test(s));
  if (!sub.FiltersShipMMSI?.length) delete sub.FiltersShipMMSI;
  return JSON.stringify(sub);
}

export async function handleShips(request, env, cors) {
  const url = new URL(request.url);
  const key = env?.AISSTREAM_API_KEY;

  if (url.pathname.endsWith('/ais/status')) return json({ aisstream: Boolean(key) }, 200, cors);

  if (url.pathname.endsWith('/ais/stream')) {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'WebSocket erwartet' }, 426, cors);
    if (!key) return json({ error: 'AISSTREAM_API_KEY fehlt im Worker' }, 503, cors);

    const up = await fetch(UPSTREAM, { headers: { Upgrade: 'websocket' } });
    const upstream = up.webSocket;
    if (!upstream) return json({ error: `AISStream nicht erreichbar (HTTP ${up.status})` }, 502, cors);
    upstream.accept();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const closeBoth = (code = 1000, reason = '') => {
      try { server.close(code, reason); } catch { /* schon zu */ }
      try { upstream.close(code, reason); } catch { /* schon zu */ }
    };
    // Browser → AISStream: nur gültige Abos, Schlüssel wird hier eingesetzt
    server.addEventListener('message', (e) => {
      const sub = buildSubscription(typeof e.data === 'string' ? e.data : '', key);
      if (sub) upstream.send(sub);
      else server.send(JSON.stringify({ error: 'Ungültiges Abo' }));
    });
    // AISStream → Browser: unverändert durchreichen (kein Parsen, spart CPU-Zeit)
    upstream.addEventListener('message', (e) => { try { server.send(e.data); } catch { closeBoth(1011, 'Weitergabe fehlgeschlagen'); } });
    server.addEventListener('close', () => closeBoth());
    upstream.addEventListener('close', (e) => closeBoth(1000, `AISStream: ${e.reason || e.code}`.slice(0, 120)));
    server.addEventListener('error', () => closeBoth(1011));
    upstream.addEventListener('error', () => closeBoth(1011, 'AISStream-Fehler'));

    return new Response(null, { status: 101, webSocket: client });
  }

  return json({ error: 'Unbekannte Route' }, 404, cors);
}
