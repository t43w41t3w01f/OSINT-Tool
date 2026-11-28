#!/usr/bin/env node
// Minimaler statischer Webserver ohne Abhängigkeiten: http://localhost:8080
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTarget, UA } from './proxy.mjs';
<<<<<<< HEAD
import { handleCam } from '../proxy/camproxy.mjs';
=======
>>>>>>> origin/main

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.xml': 'application/xml',
  '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.woff2': 'font/woff2',
};

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

/** /proxy?url=… – leitet Abrufe an freigegebene Flugdaten-Dienste weiter (umgeht CORS-Sperren). */
async function proxy(req, res, url) {
  if (url.pathname === '/proxy/ping') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS });
    return res.end('{"ok":true}');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const target = checkTarget(url.searchParams.get('url'));
  if (!target) { res.writeHead(403, CORS); return res.end('Ziel nicht erlaubt'); }
  let body;
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    body = Buffer.concat(chunks);
    if (body.length > 64 * 1024) { res.writeHead(413, CORS); return res.end(); }
  }
  try {
    const up = await fetch(target, {
      method: req.method === 'POST' ? 'POST' : 'GET', body,
      headers: { 'User-Agent': UA, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(30000),
    });
    const buf = Buffer.from(await up.arrayBuffer());
    res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store', ...CORS });
    res.end(buf);
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', ...CORS });
    res.end(`Weiterleitung fehlgeschlagen: ${e.message}`);
  }
}

<<<<<<< HEAD
/** /proxy/cam?url=… – Kamerabilder und -streams (gleiche Regeln wie im Cloudflare-Worker). */
async function camProxy(req, res) {
  const host = req.headers.host || `localhost:${PORT}`;
  const request = new Request(`http://${host}${req.url}`, { method: req.method, headers: req.headers });
  try {
    const r = await handleCam(request, { selfBase: `http://${host}/proxy/cam`, listUrl: process.env.CAMERA_LIST_URL || `http://localhost:${PORT}/data/cameras.json` });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    if (r.body) for await (const chunk of r.body) res.write(chunk);
    res.end();
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Weiterleitung fehlgeschlagen: ${e.message}`);
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/proxy/cam') return camProxy(req, res);
=======
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
>>>>>>> origin/main
  if (url.pathname === '/proxy' || url.pathname === '/proxy/ping') return proxy(req, res, url);
  try {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    if (p.includes('..')) throw new Error('bad path');
    let file = join(DIST, p);
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 – nicht gefunden');
  }
}).listen(PORT, () => console.log(`▶ OSINT-Globus läuft auf http://localhost:${PORT}  (Flugdaten-Weiterleitung aktiv, Strg+C beendet)`));
