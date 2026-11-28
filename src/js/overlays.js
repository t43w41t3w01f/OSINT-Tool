// Zuschaltbare Karten-Ebenen über dem Globus: Wetterradar, Satellitenbild des Tages (Wolken), Tag/Nacht.
// Alle Dienste sind kostenlos und ohne Schlüssel. Jede Ebene lässt sich einzeln ein- und ausschalten,
// die Deckkraft ist regelbar, damit nichts anderes verdeckt wird.
/* global Cesium */
import { log } from './log.js';

const RAINVIEWER = 'https://api.rainviewer.com/public/weather-maps.json';
const gibsDate = (daysBack) => new Date(Date.now() - daysBack * 864e5).toISOString().slice(0, 10);

export const OVERLAYS = {
  clouds: { label: 'Satellitenbild von gestern (Wolken, NASA)', def: 0.75 },
  radar: { label: 'Wetterradar (Niederschlag, RainViewer)', def: 0.8 },
  night: { label: 'Tag/Nacht-Grenze (Sonnenstand)' },
};

export class Overlays {
  constructor(globe) {
    this.globe = globe;
    this.layers = {};     // kind → ImageryLayer
    this.opacity = {};
    this.on = {};
    this.info = {};
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); }
  changed() { this.listeners.forEach((f) => f(this)); }

  async set(kind, on) {
    this.on[kind] = on;
    if (kind === 'night') return this._night(on);
    if (!on) { this._remove(kind); this.changed(); return; }
    try {
      const provider = await this._provider(kind);
      if (!this.on[kind]) return; // inzwischen wieder ausgeschaltet
      this._remove(kind);
      const il = this.globe.viewer.imageryLayers;
      const layer = il.addImageryProvider(provider);
      layer.alpha = this.opacity[kind] ?? OVERLAYS[kind].def;
      // Beschriftungen bleiben oben
      if (this.globe.labelImagery) il.raiseToTop(this.globe.labelImagery);
      this.layers[kind] = layer;
      if (kind === 'radar') {
        clearInterval(this._radarTimer);
        this._radarTimer = setInterval(() => this.on.radar && this.set('radar', true), 10 * 60 * 1000);
      }
    } catch (e) {
      this.info[kind] = `Fehler: ${e.message}`;
      log(`${OVERLAYS[kind].label}: ${e.message}`, 'err');
    }
    this.changed();
  }

  setOpacity(kind, a) {
    this.opacity[kind] = a;
    if (this.layers[kind]) this.layers[kind].alpha = a;
  }

  _remove(kind) {
    if (this.layers[kind]) this.globe.viewer.imageryLayers.remove(this.layers[kind], true);
    delete this.layers[kind];
  }

  async _provider(kind) {
    if (kind === 'clouds') {
      const date = gibsDate(1);
      this.info.clouds = `NASA VIIRS · ${new Date(date).toLocaleDateString('de-DE')}`;
      return new Cesium.UrlTemplateImageryProvider({
        url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
        maximumLevel: 9,
        credit: 'Satellitenbild: NASA GIBS / VIIRS',
      });
    }
    if (kind === 'radar') {
      const r = await fetch(RAINVIEWER, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      const frame = d.radar?.past?.at(-1);
      if (!frame) throw new Error('keine Radardaten');
      this.info.radar = `Stand ${new Date(frame.time * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
      return new Cesium.UrlTemplateImageryProvider({
        url: `${d.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`,
        maximumLevel: 7,
        credit: 'Wetterradar: RainViewer',
      });
    }
    throw new Error('unbekannt');
  }

  _night(on) {
    const scene = this.globe.viewer.scene;
    const v = this.globe.viewer;
    v.clock.currentTime = Cesium.JulianDate.now();
    v.clock.multiplier = 1;
    scene.globe.enableLighting = on;
    scene.globe.dynamicAtmosphereLighting = on;
    scene.globe.dynamicAtmosphereLightingFromSun = on;
    scene.globe.nightFadeOutDistance = 1e7;
    scene.globe.nightFadeInDistance = 5e7;
    scene.light = on ? new Cesium.SunLight() : scene.light;
    this.info.night = on ? 'Sonnenstand jetzt' : '';
    this.changed();
  }
}
