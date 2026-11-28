// Einstiegspunkt: Bootsequenz, Globus, Ebenen und Bedienfeld.
import { Globe } from './globe.js';
import { CameraLayer } from './layers/cameras.js';
import { ComingSoonLayer } from './layers/placeholder.js';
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
  await say('> OSINT//GLOBUS v0.1', d);
  await say('> Initialisiere Kernel ............ OK', d);
  await say('> Lade 3D-Globus ................... OK', d);
  await say('> Verbinde Satellitenbilder ........ OK', d);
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

function wireSearch(globe, cams) {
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
  const layers = [cams, new ComingSoonLayer('flights', 'FLUGZEUGE', 'plane'), new ComingSoonLayer('ships', 'SCHIFFE', 'ship')];
  layers.forEach((l) => globe.addLayer(l));
  const refresh = () => { renderLayers(layers); renderSources(cams); };
  layers.forEach((l) => l.onChange(refresh));
  refresh();

  wireView(globe);
  wireSearch(globe, cams);
  wireAddCam(globe, cams);

  log('System bereit. Klick auf ein Kamera-Symbol öffnet den Livestream.');
  await cams.load();
  log(`${cams.cams.length.toLocaleString('de-DE')} Kameras auf dem Globus.`);
  window.osint.cams = cams;
  await finishBoot();
})();
