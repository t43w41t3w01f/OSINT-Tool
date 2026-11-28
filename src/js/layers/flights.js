// Ebene: Flugzeuge in Echtzeit (ADS-B aus freien Community-Netzen).
//
// Ladestrategie (schont die Limits der kostenlosen Dienste):
//  - Globus-Ansicht: OpenSky liefert alle paar Minuten die ganze Welt. Fällt OpenSky aus,
//    werden reihum Umkreise um die großen Luftverkehrs-Drehkreuze abgefragt.
//  - Herangezoomt: nur der sichtbare Ausschnitt, in Kacheln à max. 250 NM, verteilt auf
//    adsb.lol / airplanes.live / adsb.fi (je ~1 Anfrage/s), Mitte zuerst, alle paar Sekunden.
//  - Militärflüge weltweit einmal pro Minute, das ausgewählte Flugzeug alle 3 s.
// Zwischen den Messungen werden die Flugzeuge per Koppelnavigation weiterbewegt.
/* global Cesium */
import { MovingLayer, distance } from './base.js';
import { vehicleIcon } from '../icons.js';
import { log } from '../log.js';
import { READSB, OPENSKY, status, getJSON, track, available, fromReadsb, fromOpenSky, list, proxy, detectProxy, HUBS, fromSnapshot, fetchSnapshot } from '../flights/providers.js';
import { findAircraft } from '../flights/lookup.js';
import { openFlightWindow } from '../flights/window.js';

const NM = 1.852; // km
const TILE_KM = 250 * NM;
const GLOBAL_KM = 1700;         // ab diesem Sichtradius: Globus-Modus
const OPENSKY_EVERY = 300e3;    // ms (≈ 4 Credits pro Abruf, 400/Tag frei)
const OPENSKY_MIN = 120e3;
const MIL_EVERY = 60e3;
const SELECTED_EVERY = 3e3;
const MAX_INFLIGHT = 2;
const SNAPSHOT_EVERY = 40e3;     // ms – nachsehen, ob es einen neuen Schnappschuss gibt (304 kostet nichts)
const SNAPSHOT_TTL = 3600;      // s – Obergrenze; wer im neuen Schnappschuss fehlt, verschwindet sofort


const ALT_STOPS = [ // Höhe (ft) → Farbe
  [0, '#7dff9a'], [5000, '#00ff66'], [15000, '#00e0b0'], [25000, '#33e0ff'], [35000, '#7aa8ff'], [45000, '#c38bff'],
];
const C = window.Cesium;
const COL = !C ? {} : {
  ground: Cesium.Color.fromCssColorString('#6f8f78'),
  mil: Cesium.Color.fromCssColorString('#ffcc00'),
  emergency: Cesium.Color.fromCssColorString('#ff3355'),
  selected: Cesium.Color.WHITE,
};
const altColors = (() => {
  const out = [];
  if (!C) return out;
  const mix = (a, b, k) => Cesium.Color.lerp(Cesium.Color.fromCssColorString(a), Cesium.Color.fromCssColorString(b), k, new Cesium.Color());
  for (let ft = 0; ft <= 45000; ft += 1000) {
    let i = ALT_STOPS.findIndex(([f]) => f > ft);
    if (i < 0) { out.push(Cesium.Color.fromCssColorString(ALT_STOPS.at(-1)[1])); continue; }
    const [f0, c0] = ALT_STOPS[i - 1], [f1, c1] = ALT_STOPS[i];
    out.push(mix(c0, c1, (ft - f0) / (f1 - f0)));
  }
  return out;
})();
export const altColorCss = (ft) => altColors[Math.max(0, Math.min(45, Math.round((ft || 0) / 1000)))].toCssColorString();

export class FlightLayer extends MovingLayer {
  constructor() {
    super({ id: 'flights', label: 'FLUGZEUGE', icon: 'plane' });
    this.icons = { jet: vehicleIcon('plane', '#fff'), light: vehicleIcon('light', '#fff'), heli: vehicleIcon('heli', '#fff') };
    this.filters = { ground: true, milOnly: false, emergencyOnly: false, minAlt: 0 };
    this.mode = 'global';
    this.tiles = [];
    this.tileSeen = new Map();     // tile key → letzter Abruf (ms)
    this.inflight = 0;
    this.rr = 0;                   // Round-Robin über Anbieter
    this.last = { opensky: -Infinity, mil: -Infinity, selected: 0, hub: new Map() };
    this.emergencies = new Set();
    this.following = false;
  }

  attach(globe) {
    super.attach(globe);
    this.routeLines = globe.viewer.scene.primitives.add(new Cesium.PolylineCollection());
    this.onTick = () => this._follow();
    globe.viewer.camera.changed.addEventListener(() => this._planView());
    globe.viewer.camera.percentageChanged = 0.01;
    this._planView();
    this.ready = false;
    detectProxy().then((p) => {
      this.ready = true;
      // Ohne Weiterleitung sperrt der Browser die Live-Dienste (CORS) → GitHub-Schnappschuss nutzen
      this.snapshot = !p.base;
      if (this.snapshot) log('Flugdaten: kein Live-Zugriff aus dem Browser – nutze GitHub-Schnappschuss (einige Minuten verzögert, lokal mit start.cmd live)');
      const how = { local: 'über den lokalen Server', custom: `über eigenen Proxy ${p.base}` }[p.kind];
      if (how) log(`Flugdaten-Weiterleitung aktiv (${how})`);
      else if (p.kind === 'custom-failed') log('Eingetragener Proxy antwortet nicht – versuche Direktzugriff', 'warn');
      this.changed();
    });
    this._pumpTimer = setInterval(() => this._pump(), 300);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this._pump(); });
  }

  // ------------------------------------------------------------ Aussehen
  style(it, selected) {
    const kind = it.cat === 'A7' ? 'heli' : it.cat === 'A1' || it.cat === 'B1' || it.cat === 'B4' ? 'light' : 'jet';
    let show = true;
    if (it.ground && !this.filters.ground) show = false;
    if (this.filters.milOnly && !it.mil) show = false;
    if (this.filters.emergencyOnly && !it.emergency) show = false;
    if (this.filters.minAlt && (it.altFt ?? 0) < this.filters.minAlt) show = false;
    if (selected) show = true;
    const color = selected ? COL.selected : it.emergency ? COL.emergency : it.mil ? COL.mil : it.ground ? COL.ground
      : altColors[Math.max(0, Math.min(45, Math.round((it.altFt || 0) / 1000)))];
    const scale = (selected ? 1.6 : 1) * (kind === 'light' ? 0.8 : kind === 'heli' ? 0.85 : 1) * (it.ground ? 0.7 : 1);
    return { image: this.icons[kind], color, show, scale };
  }

  labelText(it) { return it.cs || it.reg || it.hex?.toUpperCase() || ''; }

  tooltip(it) {
    const alt = it.ground ? 'AM BODEN' : it.altFt != null ? `${Math.round(it.altFt).toLocaleString('de-DE')} ft` : '— ft';
    const spd = it.gsKt != null ? `${Math.round(it.gsKt)} kt` : '';
    return `✈ ${it.cs || it.reg || it.hex.toUpperCase()}${it.mil ? '  [MIL]' : ''}${it.emergency ? '  [NOTFALL]' : ''}\n${[it.type || it.desc, it.reg && it.cs ? it.reg : ''].filter(Boolean).join(' · ')}\n${alt}  ${spd}`.trim();
  }

  open(it) { this.select(it.id); }

  setFilter(k, v) { this.filters[k] = v; this.restyleAll(); }

  // ------------------------------------------------------------ Auswahl & Verfolgen
  select(id) {
    const prev = this.selectedId;
    this.selectedId = id;
    if (prev && this.objects.has(prev)) this.restyle(this.objects.get(prev));
    if (!id) { this.follow(false); this.routeLines.removeAll(); return; }
    const o = this.objects.get(id);
    if (o) this.restyle(o);
    this.last.selected = 0;
    openFlightWindow(this, id);
  }

  follow(on) {
    this.following = on;
    const cam = this.globe.viewer.camera;
    if (on) {
      const p = this.positionOf(this.selectedId);
      if (!p) return;
      cam.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt), 1), {
        offset: new Cesium.HeadingPitchRange(cam.heading, Cesium.Math.toRadians(-35), 40000), duration: 1.5,
        complete: () => { this._followRange = 40000; this._followReady = true; },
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
    if (p) this.globe.flyTo(p.lon, p.lat, Math.max(30000, p.alt * 3), 1.5);
  }

  // ------------------------------------------------------------ Sichtbereich → Kacheln
  _view() {
    const scene = this.globe.viewer.scene;
    const cam = scene.camera;
    const c = scene.canvas;
    const pick = (x, y) => {
      // Ellipsoid statt Gelände: funktioniert auch, solange noch keine Kacheln geladen sind
      const p = cam.pickEllipsoid(new Cesium.Cartesian2(x, y), Cesium.Ellipsoid.WGS84);
      if (!p) return null;
      const g = Cesium.Cartographic.fromCartesian(p);
      return { lat: Cesium.Math.toDegrees(g.latitude), lon: Cesium.Math.toDegrees(g.longitude) };
    };
    const center = pick(c.clientWidth / 2, c.clientHeight / 2);
    const h = cam.positionCartographic.height;
    if (!center || h > 4e6) return { center, radiusKm: Infinity };
    let r = 0;
    for (const [x, y] of [[0, 0], [c.clientWidth, 0], [0, c.clientHeight], [c.clientWidth, c.clientHeight], [c.clientWidth / 2, 0]]) {
      const p = pick(x, y);
      r = Math.max(r, p ? distance(center.lat, center.lon, p.lat, p.lon) / 1000 : Infinity);
    }
    return { center, radiusKm: r };
  }

  _planView() {
    const { center, radiusKm } = this._view();
    const prevMode = this.mode;
    this.mode = radiusKm > GLOBAL_KM ? 'global' : 'regional';
    this.view = { center, radiusKm };
    if (this.mode === 'regional') this.tiles = makeTiles(center, radiusKm);
    else this.tiles = [];
    if (prevMode !== this.mode) {
      if (this.mode === 'global') {
        // Daten aus dem Detailbereich nicht sofort verwerfen – bis zum nächsten Weltabruf behalten
        const until = performance.now() + OPENSKY_EVERY;
        for (const o of this.objects.values()) o.expires = Math.max(o.expires, until);
      }
      this.changed();
    }
  }

  // ------------------------------------------------------------ Abruf-Planer
  _pump() {
    if (!this.visible || document.hidden || !this.ready) return;
    const now = performance.now();
    if (now - (this._lastPlan || 0) > 1500) { this._lastPlan = now; this._planView(); }
    if (this.snapshot) {
      if (now - (this.last.snapshot ?? -Infinity) > SNAPSHOT_EVERY) { this.last.snapshot = now; this._loadSnapshot(); }
      return;
    }

    // 1) ausgewähltes Flugzeug
    if (this.selectedId && now - this.last.selected > SELECTED_EVERY && this._launch((p) => p.hex(this.selectedId), 25, 'sel')) {
      this.last.selected = now;
    }
    // 2) Militär weltweit
    if (now - this.last.mil > MIL_EVERY && this._launch((p) => p.mil(), 150, 'mil')) this.last.mil = now;

    if (this.mode === 'regional') {
      // 3) Kacheln im Sichtbereich, älteste/zentrale zuerst
      const minAge = this.tiles.length <= 1 ? 4000 : Math.max(6000, this.tiles.length * 900);
      const due = this.tiles
        .map((t) => ({ t, age: now - (this.tileSeen.get(t.key) ?? -Infinity) }))
        .filter((x) => x.age > minAge)
        .sort((a, b) => b.age - a.age || a.t.d - b.t.d);
      for (const { t } of due) {
        if (!this._launch((p) => p.point(t.lat.toFixed(2), t.lon.toFixed(2), t.nm), 60, 'tile')) break;
        this.tileSeen.set(t.key, now);
      }
    } else {
      // 4) Weltansicht: OpenSky, sonst Drehkreuze reihum
      const os = status.opensky;
      const osDue = now - this.last.opensky > (os.state === 'ok' || os.state === 'idle' ? OPENSKY_EVERY : OPENSKY_MIN);
      if (osDue && available('opensky') && this.inflight < MAX_INFLIGHT) {
        this.last.opensky = now;
        this._openSky();
      }
      if (os.state === 'error' || (os.state === 'idle' && now - this.last.opensky > 15e3)) {
        const due = HUBS.map((h, i) => ({ h, i, age: now - (this.last.hub.get(i) ?? -Infinity) }))
          .filter((x) => x.age > 60e3).sort((a, b) => b.age - a.age);
        for (const { h, i } of due) {
          if (!this._launch((p) => p.point(h[0], h[1], 250), OPENSKY_EVERY / 1000, 'hub')) break;
          this.last.hub.set(i, now);
        }
      }
    }
  }

  /** Startet eine readsb-Anfrage beim nächsten freien Anbieter. false = gerade keiner frei. */
  _launch(urlFor, ttl, kind) {
    if (this.inflight >= MAX_INFLIGHT) return false;
    for (let k = 0; k < READSB.length; k++) {
      const p = READSB[(this.rr + k) % READSB.length];
      if (!available(p.id)) continue;
      this.rr = (this.rr + k + 1) % READSB.length;
      this.inflight++;
      track(p.id, () => getJSON(urlFor(p)))
        .then((d) => this._ingest(list(d).map((a) => fromReadsb(a, p.id)), ttl, kind))
        .catch((e) => { if (kind === 'sel') this.last.selected = 0; this._hint(e); })
        .finally(() => { this.inflight--; this._statusChanged(); });
      return true;
    }
    return false;
  }

  async _openSky() {
    this.inflight++;
    try {
      const d = await track('opensky', () => getJSON(OPENSKY.all(), { timeout: 30000 }));
      const items = (d.states || []).map((s) => fromOpenSky(s, d.time)).filter(Boolean);
      this._ingest(items, OPENSKY_EVERY / 1000 + 120, 'opensky');
      log(`OpenSky: ${items.length.toLocaleString('de-DE')} Flugzeuge weltweit`);
    } catch (e) {
      log(`OpenSky nicht erreichbar (${e.message}) – nutze Drehkreuz-Abfragen über adsb.lol/airplanes.live/adsb.fi`, 'warn');
      this._hint(e);
    } finally {
      this.inflight--;
      this._statusChanged();
    }
  }

  /** Lädt den von GitHub Actions erzeugten Schnappschuss (raw.githubusercontent.com, CORS erlaubt). */
  async _loadSnapshot() {
    try {
      const d = await track('snapshot', fetchSnapshot);
      if (this.snapshotInfo && d.t === this.snapshotInfo.t) return; // unverändert
      if (!Array.isArray(d.ac) || !Array.isArray(d.fields)) throw new Error('unbekanntes Format');
      const nowS = Date.now() / 1000;
      const items = d.ac.map((r) => fromSnapshot(r, d.fields, nowS));
      const first = !this.snapshotInfo;
      this.snapshotInfo = { t: d.t, generated: d.generated, count: d.count, sources: d.sources };
      this._ingest(items, SNAPSHOT_TTL, 'snapshot');
      // Schnappschuss ist vollständig: wer fehlt, ist gelandet oder außer Reichweite
      const ids = new Set(items.filter(Boolean).map((it) => it.id));
      for (const [id, o] of this.objects) if (!ids.has(id) && id !== this.selectedId) o.expires = 0;
      if (first) log(`GitHub-Schnappschuss: ${items.filter(Boolean).length.toLocaleString('de-DE')} Flugzeuge, Stand vor ${Math.max(0, Math.round((nowS - d.t) / 60))} min`);
    } catch (e) {
      // Fehlschlag: in einer Minute wieder versuchen (track sperrt nach Fehlern ohnehin exponentiell)
      if (!this._snapWarned) { this._snapWarned = true; log(`GitHub-Schnappschuss nicht ladbar (${e.message})`, 'warn'); }
    }
  }

  /** Einmaliger Hinweis, wenn der Browser die Dienste sperrt und keine Weiterleitung da ist. */
  _hint(e) {
    if (this._hinted || proxy.base || !/CORS/.test(e.message)) return;
    if (READSB.some((p) => status[p.id].ok > 0)) return;
    if (READSB.filter((p) => status[p.id].fail > 0).length < READSB.length) return;
    this._hinted = true;
    log('Flugdaten vom Browser gesperrt (CORS). Lösung: lokal mit start.cmd starten oder unter FLUGVERKEHR einen Proxy eintragen (siehe README).', 'err');
  }

  _ingest(items, ttl, kind) {
    const list = items.filter(Boolean).filter((it) => !it.tisb || kind === 'sel');
    for (const it of list) {
      it.ttl = ttl;
      if (it.emergency && !this.emergencies.has(it.id)) {
        this.emergencies.add(it.id);
        const what = { general: 'ALLGEMEINER NOTFALL (7700)', nordo: 'FUNKAUSFALL (7600)', unlawful: 'ENTFÜHRUNG (7500)', lifeguard: 'MEDIZINISCHER NOTFALL', minfuel: 'TREIBSTOFFMANGEL', downed: 'NOTLANDUNG' }[it.emergency] || it.emergency;
        log(`⚠ ${what}: ${it.cs || it.hex.toUpperCase()} ${it.type || ''} bei ${it.lat.toFixed(2)}, ${it.lon.toFixed(2)}`, 'err');
      }
    }
    this.upsert(list, { silent: true });
    this._statusChanged();
  }

  _statusChanged() {
    if (this._chg) return;
    this._chg = setTimeout(() => { this._chg = null; this.changed(); }, 800);
  }

  // ------------------------------------------------------------ Suche
  search(q, limit = 20) {
    const t = q.trim().toUpperCase();
    if (t.length < 2) return [];
    const out = [];
    for (const o of this.objects.values()) {
      const it = o.item;
      if ((it.cs || '').toUpperCase().startsWith(t) || (it.reg || '').toUpperCase().replace('-', '').startsWith(t.replace('-', '')) || it.hex.toUpperCase() === t) {
        out.push(it);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  /** Weltweite Suche bei den Anbietern (auch außerhalb des Sichtbereichs). */
  async find(q) {
    if (this.snapshot) {
      // Ohne Live-Zugriff: nur im geladenen Schnappschuss suchen
      const it = this.search(q, 1)[0];
      if (!it) { log(`Kein Flugzeug „${q}“ im Schnappschuss gefunden`, 'warn'); return null; }
      this.select(it.id);
      this.centerOn(it.id);
      return it;
    }
    log(`Suche Flugzeug weltweit: ${q}`);
    const found = await findAircraft(q, READSB, fromReadsb, list);
    if (!found.length) { log(`Kein Flugzeug „${q}“ in der Luft gefunden`, 'warn'); return null; }
    this._ingest(found, 90, 'sel');
    const it = found[0];
    this.select(it.id);
    this.centerOn(it.id);
    return it;
  }
}

/** Kacheln (Kreise à max. 250 NM), die den Sichtkreis abdecken – Mitte zuerst. */
function makeTiles(c, R) {
  if (R <= TILE_KM) {
    const nm = Math.max(20, Math.min(250, Math.ceil((R * 1.15) / NM)));
    return [{ key: `${c.lat.toFixed(1)},${c.lon.toFixed(1)},${nm}`, lat: c.lat, lon: c.lon, nm, d: 0 }];
  }
  const step = TILE_KM * 1.4;                       // km zwischen Kachelmitten
  const dLat = step / 111.2;
  const snap = (v, s) => Math.round(v / s) * s;
  const out = [];
  const n = Math.ceil(R / step) + 1;
  for (let i = -n; i <= n; i++) {
    const lat = snap(c.lat, dLat) + i * dLat;
    if (lat > 85 || lat < -85) continue;
    const dLon = step / (111.2 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
    for (let j = -n; j <= n; j++) {
      let lon = snap(c.lon, dLon) + j * dLon;
      lon = ((lon + 540) % 360) - 180;
      const d = distance(c.lat, c.lon, lat, lon) / 1000;
      if (d > R + TILE_KM * 0.5) continue;
      out.push({ key: `${lat.toFixed(2)},${lon.toFixed(2)}`, lat, lon, nm: 250, d });
    }
  }
  return out.sort((a, b) => a.d - b.d).slice(0, 16);
}
