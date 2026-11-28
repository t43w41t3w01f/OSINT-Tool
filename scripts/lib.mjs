// Gemeinsame Helfer für die Datenquellen.
export const UA = 'osint-globus/0.2 (+https://github.com/t43w41t3w01f/OSINT-Tool)';

export async function request(url, { headers = {}, body, timeout = 30000, as = 'json' } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      body,
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: as === 'json' ? 'application/json' : '*/*', ...headers },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
    if (as === 'json') {
      const txt = await res.text();
      return JSON.parse(txt.replace(/^﻿/, ''));
    }
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

export const getJson = (url, headers = {}, opts = {}) => request(url, { headers, ...opts });
export const getText = (url, headers = {}, opts = {}) => request(url, { headers, as: 'text', ...opts });

export const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
export const validCoord = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
export const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
export const isImageUrl = (u) => /\.(jpe?g|png|gif|webp)(\?|$)/i.test(u);
export const isYoutube = (u) => /(youtube\.com|youtu\.be)\//i.test(u);
export const decodeXml = (s) =>
  String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
export const xmlTag = (block, name) => {
  const m = block.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`));
  return m ? decodeXml(m[1].trim()) : undefined;
};

/** Führt fn für alle Elemente mit begrenzter Parallelität aus. */
export async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

/** Wählt den passenden Typ für eine Kamera-URL. */
export function typeFor(url) {
  if (isYoutube(url)) return 'youtube';
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return 'mp4';
  if (isImageUrl(url)) return 'image';
  return 'link';
}
