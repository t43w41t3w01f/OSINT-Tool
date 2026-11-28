// Einstiegspunkt: Bootsequenz, Globus, Ebenen und Bedienfeld.
import { Globe } from './globe.js';
import { CameraLayer } from './layers/cameras.js';
import { FlightLayer, altColorCss } from './layers/flights.js';
import { AirportLayer } from './layers/airports.js';
import { ShipLayer } from './layers/ships.js';
import { PortLayer } from './layers/ports.js';
import { shipStatus, ais, CATEGORIES } from './ships/providers.js';
import { status as flightStatus, proxy as flightProxy, setProxy, savedProxy } from './flights/providers.js';
import { uiIcon, COLORS } from './icons.js';
import { log } from './log.js';
import { startRain } from './rain.js';
import { guessType } from './player.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prefs = {
  get(k, d) { try { const v = localStorage.getItem('osint.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('osint.' + k, JSON.stringify(v)); } catch { /* egal */ } },
};

// ------------------------------------------------------------ Boot
async function boot() {
  const stopRain = startRain($('#rain'));
  const out = $('#boot-log');
  const say = async (t, ms = 180) => { out.textContent += t + '\n'; await sleep(ms); };
  const fast = prefs.get('booted', false);
  const d = fast ? 40 : 200;
  await say('> OSINT//GLOBUS v0.3', d);
  await say('> Initialisiere Kernel ............ OK', d);
  await say('> Lade 3D-Globus ................... OK', d);
  await say('> Verbinde Satellitenbilder ........ OK', d);
  await say('> Verbinde ADS-B-Empfängernetze .... OK', d);
  await say('> Verbinde AIS-Schiffsfunk ......... OK', d);
  await say('> Scanne öffentliche Kameranetze ...', d);
  return async () => {
    await say('> ZUGRIFF GEWÄHRT', fast ? 200 : 600);
    $('#boot').classList.add('done');
    setTimeout(() => { stopRain(); $('#boot').remove(); }, 900);
    prefs.set('booted', true);
  };
}

// ------------------------------------------------------------ Panel
function renderLayers(layers) {
  const list = $('#layer-list');
  list.innerHTML = '';
  for (const l of layers) {
    const row = document.createElement('div');
    row.className = 'layer' + (l.soon ? ' soon' : l.visible ? '' : ' off');
    row.innerHTML = `${uiIcon(l.icon, l.soon ? '#2f8f55' : COLORS.image)}<span class="name">${l.label}</span>
      <span class="cnt">${l.soon ? 'BALD' : l.count.toLocaleString('de-DE')}</span>`;
    if (!l.soon) row.onclick = () => l.setVisible(!l.visible);
    list.append(row);
  }
}

function renderSources(cams) {
  const box = $('#source-list');
  box.innerHTML = '';
  for (const [key, s] of Object.entries(cams.sources)) {
    if (!s.count && s.status === 'ok') continue;
    const row = document.createElement('div');
    row.className = 'source' + (cams.hiddenSources.has(key) ? ' off' : '');
    row.title = s.error ? `Fehler beim letzten Update: ${s.error}` : s.license || '';
    row.innerHTML = `<span class="dot ${s.status}"></span><span></span><span class="muted">${(s.count || 0).toLocaleString('de-DE')}</span>`;
    row.children[1].textContent = s.label || key;
    row.onclick = () => { cams.toggleSource(key); renderSources(cams); };
    box.append(row);
  }
  $('#data-age').textContent = cams.generated
    ? `Datenstand: ${new Date(cams.generated).toLocaleString('de-DE')}`
    : 'Noch keine Kameradaten (npm run update).';
}

function renderFlightPanel(fl) {
  const box = $('#flight-status');
  const mode = fl.mode === 'global'
    ? 'GLOBUS · weltweit (OpenSky) + Drehkreuze'
    : `REGIONAL · ${fl.tiles.length} Kachel${fl.tiles.length === 1 ? '' : 'n'} · Radius ${Math.round(fl.view?.radiusKm || 0).toLocaleString('de-DE')} km`;
  const via = { local: 'lokaler Server ✓', custom: 'eigener Proxy ✓', 'custom-failed': 'Proxy antwortet nicht ✗', none: 'direkt (Browser-Sperre möglich)' }[flightProxy.kind];
  box.innerHTML = `<div class="small muted">MODUS: <b class="hl">${mode}</b></div><div class="small muted">DATENWEG: <b class="hl">${via}</b></div>`;
  for (const [id, s] of Object.entries(flightStatus)) {
    const row = document.createElement('div');
    row.className = 'source';
    const st = s.state === 'ok' ? 'ok' : s.state === 'error' ? 'error' : 'stale';
    row.title = s.error ? `Letzter Fehler: ${s.error}` : s.last ? `Letzte Antwort: ${new Date(s.last).toLocaleTimeString('de-DE')}` : 'Noch nicht abgefragt';
    row.innerHTML = `<span class="dot ${st}"></span><span></span><span class="muted">${s.ok}/${s.ok + s.fail}</span>`;
    row.children[1].textContent = s.label;
    row.onclick = () => window.open(s.home, '_blank', 'noopener');
    row.dataset.id = id;
    box.append(row);
  }
}

function renderShipPanel(sh) {
  const box = $('#ship-status');
  const via = ais.base ? `${ais.base.replace(/^https?:\/\//, '')} ${ais.key ? '✓' : '(ohne AIS-Schlüssel)'}` : 'Worker nicht erreichbar';
  box.innerHTML = `<div class="small muted">WELTWEIT: <b class="hl">${via}</b></div>`;
  for (const [id, s] of Object.entries(shipStatus)) {
    const row = document.createElement('div');
    row.className = 'source';
    const st = s.state === 'ok' ? 'ok' : s.state === 'error' ? 'error' : 'stale';
    row.title = s.error ? `Letzter Fehler: ${s.error}` : s.last ? `Letzte Daten: ${new Date(s.last).toLocaleTimeString('de-DE')}` : 'Noch keine Daten';
    row.innerHTML = `<span class="dot ${st}"></span><span></span><span class="muted">${(s.count || 0).toLocaleString('de-DE')}</span>`;
    row.children[1].textContent = s.label;
    row.onclick = () => window.open(s.home, '_blank', 'noopener');
    row.dataset.id = id;
    box.append(row);
  }
}

function wireShipFilters(sh) {
  const el = $('#sh-moving');
  el.checked = prefs.get('sh.movingOnly', false);
  sh.filters.movingOnly = el.checked;
  el.onchange = () => { sh.setFilter('movingOnly', el.checked); prefs.set('sh.movingOnly', el.checked); };
  sh.filters.hidden = new Set(prefs.get('sh.hidden', []));
  const legend = $('#ship-legend');
  const draw = () => {
    legend.innerHTML = '';
    for (const [k, c] of Object.entries(CATEGORIES)) {
      const span = document.createElement('span');
      span.className = sh.filters.hidden.has(k) ? 'off' : '';
      span.innerHTML = `<b style="color:${c.color}">■</b> ${c.label}`;
      span.onclick = () => { sh.toggleCategory(k); prefs.set('sh.hidden', [...sh.filters.hidden]); draw(); };
      legend.append(span);
    }
  };
  draw();
}

function wireFlightFilters(fl) {
  const bind = (id, key, def, map = (v) => v) => {
    const el = $(id);
    el.checked = prefs.get('fl.' + key, def);
    fl.filters[key] = map(el.checked);
    el.onchange = () => { fl.setFilter(key, map(el.checked)); prefs.set('fl.' + key, el.checked); };
  };
  const px = $('#fl-proxy');
  px.value = savedProxy();
  $('#fl-proxy-save').onclick = async () => {
    const p = await setProxy(px.value.trim());
    log(p.base ? `Proxy aktiv: ${p.base}` : px.value.trim() ? 'Proxy antwortet nicht' : 'Proxy entfernt', p.base || !px.value.trim() ? 'info' : 'err');
    fl.changed();
  };
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') $('.proxy-row').classList.add('hidden');
  bind('#fl-ground', 'ground', true);
  bind('#fl-mil', 'milOnly', false);
  bind('#fl-emg', 'emergencyOnly', false);
  bind('#fl-high', 'minAlt', false, (v) => (v ? 10000 : 0));
  const stops = [0, 5000, 15000, 25000, 35000, 45000];
  $('#fl-legend').innerHTML = `<div class="grad" style="background:linear-gradient(to right,${stops.map((f) => altColorCss(f)).join(',')})"></div>
    <div class="ticks small muted"><span>0</span><span>10k</span><span>20k</span><span>30k</span><span>40k ft</span></div>
    <div class="small"><span style="color:#ffcc00">■</span> Militär <span style="color:#ff3355">■</span> Notfall <span style="color:#6f8f78">■</span> Boden</div>`;
}

function wireSearch(globe, cams, fl, airports, ships, ports) {
  const input = $('#search');
  const ul = $('#search-results');
  const item = (html, onClick) => {
    const li = document.createElement('li');
    li.innerHTML = html;
    li.onclick = onClick;
    ul.append(li);
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  input.addEventListener('input', () => {
    ul.innerHTML = '';
    for (const f of fl.search(input.value, 8)) {
      item(`✈ ${esc(f.cs || f.reg || f.hex.toUpperCase())} <span class="muted">${esc([f.reg, f.type].filter(Boolean).join(' · '))}</span>`, () => { fl.select(f.id); fl.centerOn(f.id); });
    }
    for (const v of ships.search(input.value, 8)) {
      item(`⛴ ${esc(v.name || v.mmsi)} <span class="muted">${esc(['MMSI ' + v.mmsi, v.destination && '→ ' + v.destination].filter(Boolean).join(' · '))}</span>`, () => { ships.select(v.id); ships.centerOn(v.id); });
    }
    for (const p of ports.search(input.value, 5)) {
      item(`⚓ ${esc(p.name)} <span class="muted">${esc([p.locode, p.country].filter(Boolean).join(' · '))}</span>`, () => { globe.flyTo(p.lon, p.lat, 12000); ports.open(p); });
    }
    for (const a of airports.search(input.value, 6)) {
      item(`⌂ ${esc(a.name)} <span class="muted">${esc(a.iata || a.icao)} · ${esc(a.city)}</span>`, () => { globe.flyTo(a.lon, a.lat, 60000); airports.open(a); });
    }
    if (/^[A-Za-z0-9-]{3,8}$/.test(input.value.trim())) {
      item(`<span class="muted">✈ Flug „${esc(input.value.trim().toUpperCase())}“ weltweit suchen</span>`, () => fl.find(input.value));
    }
    for (const c of cams.search(input.value, 30)) {
      item(`▸ ${esc(c.name)} <span class="muted">${esc(c.country || '')}</span>`, () => {
        globe.flyTo(c.lon, c.lat, 1500);
        cams.open(c);
      });
    }
    if (input.value.trim().length >= 2) item('<span class="muted">⏎ Enter: Ort weltweit suchen</span>', () => geocode(input.value));
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') geocode(input.value); });

  // Ortssuche über OpenStreetMap Nominatim (kostenlos, nur auf Enter → schont das Limit)
  async function geocode(q) {
    if (!q.trim()) return;
    log(`Suche Ort: ${q}`);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=de&q=${encodeURIComponent(q)}`);
      const res = await r.json();
      ul.innerHTML = '';
      if (!res.length) { item('<span class="muted">Kein Ort gefunden</span>', () => {}); return; }
      for (const p of res) {
        item(`◎ ${esc(p.display_name)}`, () => {
          const bb = p.boundingbox?.map(Number);
          const span = bb ? Math.max(Math.abs(bb[1] - bb[0]), Math.abs(bb[3] - bb[2])) : 0.1;
          globe.flyTo(Number(p.lon), Number(p.lat), Math.min(2e6, Math.max(800, span * 111000 * 1.6)));
        });
      }
    } catch (e) {
      log(`Ortssuche fehlgeschlagen: ${e.message}`, 'err');
    }
  }
}

function wireView(globe) {
  document.querySelectorAll('[data-imagery]').forEach((b) =>
    (b.onclick = () => { globe.setImagery(b.dataset.imagery); prefs.set('imagery', b.dataset.imagery); }));

  const bind = (id, key, fn, def) => {
    const el = $(id);
    el.checked = prefs.get(key, def);
    fn(el.checked);
    el.onchange = () => { fn(el.checked); prefs.set(key, el.checked); };
  };
  bind('#opt-labels', 'labels', (v) => globe.setLabels(v), true);
  bind('#opt-matrix', 'matrix', (v) => globe.setMatrixFilter(v), false);
  bind('#opt-rotate', 'rotate', (v) => (globe.autoRotate = v), true);

  $('#btn-home').onclick = () => globe.home();
  $('#btn-locate').onclick = () => {
    if (!navigator.geolocation) return log('Standort nicht verfügbar', 'warn');
    navigator.geolocation.getCurrentPosition(
      (p) => { log('Eigener Standort gefunden'); globe.flyTo(p.coords.longitude, p.coords.latitude, 20000); },
      (e) => log(`Standort verweigert: ${e.message}`, 'warn'),
    );
  };
  $('#panel-toggle').onclick = () => $('#panel').classList.toggle('collapsed');
  $('#log-toggle').onclick = () => $('#log').classList.toggle('collapsed');
}

function wireAddCam(globe, cams) {
  const dlg = $('#dlg-add');
  const form = $('#form-add');
  $('#btn-add-cam').onclick = () => {
    form.reset();
    if (globe.lastClick) {
      form.lat.value = globe.lastClick.lat.toFixed(5);
      form.lon.value = globe.lastClick.lon.toFixed(5);
    }
    dlg.showModal();
  };
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'ok') return;
    const lat = Number(form.lat.value), lon = Number(form.lon.value);
    const url = form.url.value.trim();
    if (!url || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    cams.addUserCam({ id: `user-${Date.now()}`, name: form.name.value.trim() || 'Eigene Kamera', lat, lon, url, page: url, type: guessType(url), refresh: 30 });
  });
  $('#btn-export').onclick = async () => {
    const list = JSON.parse(localStorage.getItem('osint.userCams') || '[]').map(({ id, name, lat, lon, type, url, page }) => ({ id, name, lat, lon, type, url, page }));
    try {
      await navigator.clipboard.writeText(JSON.stringify(list, null, 2));
      log(`${list.length} eigene Kameras als JSON kopiert (für data/curated.json)`);
    } catch {
      log('Kopieren nicht erlaubt', 'warn');
    }
  };
}

function startClock() {
  const el = $('#clock');
  const tick = () => (el.textContent = new Date().toISOString().slice(11, 19));
  tick();
  setInterval(tick, 1000);
}

// ------------------------------------------------------------ Start
(async function main() {
  const finishBoot = await boot();
  startClock();

  if (!window.Cesium) {
    $('#boot-log').textContent += '\n> FEHLER: CesiumJS nicht geladen. Bitte mit `npm start` bauen.';
    return;
  }

  const globe = new Globe('globe', { imagery: prefs.get('imagery', 'satellite') });
  window.osint = { globe }; // für Debugging in der Konsole

  const cams = new CameraLayer();
  const flights = new FlightLayer();
  const airports = new AirportLayer(flights);
  const ships = new ShipLayer();
  const ports = new PortLayer(ships);
  const layers = [cams, flights, airports, ships, ports];
  layers.forEach((l) => globe.addLayer(l));
  Object.assign(window.osint, { flights, airports, ships, ports });
  const refresh = () => { renderLayers(layers); renderSources(cams); renderFlightPanel(flights); renderShipPanel(ships); };
  layers.forEach((l) => l.onChange(refresh));
  refresh();

  wireView(globe);
  wireSearch(globe, cams, flights, airports, ships, ports);
  wireFlightFilters(flights);
  wireShipFilters(ships);
  wireAddCam(globe, cams);

  log('System bereit. Klick auf ein Kamera-Symbol öffnet den Livestream, Klick auf ein Flugzeug oder Schiff zeigt dessen Daten.');
  airports.load();
  ports.load();
  await cams.load();
  log(`${cams.cams.length.toLocaleString('de-DE')} Kameras auf dem Globus.`);
  window.osint.cams = cams;
  await finishBoot();
})();
