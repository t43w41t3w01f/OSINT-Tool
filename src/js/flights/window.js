// Info-Fenster für ein ausgewähltes Flugzeug: Route, Foto, Live-Werte, Verfolgen.
/* global Cesium */
import { infoWindow, esc } from '../infowin.js';
import { route, aircraft, photo, hexCountry, flag } from './lookup.js';
import { distance } from '../layers/base.js';
import { status } from './providers.js';

const CAT = {
  A1: 'Leichtflugzeug', A2: 'Kleinflugzeug', A3: 'Großraum-/Verkehrsflugzeug', A4: 'Hochleistung (B757)', A5: 'Schwer (Heavy)',
  A6: 'Hochleistungs-/Kampfflugzeug', A7: 'Hubschrauber', B1: 'Segelflugzeug', B2: 'Ballon/Luftschiff', B4: 'Ultraleicht',
  B6: 'Drohne', B7: 'Raumfahrzeug', C1: 'Bodenfahrzeug (Notdienst)', C2: 'Bodenfahrzeug',
};
const SQUAWK = { '7700': 'NOTFALL', '7600': 'FUNKAUSFALL', '7500': 'ENTFÜHRUNG' };

const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }));
const row = (k, v, cls = '') => `<div class="kv ${cls}"><span>${k}</span><b>${v}</b></div>`;

export function openFlightWindow(layer, id) {
  const o = layer.objects.get(id);
  if (!o) return;
  const it = () => layer.objects.get(id)?.item || o.item;
  const first = it();
  const w = infoWindow('flight', { title: `✈ ${first.cs || first.reg || first.hex.toUpperCase()}`, width: 380, onClose: () => layer.select(null) });

  w.body.innerHTML = `
    <div class="ph"><div class="msg muted">FOTO WIRD GESUCHT<span class="blink">_</span></div></div>
    <div class="route"><div class="msg muted small">Route wird abgefragt …</div></div>
    <div class="grid live"></div>
    <div class="grid static"></div>
    <div class="row btnrow">
      <button class="btn" data-a="follow">⌖ VERFOLGEN</button>
      <button class="btn" data-a="center">◎ ZENTRIEREN</button>
    </div>
    <div class="links small"></div>`;
  const $ = (s) => w.body.querySelector(s);

  // ---------- Buttons & Links
  const followBtn = $('[data-a=follow]');
  const syncFollow = () => followBtn.classList.toggle('active', layer.following);
  followBtn.onclick = () => { layer.follow(!layer.following); syncFollow(); };
  $('[data-a=center]').onclick = () => { layer.follow(false); syncFollow(); layer.centerOn(id); };
  syncFollow();

  const links = () => {
    const a = it();
    const l = [
      [`https://globe.adsb.lol/?icao=${a.hex}`, 'adsb.lol'],
      [`https://globe.airplanes.live/?icao=${a.hex}`, 'airplanes.live'],
      [`https://globe.adsbexchange.com/?icao=${a.hex}`, 'ADSBexchange'],
      a.cs ? [`https://www.flightaware.com/live/flight/${encodeURIComponent(a.cs)}`, 'FlightAware'] : null,
      a.reg ? [`https://www.flightradar24.com/data/aircraft/${encodeURIComponent(a.reg.toLowerCase())}`, 'Flightradar24'] : null,
    ].filter(Boolean);
    $('.links').innerHTML = 'EXTERN: ' + l.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)} ↗</a>`).join(' · ');
  };

  // ---------- Live-Werte (jede Sekunde)
  const live = () => {
    const a = it();
    const p = layer.positionOf(id);
    const obj = layer.objects.get(id);
    const ageS = obj ? (performance.now() - obj.t) / 1000 : null;
    const sq = a.squawk ? `${esc(a.squawk)}${SQUAWK[a.squawk] ? ` <i class="alarm">${SQUAWK[a.squawk]}</i>` : ''}` : '—';
    const vr = a.vr == null ? '—' : `${a.vr > 64 ? '▲' : a.vr < -64 ? '▼' : '►'} ${fmt(a.vr)} ft/min`;
    $('.live').innerHTML = [
      row('HÖHE', a.ground ? 'AM BODEN' : a.altFt == null ? '—' : `${fmt(a.altFt)} ft · ${fmt(a.altFt * 0.3048)} m`),
      row('STEIGRATE', vr),
      row('GESCHW.', a.gsKt == null ? '—' : `${fmt(a.gsKt)} kt · ${fmt(a.gsKt * 1.852)} km/h`),
      row('KURS', a.heading == null ? '—' : `${fmt(a.heading)}° ${compass(a.heading)}`),
      row('SQUAWK', sq, a.emergency ? 'warn' : ''),
      row('POSITION', p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}` : '—'),
      row('QUELLE', `${esc(status[a.src]?.label || a.src)} · vor ${fmt(ageS)} s`),
    ].join('');
    if (rt) drawRoute(rt);
  };

  // ---------- Stammdaten
  let extra = {};
  const stat = () => {
    const a = it();
    const c = hexCountry(a.hex);
    const country = c ? `${flag(c.iso)} ${c.name}` : a.country || '—';
    $('.static').innerHTML = [
      row('RUFZEICHEN', esc(a.cs || '—')),
      row('AIRLINE', esc(rt?.airline || '—')),
      row('KENNZ.', esc(a.reg || extra.reg || '—')),
      row('TYP', esc([a.type || extra.icaoType, a.desc || [extra.manufacturer, extra.type].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || '—')),
      row('KATEGORIE', esc(CAT[a.cat] || a.cat || '—')),
      row('HALTER', esc(a.owner || extra.owner || '—')),
      row('REG.-LAND', esc(country)),
      row('ICAO-HEX', esc(a.hex.toUpperCase()) + (a.mil ? ' <i class="mil">MILITÄR</i>' : '')),
    ].join('');
    links();
  };

  // ---------- Route
  let rt = null;
  const lines = layer.routeLines;
  lines.removeAll();
  const trailLine = lines.add({ positions: [], width: 2, material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString('#00ff66').withAlpha(0.8) }) });
  const toLine = lines.add({ positions: [], width: 1.5, material: Cesium.Material.fromType('PolylineDash', { color: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.7), dashLength: 12 }) });
  const fromLine = lines.add({ positions: [], width: 1, material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString('#33e0ff').withAlpha(0.35) }) });

  const drawTrail = () => {
    const obj = layer.objects.get(id);
    const p = layer.positionOf(id);
    if (!obj || !p) return;
    const pts = obj.trail.map(([la, lo, al]) => Cesium.Cartesian3.fromDegrees(lo, la, al));
    pts.push(Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt));
    if (pts.length >= 2) trailLine.positions = pts;
  };

  function drawRoute(r) {
    const p = layer.positionOf(id);
    const { origin: A, destination: B } = r;
    if (!p || !A || !B || !Number.isFinite(A.lat) || !Number.isFinite(B.lat)) return;
    toLine.positions = arc(p, B);
    fromLine.positions = arc(A, p);
    const total = distance(A.lat, A.lon, B.lat, B.lon);
    const left = distance(p.lat, p.lon, B.lat, B.lon);
    const pct = Math.max(0, Math.min(100, 100 * (1 - left / total)));
    const gs = it().gsKt;
    const eta = gs > 50 ? left / 1000 / (gs * 1.852) : null;
    const bar = w.body.querySelector('.route .bar i');
    if (bar) bar.style.width = pct.toFixed(1) + '%';
    const info = w.body.querySelector('.route .left');
    if (info) info.textContent = `noch ${fmt(left / 1000)} km${eta ? ` · ca. ${Math.floor(eta)} h ${Math.round((eta % 1) * 60)} min` : ''}`;
  }

  const showRoute = (r) => {
    rt = r;
    if (!r || !r.origin || !r.destination) {
      $('.route').innerHTML = '<div class="msg muted small">Keine Route bekannt (Privat-, Militär- oder Charterflug?)</div>';
      return stat();
    }
    const box = (a) => `<div class="ap"><b>${esc(a.iata || a.icao || '???')}</b><span>${esc(a.city || a.name || '')}</span><span class="muted">${esc(a.country || '')}</span></div>`;
    $('.route').innerHTML = `
      <div class="leg">${box(r.origin)}<div class="mid"><div class="bar"><i></i><em>✈</em></div><div class="left muted small"></div></div>${box(r.destination)}</div>
      <div class="muted small">${esc(r.origin.name || '')} → ${esc(r.destination.name || '')} <span class="src">(${esc(r.src)}, Angabe ohne Gewähr)</span></div>`;
    stat();
    drawRoute(r);
  };

  stat();
  live();
  drawTrail();
  w.every(1000, () => { if (!layer.objects.has(id)) return; live(); drawTrail(); syncFollow(); });

  route(first.cs, first.lat, first.lon).then(showRoute).catch(() => showRoute(null));
  aircraft(first.hex).then((a) => { if (a) { extra = a; stat(); } return a; }).catch(() => null)
    .then((a) => photo(first.hex).catch(() => null).then((p) => showPhoto(p, a)));

  function showPhoto(p, a) {
    const ph = $('.ph');
    if (p?.src) {
      ph.innerHTML = `<a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer"><img src="${esc(p.src)}" alt="Foto"></a><span class="credit">© ${esc(p.by)} / planespotters.net</span>`;
    } else if (a?.photo) {
      ph.innerHTML = `<a href="${esc(a.photoLink || a.photo)}" target="_blank" rel="noopener noreferrer"><img src="${esc(a.photo)}" alt="Foto"></a><span class="credit">Foto via adsbdb.com</span>`;
    } else {
      ph.classList.add('none');
      ph.innerHTML = '<div class="msg muted small">kein Foto verfügbar</div>';
    }
  }
}

function compass(h) {
  return ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(((h % 360) + 360) % 360 / 45) % 8];
}

/** Großkreisbogen zwischen zwei Punkten, leicht über dem Boden. */
function arc(a, b, n = 48) {
  const g = new Cesium.EllipsoidGeodesic(
    Cesium.Cartographic.fromDegrees(a.lon, a.lat), Cesium.Cartographic.fromDegrees(b.lon, b.lat));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const c = g.interpolateUsingFraction(i / n);
    const h = (a.alt || 0) + ((b.alt || 0) - (a.alt || 0)) * (i / n);
    pts.push(Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, Math.max(h, 2000)));
  }
  return pts;
}
