// Kamera-Weiterleitung (gemeinsam für Cloudflare-Worker und lokalen Server).
//
// Wozu: Viele öffentliche Kameras lassen sich im Browser nicht direkt abspielen, weil
//  - HLS-Livestreams keine CORS-Freigabe senden (hls.js darf sie dann nicht laden),
//  - Bilder nur über http:// erreichbar sind (blockiert auf einer https-Seite),
//  - manche Server Bilder von fremden Seiten ablehnen (Referer-Sperre).
// Die Weiterleitung holt solche Inhalte serverseitig und gibt sie mit CORS-Freigabe zurück.
//
// Schutz gegen Missbrauch (kein offener Proxy):
//  - nur GET, nur Hosts, die in der veröffentlichten Kameraliste vorkommen,
//  - nur Bild-, Video- und HLS-Inhalte, keine Webseiten, Größenlimit.

export const CAMERA_LIST_URL = 'https://t43w41t3w01f.github.io/OSINT-Tool/data/cameras.json';
const MAX_BYTES = 15 * 1024 * 1024;
const LIST_TTL_MS = 60 * 60 * 1000;
const UA = 'Mozilla/5.0 (compatible; osint-globus/0.3; +https://github.com/t43w41t3w01f/OSINT-Tool)';
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, range', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

const MEDIA = /^(image\/|video\/|audio\/|application\/(vnd\.apple\.mpegurl|x-mpegurl|octet-stream|mp4|dash\+xml)|binary\/octet-stream)/i;
const PLAYLIST = /mpegurl/i;

let hostCache = { at: 0, hosts: null, pending: null };

/** Hosts aller Kameras aus der veröffentlichten Liste (im Speicher zwischengespeichert). */
async function allowedHosts(listUrl, fetchList) {
  if (hostCache.hosts && Date.now() - hostCache.at < LIST_TTL_MS) return hostCache.hosts;
  if (hostCache.pending) return hostCache.pending;
  hostCache.pending = (async () => {
    try {
      const res = fetchList ? await fetchList() : await fetch(listUrl, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`Kameraliste HTTP ${res.status}`);
      const data = await res.json();
      const hosts = new Set();
      for (const c of data.cameras || []) {
        for (const u of [c.url, c.still]) {
          try { if (u) hosts.add(new URL(u).hostname); } catch { /* ungültig */ }
        }
      }
      hostCache = { at: Date.now(), hosts, pending: null };
      return hosts;
    } catch (e) {
      hostCache.pending = null;
      if (hostCache.hosts) return hostCache.hosts; // alter Stand ist besser als keiner
      throw e;
    }
  })();
  return hostCache.pending;
}

const text = (status, msg) => new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });

/** Schreibt alle URIs einer HLS-Playlist so um, dass sie ebenfalls über die Weiterleitung laufen. */
export function rewritePlaylist(body, playlistUrl, selfBase, viaHost) {
  const via = viaHost || new URL(playlistUrl).hostname;
  const wrap = (ref) => {
    try {
      const abs = new URL(ref, playlistUrl).href;
      return `${selfBase}?url=${encodeURIComponent(abs)}&via=${encodeURIComponent(via)}`;
    } catch { return ref; }
  };
  return body
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_m, u) => `URI="${wrap(u)}"`);
      return wrap(t);
    })
    .join('\n');
}

/**
 * Bearbeitet eine Anfrage an …/cam?url=<Ziel>[&via=<Host der Playlist>].
 * @param {Request} request
 * @param {{ listUrl?: string, selfBase: string, fetchList?: () => Promise<Response> }} opts
 *   selfBase = öffentliche Adresse dieser Route; fetchList = eigener Abruf der Kameraliste (z. B. Worker-Assets)
 */
export async function handleCam(request, { listUrl = CAMERA_LIST_URL, selfBase, fetchList }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'nur GET');
  const params = new URL(request.url).searchParams;

  let target;
  try { target = new URL(params.get('url')); } catch { return text(400, 'url fehlt'); }
  if (!/^https?:$/.test(target.protocol)) return text(400, 'nur http/https');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(target.hostname) || target.hostname.endsWith('.local')) {
    return text(403, 'Ziel nicht erlaubt');
  }

  let hosts;
  try { hosts = await allowedHosts(listUrl, fetchList); } catch (e) { return text(503, `Kameraliste nicht ladbar: ${e.message}`); }
  const via = params.get('via');
  if (!hosts.has(target.hostname) && !(via && hosts.has(via))) return text(403, 'Host nicht in der Kameraliste');

  let up;
  try {
    up = await fetch(target.href, {
      headers: {
        'User-Agent': UA,
        Accept: 'image/*,video/*,application/vnd.apple.mpegurl,application/x-mpegurl,*/*;q=0.5',
        Referer: `${target.protocol}//${target.host}/`,
        ...(request.headers.get('range') ? { Range: request.headers.get('range') } : {}),
      },
      redirect: 'follow',
    });
  } catch (e) {
    return text(502, `Kamera nicht erreichbar: ${e.message}`);
  }

  const type = up.headers.get('content-type') || '';
  const isPlaylist = PLAYLIST.test(type) || /\.m3u8(\?|$)/i.test(target.pathname);
  if (!isPlaylist && !MEDIA.test(type) && !/\.(ts|m4s|mp4|aac|jpe?g|png|gif|webp)(\?|$)/i.test(target.pathname)) {
    return text(415, `Inhaltstyp nicht erlaubt: ${type || 'unbekannt'}`);
  }
  const len = Number(up.headers.get('content-length') || 0);
  if (len > MAX_BYTES) return text(413, 'zu groß');

  const headers = new Headers(CORS);
  headers.set('Content-Type', type || 'application/octet-stream');
  headers.set('X-Kamera-Status', String(up.status));

  if (isPlaylist && up.ok) {
    const body = rewritePlaylist(await up.text(), up.url || target.href, selfBase, hosts.has(target.hostname) ? target.hostname : via);
    headers.set('Content-Type', 'application/vnd.apple.mpegurl');
    headers.set('Cache-Control', 'no-store');
    return new Response(body, { status: 200, headers });
  }
  headers.set('Cache-Control', /^image\//i.test(type) ? 'max-age=5' : 'max-age=30');
  for (const h of ['content-length', 'content-range', 'accept-ranges', 'last-modified']) {
    const v = up.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(up.body, { status: up.status, headers });
}
