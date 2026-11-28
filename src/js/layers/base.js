// Basis für alle Datenebenen (Kameras, Flugzeuge, Schiffe, ...).
/* global Cesium */

export class Layer {
  /**
   * @param {object} o
   * @param {string} o.id      interne ID
   * @param {string} o.label   Anzeigename (Deutsch)
   * @param {string} o.icon    Symbolart für das Panel (camera|plane|ship|...)
   * @param {boolean} [o.soon] noch nicht verfügbar (nur im Panel angezeigt)
   */
  constructor({ id, label, icon, soon = false }) {
    Object.assign(this, { id, label, icon, soon });
    this.visible = !soon;
    this.globe = null;
    this.listeners = new Set();
  }

  attach(globe) { this.globe = globe; }
  get count() { return 0; }
  setVisible(v) { this.visible = v; this.changed(); }
  /** Text für den Hover-Tooltip */
  tooltip(item) { return item.name || item.id; }
  /** Klick auf ein Objekt */
  open(_item) {}

  onChange(fn) { this.listeners.add(fn); }
  changed() { this.listeners.forEach((fn) => fn(this)); }

  /** Billboard-ID, damit der Globus beim Klick die Ebene und das Objekt findet. */
  pickId(item) { return { __layer: this, item }; }
}

/**
 * Ebene für bewegte Objekte (Flugzeuge, Schiffe). Positionen kommen in Intervallen
 * aus einer API; dazwischen wird die Bewegung aus Kurs und Geschwindigkeit
 * fortgeschrieben (Koppelnavigation), damit die Symbole flüssig über den Globus
 * wandern. Neue Messpunkte werden weich eingeblendet statt zu springen.
 *
 * Unterklassen liefern über style(item) → { image, color, show, scale } das Aussehen.
 */
const R_EARTH = 6371000;
const BLEND_MS = 1500;
const TRAIL_MAX = 40;
const SCRATCH = window.Cesium ? new Cesium.Cartesian3() : null;

export class MovingLayer extends Layer {
  constructor(opts) {
    super(opts);
    this.objects = new Map(); // id → { item, bb, lat, lon, alt, heading, speed, t, expires, trail }
    this.selectedId = null;
    this.onTick = null;       // optionaler Hook pro Frame (z. B. Kamera verfolgen)
  }

  attach(globe) {
    super.attach(globe);
    this.collection = globe.viewer.scene.primitives.add(new Cesium.BillboardCollection());
    this.labels = globe.viewer.scene.primitives.add(new Cesium.LabelCollection());
    globe.viewer.scene.preRender.addEventListener(() => this._tick());
    this._sweep = setInterval(() => this.expire(), 5000);
  }

  get count() {
    let n = 0;
    for (const o of this.objects.values()) if (o.bb.show) n++;
    return n;
  }

  setVisible(v) {
    if (this.collection) this.collection.show = v;
    if (this.labels) this.labels.show = v;
    super.setVisible(v);
  }

  /** Aussehen eines Objekts – von Unterklassen überschrieben. */
  style(_item) { return { image: null, color: Cesium.Color.WHITE, show: true, scale: 1 }; }
  /** Beschriftung (z. B. Rufzeichen) – leer = keine. */
  labelText(_item) { return ''; }

  /**
   * items: [{ id, lat, lon, alt (m), heading (Grad), speed (m/s), age (s seit Messung), ttl (s) }]
   * Bestehende Objekte werden aktualisiert, neue angelegt. Entfernt wird nur über expire().
   */
  upsert(items, { silent = false } = {}) {
    const now = performance.now();
    for (const it of items) {
      if (!Number.isFinite(it.lat) || !Number.isFinite(it.lon)) continue;
      let o = this.objects.get(it.id);
      const t = now - (it.age || 0) * 1000;
      if (o && t < o.t - 500) {
        // älterer Messpunkt als der vorhandene (anderer Anbieter hinkt hinterher) → nur Zusatzinfos übernehmen
        Object.assign(o.item, pickDefined(o.item, it));
        o.expires = Math.max(o.expires, now + (it.ttl || 60) * 1000);
        continue;
      }
      if (!o) {
        const bb = this.collection.add({
          width: 26, height: 26,
          scaleByDistance: new Cesium.NearFarScalar(5e4, 1.25, 2e7, 0.35),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          // Ohne Tiefentest, sonst sind schwebende Objekte beim Picking oft "verdeckt" (nicht anklickbar).
          // Die Globus-Rückseite wird stattdessen in _tick() per Horizont-Test ausgeblendet.
        });
        o = { bb, trail: [], item: stripUndef(it) };
        this.objects.set(it.id, o);
      } else {
        // weich vom aktuell gezeichneten Punkt zum neuen Kurs überblenden
        if (o.curLat !== undefined) o.from = { lat: o.curLat, lon: o.curLon, alt: o.curAlt, t: now };
        o.item = { ...o.item, ...stripUndef(it) };
      }
      Object.assign(o, {
        lat: it.lat, lon: it.lon, alt: it.alt || 0,
        heading: it.heading ?? o.heading ?? 0, speed: it.speed || 0, t,
        expires: Math.max(o.expires || 0, now + (it.ttl || 60) * 1000),
      });
      const last = o.trail[o.trail.length - 1];
      if (!last || Math.abs(last[0] - it.lat) + Math.abs(last[1] - it.lon) > 0.002) {
        o.trail.push([it.lat, it.lon, o.alt]);
        if (o.trail.length > TRAIL_MAX) o.trail.shift();
      }
      o.bb.id = this.pickId(o.item);
      this.restyle(o);
    }
    if (!silent) this.changed();
  }

  restyle(o) {
    const st = this.style(o.item, o.item.id === this.selectedId);
    if (st.image && o.bb.image !== st.image) o.bb.image = st.image;
    o.bb.color = st.color;
    o.bb.show = st.show !== false;
    o.scale = st.scale || 1;
    o.bb.scale = o.hidden ? 0 : o.scale;
    o.bb.rotation = -Cesium.Math.toRadians(o.heading || 0);
    if (o.label) { o.label.show = o.bb.show && !o.hidden; o.label.text = this.labelText(o.item); }
  }

  restyleAll() {
    for (const o of this.objects.values()) this.restyle(o);
    this.changed();
  }

  /** Abgelaufene Objekte entfernen (keine frischen Daten mehr). */
  expire() {
    const now = performance.now();
    let n = 0;
    for (const [id, o] of this.objects) {
      if (o.expires < now && id !== this.selectedId) {
        this.collection.remove(o.bb);
        if (o.label) this.labels.remove(o.label);
        this.objects.delete(id);
        n++;
      }
    }
    if (n) this.changed();
  }

  /**
   * Nächstes Objekt in Bildschirmnähe (Pixel). Ersatz, falls scene.pick() das Objekt nicht trifft –
   * schwebende Billboards fallen beim GPU-Picking teils durch den Tiefentest.
   */
  nearest(screen, maxPx = 14) {
    if (!this.visible) return null;
    const scene = this.globe.viewer.scene;
    let best = null, bestD = maxPx * maxPx;
    const tmp = new Cesium.Cartesian2();
    for (const o of this.objects.values()) {
      if (!o.bb.show || o.hidden || !o.pos) continue;
      const p = Cesium.SceneTransforms.worldToWindowCoordinates(scene, o.pos, tmp);
      if (!p) continue;
      const d = (p.x - screen.x) ** 2 + (p.y - screen.y) ** 2;
      if (d < bestD) { bestD = d; best = o; }
    }
    return best ? this.pickId(best.item) : null;
  }

  /** Aktuell gezeichnete Position eines Objekts (Grad/Meter). */
  positionOf(id) {
    const o = this.objects.get(id);
    return o ? { lat: o.curLat ?? o.lat, lon: o.curLon ?? o.lon, alt: o.curAlt ?? o.alt } : null;
  }

  _tick() {
    if (!this.visible || !this.objects.size) return;
    const now = performance.now();
    const camH = this.globe.viewer.camera.positionCartographic.height;
    const showLabels = camH < 6e5;
    if (!showLabels && this._labelsOn) { this.labels.removeAll(); for (const o of this.objects.values()) o.label = null; }
    this._labelsOn = showLabels;
    const camPos = this.globe.viewer.camera.positionWC;
    if (!this._occ) this._occ = new Cesium.EllipsoidalOccluder(Cesium.Ellipsoid.WGS84, camPos);
    else this._occ.cameraPosition = camPos;
    const occ = this._occ;

    for (const o of this.objects.values()) {
      if (!o.bb.show) continue;
      const dt = Math.min((now - o.t) / 1000, 900);
      let lat = o.lat, lon = o.lon;
      if (o.speed > 0.5 && dt > 0) [lat, lon] = deadReckon(o.lat, o.lon, o.heading, o.speed * dt);
      let alt = o.alt;
      if (o.from && now - o.from.t < BLEND_MS) {
        const k = (now - o.from.t) / BLEND_MS;
        const e = k * k * (3 - 2 * k);
        lat = o.from.lat + (lat - o.from.lat) * e;
        let dl = lon - o.from.lon;
        if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
        lon = o.from.lon + dl * e;
        alt = o.from.alt + (alt - o.from.alt) * e;
      } else o.from = null;
      o.curLat = lat; o.curLon = lon; o.curAlt = alt;
      // Billboard kopiert die Position intern – Scratch-Objekt wiederverwenden, eigene Kopie für Labels/Verfolgen
      const pos = Cesium.Cartesian3.fromDegrees(lon, lat, alt, undefined, SCRATCH);
      o.bb.position = pos;
      o.pos = Cesium.Cartesian3.clone(pos, o.pos);
      const hidden = !occ.isPointVisible(pos);
      if (hidden !== o.hidden) {
        o.hidden = hidden;
        o.bb.scale = hidden ? 0 : o.scale;
        if (o.label) o.label.show = !hidden;
      }
      if (showLabels) {
        const txt = this.labelText(o.item);
        if (txt && !o.label && !o.hidden && Cesium.Cartesian3.distanceSquared(pos, camPos) < 4e11) {
          o.label = this.labels.add({
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            text: txt, font: '11px monospace', fillColor: Cesium.Color.fromCssColorString('#00ff66'),
            outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(14, -10), horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3e5),
            id: o.bb.id,
          });
        }
        if (o.label) o.label.position = pos;
      }
    }
    if (this.onTick) this.onTick(now);
  }
}

/** Punkt nach Strecke d (m) in Richtung heading (Grad) – Großkreis. */
export function deadReckon(latDeg, lonDeg, headingDeg, d) {
  const ad = d / R_EARTH;
  const h = headingDeg * Math.PI / 180;
  const lat1 = latDeg * Math.PI / 180, lon1 = lonDeg * Math.PI / 180;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(ad) + Math.cos(lat1) * Math.sin(ad) * Math.cos(h));
  const lon2 = lon1 + Math.atan2(Math.sin(h) * Math.sin(ad) * Math.cos(lat1), Math.cos(ad) - Math.sin(lat1) * Math.sin(lat2));
  return [lat2 * 180 / Math.PI, ((lon2 * 180 / Math.PI + 540) % 360) - 180];
}

/** Entfernung in Metern (Haversine). */
export function distance(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

function stripUndef(o) {
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') r[k] = v;
  return r;
}
/** Felder, die im neuen Datensatz gefüllt, im alten aber leer sind. */
function pickDefined(old, it) {
  const r = {};
  for (const [k, v] of Object.entries(it)) if ((old[k] === undefined || old[k] === null || old[k] === '') && v !== undefined && v !== null && v !== '') r[k] = v;
  return r;
}
