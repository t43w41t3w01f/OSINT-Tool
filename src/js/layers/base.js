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
 * fortgeschrieben, damit die Symbole flüssig über den Globus wandern.
 */
export class MovingLayer extends Layer {
  constructor(opts) {
    super(opts);
    this.objects = new Map(); // id → { item, bb, lat, lon, alt, heading, speed, t }
  }

  attach(globe) {
    super.attach(globe);
    this.collection = globe.viewer.scene.primitives.add(new Cesium.BillboardCollection());
    globe.viewer.scene.preRender.addEventListener(() => this._tick());
  }

  get count() { return this.objects.size; }

  setVisible(v) {
    if (this.collection) this.collection.show = v;
    super.setVisible(v);
  }

  /** items: [{ id, lat, lon, alt (m), heading (Grad), speed (m/s), ... }] */
  upsert(items, image) {
    const now = performance.now();
    const seen = new Set();
    for (const it of items) {
      seen.add(it.id);
      let o = this.objects.get(it.id);
      if (!o) {
        const bb = this.collection.add({
          image, width: 26, height: 26,
          scaleByDistance: new Cesium.NearFarScalar(2e5, 1.2, 1.5e7, 0.45),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          id: null,
        });
        o = { bb };
        this.objects.set(it.id, o);
      }
      Object.assign(o, { item: it, lat: it.lat, lon: it.lon, alt: it.alt || 0, heading: it.heading || 0, speed: it.speed || 0, t: now });
      o.bb.id = this.pickId(it);
      o.bb.rotation = -Cesium.Math.toRadians(o.heading);
    }
    for (const [id, o] of this.objects) {
      if (!seen.has(id)) { this.collection.remove(o.bb); this.objects.delete(id); }
    }
    this.changed();
  }

  _tick() {
    if (!this.visible || !this.objects.size) return;
    const now = performance.now();
    const R = 6371000;
    for (const o of this.objects.values()) {
      const dt = Math.min((now - o.t) / 1000, 600);
      const d = (o.speed * dt) / R;
      const h = Cesium.Math.toRadians(o.heading);
      const lat1 = Cesium.Math.toRadians(o.lat), lon1 = Cesium.Math.toRadians(o.lon);
      const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(h));
      const lon2 = lon1 + Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
      o.bb.position = Cesium.Cartesian3.fromRadians(lon2, lat2, o.alt);
    }
  }
}
