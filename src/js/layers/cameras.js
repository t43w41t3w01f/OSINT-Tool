// Ebene: öffentliche Kameras.
/* global Cesium */
import { Layer } from './base.js';
import { markerIcon, COLORS } from '../icons.js';
import { log } from '../log.js';
import { openCamera } from '../player.js';

const USER_KEY = 'osint.userCams';
const RELOAD_MIN = 30; // neue Kameraliste alle 30 Minuten nachladen

export function category(cam) {
  if (cam.source === 'user') return 'user';
  if (['mp4', 'hls', 'youtube', 'iframe'].includes(cam.type)) return 'live';
  if (cam.type === 'link') return 'link';
  return 'image';
}

export function loadUserCams() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || '[]'); } catch { return []; }
}
export function saveUserCams(list) {
  try { localStorage.setItem(USER_KEY, JSON.stringify(list)); } catch { /* privater Modus */ }
}

export class CameraLayer extends Layer {
  constructor() {
    super({ id: 'cameras', label: 'KAMERAS', icon: 'camera' });
    this.cams = [];
    this.sources = {};
    this.hiddenSources = new Set();
    this.generated = null;
    this.billboards = [];
    this.icons = Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k, markerIcon('camera', c)]));
  }

  attach(globe) {
    super.attach(globe);
    this.collection = globe.viewer.scene.primitives.add(new Cesium.BillboardCollection());
  }

  get count() { return this.billboards.filter((b) => b.show).length; }

  async load(url = 'data/cameras.json') {
    try {
      const res = await fetch(`${url}?_=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const before = this.cams.length;
      this.generated = data.generated;
      this.sources = data.sources || {};
      this.setCams(data.cameras || []);
      for (const [k, s] of Object.entries(this.sources)) {
        const lvl = s.status === 'ok' ? 'info' : s.status === 'stale' ? 'warn' : 'err';
        log(`Quelle ${s.label || k}: ${s.count} Kameras${s.status !== 'ok' ? ` (${s.status === 'stale' ? 'veraltet' : 'Fehler'})` : ''}`, lvl);
      }
      if (before && before !== this.cams.length) log(`Kameraliste aktualisiert: ${before} → ${this.cams.length}`);
    } catch (e) {
      log(`Kameraliste nicht ladbar: ${e.message}`, 'err');
    }
    clearTimeout(this._reload);
    this._reload = setTimeout(() => this.load(url), RELOAD_MIN * 60 * 1000);
  }

  setCams(list) {
    const user = loadUserCams().map((c) => ({ ...c, source: 'user' }));
    this.cams = [...list, ...user];
    if (user.length) this.sources.user = { label: 'Eigene Kameras', status: 'ok', count: user.length };
    else delete this.sources.user;
    this._render();
  }

  addUserCam(cam) {
    const list = loadUserCams();
    list.push(cam);
    saveUserCams(list);
    this.setCams(this.cams.filter((c) => c.source !== 'user'));
    log(`Eigene Kamera gespeichert: ${cam.name}`);
  }

  removeUserCam(id) {
    saveUserCams(loadUserCams().filter((c) => c.id !== id));
    this.setCams(this.cams.filter((c) => c.source !== 'user'));
    log('Eigene Kamera gelöscht');
  }

  _render() {
    this.collection.removeAll();
    const scale = new Cesium.NearFarScalar(1.5e3, 1.15, 1.6e7, 0.32);
    const fade = new Cesium.NearFarScalar(1e5, 1, 1e7, 0.5);
    this.billboards = this.cams.map((cam) => {
      const cat = category(cam);
      return this.collection.add({
        position: Cesium.Cartesian3.fromDegrees(cam.lon, cam.lat, 2),
        image: this.icons[cat],
        width: 26,
        height: 26,
        scaleByDistance: scale,
        translucencyByDistance: cat === 'link' ? fade : undefined,
        disableDepthTestDistance: 5e4,
        id: this.pickId(cam),
        show: this.visible && !this.hiddenSources.has(cam.source),
      });
    });
    this.changed();
  }

  _applyVisibility() {
    this.billboards.forEach((b, i) => (b.show = this.visible && !this.hiddenSources.has(this.cams[i].source)));
    this.changed();
  }

  setVisible(v) { this.visible = v; this._applyVisibility(); }

  toggleSource(src) {
    if (this.hiddenSources.has(src)) this.hiddenSources.delete(src);
    else this.hiddenSources.add(src);
    this._applyVisibility();
  }

  tooltip(cam) {
    const s = this.sources[cam.source]?.label || cam.source;
    const kind = { live: '● LIVE-VIDEO', image: '◉ LIVE-BILD', link: '↗ EXTERN', user: '★ EIGENE' }[category(cam)];
    return `${cam.name}\n${kind} · ${s}`;
  }

  open(cam) {
    log(`Verbinde mit Kamera: ${cam.name}`);
    openCamera(cam, this);
  }

  search(q, limit = 40) {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const out = [];
    for (const c of this.cams) {
      if (this.hiddenSources.has(c.source)) continue;
      if (c.name.toLowerCase().includes(t) || (c.country || '').toLowerCase() === t) {
        out.push(c);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
}
