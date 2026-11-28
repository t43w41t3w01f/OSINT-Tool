// Ebene: Häfen (Natural Earth + UN/LOCODE). Große Häfen immer, kleinere erst beim Heranzoomen.
// Klick zeigt Infos und die Schiffe in der Umgebung (liegend/vor Anker/in Fahrt).
/* global Cesium */
import { Layer, distance } from './base.js';
import { markerIcon } from '../icons.js';
import { log } from '../log.js';
import { infoWindow, esc } from '../infowin.js';
import { flag } from '../flights/lookup.js';
import { CATEGORIES, shipCategory } from '../ships/providers.js';

const NEAR_KM = 15;

export class PortLayer extends Layer {
  constructor(ships) {
    super({ id: 'ports', label: 'HÄFEN', icon: 'port' });
    this.ships = ships;
    this.list = [];
  }

  attach(globe) {
    super.attach(globe);
    this.collection = globe.viewer.scene.primitives.add(new Cesium.BillboardCollection());
  }

  get count() { return this.visible ? this.list.length : 0; }

  setVisible(v) { if (this.collection) this.collection.show = v; super.setVisible(v); }

  async load(url = 'data/ports.json') {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      const f = d.fields;
      this.list = d.ports.map((r, i) => ({ ...Object.fromEntries(f.map((k, j) => [k, r[j]])), id: `port-${i}` }));
      const big = markerIcon('port', '#33aaff');
      const small = markerIcon('port', '#2a6f9f');
      for (const p of this.list) {
        this.collection.add({
          position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 5),
          image: p.large ? big : small,
          width: p.large ? 20 : 14, height: p.large ? 20 : 14,
          scaleByDistance: new Cesium.NearFarScalar(2e4, 1.2, 1.2e7, 0.4),
          translucencyByDistance: new Cesium.NearFarScalar(3e6, 1, 1.5e7, 0.5),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, p.large ? 1.2e7 : 8e5),
          disableDepthTestDistance: 5e4,
          id: this.pickId(p),
        });
      }
      log(`${this.list.length.toLocaleString('de-DE')} Häfen geladen (Natural Earth, UN/LOCODE)`);
      this.changed();
    } catch (e) {
      log(`Hafenliste nicht ladbar: ${e.message}`, 'err');
    }
  }

  tooltip(p) { return `⚓ ${p.name}\n${[p.locode, p.country].filter(Boolean).join(' · ')} ${flag(p.country)}`; }

  search(q, limit = 10) {
    const t = q.trim().toLowerCase();
    if (t.length < 3) return [];
    const out = [];
    for (const p of this.list) {
      if (p.name.toLowerCase().startsWith(t) || p.locode.toLowerCase() === t.replace(/\s/g, '')) out.push(p);
      if (out.length >= limit * 3) break;
    }
    return out.sort((a, b) => b.large - a.large).slice(0, limit);
  }

  open(p) {
    const w = infoWindow('port', { title: `⚓ ${p.name}`, width: 380, left: 300 });
    const web = p.web ? (/^https?:/.test(p.web) ? p.web : `https://${p.web}`) : '';
    w.body.innerHTML = `
      <div class="grid static">
        <div class="kv"><span>LAND</span><b>${flag(p.country)} ${esc(p.country || '—')}</b></div>
        <div class="kv"><span>UN/LOCODE</span><b>${esc(p.locode || '—')}</b></div>
        <div class="kv"><span>POSITION</span><b>${p.lat.toFixed(4)}°, ${p.lon.toFixed(4)}°</b></div>
        <div class="kv"><span>BEDEUTUNG</span><b>${p.large ? 'großer Seehafen' : 'Hafen/Anleger'}</b></div>
      </div>
      <div class="row btnrow"><button class="btn" data-a="fly">◎ HINFLIEGEN</button></div>
      <div class="term-title sub">[ SCHIFFE IM UMKREIS ${NEAR_KM} KM ]</div>
      <div class="small muted stats"></div>
      <ul class="near"></ul>
      <div class="links small">EXTERN: ${web ? `<a href="${esc(web)}" target="_blank" rel="noopener noreferrer">Hafen-Webseite ↗</a> · ` : ''}<a href="https://www.marinetraffic.com/de/ais/home/centerx:${p.lon}/centery:${p.lat}/zoom:13" target="_blank" rel="noopener noreferrer">MarineTraffic ↗</a></div>`;
    w.body.querySelector('[data-a=fly]').onclick = () => this.globe.flyTo(p.lon, p.lat, 12000);
    const render = () => {
      const near = [];
      for (const [id, o] of this.ships.objects) {
        const pos = this.ships.positionOf(id);
        const d = distance(p.lat, p.lon, pos.lat, pos.lon) / 1000;
        if (d <= NEAR_KM) near.push({ it: o.item, d });
      }
      near.sort((a, b) => a.d - b.d);
      const moored = near.filter((x) => x.it.navStat === 5).length;
      const anchor = near.filter((x) => x.it.navStat === 1).length;
      const moving = near.filter((x) => (x.it.sog ?? 0) >= 0.5).length;
      w.body.querySelector('.stats').textContent = near.length
        ? `${near.length} Schiffe · ${moored} festgemacht · ${anchor} vor Anker · ${moving} in Fahrt`
        : 'Keine Schiffe geladen (hier evtl. keine AIS-Abdeckung)';
      const ul = w.body.querySelector('.near');
      ul.innerHTML = '';
      for (const { it, d } of near.slice(0, 40)) {
        const c = CATEGORIES[shipCategory(it.shipType)];
        const li = document.createElement('li');
        li.innerHTML = `<span style="color:${c.color}">■</span> <b>${esc(it.name || it.mmsi)}</b> <span class="muted">${esc(c.label)}</span>
          <span class="r muted">${(it.sog ?? 0) >= 0.5 ? (it.sog.toFixed(1).replace('.', ',') + ' kn') : 'liegt'} · ${d.toFixed(1).replace('.', ',')} km</span>`;
        li.onclick = () => this.ships.select(it.id);
        ul.append(li);
      }
    };
    render();
    w.every(5000, render);
  }
}
