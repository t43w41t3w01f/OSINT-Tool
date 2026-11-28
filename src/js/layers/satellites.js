// Ebene: Satelliten und ISS in Echtzeit.
// Bahndaten (OMM) kommen alle 6 h von CelesTrak über GitHub Actions (data/satellites.json),
// die Position rechnet der Browser selbst aus (SGP4 mit satellite.js). Kein Server, kein Schlüssel.
/* global Cesium, satellite */
import { Layer } from './base.js';
import { markerIcon } from '../icons.js';
import { infoWindow, esc } from '../infowin.js';
import { log } from '../log.js';
import { openCamera } from '../player.js';

export const SAT_CATS = {
  station: { label: 'Raumstationen', color: '#ffffff', size: 7, def: true },
  gnss: { label: 'Navigation (GPS, Galileo …)', color: '#ffcc00', size: 4, def: true },
  weather: { label: 'Wettersatelliten', color: '#33e0ff', size: 4, def: true },
  science: { label: 'Wissenschaft', color: '#c58cff', size: 4, def: true },
  starlink: { label: 'Starlink', color: '#5c8cff', size: 2, def: false },
  oneweb: { label: 'OneWeb', color: '#ff8c5c', size: 2, def: false },
  other: { label: 'Sonstige aktive', color: '#00ff66', size: 2.5, def: true },
};
const ISS_ID = 25544;
const NASA_CHANNEL = 'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ'; // offizieller NASA-Kanal
const R_EARTH = 6371;

const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }));
const row = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;

export class SatelliteLayer extends Layer {
  constructor() {
    super({ id: 'satellites', label: 'SATELLITEN', icon: 'satellite' });
    this.sats = [];            // { name, norad, cospar, cat, satrec, pt }
    this.hiddenCats = new Set(Object.entries(SAT_CATS).filter(([, c]) => !c.def).map(([k]) => k));
    this.generated = null;
    this.cursor = 0;
    this.selected = null;
    this.followSat = null;     // Kamera hängt an diesem Satelliten
    this.issView = null;       // 'down' | 'horizon' | null
  }

  attach(globe) {
    super.attach(globe);
    const scene = globe.viewer.scene;
    this.points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    this.icons = scene.primitives.add(new Cesium.BillboardCollection());
    this.labels = scene.primitives.add(new Cesium.LabelCollection());
    this.orbit = globe.viewer.entities.add({ polyline: { positions: [], width: 1.5, material: new Cesium.PolylineGlowMaterialProperty({ glowPower: 0.2, color: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.8) }), arcType: Cesium.ArcType.NONE }, show: false });
    this.footprint = globe.viewer.entities.add({
      show: false,
      ellipse: { semiMajorAxis: 1, semiMinorAxis: 1, material: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.08), outline: true, outlineColor: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.6), height: 0 },
    });
    scene.preRender.addEventListener(() => this._tick());
  }

  get count() {
    let n = 0;
    for (const s of this.sats) if (s.pt.show) n++;
    return n;
  }

  async load(url = 'data/satellites.json') {
    if (!window.satellite) { log('satellite.js nicht geladen – Satelliten-Ebene aus', 'err'); return; }
    let data = null;
    try {
      const res = await fetch(`${url}?_=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (e) {
      log(`Satellitendaten der Seite nicht ladbar: ${e.message}`, 'warn');
    }
    // Leer oder älter als 3 Tage → direkt bei CelesTrak holen (erlaubt Browser-Abrufe)
    const stale = !data?.sats?.length || !data.generated || Date.now() - Date.parse(data.generated) > 3 * 864e5;
    if (stale) {
      try {
        data = await this._fromCelestrak();
        log('Satellitenbahnen direkt von CelesTrak geladen.');
      } catch (e) {
        log(`CelesTrak direkt nicht erreichbar: ${e.message}`, 'err');
      }
    }
    if (data?.sats?.length) {
      this.generated = data.generated;
      this.status = data.status;
      this._build(data);
      log(`${this.sats.length.toLocaleString('de-DE')} Satelliten geladen (CelesTrak, Stand ${data.generated ? new Date(data.generated).toLocaleString('de-DE') : '—'})`, data.status === 'ok' ? 'info' : 'warn');
    }
    clearTimeout(this._reload);
    this._reload = setTimeout(() => this.load(url), 3 * 3600 * 1000);
  }

  /** Ersatzweg: Bahndaten aller aktiven Satelliten direkt von CelesTrak, Einordnung über den Namen. */
  async _fromCelestrak() {
    const r = await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=json');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) throw new Error('leere Antwort');
    const FIELDS = ['EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'];
    const cat = (n) => {
      if (/^(ISS \(|CSS \(|TIANHE|WENTIAN|MENGTIAN)/.test(n)) return 'station';
      if (/^(NAVSTAR|GPS |GSAT0|GALILEO|COSMOS 2[45]\d\d \(GLONASS|GLONASS|BEIDOU|QZS|IRNSS)/.test(n)) return 'gnss';
      if (/^(NOAA |GOES|METEOSAT|METOP|HIMAWARI|FENGYUN|FY-|ELEKTRO|METEOR|DMSP|INSAT-3D|GK-2A)/.test(n)) return 'weather';
      if (/^STARLINK/.test(n)) return 'starlink';
      if (/^ONEWEB/.test(n)) return 'oneweb';
      if (/^(HST|HUBBLE|SWIFT|FERMI|TESS|NUSTAR|CHANDRA|AQUA|TERRA|LANDSAT|SENTINEL|ICESAT|GRACE|JASON|SMAP|CALIPSO)/.test(n)) return 'science';
      return 'other';
    };
    return {
      generated: new Date().toISOString(),
      status: 'ok',
      fields: FIELDS,
      sats: list.map((o) => [o.OBJECT_NAME, o.NORAD_CAT_ID, o.OBJECT_ID, cat(o.OBJECT_NAME), ...FIELDS.map((f) => (f === 'EPOCH' ? o[f] : Number(o[f])))]),
    };
  }

  _build(data) {
    this.points.removeAll();
    this.icons.removeAll();
    this.labels.removeAll();
    const f = data.fields;
    const scale = new Cesium.NearFarScalar(1e6, 1.6, 4e7, 0.8);
    const now = new Date();
    this.sats = [];
    for (const r of data.sats || []) {
      const omm = { OBJECT_NAME: r[0], NORAD_CAT_ID: r[1], OBJECT_ID: r[2] };
      f.forEach((k, i) => (omm[k] = r[4 + i]));
      let satrec;
      try { satrec = satellite.json2satrec(omm); } catch { continue; }
      if (!satrec || satrec.error) continue;
      const cat = SAT_CATS[r[3]] ? r[3] : 'other';
      const c = SAT_CATS[cat];
      const s = { name: r[0], norad: r[1], cospar: r[2], cat, satrec, epoch: omm.EPOCH, incl: omm.INCLINATION, mm: omm.MEAN_MOTION, ecc: omm.ECCENTRICITY };
      s.pt = this.points.add({
        color: Cesium.Color.fromCssColorString(c.color).withAlpha(cat === 'starlink' || cat === 'oneweb' ? 0.75 : 0.95),
        pixelSize: c.size,
        scaleByDistance: scale,
        outlineColor: Cesium.Color.BLACK.withAlpha(0.6),
        outlineWidth: c.size > 3 ? 1 : 0,
        id: this.pickId(s),
        show: false,
      });
      if (cat === 'station') {
        s.bb = this.icons.add({ image: markerIcon('satellite', s.norad === ISS_ID ? '#ffffff' : '#cccccc'), width: s.norad === ISS_ID ? 30 : 22, height: s.norad === ISS_ID ? 30 : 22, id: this.pickId(s), show: false });
        if (s.norad === ISS_ID || /TIANHE|CSS/.test(s.name)) {
          s.lb = this.labels.add({ text: s.norad === ISS_ID ? 'ISS' : 'TIANGONG', font: 'bold 12px monospace', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(18, -4), horizontalOrigin: Cesium.HorizontalOrigin.LEFT, show: false });
        }
      }
      this._place(s, now);
      this.sats.push(s);
    }
    this.iss = this.sats.find((s) => s.norad === ISS_ID) || null;
    this._applyVisibility();
  }

  /** Position eines Satelliten zum Zeitpunkt date (Cartesian3, Erd-fest) oder null. */
  ecf(s, date) {
    const pv = satellite.propagate(s.satrec, date);
    if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
    const p = satellite.eciToEcf(pv.position, satellite.gstime(date));
    if (!Number.isFinite(p.x)) return null;
    return { pos: new Cesium.Cartesian3(p.x * 1000, p.y * 1000, p.z * 1000), vel: pv.velocity };
  }

  _place(s, date) {
    const r = this.ecf(s, date);
    if (!r) { s.dead = true; s.pt.show = false; return; }
    s.dead = false;
    s.pos = r.pos;
    s.vel = r.vel;
    s.pt.position = r.pos;
    if (s.bb) s.bb.position = r.pos;
    if (s.lb) s.lb.position = r.pos;
  }

  _tick() {
    if (!this.sats.length) return;
    const now = new Date();
    // Alle Satelliten einmal pro Sekunde neu berechnen, verteilt auf die Frames
    if (this.visible) {
      const per = Math.ceil(this.sats.length / 50);
      for (let i = 0; i < per; i++) {
        const s = this.sats[this.cursor];
        if (s.pt.show || s.bb?.show) this._place(s, now);
        this.cursor = (this.cursor + 1) % this.sats.length;
      }
    }
    // Ausgewählte/verfolgte Objekte jeden Frame (flüssig)
    for (const s of new Set([this.selected, this.followSat, this.issView ? this.iss : null, this.iss])) {
      if (s) this._place(s, now);
    }
    if (this.selected && this.footprint.show) this._updateFootprint(this.selected);
    if (this.selected && Date.now() - (this._orbitAt || 0) > 60000) { this._orbitAt = Date.now(); this._drawOrbit(this.selected); }
    if (this.issView && this.iss) this._issCamera(now);
    else if (this.followSat?.pos) this._followCamera();
  }

  _applyVisibility() {
    for (const s of this.sats) {
      const on = this.visible && !this.hiddenCats.has(s.cat) && !s.dead;
      s.pt.show = on && !s.bb;
      if (s.bb) s.bb.show = on;
      if (s.lb) s.lb.show = on;
      if (on) this._place(s, new Date());
    }
    this.changed();
  }

  setVisible(v) {
    this.visible = v;
    if (!v) { this.stopIssView(); this.select(null); }
    this._applyVisibility();
  }

  toggleCat(cat, on) {
    if (on) this.hiddenCats.delete(cat); else this.hiddenCats.add(cat);
    this._applyVisibility();
  }

  catCount(cat) { return this.sats.reduce((n, s) => n + (s.cat === cat), 0); }

  tooltip(s) {
    const h = this.altitude(s);
    return `🛰 ${s.name}\n${SAT_CATS[s.cat].label} · ${fmt(h)} km Höhe`;
  }

  altitude(s) {
    if (!s.pos) return null;
    return Cesium.Cartographic.fromCartesian(s.pos).height / 1000;
  }

  // ------------------------------------------------------------ Auswahl, Bahn, Fußabdruck
  select(s) {
    this.selected = s;
    this.orbit.show = !!s;
    this.footprint.show = !!s;
    if (s) {
      this._drawOrbit(s);
      this._updateFootprint(s);
    }
  }

  _drawOrbit(s) {
    const periodMin = 1440 / (s.mm || 15);
    const steps = 180;
    const t0 = Date.now() - (periodMin * 60000) / 2;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const r = this.ecf(s, new Date(t0 + (i / steps) * periodMin * 60000));
      if (r) pts.push(r.pos);
    }
    this.orbit.polyline.positions = pts;
  }

  _updateFootprint(s) {
    if (!s.pos) return;
    const c = Cesium.Cartographic.fromCartesian(s.pos);
    const h = c.height / 1000;
    // Sichtkreis: alles, was den Satelliten über dem Horizont sieht
    const radius = R_EARTH * Math.acos(R_EARTH / (R_EARTH + h)) * 1000;
    this.footprint.position = Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, 0);
    this.footprint.ellipse.semiMajorAxis = radius;
    this.footprint.ellipse.semiMinorAxis = radius;
  }

  // ------------------------------------------------------------ Kamera
  follow(s) {
    this.followSat = s;
    if (!s) this.globe.viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  }

  _followCamera() {
    const s = this.followSat;
    const cam = this.globe.viewer.camera;
    const h = this.altitude(s) || 500;
    cam.lookAt(s.pos, new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-60), Math.max(1.5e6, h * 4000)));
  }

  /** Blick von der ISS: Kamera sitzt an der ISS und schaut nach unten oder in Flugrichtung zum Horizont. */
  startIssView(mode = 'horizon') {
    if (!this.iss) return log('ISS nicht in den Daten', 'warn');
    if (!this.visible) this.setVisible(true);
    this.follow(null);
    this.issView = mode;
    const ctrl = this.globe.viewer.scene.screenSpaceCameraController;
    ctrl.enableInputs = false;
    this.globe.viewer.scene.screenSpaceCameraController.minimumZoomDistance = 1;
    if (this.iss.bb) this.iss.bb.show = false;
    if (this.iss.lb) this.iss.lb.show = false;
    this.orbit.show = false;
    this.footprint.show = false;
    document.body.classList.add('iss-view');
    log(`ISS-Sicht aktiv (${mode === 'down' ? 'Blick nach unten' : 'Blick zum Horizont'}) · Esc beendet`);
    this._esc = (e) => { if (e.key === 'Escape') this.stopIssView(); };
    addEventListener('keydown', this._esc);
    this.onIssView?.(mode);
  }

  stopIssView() {
    if (!this.issView) return;
    this.issView = null;
    const ctrl = this.globe.viewer.scene.screenSpaceCameraController;
    ctrl.enableInputs = true;
    ctrl.minimumZoomDistance = 80;
    document.body.classList.remove('iss-view');
    this.orbit.show = this.footprint.show = !!this.selected;
    removeEventListener('keydown', this._esc);
    this._applyVisibility();
    const c = this.iss?.pos && Cesium.Cartographic.fromCartesian(this.iss.pos);
    if (c) this.globe.flyTo(Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude), 6e6, 1.5);
    this.onIssView?.(null);
  }

  _issCamera(now) {
    const s = this.iss;
    if (!s.pos) return;
    const cam = this.globe.viewer.camera;
    const here = Cesium.Cartographic.fromCartesian(s.pos);
    const ahead = this.ecf(s, new Date(now.getTime() + 10000));
    let heading = 0;
    if (ahead) {
      const a = Cesium.Cartographic.fromCartesian(ahead.pos);
      const dLon = a.longitude - here.longitude;
      const y = Math.sin(dLon) * Math.cos(a.latitude);
      const x = Math.cos(here.latitude) * Math.sin(a.latitude) - Math.sin(here.latitude) * Math.cos(a.latitude) * Math.cos(dLon);
      heading = Math.atan2(y, x);
    }
    const pitch = this.issView === 'down' ? -Math.PI / 2 + 0.001 : Cesium.Math.toRadians(-22);
    cam.setView({ destination: s.pos, orientation: { heading, pitch, roll: 0 } });
  }

  // ------------------------------------------------------------ Infofenster
  open(s) {
    this.select(s);
    const w = infoWindow('satellite', { title: `🛰 ${s.name}`, width: 360, onClose: () => { this.select(null); this.follow(null); } });
    const isIss = s.norad === ISS_ID;
    w.body.innerHTML = `
      <div class="grid live"></div>
      <div class="grid static"></div>
      <div class="row btnrow">
        <button class="btn" data-a="follow">⌖ VERFOLGEN</button>
        ${isIss ? '<button class="btn" data-a="iss">◉ ISS-SICHT</button>' : ''}
      </div>
      ${isIss ? `<div class="row btnrow">
        <button class="btn" data-a="issdown">⇣ BLICK NACH UNTEN</button>
        <button class="btn" data-a="nasa">▶ NASA-LIVESTREAM</button>
      </div>
      <div class="links small">Die ISS-Sicht ist eine Simulation mit unseren Satellitenbildern an der echten ISS-Position. Der NASA-Livestream zeigt echtes Bild, wenn NASA gerade sendet.</div>` : ''}
      <div class="links small">EXTERN:
        <a href="https://www.n2yo.com/satellite/?s=${s.norad}" target="_blank" rel="noopener noreferrer">N2YO ↗</a> ·
        <a href="https://celestrak.org/satcat/table-satcat.php?CATNR=${s.norad}" target="_blank" rel="noopener noreferrer">CelesTrak ↗</a>
        ${isIss ? ' · <a href="https://spotthestation.nasa.gov/" target="_blank" rel="noopener noreferrer">Spot the Station ↗</a>' : ''}
      </div>`;
    const $ = (q) => w.body.querySelector(q);
    const fb = $('[data-a=follow]');
    const sync = () => fb.classList.toggle('active', this.followSat === s);
    fb.onclick = () => { this.stopIssView(); this.follow(this.followSat === s ? null : s); sync(); };
    sync();
    if (isIss) {
      $('[data-a=iss]').onclick = () => this.startIssView('horizon');
      $('[data-a=issdown]').onclick = () => this.startIssView('down');
      $('[data-a=nasa]').onclick = () => {
        const c = Cesium.Cartographic.fromCartesian(s.pos);
        openCamera({ id: 'nasa-iss', name: 'NASA · Live von der ISS (falls gesendet wird)', type: 'youtube', url: NASA_CHANNEL, page: 'https://www.nasa.gov/live/', lat: Cesium.Math.toDegrees(c.latitude), lon: Cesium.Math.toDegrees(c.longitude), source: 'nasa' }, { sources: { nasa: { label: 'NASA (YouTube)' } }, globe: this.globe });
      };
    }
    const period = 1440 / (s.mm || 15);
    $('.static').innerHTML = [
      row('KATEGORIE', esc(SAT_CATS[s.cat].label)),
      row('NORAD-NR.', s.norad),
      row('COSPAR-ID', esc(s.cospar || '—')),
      row('START', esc(s.cospar ? s.cospar.slice(0, 4) : '—')),
      row('UMLAUFZEIT', `${fmt(period, 1)} min · ${fmt(1440 / period, 1)} Umläufe/Tag`),
      row('BAHNNEIGUNG', `${fmt(s.incl, 1)}°`),
      row('BAHNDATEN', `Stand ${esc(new Date(s.epoch + (/Z$/.test(s.epoch) ? '' : 'Z')).toLocaleString('de-DE'))}`),
    ].join('');
    const live = () => {
      if (!s.pos) return;
      const c = Cesium.Cartographic.fromCartesian(s.pos);
      const v = s.vel ? Math.hypot(s.vel.x, s.vel.y, s.vel.z) : null;
      $('.live').innerHTML = [
        row('HÖHE', `${fmt(c.height / 1000)} km`),
        row('GESCHW.', v ? `${fmt(v, 2)} km/s · ${fmt(v * 3600)} km/h` : '—'),
        row('POSITION', `${Cesium.Math.toDegrees(c.latitude).toFixed(3)}, ${Cesium.Math.toDegrees(c.longitude).toFixed(3)}`),
        row('SICHTKREIS', `${fmt(R_EARTH * Math.acos(R_EARTH / (R_EARTH + c.height / 1000)))} km Radius`),
      ].join('');
    };
    live();
    w.every(1000, live);
  }

  centerOn(s) {
    if (!s.pos) return;
    const c = Cesium.Cartographic.fromCartesian(s.pos);
    this.globe.flyTo(Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude), Math.max(3e6, c.height * 6), 2);
  }

  search(q, limit = 8) {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const out = [];
    for (const s of this.sats) {
      if (s.name.toLowerCase().includes(t) || String(s.norad) === t || (t === 'iss' && s.norad === ISS_ID)) {
        out.push(s);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
}
