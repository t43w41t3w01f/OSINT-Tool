// Ebene: Schiffe und Boote in Echtzeit (AIS).
//
// Quellen (beide kostenlos):
//  - Digitraffic (Finnland): Ostsee komplett, ohne Schlüssel. Erst alles, dann alle 10 s die Änderungen.
//  - AISStream.io (weltweit): Live-WebSocket über den eigenen Cloudflare-Worker (Schlüssel bleibt dort).
//    Abo = sichtbarer Ausschnitt; ändert sich der Ausschnitt deutlich, wird neu abonniert.
// Zwischen den Meldungen fahren die Schiffe per Koppelnavigation (Kurs + Fahrt) weiter.
/* global Cesium */
import { MovingLayer } from './base.js';
import { vehicleIcon } from '../icons.js';
import { log } from '../log.js';
import {
  shipStatus, ais, detectAis, dtGet, fromDtLocation, fromDtVessel, fromAisStream,
  shipCategory, CATEGORIES, mmsiCountry,
} from '../ships/providers.js';
import { openShipWindow } from '../ships/window.js';

const DT_EVERY = 10e3;            // Digitraffic: Änderungen alle 10 s
const DT_META_EVERY = 10 * 60e3;  // Stammdaten-Änderungen alle 10 min
const DT_TTL = 30 * 60;           // s – stillliegende Schiffe melden sich nur alle 3–6 min
const AIS_TTL = 20 * 60;          // s
const FLUSH_MS = 1000;            // gesammelte Live-Meldungen einmal pro Sekunde einarbeiten
const RESUB_MS = 4000;            // Ausschnitt muss so lange stabil sein, bevor neu abonniert wird
const MAX_INFO = 150000;

const C = window.Cesium;
const COL = !C ? {} : Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, Cesium.Color.fromCssColorString(v.color)]));

export class ShipLayer extends MovingLayer {
  constructor() {
    super({ id: 'ships', label: 'SCHIFFE', icon: 'ship' });
    this.icons = { moving: vehicleIcon('vessel', '#fff'), still: vehicleIcon('moored', '#fff') };
    this.info = new Map();        // mmsi → Stammdaten (Name, Typ, Ziel, ETA, Maße …)
    this.filters = { movingOnly: false, hidden: new Set() };
    this.pending = new Map();     // gesammelte Live-Positionen bis zum nächsten flush
    this.dt = { from: 0, metaFrom: 0, timer: null, busy: false };
    this.ws = null;
    this.sub = null;              // aktuell abonnierter Ausschnitt (JSON)
    this.following = false;
  }

  attach(globe) {
    super.attach(globe);
    this.trailLine = globe.viewer.scene.primitives.add(new Cesium.PolylineCollection());
    this.onTick = () => this._follow();
    globe.viewer.camera.changed.addEventListener(() => this._viewChanged());
    setInterval(() => this._flush(), FLUSH_MS);
    this._startDigitraffic();
    detectAis().then(() => this._startAis());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      this._dtPoll();
      if (this.visible && ais.key && !this.ws) this._connect();
    });
  }

  setVisible(v) {
    super.setVisible(v);
    if (v) { this._dtPoll(); if (ais.key && !this.ws) this._connect(); } else this._disconnect();
  }

  // ------------------------------------------------------------ Aussehen
  style(it, selected) {
    const cat = shipCategory(it.shipType);
    const moving = (it.sog ?? 0) >= 0.5;
    let show = !this.filters.hidden.has(cat);
    if (this.filters.movingOnly && !moving) show = false;
    if (selected) show = true;
    const len = it.length || 0;
    const size = len > 250 ? 1.25 : len > 120 ? 1.1 : len && len < 25 ? 0.75 : 0.9;
    return {
      image: moving ? this.icons.moving : this.icons.still,
      color: selected ? Cesium.Color.WHITE : it.navStat === 14 ? COL.sar : COL[cat],
      show,
      scale: (selected ? 1.5 : 1) * (moving ? size : size * 0.7),
    };
  }

  labelText(it) { return it.name || ''; }

  tooltip(it) {
    const cat = CATEGORIES[shipCategory(it.shipType)].label;
    const cc = mmsiCountry(it.mmsi);
    const spd = it.sog != null ? `${it.sog.toFixed(1).replace('.', ',')} kn` : '— kn';
    const crs = it.cog != null ? `${Math.round(it.cog)}°` : '';
    return `⛴ ${it.name || 'MMSI ' + it.mmsi}${cc ? '  [' + cc + ']' : ''}\n${cat}${it.destination ? ' → ' + it.destination : ''}\n${spd}  ${crs}`.trim();
  }

  open(it) { this.select(it.id); }

  setFilter(k, v) { this.filters[k] = v; this.restyleAll(); }
  toggleCategory(cat) {
    if (this.filters.hidden.has(cat)) this.filters.hidden.delete(cat); else this.filters.hidden.add(cat);
    this.restyleAll();
  }

  // ------------------------------------------------------------ Auswahl & Verfolgen
  select(id) {
    const prev = this.selectedId;
    this.selectedId = id;
    if (prev && this.objects.has(prev)) this.restyle(this.objects.get(prev));
    this.trailLine.removeAll();
    if (!id) { this.follow(false); return; }
    const o = this.objects.get(id);
    if (o) this.restyle(o);
    openShipWindow(this, id);
  }

  /** Bisherige Fahrtspur des ausgewählten Schiffs (aus den empfangenen Positionen). */
  drawTrail() {
    this.trailLine.removeAll();
    const o = this.objects.get(this.selectedId);
    if (!o || o.trail.length < 2) return;
    const p = this.positionOf(this.selectedId);
    const pts = [...o.trail.map(([la, lo]) => [lo, la]), [p.lon, p.lat]].flat();
    this.trailLine.add({
      positions: Cesium.Cartesian3.fromDegreesArray(pts),
      width: 2,
      material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.8) }),
    });
  }

  follow(on) {
    this.following = on;
    const cam = this.globe.viewer.camera;
    if (on) {
      const p = this.positionOf(this.selectedId);
      if (!p) return;
      cam.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0), 1), {
        offset: new Cesium.HeadingPitchRange(cam.heading, Cesium.Math.toRadians(-40), 8000), duration: 1.5,
        complete: () => { this._followRange = 8000; this._followReady = true; },
      });
      this._followReady = false;
    } else {
      this._followReady = false;
      cam.lookAtTransform(Cesium.Matrix4.IDENTITY);
    }
    this.changed();
  }

  _follow() {
    if (!this.following || !this._followReady) return;
    const o = this.objects.get(this.selectedId);
    if (!o?.pos) return;
    const cam = this.globe.viewer.camera;
    const range = cam.transform.equals(Cesium.Matrix4.IDENTITY) ? this._followRange : Cesium.Cartesian3.magnitude(cam.position);
    cam.lookAt(o.pos, new Cesium.HeadingPitchRange(cam.heading, cam.pitch, range));
  }

  centerOn(id) {
    const p = this.positionOf(id);
    if (p) this.globe.flyTo(p.lon, p.lat, 15000, 1.5);
  }

  // ------------------------------------------------------------ Daten einarbeiten
  /** Stammdaten zusammenführen und auf das Schiff übertragen (falls es schon auf dem Globus ist). */
  _mergeInfo(inf) {
    if (!inf?.id) return;
    const old = this.info.get(inf.id) || {};
    const merged = { ...old };
    for (const [k, v] of Object.entries(inf)) if (v !== undefined && v !== null && v !== '') merged[k] = v;
    this.info.set(inf.id, merged);
    if (this.info.size > MAX_INFO) this.info.delete(this.info.keys().next().value);
    const o = this.objects.get(inf.id);
    if (o) { Object.assign(o.item, merged); this.restyle(o); }
  }

  _ingest(positions, ttl) {
    const items = [];
    for (const p of positions) {
      if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      const inf = this.info.get(p.id);
      if (p.name && (!inf || !inf.name)) this._mergeInfo({ id: p.id, name: p.name });
      items.push({ ...this.info.get(p.id), ...p, ttl });
    }
    if (items.length) this.upsert(items, { silent: true });
    this._changedSoon();
  }

  _changedSoon() {
    if (this._chg) return;
    this._chg = setTimeout(() => { this._chg = null; this.changed(); }, 800);
  }

  _ok(src, n) {
    const s = shipStatus[src];
    s.ok++; s.state = 'ok'; s.last = Date.now(); s.error = '';
    if (n != null) s.count = n;
  }
  _fail(src, e) {
    const s = shipStatus[src];
    s.fail++; s.state = 'error'; s.error = e.message || String(e);
    this._changedSoon();
  }

  // ------------------------------------------------------------ Digitraffic (Ostsee)
  async _startDigitraffic() {
    try {
      const vessels = await dtGet('/api/ais/v1/vessels');
      for (const v of vessels) this._mergeInfo(fromDtVessel(v));
      this.dt.metaFrom = Date.now() - 60e3;
    } catch (e) {
      log(`Digitraffic-Stammdaten nicht ladbar (${e.message}) – Schiffe erscheinen ohne Namen`, 'warn');
    }
    await this._dtPoll();
    this.dt.timer = setInterval(() => this._dtPoll(), DT_EVERY);
  }

  async _dtPoll() {
    if (this.dt.busy || !this.visible || document.hidden) return;
    this.dt.busy = true;
    const first = !this.dt.from;
    try {
      const since = this.dt.from ? `?from=${this.dt.from - 5000}` : '';
      const d = await dtGet(`/api/ais/v1/locations${since}`);
      const pos = (d.features || []).map(fromDtLocation);
      this.dt.from = d.dataUpdatedTime ? Date.parse(d.dataUpdatedTime) : Date.now();
      this._ingest(pos, DT_TTL);
      let n = 0;
      for (const o of this.objects.values()) if (o.item.src === 'digitraffic') n++;
      this._ok('digitraffic', n);
      if (first) log(`Digitraffic: ${pos.length.toLocaleString('de-DE')} Schiffe in der Ostsee`);
      if (Date.now() - this.dt.metaFrom > DT_META_EVERY && this.dt.metaFrom) {
        const from = this.dt.metaFrom;
        this.dt.metaFrom = Date.now();
        dtGet(`/api/ais/v1/vessels?from=${from - 60e3}`).then((vs) => vs.forEach((v) => this._mergeInfo(fromDtVessel(v)))).catch(() => {});
      }
    } catch (e) {
      this._fail('digitraffic', e);
      if (first) log(`Digitraffic nicht erreichbar (${e.message})`, 'warn');
    } finally {
      this.dt.busy = false;
    }
  }

  // ------------------------------------------------------------ AISStream (weltweit, über Worker)
  _startAis() {
    const s = shipStatus.aisstream;
    if (!ais.base) {
      s.state = 'error'; s.error = 'Worker nicht erreichbar';
      log('Schiffe weltweit: Worker nicht erreichbar – nur Ostsee (Digitraffic)', 'warn');
    } else if (!ais.key) {
      s.state = 'error'; s.error = 'Kein AISSTREAM_API_KEY im Worker';
      log('Schiffe weltweit: im Worker ist noch kein AISStream-Schlüssel hinterlegt (siehe README) – nur Ostsee', 'warn');
    } else {
      log(`Schiffe weltweit über ${ais.base.replace(/^https?:\/\//, '')} (AISStream)`);
      this._connect();
    }
    this._changedSoon();
  }

  /** Sichtbarer Ausschnitt als AISStream-Boxen [[lat,lon],[lat,lon]]. */
  _boxes() {
    const cam = this.globe.viewer.camera;
    const r = cam.computeViewRectangle(Cesium.Ellipsoid.WGS84);
    if (!r || cam.positionCartographic.height > 6e6) return [[[-90, -180], [90, 180]]];
    const d = Cesium.Math.toDegrees;
    // etwas Rand, damit Schiffe am Bildrand nicht fehlen; auf 0,5° runden, damit kleine Bewegungen nichts auslösen
    const pad = 0.5, rd = (v) => Math.round(v * 2) / 2;
    const s = Math.max(-90, rd(d(r.south)) - pad), n = Math.min(90, rd(d(r.north)) + pad);
    let w = rd(d(r.west)) - pad, e = rd(d(r.east)) + pad;
    if (e - w >= 300 || (w > e && 360 - w + e >= 300)) return [[[s, -180], [n, 180]]];
    if (w < -180) w += 360;
    if (e > 180) e -= 360;
    if (w <= e) return [[[s, w], [n, e]]];
    return [[[s, w], [n, 180]], [[s, -180], [n, e]]]; // über die Datumsgrenze
  }

  _viewChanged() {
    if (!this.ws || !ais.key) return;
    clearTimeout(this._resubT);
    this._resubT = setTimeout(() => {
      const sub = JSON.stringify(this._boxes());
      if (sub !== this.sub) this._connect(); // neu abonnieren
    }, RESUB_MS);
  }

  _connect() {
    if (!this.visible || !ais.base || !ais.key) return;
    this._disconnect();
    const url = ais.base.replace(/^http/, 'ws') + '/ais/stream';
    const boxes = this._boxes();
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.sub = JSON.stringify(boxes);
    const dec = new TextDecoder();
    const s = shipStatus.aisstream;
    ws.onopen = () => {
      ws.send(JSON.stringify({ BoundingBoxes: boxes }));
      this._retry = 0;
      s.state = 'ok'; s.error = '';
      this._changedSoon();
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : dec.decode(ev.data)); } catch { return; }
      if (m.error) { this._fail('aisstream', new Error(m.error)); return; }
      const r = fromAisStream(m);
      if (!r) return;
      s.msgs++;
      if (r.info) this._mergeInfo(r.info);
      if (r.pos) this.pending.set(r.mmsi, r.pos);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return; // absichtlich ersetzt
      this.ws = null;
      if (ev.reason) s.error = ev.reason;
      s.state = 'error';
      this._changedSoon();
      if (!this.visible || document.hidden) return;
      const wait = Math.min(120e3, 3e3 * 2 ** (this._retry = (this._retry || 0) + 1));
      if (this._retry === 1 || this._retry % 5 === 0) log(`AISStream-Verbindung getrennt${ev.reason ? ` (${ev.reason})` : ''} – neuer Versuch in ${Math.round(wait / 1000)} s`, 'warn');
      clearTimeout(this._reconT);
      this._reconT = setTimeout(() => this._connect(), wait);
    };
  }

  _disconnect() {
    clearTimeout(this._reconT);
    const ws = this.ws;
    this.ws = null;
    if (ws) try { ws.close(); } catch { /* egal */ }
  }

  _flush() {
    if (!this.pending.size) return;
    const list = [...this.pending.values()];
    this.pending.clear();
    this._ingest(list, AIS_TTL);
    let n = 0;
    for (const o of this.objects.values()) if (o.item.src === 'aisstream') n++;
    this._ok('aisstream', n);
  }

  // ------------------------------------------------------------ Suche
  search(q, limit = 20) {
    const t = q.trim().toUpperCase();
    if (t.length < 2) return [];
    const out = [];
    for (const o of this.objects.values()) {
      const it = o.item;
      if ((it.name || '').toUpperCase().includes(t) || it.mmsi === t || String(it.imo || '') === t || (it.callSign || '').toUpperCase() === t) {
        out.push(it);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
}
