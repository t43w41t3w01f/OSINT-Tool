// Einstiegspunkt: Bootsequenz, Globus, Ebenen und Bedienfeld.
import { Globe } from './globe.js';
import { CameraLayer } from './layers/cameras.js';
import { FlightLayer, altColorCss } from './layers/flights.js';
import { AirportLayer } from './layers/airports.js';
import { SatelliteLayer, SAT_CATS } from './layers/satellites.js';
import { EventLayer, EVENT_CATS } from './layers/events.js';
import { CAM_CATS } from './layers/cameras.js';
import { Overlays, OVERLAYS } from './overlays.js';
import { status as flightStatus, proxy as flightProxy, SNAPSHOT } from './flights/providers.js';
import { uiIcon, COLORS, markerIcon } from './icons.js';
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
  await say('> Berechne Satellitenbahnen ........ OK', d);
  await say('> Lausche auf seismische Daten ..... OK', d);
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
  if (fl.snapshot) return renderSnapshotPanel(fl, box);
  const mode = fl.mode === 'global'
    ? 'GLOBUS · weltweit (OpenSky) + Drehkreuze'
    : `REGIONAL · ${fl.tiles.length} Kachel${fl.tiles.length === 1 ? '' : 'n'} · Radius ${Math.round(fl.view?.radiusKm || 0).toLocaleString('de-DE')} km`;
  const via = { local: 'lokaler Server ✓', none: 'direkt (Browser-Sperre möglich)' }[flightProxy.kind];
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

/** Web-Version ohne Live-Zugriff: Stand und Quellen des GitHub-Schnappschusses anzeigen. */
function renderSnapshotPanel(fl, box) {
  const info = fl.snapshotInfo;
  const st = flightStatus.snapshot;
  const age = info ? Math.max(0, Math.round((Date.now() / 1000 - info.t) / 60)) : null;
  const stand = info ? `Stand ${new Date(info.t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} (vor ${age} min)` : st.error ? `nicht ladbar: ${st.error}` : 'wird geladen …';
  box.innerHTML = `<div class="small muted">MODUS: <b class="hl">SCHNAPPSCHUSS · weltweit, ${info ? info.count.toLocaleString('de-DE') + ' Flugzeuge' : '…'}</b></div>`
    + `<div class="small muted">DATENWEG: <b class="hl">GitHub Actions ✓</b></div>`
    + `<div class="small muted">${stand}. Positionen werden bis zu 15 min fortgeschrieben. Live: lokal mit start.cmd.</div>`;
  const labels = { opensky: 'OpenSky Network', adsblol: 'adsb.lol', adsbfi: 'adsb.fi' };
  for (const [id, s] of Object.entries(info?.sources || {})) {
    const row = document.createElement('div');
    row.className = 'source';
    const ok = s.ok === true || s.ok > 0;
    row.title = s.error ? `Letzter Fehler: ${s.error}` : '';
    row.innerHTML = `<span class="dot ${ok ? 'ok' : 'error'}"></span><span></span><span class="muted">${s.count != null ? s.count.toLocaleString('de-DE') : `${s.ok}/${s.ok + s.fail}`}</span>`;
    row.children[1].textContent = labels[id] || id;
    box.append(row);
  }
}

/** Kleiner Zähler unten rechts: Sekunden bis zum nächsten erwarteten Schnappschuss (Ziel 120 s). */
function startSnapshotClock(fl) {
  const box = $('#fl-clock'), val = box.querySelector('.val'), lbl = box.querySelector('.lbl'), bar = box.querySelector('.bar i');
  const every = SNAPSHOT.every;
  setInterval(() => {
    const info = fl.snapshot && fl.visible ? fl.snapshotInfo : null;
    box.hidden = !info;
    if (!info) return;
    const age = Math.max(0, Date.now() / 1000 - info.t);
    const left = Math.round(every - age);
    const late = left < 0;
    box.classList.toggle('late', late);
    if (!late) {
      lbl.textContent = '✈ NÄCHSTE DATEN IN';
      val.textContent = `${left} s`;
      bar.style.width = `${(left / every) * 100}%`;
    } else {
      const m = Math.floor(age / 60), sec = String(Math.floor(age % 60)).padStart(2, '0');
      lbl.textContent = '✈ DATEN VON VOR';
      val.textContent = `${m}:${sec} min · WARTE AUF GITHUB`;
      bar.style.width = '100%';
    }
  }, 1000);
}

function wireFlightFilters(fl) {
  const bind = (id, key, def, map = (v) => v) => {
    const el = $(id);
    el.checked = prefs.get('fl.' + key, def);
    fl.filters[key] = map(el.checked);
    el.onchange = () => { fl.setFilter(key, map(el.checked)); prefs.set('fl.' + key, el.checked); };
  };
  bind('#fl-ground', 'ground', true);
  bind('#fl-mil', 'milOnly', false);
  bind('#fl-emg', 'emergencyOnly', false);
  bind('#fl-high', 'minAlt', false, (v) => (v ? 10000 : 0));
  const stops = [0, 5000, 15000, 25000, 35000, 45000];
  $('#fl-legend').innerHTML = `<div class="grad" style="background:linear-gradient(to right,${stops.map((f) => altColorCss(f)).join(',')})"></div>
    <div class="ticks small muted"><span>0</span><span>10k</span><span>20k</span><span>30k</span><span>40k ft</span></div>
    <div class="small"><span style="color:#ffcc00">■</span> Militär <span style="color:#ff3355">■</span> Notfall <span style="color:#6f8f78">■</span> Boden</div>`;
}

/** Abschnittstitel im Panel klappen ihren Inhalt ein/aus (Zustand bleibt gespeichert). */
function wireSections() {
  document.querySelectorAll('.term-title.sub[data-sec]').forEach((t) => {
    const sec = t.nextElementSibling;
    const key = 'sec.' + t.dataset.sec;
    const set = (shut) => { sec.classList.toggle('shut', shut); t.classList.toggle('shut', shut); };
    set(prefs.get(key, ['sources', 'addcam', 'camfilter'].includes(t.dataset.sec)));
    t.onclick = () => { const shut = !sec.classList.contains('shut'); set(shut); prefs.set(key, shut); };
  });
}

/** Kleine Liste mit Haken pro Kategorie (Farbe/Symbol, Name, Anzahl). */
function checkList(box, entries, isOn, onToggle) {
  box.innerHTML = '';
  for (const e of entries) {
    const l = document.createElement('label');
    l.className = 'check cat';
    l.innerHTML = `<input type="checkbox"${isOn(e.key) ? ' checked' : ''}>${e.icon || `<i class="sw" style="background:${e.color}"></i>`}<span></span><span class="muted cnt">${e.count != null ? e.count.toLocaleString('de-DE') : ''}</span>`;
    l.children[2].textContent = e.label;
    l.querySelector('input').onchange = (ev) => onToggle(e.key, ev.target.checked);
    box.append(l);
  }
}

function wireSatellites(sats) {
  const render = () => {
    checkList($('#sat-cats'), Object.entries(SAT_CATS).map(([k, c]) => ({ key: k, label: c.label, color: c.color, count: sats.catCount(k) })),
      (k) => !sats.hiddenCats.has(k), (k, on) => { sats.toggleCat(k, on); prefs.set('sat.hidden', [...sats.hiddenCats]); });
    $('#sat-age').textContent = sats.generated ? `Bahndaten: CelesTrak, Stand ${new Date(sats.generated).toLocaleString('de-DE')}` : 'Noch keine Bahndaten.';
  };
  const saved = prefs.get('sat.hidden', null);
  if (saved) sats.hiddenCats = new Set(saved);
  sats.onLoaded = render;
  render();
  $('#btn-iss').onclick = () => { if (!sats.visible) sats.setVisible(true); if (sats.iss) { sats.open(sats.iss); sats.centerOn(sats.iss); } };
  $('#btn-iss-view').onclick = () => sats.startIssView('horizon');
  const hud = $('#iss-hud');
  sats.onIssView = (mode) => {
    hud.classList.toggle('hidden', !mode);
    $('#iss-hud-mode').textContent = mode === 'down' ? '⇢ ZUM HORIZONT' : '⇣ NACH UNTEN';
  };
  $('#iss-hud-mode').onclick = () => { sats.issView = sats.issView === 'down' ? 'horizon' : 'down'; sats.onIssView(sats.issView); };
  $('#iss-hud-exit').onclick = () => sats.stopIssView();
  setInterval(() => {
    if (!sats.issView || !sats.iss?.pos) return;
    const c = Cesium.Cartographic.fromCartesian(sats.iss.pos);
    $('#iss-hud-info').textContent = `${Math.round(c.height / 1000)} km · ${Cesium.Math.toDegrees(c.latitude).toFixed(1)}°, ${Cesium.Math.toDegrees(c.longitude).toFixed(1)}°`;
  }, 500);
}

function wireEvents(ev) {
  const render = () => {
    checkList($('#ev-cats'), Object.entries(EVENT_CATS).map(([k, c]) => ({ key: k, label: c.label, icon: `<img class="ico sm" alt="" src="${markerIcon(c.icon, c.color)}">`, count: ev.catCount(k) })),
      (k) => !ev.hiddenCats.has(k), (k, on) => { ev.toggleCat(k, on); prefs.set('ev.hidden', [...ev.hiddenCats]); });
    const st = ev.status;
    const t = (x) => (x.state === 'ok' ? `✓ ${new Date(x.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : x.state === 'error' ? `✗ ${x.error}` : '…');
    $('#ev-status').textContent = `USGS ${t(st.usgs)} · NASA EONET ${t(st.eonet)} · alle 5 min neu`;
  };
  ev.hiddenCats = new Set(prefs.get('ev.hidden', []));
  ev.minMag = prefs.get('ev.mag', 2.5);
  ev.period = prefs.get('ev.period', 'week');
  ev.showArea = prefs.get('ev.area', true);
  $('#ev-mag').value = String(ev.minMag);
  $('#ev-period').value = ev.period;
  $('#ev-area').checked = ev.showArea;
  $('#ev-mag').onchange = (e) => { ev.setMinMag(Number(e.target.value)); prefs.set('ev.mag', Number(e.target.value)); };
  $('#ev-period').onchange = async (e) => { prefs.set('ev.period', e.target.value); await ev.setPeriod(e.target.value); };
  $('#ev-area').onchange = (e) => { ev.setShowArea(e.target.checked); prefs.set('ev.area', e.target.checked); };
  ev.onChange(render);
  render();
}

function wireOverlays(ov) {
  const box = $('#overlay-list');
  box.innerHTML = '';
  for (const [k, o] of Object.entries(OVERLAYS)) {
    const wrap = document.createElement('div');
    wrap.className = 'ovl';
    wrap.innerHTML = `<label class="check"><input type="checkbox"><span></span></label>${o.def != null ? `<input type="range" min="0.1" max="1" step="0.05" title="Deckkraft">` : ''}<div class="muted small inf"></div>`;
    wrap.querySelector('span').textContent = o.label;
    const cb = wrap.querySelector('input[type=checkbox]');
    const rg = wrap.querySelector('input[type=range]');
    const on = prefs.get('ov.' + k, false);
    cb.checked = on;
    cb.onchange = () => { ov.set(k, cb.checked); prefs.set('ov.' + k, cb.checked); if (rg) rg.hidden = !cb.checked; };
    if (rg) {
      rg.value = prefs.get('ov.a.' + k, o.def);
      ov.setOpacity(k, Number(rg.value));
      rg.hidden = !on;
      rg.oninput = () => { ov.setOpacity(k, Number(rg.value)); prefs.set('ov.a.' + k, Number(rg.value)); };
    }
    if (on) ov.set(k, true);
    box.append(wrap);
    ov.onChange(() => { wrap.querySelector('.inf').textContent = ov.on[k] ? ov.info[k] || '' : ''; });
  }
}

function wireCamFilters(globe, cams) {
  const render = () => {
    checkList($('#cam-cats'), Object.entries(CAM_CATS).map(([k, label]) => ({ key: k, label, color: COLORS[k] })),
      (k) => !cams.filter.cats.has(k), (k, on) => cams.toggleCat(k, on));
    const sel = $('#cam-country');
    const cur = cams.filter.country;
    sel.innerHTML = `<option value="">Alle Länder (${cams.cams.length.toLocaleString('de-DE')})</option>` + cams.countries()
      .map(([c, n]) => `<option value="${c}">${c === '?' ? 'ohne Land' : c} (${n.toLocaleString('de-DE')})</option>`).join('');
    sel.value = cur;
    $('#cam-favonly').checked = cams.filter.favOnly;
    $('#cam-hidedead').checked = cams.filter.hideDead;
    const h = cams.health;
    $('#cam-health').textContent = h
      ? `Prüfung: ${h.checked.toLocaleString('de-DE')} von ${h.total.toLocaleString('de-DE')} geprüft, ${h.dead.length.toLocaleString('de-DE')} offline (Stand ${new Date(h.generated).toLocaleString('de-DE')})`
      : 'Offline-Prüfung: noch keine Daten.';
    renderFavs();
  };
  const renderFavs = () => {
    const ul = $('#fav-list');
    ul.innerHTML = '';
    const favs = cams.favorites();
    if (!favs.length) { ul.innerHTML = '<li class="muted small">Noch keine. Im Kamerafenster auf ☆ klicken.</li>'; return; }
    for (const c of favs) {
      const li = document.createElement('li');
      li.textContent = '★ ' + c.name;
      li.title = c.country || '';
      li.onclick = () => { globe.flyTo(c.lon, c.lat, 1500); cams.open(c); };
      ul.append(li);
    }
  };
  $('#cam-country').onchange = (e) => cams.setFilter({ country: e.target.value });
  $('#cam-favonly').onchange = (e) => cams.setFilter({ favOnly: e.target.checked });
  $('#cam-hidedead').onchange = (e) => cams.setFilter({ hideDead: e.target.checked });
  let last = 0;
  cams.onChange(() => { if (Date.now() - last > 300) { last = Date.now(); render(); } else { clearTimeout(cams._rt); cams._rt = setTimeout(render, 320); } });
  render();
}

function wireSearch(globe, cams, fl, airports, sats, ev) {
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
    for (const s of sats.search(input.value, 6)) {
      item(`🛰 ${esc(s.name)} <span class="muted">${esc(SAT_CATS[s.cat].label)} · ${s.norad}</span>`, () => {
        if (!sats.visible) sats.setVisible(true);
        if (sats.hiddenCats.has(s.cat)) sats.toggleCat(s.cat, true);
        sats.open(s); sats.centerOn(s);
      });
    }
    for (const q of ev.search(input.value, 5)) {
      item(`⚠ ${esc(q.cat === 'quake' ? `M${q.mag.toFixed(1)} ${q.place}` : q.title)}`, () => { globe.flyTo(q.lon, q.lat, 8e5); ev.open(q); });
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
  const sats = new SatelliteLayer();
  const events = new EventLayer();
  const layers = [cams, flights, airports, sats, events];
  layers.forEach((l) => globe.addLayer(l));
  Object.assign(window.osint, { flights, airports, sats, events });
  const overlays = new Overlays(globe);
  window.osint.overlays = overlays;
  const refresh = () => { renderLayers(layers); renderSources(cams); renderFlightPanel(flights); };
  layers.forEach((l) => l.onChange(refresh));
  refresh();

  for (const l of [sats, events]) {
    const v = prefs.get('layer.' + l.id, true);
    if (!v) l.setVisible(false);
  }
  layers.forEach((l) => l.onChange(() => prefs.set('layer.' + l.id, l.visible)));
  wireSections();
  wireView(globe);
  wireSearch(globe, cams, flights, airports, sats, events);
  wireSatellites(sats);
  wireEvents(events);
  wireOverlays(overlays);
  wireFlightFilters(flights);
  startSnapshotClock(flights);
  wireAddCam(globe, cams);

  log('System bereit. Klick auf Kamera = Livestream, Flugzeug/Satellit = Daten, Erdbeben = betroffene Fläche.');
  airports.load();
  sats.load().then(() => sats.onLoaded?.());
  events.load();
  await cams.load();
  cams.loadHealth();
  wireCamFilters(globe, cams);
  log(`${cams.cams.length.toLocaleString('de-DE')} Kameras auf dem Globus.`);
  window.osint.cams = cams;
  await finishBoot();
})();
