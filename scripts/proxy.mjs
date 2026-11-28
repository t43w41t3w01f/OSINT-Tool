// Gemeinsame Regeln für die Daten-Weiterleitung (lokaler Server und Cloudflare-Worker).
// Viele freie Flugdaten-Dienste erlauben keine Abrufe direkt aus fremden Webseiten (CORS).
// Die Weiterleitung holt die Daten serverseitig und gibt sie mit CORS-Freigabe zurück.
// Nur die hier gelisteten Hosts sind erlaubt – kein offener Proxy.
export const ALLOWED_HOSTS = [
  'api.adsb.lol', 'api.airplanes.live', 'opendata.adsb.fi', 'opensky-network.org',
  'api.adsbdb.com', 'api.planespotters.net', 'meri.digitraffic.fi',
];
export const UA = 'osint-globus/0.2 (+https://github.com/t43w41t3w01f/OSINT-Tool)';

export function checkTarget(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) return null;
  return u;
}
