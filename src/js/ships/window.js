// Info-Fenster für ein ausgewähltes Schiff: Name, MMSI, Typ, Fahrt, Kurs, Ziel, ETA, Spur, Verfolgen.
import { infoWindow, esc } from '../infowin.js';
import { flag } from '../flights/lookup.js';
import { CATEGORIES, NAV_STATUS, shipCategory, shipTypeText, mmsiCountry } from './providers.js';

const fmt = (n, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }));
const row = (k, v, cls = '') => `<div class="kv ${cls}"><span>${k}</span><b>${v}</b></div>`;
const dt = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (ms) => {
  if (!ms) return '—';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 90 ? `vor ${s} s` : s < 5400 ? `vor ${Math.round(s / 60)} min` : `vor ${Math.round(s / 3600)} h`;
};
const SRC = { digitraffic: 'Digitraffic (Fintraffic)', aisstream: 'AISStream.io' };

export function openShipWindow(layer, id) {
  const o = layer.objects.get(id);
  if (!o) return;
  const it = () => layer.objects.get(id)?.item || o.item;
  const first = it();
  const w = infoWindow('ship', { title: `⛴ ${first.name || 'MMSI ' + first.mmsi}`, width: 360, onClose: () => layer.select(null) });

  w.body.innerHTML = `
    <div class="ship-head"></div>
    <div class="grid live"></div>
    <div class="grid static"></div>
    <div class="row btnrow">
      <button class="btn" data-a="follow">⌖ VERFOLGEN</button>
      <button class="btn" data-a="center">◎ ZENTRIEREN</button>
      <button class="btn" data-a="trail">〰 SPUR</button>
    </div>
    <div class="links small"></div>`;
  const $ = (s) => w.body.querySelector(s);

  const followBtn = $('[data-a=follow]');
  const syncFollow = () => followBtn.classList.toggle('active', layer.following);
  followBtn.onclick = () => { layer.follow(!layer.following); syncFollow(); };
  $('[data-a=center]').onclick = () => { layer.follow(false); syncFollow(); layer.centerOn(id); };
  let trail = false;
  const trailBtn = $('[data-a=trail]');
  trailBtn.onclick = () => { trail = !trail; trailBtn.classList.toggle('active', trail); if (trail) layer.drawTrail(); else layer.trailLine.removeAll(); };
  syncFollow();

  const render = () => {
    const a = it();
    const cat = shipCategory(a.shipType);
    w.setTitle(`⛴ ${a.name || 'MMSI ' + a.mmsi}`);
    $('.ship-head').innerHTML = `<span class="tag" style="border-color:${CATEGORIES[cat].color};color:${CATEGORIES[cat].color}">${esc(CATEGORIES[cat].label.toUpperCase())}</span>
      ${a.destination ? `<span class="dest">→ <b>${esc(a.destination)}</b></span>` : '<span class="muted small">Ziel nicht gemeldet</span>'}
      ${a.eta ? `<div class="small muted">ETA ${esc(dt(a.eta))} (laut Besatzung)</div>` : ''}`;

    const p = layer.positionOf(id) || a;
    const nav = NAV_STATUS[a.navStat];
    $('.grid.live').innerHTML = [
      row('FAHRT', a.sog != null ? `${fmt(a.sog, 1)} kn <span class="muted">(${fmt(a.sog * 1.852, 1)} km/h)</span>` : '—'),
      row('KURS', a.cog != null ? `${fmt(a.cog)}°` : '—'),
      row('STEUERKURS', a.hdg != null ? `${fmt(a.hdg)}°` : '—'),
      row('STATUS', esc(nav || '—'), a.navStat === 14 || a.navStat === 6 || a.navStat === 2 ? 'warn' : ''),
      row('POSITION', `${fmt(p.lat, 4)}°, ${fmt(p.lon, 4)}°`),
      row('LETZTE MELDUNG', `${esc(ago(a.seen))} <span class="muted">· ${esc(SRC[a.src] || a.src || '')}${a.classB ? ' · Klasse B' : ''}</span>`),
    ].join('');
    if (trail) layer.drawTrail();
  };

  const renderStatic = () => {
    const a = it();
    const cc = mmsiCountry(a.mmsi);
    $('.grid.static').innerHTML = [
      row('MMSI', esc(a.mmsi)),
      row('IMO', a.imo ? esc(a.imo) : '—'),
      row('RUFZEICHEN', esc(a.callSign || '—')),
      row('TYP', esc(shipTypeText(a.shipType) || 'unbekannt')),
      row('FLAGGE', cc ? `${flag(cc)} ${esc(cc)} <span class="muted">(laut MMSI)</span>` : '—'),
      row('MASSE', a.length ? `${fmt(a.length)} × ${fmt(a.width)} m` : '—'),
      row('TIEFGANG', a.draught ? `${fmt(a.draught, 1)} m` : '—'),
    ].join('');
    const l = [
      [`https://www.marinetraffic.com/de/ais/details/ships/mmsi:${a.mmsi}`, 'MarineTraffic'],
      [`https://www.vesselfinder.com/de/vessels/details/${a.imo || a.mmsi}`, 'VesselFinder'],
      [`https://www.myshiptracking.com/vessels/mmsi-${a.mmsi}`, 'MyShipTracking'],
    ];
    $('.links').innerHTML = 'EXTERN: ' + l.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)} ↗</a>`).join(' · ');
  };

  render();
  renderStatic();
  w.every(1000, render);
  w.every(10000, renderStatic);
}
