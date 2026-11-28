// Ebene: Flughäfen (OurAirports, Public Domain). Große Flughäfen immer, mittlere erst beim Heranzoomen.
// Klick zeigt Infos und die Flugzeuge in der Umgebung – mit An-/Abflug, soweit die Route bekannt ist.
/* global Cesium */
import { Layer, distance } from './base.js';
import { markerIcon } from '../icons.js';
import { log } from '../log.js';
import { infoWindow, esc } from '../infowin.js';
import { routesBatch, flag } from '../flights/lookup.js';

const NEAR_KM = 60;

export class AirportLayer extends Layer {
  constructor(flights) {
    super({ id: 'airports', label: 'FLUGHÄFEN', icon: 'airport' });
    this.flights = flights;
    this.list = [];
  }

  attach(globe) {
    super.attach(globe);
    this.collection = globe.viewer.scene.primitives.add(new Cesium.BillboardCollection());
  }

  get count() { return this.visible ? this.list.length : 0; }

  setVisible(v) { if (this.collection) this.collection.show = v; super.setVisible(v); }

  async load(url = 'data/airports.json') {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      const f = d.fields;
      this.list = d.airports.map((r) => Object.fromEntries(f.map((k, i) => [k, r[i]])));
      const big = markerIcon('airport', '#ffcc00');
      const mid = markerIcon('airport', '#b38f00');
      for (const a of this.list) {
        a.id = a.icao;
        this.collection.add({
          position: Cesium.Cartesian3.fromDegrees(a.lon, a.lat, 10),
          image: a.large ? big : mid,
          width: a.large ? 22 : 16, height: a.large ? 22 : 16,
          scaleByDistance: new Cesium.NearFarScalar(2e4, 1.2, 1.2e7, 0.4),
          translucencyByDistance: new Cesium.NearFarScalar(3e6, 1, 1.5e7, 0.55),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, a.large ? 2.5e7 : 2.5e6),
          disableDepthTestDistance: 5e4,
          id: this.pickId(a),
        });
      }
      log(`${this.list.length.toLocaleString('de-DE')} Flughäfen geladen (OurAirports)`);
      this.changed();
    } catch (e) {
      log(`Flughafenliste nicht ladbar: ${e.message}`, 'err');
    }
  }

  tooltip(a) { return `✈ ${a.name}\n${[a.iata, a.icao].filter(Boolean).join(' / ')} · ${a.city || ''} ${flag(a.country)}`; }

  search(q, limit = 10) {
    const t = q.trim().toLowerCase();
    if (t.length < 3) return [];
    const T = t.toUpperCase();
    return this.list.filter((a) => a.iata === T || a.icao === T || a.name.toLowerCase().includes(t) || a.city.toLowerCase().includes(t)).slice(0, limit);
  }

  open(a) {
    log(`Flughafen: ${a.name} (${a.iata || a.icao})`);
    const w = infoWindow('airport', { title: `✈ ${a.iata || a.icao} · ${a.name}`, width: 400, left: 300 });
    w.body.innerHTML = `
      <div class="grid">
        <div class="kv"><span>NAME</span><b>${esc(a.name)}</b></div>
        <div class="kv"><span>CODES</span><b>${esc([a.iata && 'IATA ' + a.iata, 'ICAO ' + a.icao].filter(Boolean).join(' · '))}</b></div>
        <div class="kv"><span>ORT</span><b>${esc(a.city)} ${flag(a.country)} ${esc(a.country)}</b></div>
        <div class="kv"><span>POSITION</span><b>${a.lat.toFixed(4)}, ${a.lon.toFixed(4)}</b></div>
      </div>
      <div class="row btnrow">
        <button class="btn" data-a="fly">◎ HINFLIEGEN</button>
        <button class="btn" data-a="routes">⇄ AN-/ABFLÜGE</button>
      </div>
      <div class="term-title sub">[ FLUGZEUGE IM UMKREIS ${NEAR_KM} KM ]</div>
      <ul class="near"></ul>
      <div class="links small">EXTERN:
        ${a.wiki ? `<a href="${esc(a.wiki)}" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a> ·` : ''}
        <a href="https://www.flightradar24.com/airport/${esc((a.iata || a.icao).toLowerCase())}" target="_blank" rel="noopener noreferrer">Flightradar24 ↗</a> ·
        <a href="https://www.flightaware.com/live/airport/${esc(a.icao)}" target="_blank" rel="noopener noreferrer">FlightAware ↗</a> ·
        <a href="https://ourairports.com/airports/${esc(a.icao)}/" target="_blank" rel="noopener noreferrer">OurAirports ↗</a>
      </div>`;
    const ul = w.body.querySelector('.near');
    let routes = new Map();

    const nearby = () => {
      const out = [];
      for (const o of this.flights.objects.values()) {
        const p = this.flights.positionOf(o.item.id);
        const d = distance(a.lat, a.lon, p.lat, p.lon) / 1000;
        if (d <= NEAR_KM) out.push({ it: o.item, d, p });
      }
      return out.sort((x, y) => x.d - y.d);
    };
    const render = () => {
      const list = nearby();
      ul.innerHTML = '';
      if (!list.length) {
        ul.innerHTML = `<li class="muted">Keine Flugzeuge geladen – zum Flughafen hinzoomen, dann werden die Daten live abgefragt.</li>`;
        return;
      }
      for (const { it, d } of list.slice(0, 40)) {
        const r = routes.get(it.cs);
        const dir = !r ? '' : r.to?.icao === a.icao ? '<i class="arr">▼ AN</i>' : r.from?.icao === a.icao ? '<i class="dep">▲ AB</i>' : '';
        const via = !r ? '' : r.to?.icao === a.icao ? `von ${esc(r.from?.iata || r.from?.icao || '?')}` : r.from?.icao === a.icao ? `nach ${esc(r.to?.iata || r.to?.icao || '?')}` : `${esc(r.from?.iata || '?')}→${esc(r.to?.iata || '?')}`;
        const li = document.createElement('li');
        li.innerHTML = `${dir}<b>${esc(it.cs || it.reg || it.hex.toUpperCase())}</b> <span class="muted">${esc(it.type || '')}</span> ${via}
          <span class="r muted">${it.ground ? 'Boden' : it.altFt != null ? Math.round(it.altFt).toLocaleString('de-DE') + ' ft' : ''} · ${d.toFixed(0)} km</span>`;
        li.onclick = () => this.flights.select(it.id);
        ul.append(li);
      }
    };
    w.body.querySelector('[data-a=fly]').onclick = () => this.globe.flyTo(a.lon, a.lat, 60000);
    w.body.querySelector('[data-a=routes]').onclick = async () => {
      const planes = nearby().map((x) => ({ cs: x.it.cs, lat: x.p.lat, lon: x.p.lon }));
      if (!planes.length) return log('Keine Flugzeuge im Umkreis geladen', 'warn');
      try {
        routes = await routesBatch(planes);
        log(`Routen für ${routes.size} Flüge bei ${a.iata || a.icao} geladen`);
        render();
      } catch (e) {
        log(`Routenabfrage fehlgeschlagen: ${e.message}`, 'warn');
      }
    };
    render();
    w.every(3000, render);
  }
}
