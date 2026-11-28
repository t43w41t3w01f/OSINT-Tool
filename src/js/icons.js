// SVG-Symbole als Data-URLs (für Cesium-Billboards und das UI).
const svg = (s) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);

const GLYPH = {
  camera: '<path d="M10 14h11a2 2 0 0 1 2 2v1.5l4-2.5v10l-4-2.5V24a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" fill="COLOR"/>',
  plane: '<path d="M20 7c1 0 1.6.8 1.6 2v7.2l7.4 4.4v2.2l-7.4-2.2v5.2l2.2 1.7v1.8L20 28.2l-3.8 1.1v-1.8l2.2-1.7v-5.2L11 22.8v-2.2l7.4-4.4V9c0-1.2.6-2 1.6-2z" fill="COLOR"/>',
  light: '<path d="M20 9c.8 0 1.3.7 1.3 1.6V16h9.2v2.8l-9.2.8v4.6l3.2 1.2v1.8L20 26.6l-4.5.6v-1.8l3.2-1.2v-4.6l-9.2-.8V16h9.2v-5.4c0-.9.5-1.6 1.3-1.6z" fill="COLOR"/>',
  heli: '<path d="M19 12h2v2.4a4.2 4.2 0 0 1 3.2 4.1c0 1.9-1.3 3.5-3.2 4V31l2 .6v1.4h-6v-1.4l2-.6v-8.5a4.2 4.2 0 0 1-3.2-4.1 4.2 4.2 0 0 1 3.2-4.1z" fill="COLOR"/><path d="M9.5 9.5l21 18M30.5 9.5l-21 18" stroke="COLOR" stroke-width="1.6" stroke-linecap="round"/>',
  ship: '<path d="M18 9h4v4h4l1 5H13l1-5h4zM10 20h20l-3.5 7h-13z" fill="COLOR"/>',
  airport: '<path d="M20 9c.9 0 1.4.7 1.4 1.7v6l6.6 3.8v2l-6.6-1.9v4.3l2 1.5v1.6L20 27l-3.4 1v-1.6l2-1.5v-4.3L12 22.5v-2l6.6-3.8v-6c0-1 .5-1.7 1.4-1.7z" fill="COLOR"/>',
  satellite: '<path d="M17.5 17.5l5 5M18 22l-6 6M22 18l6-6" stroke="COLOR" stroke-width="2"/><rect x="16.5" y="16.5" width="7" height="7" transform="rotate(45 20 20)" fill="COLOR"/><path d="M8.5 23.5l4-4 4 4-4 4zM23.5 8.5l4-4 4 4-4 4z" fill="COLOR" opacity="0.85"/>',
  quake: '<path d="M7 21h5l2-6 3 12 3-16 3 13 2-5 2 2h6" fill="none" stroke="COLOR" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>',
  event: '<path d="M20 9l11 20H9z" fill="none" stroke="COLOR" stroke-width="2.2" stroke-linejoin="round"/><path d="M20 16v6M20 25v1.5" stroke="COLOR" stroke-width="2.2" stroke-linecap="round"/>',
  fire: '<path d="M20 8c1 4 6 6.5 6 12.5a6 6 0 0 1-12 0c0-2.4 1.2-4 2.5-5 .1 2 1 3.2 2.3 3.6-.6-3.8.2-7.6 1.2-11.1z" fill="COLOR"/>',
  volcano: '<path d="M8 30l7-11h10l7 11z" fill="COLOR"/><path d="M17 16c0-3 3-3 3-6M23 16c0-2 2-3 2-5" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/>',
  storm: '<path d="M20 13a7 7 0 1 1-6.5 4.5M20 27a7 7 0 1 1 6.5-4.5" fill="none" stroke="COLOR" stroke-width="2.4" stroke-linecap="round"/><circle cx="20" cy="20" r="2.2" fill="COLOR"/>',
  cloud: '<path d="M13 27a5 5 0 0 1-.6-10 7 7 0 0 1 13.4-1.5A5.5 5.5 0 0 1 27 27z" fill="COLOR"/>',
  port: '<path d="M20 8a2.5 2.5 0 0 1 1 4.8V15h3v2h-3v9.8c2.6-.4 4.7-2.2 5.4-4.6l-2-.2 3.3-3.8 1.3 4.8-1.7-.4c-1.1 3.9-4.7 6.6-8.3 6.6s-7.2-2.7-8.3-6.6l-1.7.4 1.3-4.8 3.3 3.8-2 .2c.7 2.4 2.8 4.2 5.4 4.6V17h-3v-2h3v-2.2A2.5 2.5 0 0 1 20 8z" fill="COLOR"/>',
};

/** Rundes Marker-Symbol wie ein Radar-Pin: Ring in Farbe, dunkler Kern, Glyphe. */
export function markerIcon(kind, color = '#00ff66') {
  const g = (GLYPH[kind] || GLYPH.camera).replaceAll('COLOR', color);
  return svg(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
    <circle cx="20" cy="20" r="17" fill="rgba(0,10,4,0.85)" stroke="${color}" stroke-width="2.5"/>
    <circle cx="20" cy="20" r="19" fill="none" stroke="${color}" stroke-opacity="0.35" stroke-width="1"/>
    ${g}</svg>`);
}

/** Flaches Symbol (ohne Ring) für bewegte Objekte, wird mit rotation gedreht. */
export function vehicleIcon(kind, color = '#00ff66') {
  const g = (GLYPH[kind] || GLYPH.plane).replaceAll('COLOR', color);
  return svg(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" style="filter:drop-shadow(0 0 2px #000)">${g}</svg>`);
}

/** Kleines Inline-SVG fürs Panel. */
export function uiIcon(kind, color = '#00ff66') {
  return `<img class="ico" alt="" src="${markerIcon(kind, color)}">`;
}

export const COLORS = {
  live: '#ff3355',   // echtes Video (HLS/MP4/YouTube)
  image: '#00ff66',  // Standbild mit Auto-Refresh
  link: '#2f8f55',   // nur externer Link
  user: '#33e0ff',   // eigene Kameras
};
