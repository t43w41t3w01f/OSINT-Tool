// Schwebende Terminal-Fenster mit Livestream-Player.
/* global Hls */
import { log } from './log.js';
import { proxy } from './flights/providers.js';

/** Kamera-URL über die Weiterleitung des lokalen Servers (start.cmd), falls vorhanden. */
export function camProxy(url) {
  if (!proxy.base || !url) return null;
  return `${proxy.base.replace(/\/+$/, '')}/cam?url=${encodeURIComponent(url)}`;
}
// http-Bilder werden auf einer https-Seite blockiert → direkt über die Weiterleitung laden
const needsProxy = (url) => location.protocol === 'https:' && /^http:\/\//i.test(url);

const MAX_WINDOWS = 6;
const wins = new Map(); // cam.id → Fensterobjekt
let zTop = 40;
let cascade = 0;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bust = (url) => url + (url.includes('?') ? '&' : '?') + '_=' + Date.now();

export function youtubeEmbed(url) {
  const s = String(url).trim();
  let m = s.match(/(?:youtu\.be\/|v=|\/embed\/|\/live\/|\/shorts\/)([\w-]{11})/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&mute=1&playsinline=1`;
  if (/^[\w-]{11}$/.test(s)) return `https://www.youtube-nocookie.com/embed/${s}?autoplay=1&mute=1&playsinline=1`;
  m = s.match(/channel[=/](UC[\w-]{22})/);
  if (m) return `https://www.youtube-nocookie.com/embed/live_stream?channel=${m[1]}&autoplay=1&mute=1`;
  return null;
}

/** Erkennt den Typ einer frei eingegebenen URL. */
export function guessType(url) {
  if (youtubeEmbed(url)) return 'youtube';
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return 'mp4';
  if (/\.(jpe?g|png|gif|webp)(\?|$)/i.test(url) || /\/image(\?|$)/i.test(url)) return 'image';
  return 'link';
}

/** Öffnet eine Seite in einem eigenen, kleinen Browserfenster (Popup). */
export function openPopup(url, id = 'cam') {
  const w = Math.min(1100, screen.availWidth - 80), h = Math.min(720, screen.availHeight - 80);
  const win = window.open(url, `osint_${String(id).replace(/\W/g, '_')}`,
    `popup=yes,width=${w},height=${h},left=${(screen.availWidth - w) / 2},top=${(screen.availHeight - h) / 2}`);
  if (!win) log('Popup blockiert – bitte Popups für diese Seite erlauben', 'warn');
  return win;
}

export function openCamera(cam, layer) {
  // Kameras ohne Einbettung direkt im eigenen Fenster öffnen (Klick = Nutzeraktion, Popup erlaubt)
  if (cam.type === 'link') openPopup(cam.url || cam.page, cam.id);
  if (wins.has(cam.id)) { focus(wins.get(cam.id)); return; }
  if (wins.size >= MAX_WINDOWS) {
    const oldest = wins.values().next().value;
    oldest.close();
  }
  const w = createWindow(cam, layer);
  wins.set(cam.id, w);
  focus(w);
  startStream(w, cam);
}

function focus(w) {
  document.querySelectorAll('.win.focused').forEach((e) => e.classList.remove('focused'));
  w.el.classList.add('focused');
  w.el.style.zIndex = ++zTop;
}

function createWindow(cam, layer) {
  const el = document.createElement('div');
  el.className = 'win term';
  const off = (cascade++ % 6) * 28;
  const width = Math.min(480, innerWidth - 16);
  el.style.width = width + 'px';
  el.style.left = Math.max(8, innerWidth - width - 20 - off) + 'px';
  el.style.top = 44 + off + 'px';
  const srcLabel = layer.sources[cam.source]?.label || cam.source;
  const page = cam.page || cam.url;
  el.innerHTML = `
    <div class="term-title">
      <span class="t">▶ ${esc(cam.name)}</span>
      <span class="btns">
        ${layer.toggleFav ? `<button class="icon-btn fav" data-a="fav" title="Als Favorit merken">${layer.isFav(cam) ? '★' : '☆'}</button>` : ''}
        <button class="icon-btn" data-a="fly" title="Zum Standort fliegen">◎</button>
        <button class="icon-btn" data-a="pop" title="Im eigenen Fenster öffnen">⧉</button>
        <button class="icon-btn" data-a="ext" title="Im neuen Tab öffnen">↗</button>
        ${cam.source === 'user' ? '<button class="icon-btn" data-a="del" title="Eigene Kamera löschen">⌫</button>' : ''}
        <button class="icon-btn" data-a="close" title="Schließen">✕</button>
      </span>
    </div>
    <div class="stage"><div class="msg">VERBINDUNG WIRD AUFGEBAUT<span class="blink">_</span></div></div>
    <div class="meta">
      <span>QUELLE <b>${esc(srcLabel)}</b></span>
      <span>POS <b>${cam.lat.toFixed(4)}, ${cam.lon.toFixed(4)}</b></span>
      <span>STATUS <b class="st">…</b></span>
      <span><a href="${esc(page)}" target="_blank" rel="noopener noreferrer">Quelle öffnen ↗</a></span>
    </div>`;
  document.getElementById('windows').append(el);

  const w = {
    el, cam,
    stage: el.querySelector('.stage'),
    status: el.querySelector('.st'),
    timers: [],
    cleanup: [],
    close() {
      this.timers.forEach(clearInterval);
      this.cleanup.forEach((f) => { try { f(); } catch { /* egal */ } });
      el.remove();
      wins.delete(cam.id);
    },
  };

  el.addEventListener('pointerdown', () => focus(w));
  el.querySelector('[data-a=close]').onclick = () => w.close();
  el.querySelector('[data-a=ext]').onclick = () => window.open(page, '_blank', 'noopener');
  el.querySelector('[data-a=pop]').onclick = () => openPopup(cam.type === 'link' ? cam.url : page, cam.id);
  el.querySelector('[data-a=fly]').onclick = () => layer.globe.flyTo(cam.lon, cam.lat, 1200);
  const fav = el.querySelector('[data-a=fav]');
  if (fav) fav.onclick = () => { layer.toggleFav(cam); fav.textContent = layer.isFav(cam) ? '★' : '☆'; fav.classList.toggle('on', layer.isFav(cam)); };
  if (fav && layer.isFav(cam)) fav.classList.add('on');
  const del = el.querySelector('[data-a=del]');
  if (del) del.onclick = () => { w.close(); layer.removeUserCam(cam.id); };
  makeDraggable(el, el.querySelector('.term-title'));
  return w;
}

function makeDraggable(el, handle) {
  let sx, sy, ox, oy;
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    sx = e.clientX; sy = e.clientY; ox = el.offsetLeft; oy = el.offsetTop;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      el.style.left = Math.min(innerWidth - 60, Math.max(-el.offsetWidth + 80, ox + ev.clientX - sx)) + 'px';
      el.style.top = Math.min(innerHeight - 30, Math.max(0, oy + ev.clientY - sy)) + 'px';
    };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}

// ------------------------------------------------------------ Streams

function setStatus(w, text) { w.status.textContent = text; }

function fail(w, reason) {
  const page = w.cam.page || w.cam.url;
  w.stage.innerHTML = `<div class="msg">⚠ ${esc(reason)}<br><br>${extButtons()}</div>`;
  wireExt(w, page);
  setStatus(w, 'OFFLINE');
  log(`Kamera ${w.cam.name}: ${reason}`, 'warn');
}

const extButtons = () => '<div class="row"><button class="btn" data-x="pop">⧉ IM FENSTER ÖFFNEN</button><button class="btn" data-x="tab">↗ NEUER TAB</button></div>';
function wireExt(w, url) {
  w.stage.querySelector('[data-x=pop]').onclick = () => openPopup(url, w.cam.id);
  w.stage.querySelector('[data-x=tab]').onclick = () => window.open(url, '_blank', 'noopener');
}

function startStream(w, cam) {
  const rec = '<div class="rec">● LIVE</div>';
  switch (cam.type) {
    case 'image': return playImage(w, cam.url, cam.refresh || 30, rec);
    case 'sg-lta': return playSingapore(w, cam, rec);
    case 'mp4': return playMp4(w, cam, rec);
    case 'hls': return playHls(w, cam, rec);
    case 'youtube': return playYoutube(w, cam, rec);
    case 'iframe': return playIframe(w, cam, rec);
    default:
      w.stage.innerHTML = `<div class="msg">Diese Kamera lässt sich nicht einbetten.<br>Sie wurde in einem eigenen Fenster geöffnet.<br><br>${extButtons()}</div>`;
      wireExt(w, cam.url || cam.page);
      setStatus(w, 'EIGENES FENSTER');
  }
}

function playImage(w, url, refreshSec, overlay = '') {
  const img = new Image();
  img.alt = w.cam.name;
  img.referrerPolicy = 'no-referrer';
  let loaded = false;
  let src = needsProxy(url) && camProxy(url) ? camProxy(url) : url;
  let viaProxy = src !== url;
  img.onload = () => {
    if (!loaded) { w.stage.innerHTML = overlay; w.stage.prepend(img); loaded = true; }
    setStatus(w, `BILD ${new Date().toLocaleTimeString('de-DE')} · alle ${refreshSec}s${viaProxy ? ' · über Weiterleitung' : ''}`);
  };
  img.onerror = () => {
    if (loaded) return;
    // Zweiter Versuch über die Weiterleitung (z. B. bei Referer-Sperre oder http-Bild)
    if (!viaProxy && camProxy(url)) {
      viaProxy = true;
      src = camProxy(url);
      img.src = bust(src);
      return;
    }
    fail(w, needsProxy(url) && !proxy.base
      ? 'Bild nur über http erreichbar – auf der https-Seite blockiert. Lokal per start.cmd geht es.'
      : 'Bild nicht erreichbar (Kamera offline oder blockiert).');
  };
  img.src = bust(src);
  w.timers.push(setInterval(() => (img.src = bust(src)), Math.max(2, refreshSec) * 1000));
}

async function playSingapore(w, cam, overlay) {
  const resolve = async () => {
    const r = await fetch('https://api.data.gov.sg/v1/transport/traffic-images');
    const d = await r.json();
    const c = d.items?.[0]?.cameras?.find((x) => String(x.camera_id) === String(cam.url));
    if (!c) throw new Error('Kamera nicht in der aktuellen Liste');
    return c.image;
  };
  try {
    const url = await resolve();
    const img = new Image();
    img.onload = () => setStatus(w, `BILD ${new Date().toLocaleTimeString('de-DE')} · alle 60s`);
    img.onerror = () => fail(w, 'Bild nicht erreichbar.');
    img.src = url;
    w.stage.innerHTML = overlay;
    w.stage.prepend(img);
    w.timers.push(setInterval(async () => { try { img.src = await resolve(); } catch { /* nächster Versuch */ } }, 60000));
  } catch (e) {
    fail(w, `Singapur-API: ${e.message}`);
  }
}

function playMp4(w, cam, overlay) {
  const v = document.createElement('video');
  Object.assign(v, { autoplay: true, muted: true, loop: true, playsInline: true, controls: true });
  let src = needsProxy(cam.url) && camProxy(cam.url) ? camProxy(cam.url) : cam.url;
  v.src = bust(src);
  v.onloadeddata = () => setStatus(w, `VIDEO ${new Date().toLocaleTimeString('de-DE')}${src !== cam.url ? ' · über Weiterleitung' : ''}`);
  v.onerror = () => {
    if (src === cam.url && camProxy(cam.url)) { src = camProxy(cam.url); v.src = bust(src); return; }
    if (cam.still) { w.stage.innerHTML = ''; playImage(w, cam.still, cam.refresh || 60, overlay); }
    else fail(w, 'Video nicht abspielbar.');
  };
  w.stage.innerHTML = overlay;
  w.stage.prepend(v);
  // Clips werden beim Betreiber regelmäßig erneuert
  w.timers.push(setInterval(() => { v.src = bust(src); v.play().catch(() => {}); }, (cam.refresh || 60) * 1000));
}

function playHls(w, cam, overlay) {
  const v = document.createElement('video');
  Object.assign(v, { autoplay: true, muted: true, playsInline: true, controls: true });
  w.stage.innerHTML = overlay;
  w.stage.prepend(v);
  const fallback = (why) => {
    log(`HLS-Stream blockiert (${why}) – zeige Standbild`, 'warn');
    if (cam.still) { w.stage.innerHTML = ''; playImage(w, cam.still, 60, '<div class="rec" style="color:#ffcc00">◉ STANDBILD</div>'); }
    else fail(w, 'Livestream lässt sich nicht einbetten.');
  };
  let viaProxy = false;
  v.onplaying = () => setStatus(w, viaProxy ? 'LIVESTREAM · über Weiterleitung' : 'LIVESTREAM');
  // Erst direkt versuchen; blockiert der Betreiber (CORS/http), über die Weiterleitung erneut
  const start = (url) => {
    if (window.Hls && Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 10 });
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (!d.fatal) return;
        hls.destroy();
        if (!viaProxy && camProxy(cam.url)) { viaProxy = true; log('Stream direkt blockiert – versuche über Weiterleitung'); start(camProxy(cam.url)); }
        else fallback(d.details);
      });
      hls.loadSource(url);
      hls.attachMedia(v);
      w.cleanup.push(() => hls.destroy());
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = url;
      v.onerror = () => {
        if (!viaProxy && camProxy(cam.url)) { viaProxy = true; start(camProxy(cam.url)); }
        else fallback('native');
      };
    } else {
      fallback('kein HLS-Support');
    }
  };
  if (needsProxy(cam.url) && camProxy(cam.url)) { viaProxy = true; start(camProxy(cam.url)); }
  else start(cam.url);
  v.play().catch(() => {});
}

function playYoutube(w, cam, overlay) {
  const src = youtubeEmbed(cam.url);
  if (!src) return fail(w, 'YouTube-Link nicht erkannt.');
  const f = document.createElement('iframe');
  f.src = src;
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.allowFullscreen = true;
  w.stage.innerHTML = overlay;
  w.stage.prepend(f);
  setStatus(w, 'YOUTUBE LIVE');
}

function playIframe(w, cam, overlay) {
  const f = document.createElement('iframe');
  f.src = cam.url;
  f.allow = 'autoplay; fullscreen; picture-in-picture';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.allowFullscreen = true;
  w.stage.innerHTML = overlay;
  w.stage.prepend(f);
  setStatus(w, 'PLAYER · bei leerem Bild ⧉ nutzen');
}
