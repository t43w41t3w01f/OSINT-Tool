// Ebene: öffentliche Kameras.
/* global Cesium */
import { Layer } from './base.js';
import { markerIcon, COLORS } from '../icons.js';
import { log } from '../log.js';
import { openCamera } from '../player.js';

const USER_KEY = 'osint.userCams';
const FAV_KEY = 'osint.favCams';
const FILTER_KEY = 'osint.camFilter';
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

export const CAM_CATS = {
  live: 'Live-Video',
  image: 'Live-Bild',
  link: 'Nur extern',
  user: 'Eigene',
};

const loadJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privater Modus */ } };

export class CameraLayer extends Layer {
  constructor() {
    super({ id: 'cameras', label: 'KAMERAS', icon: 'camera' });
    this.cams = [];
    this.sources = {};
    this.hiddenSources = new Set();
    this.generated = null;
    this.billboards = [];
    this.icons = Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k, markerIcon('camera', c)]));
    this.favIcon = markerIcon('camera', '#ffcc00');
    this.favs = new Set(loadJson(FAV_KEY, []));
    const f = loadJson(FILTER_KEY, {});
    this.filter = { cats: new Set(f.cats || []), country: f.country || '', favOnly: !!f.favOnly, hideDead: f.hideDead !== false };
    this.dead = new Set();
    this.health = null;
  }

  saveFilter() {
    saveJson(FILTER_KEY, { cats: [...this.filter.cats], country: this.filter.country, favOnly: this.filter.favOnly, hideDead: this.filter.hideDead });
  }

  /** Liste der Offline-Kameras aus der regelmäßigen Prüfung (GitHub Actions). */
  async loadHealth(url = 'data/camhealth.json') {
    try {
      const r = await fetch(`${url}?_=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      this.health = await r.json();
      this.dead = new Set(this.health.dead || []);
      this._applyVisibility();
      if (this.dead.size) log(`${this.dead.size.toLocaleString('de-DE')} Kameras antworten seit mehreren Prüfungen nicht${this.filter.hideDead ? ' und werden ausgeblendet' : ''}.`);
    } catch { /* noch keine Prüfung gelaufen */ }
  }

  isShown(cam) {
    if (!this.visible || this.hiddenSources.has(cam.source)) return false;
    const f = this.filter;
    if (f.cats.has(category(cam))) return false;
    if (f.country && (cam.country || '?') !== f.country) return false;
    if (f.favOnly && !this.favs.has(cam.id)) return false;
    if (f.hideDead && this.dead.has(cam.id) && !this.favs.has(cam.id)) return false;
    return true;
  }

  setFilter(patch) {
    Object.assign(this.filter, patch);
    this.saveFilter();
    this._applyVisibility();
  }

  toggleCat(cat, on) {
    if (on) this.filter.cats.delete(cat); else this.filter.cats.add(cat);
    this.saveFilter();
    this._applyVisibility();
  }

  countries() {
    const m = new Map();
    for (const c of this.cams) m.set(c.country || '?', (m.get(c.country || '?') || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }

  isFav(cam) { return this.favs.has(cam.id); }
  toggleFav(cam) {
    if (this.favs.has(cam.id)) this.favs.delete(cam.id); else this.favs.add(cam.id);
    saveJson(FAV_KEY, [...this.favs]);
    const i = this.cams.indexOf(cam);
    if (i >= 0) this.billboards[i].image = this.favs.has(cam.id) ? this.favIcon : this.icons[category(cam)];
    log(this.favs.has(cam.id) ? `★ Favorit: ${cam.name}` : `Favorit entfernt: ${cam.name}`);
    this._applyVisibility();
  }
  favorites() { return this.cams.filter((c) => this.favs.has(c.id)); }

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
        image: this.favs.has(cam.id) ? this.favIcon : this.icons[cat],
        width: 26,
        height: 26,
        scaleByDistance: scale,
        translucencyByDistance: cat === 'link' ? fade : undefined,
        disableDepthTestDistance: 5e4,
        id: this.pickId(cam),
        show: this.isShown(cam),
      });
    });
    this.changed();
  }

  _applyVisibility() {
    this.billboards.forEach((b, i) => (b.show = this.isShown(this.cams[i])));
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
    return `${this.favs.has(cam.id) ? '★ ' : ''}${cam.name}\n${kind} · ${s}${this.dead.has(cam.id) ? '\n⚠ antwortete zuletzt nicht' : ''}`;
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
      if (!this.isShown(c) && !this.favs.has(c.id)) continue;
      if (c.name.toLowerCase().includes(t) || (c.country || '').toLowerCase() === t) {
        out.push(c);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
}
