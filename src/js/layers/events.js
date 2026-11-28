// Ebene: Naturereignisse – Erdbeben (USGS) und weitere Ereignisse wie Waldbrände, Vulkane und Stürme (NASA EONET).
// Beide Dienste erlauben Abrufe direkt aus dem Browser; kein Schlüssel, kein Server.
/* global Cesium */
import { Layer } from './base.js';
import { markerIcon } from '../icons.js';
import { infoWindow, esc } from '../infowin.js';
import { log } from '../log.js';

const USGS = {
  day: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
  week: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson',
  month: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson',
};
const EONET = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=45';

export const EVENT_CATS = {
  quake: { label: 'Erdbeben', icon: 'quake', color: '#ff3355' },
  wildfires: { label: 'Waldbrände', icon: 'fire', color: '#ff8c1a' },
  volcanoes: { label: 'Vulkane', icon: 'volcano', color: '#ff5533' },
  severeStorms: { label: 'Stürme', icon: 'storm', color: '#33e0ff' },
  floods: { label: 'Überschwemmungen', icon: 'event', color: '#3399ff' },
  other: { label: 'Sonstige (Eis, Staub, Dürre …)', icon: 'event', color: '#c8c8c8' },
};
const EONET_MAP = { wildfires: 'wildfires', volcanoes: 'volcanoes', severeStorms: 'severeStorms', floods: 'floods' };
// MMI-Farben (Modified Mercalli) wie bei USGS
const MMI = ['#ffffff', '#ffffff', '#bfccff', '#a0e6ff', '#80ffff', '#7aff93', '#ffff00', '#ffc800', '#ff9100', '#ff0000', '#c80000'];
const MMI_TXT = ['', 'nicht spürbar', 'schwach', 'schwach', 'leicht', 'mäßig', 'stark', 'sehr stark', 'schwer', 'zerstörend', 'verwüstend'];

const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }));
const row = (k, v, cls = '') => `<div class="kv ${cls}"><span>${k}</span><b>${v}</b></div>`;
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `vor ${m} min`;
  if (m < 48 * 60) return `vor ${Math.round(m / 60)} h`;
  return `vor ${Math.round(m / 1440)} Tagen`;
};

/** Grobe Schätzung des Gebiets, in dem ein Beben noch spürbar ist (Radius in km). */
export function feltRadiusKm(mag, depthKm = 10) {
  const r = 10 ** (0.5 * mag - 0.8); // M5 ≈ 50 km, M6 ≈ 160 km, M7 ≈ 500 km
  return Math.max(5, r * (depthKm > 70 ? 1.3 : 1));
}

export class EventLayer extends Layer {
  constructor() {
    super({ id: 'events', label: 'NATUREREIGNISSE', icon: 'quake' });
    this.items = [];
    this.hiddenCats = new Set();
    this.minMag = 2.5;
    this.period = 'week';
    this.showArea = true;
    this.status = { usgs: { state: 'idle', count: 0 }, eonet: { state: 'idle', count: 0 } };
    this.iconCache = new Map();
  }

  attach(globe) {
    super.attach(globe);
    const v = globe.viewer;
    this.bbs = v.scene.primitives.add(new Cesium.BillboardCollection());
    this.areas = new Cesium.CustomDataSource('ereignis-flaechen');
    this.shake = new Cesium.CustomDataSource('shakemap');
    v.dataSources.add(this.areas);
    v.dataSources.add(this.shake);
  }

  get count() { return this.items.filter((i) => i.bb?.show).length; }

  markerFor(kind, color) {
    const k = kind + color;
    if (!this.iconCache.has(k)) this.iconCache.set(k, markerIcon(kind, color));
    return this.iconCache.get(k);
  }

  async load() {
    await Promise.all([this.loadQuakes(), this.loadEonet()]);
    this._render();
    clearTimeout(this._t);
    this._t = setTimeout(() => this.load(), 5 * 60 * 1000);
  }

  async loadQuakes() {
    try {
      const r = await fetch(USGS[this.period] || USGS.week, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      this.quakes = d.features.map((f) => ({
        id: f.id, cat: 'quake', kind: 'quake',
        lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2],
        mag: f.properties.mag, place: f.properties.place, time: f.properties.time,
        tsunami: f.properties.tsunami, felt: f.properties.felt, alert: f.properties.alert, mmi: f.properties.mmi,
        url: f.properties.url, detail: f.properties.detail, title: f.properties.title, sig: f.properties.sig,
      })).filter((q) => Number.isFinite(q.lat) && Number.isFinite(q.mag));
      this.status.usgs = { state: 'ok', count: this.quakes.length, last: Date.now() };
      const big = this.quakes.filter((q) => q.mag >= 6 && Date.now() - q.time < 6 * 3600e3);
      for (const q of big) if (!this._warned?.has(q.id)) { (this._warned ||= new Set()).add(q.id); log(`⚠ Starkes Erdbeben M${q.mag.toFixed(1)} · ${q.place} · ${ago(q.time)}`, 'warn'); }
    } catch (e) {
      this.status.usgs = { ...this.status.usgs, state: 'error', error: e.message };
      log(`Erdbeben (USGS) nicht ladbar: ${e.message}`, 'err');
    }
  }

  async loadEonet() {
    try {
      const r = await fetch(EONET, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      this.eonet = [];
      for (const e of d.events || []) {
        const catId = e.categories?.[0]?.id;
        const cat = EONET_MAP[catId] || 'other';
        const geo = e.geometry || [];
        const last = geo[geo.length - 1];
        if (!last) continue;
        let lon, lat, polygon = null;
        if (last.type === 'Point') [lon, lat] = last.coordinates;
        else if (last.type === 'Polygon') {
          polygon = last.coordinates[0];
          lon = polygon.reduce((s, p) => s + p[0], 0) / polygon.length;
          lat = polygon.reduce((s, p) => s + p[1], 0) / polygon.length;
        } else continue;
        this.eonet.push({
          id: e.id, cat, kind: EVENT_CATS[cat].icon, lon, lat, polygon,
          title: e.title, catLabel: e.categories?.[0]?.title, time: Date.parse(last.date),
          start: Date.parse(geo[0].date), magnitude: last.magnitudeValue, magUnit: last.magnitudeUnit,
          track: cat === 'severeStorms' && geo.length > 1 ? geo.filter((g) => g.type === 'Point').map((g) => g.coordinates) : null,
          sources: e.sources || [], link: e.link,
        });
      }
      this.status.eonet = { state: 'ok', count: this.eonet.length, last: Date.now() };
    } catch (e) {
      this.status.eonet = { ...this.status.eonet, state: 'error', error: e.message };
      log(`Naturereignisse (NASA EONET) nicht ladbar: ${e.message}`, 'err');
    }
  }

  _render() {
    this.bbs.removeAll();
    this.areas.entities.removeAll();
    const scale = new Cesium.NearFarScalar(2e5, 1.1, 2e7, 0.45);
    this.items = [...(this.quakes || []), ...(this.eonet || [])];
    for (const it of this.items) {
      const c = it.cat === 'quake' ? this.quakeColor(it) : EVENT_CATS[it.cat].color;
      const size = it.cat === 'quake' ? 18 + Math.max(0, it.mag - 2.5) * 6 : 24;
      it.bb = this.bbs.add({
        position: Cesium.Cartesian3.fromDegrees(it.lon, it.lat, 10),
        image: this.markerFor(it.kind, c), width: size, height: size,
        scaleByDistance: scale, disableDepthTestDistance: 5e4,
        id: this.pickId(it),
      });
      it.areaEnts = [];
      const col = Cesium.Color.fromCssColorString(c);
      if (it.cat === 'quake' && it.mag >= 4) {
        const r = feltRadiusKm(it.mag, it.depth) * 1000;
        it.areaEnts.push(this.areas.entities.add({
          position: Cesium.Cartesian3.fromDegrees(it.lon, it.lat),
          ellipse: { semiMajorAxis: r, semiMinorAxis: r, material: col.withAlpha(0.12), outline: true, outlineColor: col.withAlpha(0.55), height: 0 },
        }));
      }
      if (it.polygon) {
        it.areaEnts.push(this.areas.entities.add({
          polygon: { hierarchy: Cesium.Cartesian3.fromDegreesArray(it.polygon.flat()), material: col.withAlpha(0.2), outline: true, outlineColor: col, height: 0 },
        }));
      }
      if (it.track) {
        it.areaEnts.push(this.areas.entities.add({
          polyline: { positions: Cesium.Cartesian3.fromDegreesArray(it.track.flat()), width: 2, material: new Cesium.PolylineDashMaterialProperty({ color: col.withAlpha(0.8) }), clampToGround: false },
        }));
      }
    }
    this._applyVisibility();
  }

  quakeColor(q) {
    const h = (Date.now() - q.time) / 3600e3;
    if (h < 1) return '#ff1a40';
    if (h < 24) return '#ff8c1a';
    if (h < 24 * 7) return '#ffd21a';
    return '#c8b06a';
  }

  visibleItem(it) {
    if (!this.visible || this.hiddenCats.has(it.cat)) return false;
    if (it.cat === 'quake' && it.mag < this.minMag) return false;
    return true;
  }

  _applyVisibility() {
    for (const it of this.items) {
      const on = this.visibleItem(it);
      it.bb.show = on;
      for (const e of it.areaEnts) e.show = on && this.showArea;
    }
    this.shake.show = this.visible;
    this.changed();
  }

  setVisible(v) { this.visible = v; this._applyVisibility(); }
  toggleCat(cat, on) { if (on) this.hiddenCats.delete(cat); else this.hiddenCats.add(cat); this._applyVisibility(); }
  setMinMag(m) { this.minMag = m; this._applyVisibility(); }
  setShowArea(v) { this.showArea = v; this._applyVisibility(); }
  async setPeriod(p) { this.period = p; await this.loadQuakes(); this._render(); }
  catCount(cat) { return this.items.filter((i) => i.cat === cat && (cat !== 'quake' || i.mag >= this.minMag)).length; }

  tooltip(it) {
    if (it.cat === 'quake') return `ERDBEBEN M${it.mag.toFixed(1)}\n${it.place || ''}\n${ago(it.time)} · ${fmt(it.depth)} km tief`;
    return `${EVENT_CATS[it.cat].label.toUpperCase()}\n${it.title}\n${ago(it.time)}`;
  }

  open(it) {
    if (it.cat === 'quake') return this.openQuake(it);
    const w = infoWindow('event', { title: `⚠ ${it.title}`, width: 360 });
    const src = it.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.id)} ↗</a>`).join(' · ');
    w.body.innerHTML = `<div class="grid">${[
      row('ART', esc(it.catLabel || EVENT_CATS[it.cat].label)),
      row('SEIT', esc(new Date(it.start).toLocaleString('de-DE'))),
      row('LETZTE MELDUNG', `${esc(new Date(it.time).toLocaleString('de-DE'))} (${ago(it.time)})`),
      it.magnitude != null ? row('STÄRKE', `${fmt(it.magnitude, 1)} ${esc(it.magUnit || '')}`) : '',
      row('POSITION', `${it.lat.toFixed(3)}, ${it.lon.toFixed(3)}`),
      it.track ? row('ZUGBAHN', `${it.track.length} Meldungen (gestrichelte Linie)`) : '',
    ].join('')}</div>
    <div class="links small">QUELLEN: ${src || '—'} · <a href="https://eonet.gsfc.nasa.gov/" target="_blank" rel="noopener noreferrer">NASA EONET ↗</a></div>`;
  }

  async openQuake(q) {
    const w = infoWindow('event', { title: `⚠ ERDBEBEN M${q.mag.toFixed(1)}`, width: 380, onClose: () => this.shake.entities.removeAll() });
    const alert = { green: 'GRÜN · kaum Schäden erwartet', yellow: 'GELB · örtliche Schäden möglich', orange: 'ORANGE · erhebliche Schäden möglich', red: 'ROT · schwere Schäden erwartet' }[q.alert];
    w.body.innerHTML = `<div class="grid">${[
      row('ORT', esc(q.place || '—')),
      row('ZEIT', `${esc(new Date(q.time).toLocaleString('de-DE'))} (${ago(q.time)})`),
      row('MAGNITUDE', `<b class="hl">${q.mag.toFixed(1)}</b>`),
      row('TIEFE', `${fmt(q.depth, 1)} km`),
      row('POSITION', `${q.lat.toFixed(3)}, ${q.lon.toFixed(3)}`),
      row('SPÜRBAR (GESCH.)', `ca. ${fmt(feltRadiusKm(q.mag, q.depth))} km Radius`),
      q.felt ? row('MELDUNGEN', `${fmt(q.felt)} Personen haben es gespürt`) : '',
      q.mmi ? row('MAX. INTENSITÄT', `${fmt(q.mmi, 1)} MMI · ${MMI_TXT[Math.round(q.mmi)] || ''}`) : '',
      alert ? row('PAGER-WARNUNG', esc(alert), q.alert === 'red' || q.alert === 'orange' ? 'warn' : '') : '',
      q.tsunami ? row('TSUNAMI', 'Hinweis im Tsunami-Warnsystem', 'warn') : '',
    ].join('')}</div>
    <div class="shk small muted" style="padding:6px 10px 0">ShakeMap wird gesucht …</div>
    <div class="links small">Der Kreis ist eine grobe Schätzung. Liegt eine USGS-ShakeMap vor, werden die gemessenen Erschütterungszonen farbig eingezeichnet.
      <br><a href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">USGS-Seite ↗</a></div>`;
    this.shake.entities.removeAll();
    const shk = w.body.querySelector('.shk');
    try {
      const d = await (await fetch(q.detail)).json();
      const sm = d.properties?.products?.shakemap?.[0];
      const url = sm?.contents?.['download/cont_mmi.json']?.url;
      if (!url) { shk.textContent = 'Keine ShakeMap für dieses Beben (meist erst ab etwa M4,5 oder bei bewohnten Gebieten).'; return; }
      const cont = await (await fetch(url)).json();
      let n = 0;
      for (const f of cont.features || []) {
        const v = f.properties?.value;
        const col = Cesium.Color.fromCssColorString(f.properties?.color || MMI[Math.round(v)] || '#ffffff');
        const lines = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : f.geometry.type === 'LineString' ? [f.geometry.coordinates] : [];
        for (const l of lines) {
          if (l.length < 2) continue;
          this.shake.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(l.flatMap((p) => [p[0], p[1]])), width: v >= 6 ? 3 : 2, material: col.withAlpha(0.9), clampToGround: false } });
          n++;
        }
      }
      shk.innerHTML = n
        ? `ShakeMap eingezeichnet: ${n} Linien gleicher Erschütterung (MMI). <span style="color:${MMI[4]}">IV leicht</span> · <span style="color:${MMI[6]}">VI stark</span> · <span style="color:${MMI[8]}">VIII schwer</span>`
        : 'ShakeMap ohne Linien.';
    } catch (e) {
      shk.textContent = `ShakeMap nicht ladbar: ${e.message}`;
    }
  }

  search(q, limit = 5) {
    const t = q.trim().toLowerCase();
    if (t.length < 3) return [];
    return this.items.filter((i) => this.visibleItem(i) && (i.place || i.title || '').toLowerCase().includes(t)).slice(0, limit);
  }
}
