// Weitere offene Kameraquellen weltweit (ohne API-Schlüssel).
// Jede Funktion liefert normalisierte Kameras: { id, name, lat, lon, country, type, url, still?, page?, refresh? }
import { getJson, getText, request, num, validCoord, isHttp, isImageUrl, isYoutube, xmlTag, pool, typeFor } from './lib.mjs';

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

// Webseiten, die keine Kameras sind oder nur Social-Media-Profile
const OSM_SKIP = /(facebook|instagram|vk\.com|linkedin|twitter|x\.com|tiktok|wa\.me|pioupiou|balisemeteo)/i;

/** 511-Plattformen (USA/Kanada), alle mit derselben öffentlichen Listen-Schnittstelle */
const P511_HOSTS = [
  ['fl511.com', 'US'], ['511ga.org', 'US'], ['udottraffic.utah.gov', 'US'], ['511pa.com', 'US'],
  ['511on.ca', 'CA'], ['az511.gov', 'US'], ['511wi.gov', 'US'], ['511.idaho.gov', 'US'],
  ['newengland511.org', 'US'], ['ctroads.org', 'US'], ['511.alberta.ca', 'CA'], ['511la.org', 'US'],
  ['511.alaska.gov', 'US'], ['511in.org', 'US'], ['511mn.org', 'US'], ['511.nebraska.gov', 'US'],
  ['nvroads.com', 'US'], ['511ny.org', 'US'], ['511sc.org', 'US'], ['511.mt.gov', 'US'],
  ['www.511virginia.org', 'US'], ['quebec511.info', 'CA'], ['511.ky.gov', 'US'], ['www.511nj.org', 'US'],
];

export const WORLD_SOURCES = {
  /** Weltweit: OpenStreetMap – alle Objekte mit Webcam-Link (ODbL) */
  async osm() {
    const q = '[out:json][timeout:280];(nwr["contact:webcam"];nwr["webcam"];nwr["surveillance:type"="webcam"]["website"];);out center tags;';
    const servers = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.private.coffee/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
    ];
    let data, lastErr;
    for (const s of servers) {
      try {
        data = await request(s, {
          body: new URLSearchParams({ data: q }),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 300000,
        });
        break;
      } catch (e) { lastErr = e; }
    }
    if (!data) throw lastErr || new Error('Overpass nicht erreichbar');
    const out = [];
    for (const e of data.elements || []) {
      const t = e.tags || {};
      const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (!validCoord(lat, lon)) continue;
      const raw = String(t['contact:webcam'] || t.webcam || t.website || '').split(';')[0].trim();
      if (!isHttp(raw) || OSM_SKIP.test(raw)) continue;
      out.push({
        id: `osm-${e.type[0]}${e.id}`,
        name: t.name || t.description || t.operator || hostOf(raw),
        lat, lon, country: (t['addr:country'] || '').toUpperCase(),
        type: typeFor(raw),
        url: raw,
        page: raw,
        refresh: 120,
      });
    }
    return out;
  },

  /** Alpen (DE/AT/IT/CH): foto-webcam.eu – hochauflösende Bergkameras */
  async fotowebcam() {
    const data = await getJson('https://www.foto-webcam.eu/webcam/include/metadata.php');
    return (data.cams || [])
      .filter((c) => !c.offline && !c.hidden && validCoord(num(c.latitude), num(c.longitude)))
      .map((c) => ({
        id: `fw-${c.id || c.name}`,
        name: c.title || c.name,
        lat: num(c.latitude), lon: num(c.longitude), country: (c.country || '').toUpperCase(),
        type: 'image',
        url: String(c.imgurl || '').replace('/400.jpg', '/1200.jpg'),
        page: c.link,
        refresh: Math.max(60, num(c.captureInterval) || 600),
      }))
      .filter((c) => isHttp(c.url));
  },

  /** USA/Kanada: 24 Verkehrsportale der 511-Familie */
  async p511() {
    const out = [];
    const errors = [];
    await pool(P511_HOSTS, 4, async ([host, cc]) => {
      let start = 0, total = Infinity, n = 0;
      try {
        while (start < total && start < 20000) {
          const q = encodeURIComponent(JSON.stringify({ columns: [], start, length: 100 }));
          const d = await getJson(`https://${host}/List/GetData/Cameras?query=${q}&lang=en`);
          const rows = d.data || [];
          total = d.recordsTotal ?? 0;
          if (!rows.length) break;
          start += rows.length;
          for (const r of rows) {
            const m = JSON.stringify(r.latLng || '').match(/POINT \(([-\d.]+) ([-\d.]+)\)/);
            if (!m) continue;
            const lon = num(m[1]), lat = num(m[2]);
            if (!validCoord(lat, lon)) continue;
            const imgs = (r.images || []).filter((i) => !i.disabled && !i.blocked && i.imageUrl);
            if (!imgs.length) continue;
            const im = imgs[0];
            const abs = (u) => (u && u.startsWith('/') ? `https://${host}${u}` : u);
            const video = !im.isVideoAuthRequired && !im.videoDisabled && /\.m3u8/i.test(im.videoUrl || '') ? abs(im.videoUrl) : null;
            out.push({
              id: `511-${host}-${r.id ?? im.id}`,
              name: [r.location || r.roadway, r.city || r.county].filter(Boolean).join(' · ') || host,
              lat, lon, country: cc,
              type: video ? 'hls' : 'image',
              url: video || abs(im.imageUrl),
              still: abs(im.imageUrl),
              page: `https://${host}/map#Cameras-${r.id ?? ''}`,
              refresh: 60,
            });
            n++;
          }
        }
        console.log(`    511 ${host}: ${n}`);
      } catch (e) {
        errors.push(`${host}: ${e.message}`);
      }
    });
    if (errors.length) console.log(`    511 Fehler: ${errors.join(' | ')}`);
    if (!out.length) throw new Error(errors.slice(0, 3).join('; ') || 'keine Daten');
    return out;
  },

  /** Washington State DOT (KML) */
  async wsdot() {
    const kml = await getText('https://www.wsdot.com/Traffic/api/HighwayCameras/kml.aspx');
    const re = /<Placemark id="ID (\d+)"><name><!\[CDATA\[(.*?)\]\]><\/name>.*?src="([^"]+)".*?<coordinates>([-\d.]+),([-\d.]+)/gs;
    const out = [];
    for (const m of kml.matchAll(re)) {
      const lon = num(m[4]), lat = num(m[5]);
      if (!validCoord(lat, lon)) continue;
      out.push({ id: `wa-${m[1]}`, name: m[2], lat, lon, country: 'US', type: 'image', url: m[3], refresh: 120, page: 'https://wsdot.com/travel/real-time/map/' });
    }
    return out;
  },

  /** Oregon DOT TripCheck */
  async tripcheck() {
    const txt = await getText('https://www.tripcheck.com/Scripts/map/data/cctvinventory.js');
    const d = JSON.parse(txt.slice(txt.indexOf('{')));
    return (d.features || [])
      .map((f) => f.attributes || {})
      .filter((a) => a.filename && validCoord(num(a.latitude), num(a.longitude)))
      .map((a) => ({
        id: `or-${a.cameraId ?? a.publishedImageId}`,
        name: a.title || `TripCheck ${a.cameraId}`,
        lat: num(a.latitude), lon: num(a.longitude), country: 'US',
        type: 'image', url: `https://tripcheck.com/RoadCams/cams/${a.filename}`, refresh: 300,
        page: 'https://tripcheck.com/',
      }));
  },

  /** Iowa DOT (ArcGIS) */
  async iowa() {
    const d = await getJson('https://services.arcgis.com/8lRhdTsQyJpO52F1/arcgis/rest/services/Traffic_Cameras_View/FeatureServer/0/query?where=1%3D1&outFields=*&f=json');
    return (d.features || [])
      .map((f) => f.attributes || {})
      .filter((a) => a.ImageURL && validCoord(num(a.latitude), num(a.longitude)))
      .map((a) => {
        const hls = /\.m3u8/i.test(a.VideoURL || '') ? a.VideoURL : null;
        return {
          id: `ia-${a.device_id ?? a.OBJECTID}`,
          name: a.Desc_ || `Iowa DOT ${a.device_id}`,
          lat: num(a.latitude), lon: num(a.longitude), country: 'US',
          type: hls ? 'hls' : 'image', url: hls || a.ImageURL, still: a.ImageURL, refresh: 300,
          page: 'https://511ia.org/',
        };
      });
  },

  /** Kanada: DriveBC (British Columbia) */
  async drivebc() {
    const d = await getJson('https://www.drivebc.ca/api/webcams/');
    const list = Array.isArray(d) ? d : d.webcams || d.results || [];
    return list
      .filter((c) => c.is_on !== false && c.location?.coordinates)
      .map((c) => {
        const [lon, lat] = c.location.coordinates;
        return {
          id: `bc-${c.id}`,
          name: [c.name, c.caption].filter(Boolean).join(': '),
          lat: num(lat), lon: num(lon), country: 'CA',
          type: 'image', url: `https://images.drivebc.ca/bchighwaycam/pub/cameras/${c.id}.jpg`,
          page: `https://www.drivebc.ca/cameras/${c.id}`, refresh: num(c.update_period_mean) || 600,
        };
      })
      .filter((c) => validCoord(c.lat, c.lon));
  },

  /** Island: Vegagerðin Straßenkameras */
  async iceland() {
    const d = await getJson('https://gagnaveita.vegagerdin.is/api/vefmyndavelar2014_1');
    const list = Array.isArray(d) ? d : Object.values(d).find(Array.isArray) || [];
    return list
      .filter((c) => isHttp(c.Slod) && validCoord(num(c.Breidd), num(c.Lengd)))
      .map((c, i) => ({
        id: `is-${c.Myndavel || i}-${i}`,
        name: [c.Myndavel, c.Skyring].filter(Boolean).join(' · '),
        lat: num(c.Breidd), lon: num(c.Lengd), country: 'IS',
        type: isImageUrl(c.Slod) ? 'image' : 'link', url: c.Slod, refresh: 600,
        page: 'https://umferdin.is/',
      }));
  },

  /** Australien: Live Traffic NSW */
  async nsw() {
    const d = await getJson('https://www.livetraffic.com/datajson/all-feeds-web.json');
    const feats = Array.isArray(d) ? d : d.features || [];
    return feats
      .filter((f) => f.properties?.href && f.geometry?.type === 'Point')
      .map((f, i) => {
        const [lon, lat] = f.geometry.coordinates;
        return {
          id: `nsw-${f.id ?? f.properties.id ?? i}`,
          name: [f.properties.title, f.properties.view].filter(Boolean).join(': '),
          lat: num(lat), lon: num(lon), country: 'AU',
          type: 'image', url: f.properties.href, refresh: 60, page: 'https://www.livetraffic.com/',
        };
      })
      .filter((c) => validCoord(c.lat, c.lon));
  },

  /** USA: USGS HIVIS Flusskameras (gemeinfrei) */
  async usgs() {
    const d = await getJson('https://api.waterdata.usgs.gov/nims/v0/cameras?enabled=true');
    const list = Array.isArray(d) ? d : d.cameras || d.data || [];
    return list
      .filter((c) => !c.hideCam && c.newestImageDT && c.smallDir && validCoord(num(c.lat), num(c.lng)))
      .map((c) => ({
        id: `usgs-${c.camId}`,
        name: c.camDesc || c.camName || c.camId,
        lat: num(c.lat), lon: num(c.lng), country: 'US',
        type: 'image', url: `${c.smallDir}${c.camId}_newest.jpg`, refresh: 900,
        page: `https://apps.usgs.gov/hivis/camera/${c.camId}`,
      }));
  },

  /** Iowa Environmental Mesonet: Wetter-Webcams (TV-Sender, Mittlerer Westen) */
  async mesonet() {
    const d = await getJson('https://mesonet.agron.iastate.edu/geojson/webcam.py');
    return (d.features || [])
      .map((f) => {
        const [lon, lat] = f.geometry?.coordinates || [];
        const p = f.properties || {};
        return {
          id: `iem-${f.id ?? p.cid}`,
          name: p.name ? `${p.name}${p.state ? ', ' + p.state : ''}` : f.id,
          lat: num(lat), lon: num(lon), country: 'US',
          type: 'image', url: p.imgurl || p.url, refresh: 300,
          page: 'https://mesonet.agron.iastate.edu/current/webcam.php',
        };
      })
      .filter((c) => isHttp(c.url) && validCoord(c.lat, c.lon));
  },

  /** Russland: Stadtkameras Krasnojarsk (cam.krk.ru, CC BY-SA, HLS) */
  async krasnoyarsk() {
    const html = await getText('https://cam.krk.ru/', { 'User-Agent': 'Mozilla/5.0 (compatible; osint-globus)' });
    const m = html.match(/rootScope\s*=\s*(\{"cameras":.*?\});/s);
    if (!m) throw new Error('Kameraliste nicht gefunden');
    const json = m[1].replace(/(["']?flutoken["']?)\s*:\s*''/g, '"flutoken": ""');
    const d = JSON.parse(json);
    return (d.cameras || [])
      .filter((c) => validCoord(num(c.latitude), num(c.longitude)))
      .map((c) => ({
        id: `krk-${c.id}`,
        name: c.title || `Krasnojarsk ${c.id}`,
        lat: num(c.latitude), lon: num(c.longitude), country: 'RU',
        type: 'hls', url: `https://fluserver.orionnet.online/cam${c.id}/index.m3u8`,
        still: `https://cam.krk.ru/api/v1/web/preview_images/${c.id}?flutoken=`,
        page: `https://cam.krk.ru/camera/${c.id}`, refresh: 60,
      }));
  },

  /** Japan: Weathernews Live-Kameras */
  async weathernews() {
    const d = await getJson('https://weathernews.jp/onebox/livecam/api/livecam/geojson');
    return (d.features || [])
      .filter((f) => f.properties?.image && f.properties?.link)
      .map((f) => {
        const [lon, lat] = f.geometry?.coordinates || [];
        const p = f.properties;
        return {
          id: `wn-${p.camid}`,
          name: p.name || `Weathernews ${p.camid}`,
          lat: num(lat), lon: num(lon), country: 'JP',
          type: 'image', url: p.image, refresh: 300,
          page: 'https://weathernews.jp/onebox/livecam' + p.link,
        };
      })
      .filter((c) => validCoord(c.lat, c.lon));
  },
};

export const WORLD_META = {
  osm: { label: 'Weltweit · OpenStreetMap', license: '© OpenStreetMap-Mitwirkende (ODbL); Kameras der jeweiligen Betreiber' },
  fotowebcam: { label: 'Alpen · foto-webcam.eu', license: 'foto-webcam.eu' },
  p511: { label: 'USA/Kanada · 511-Portale', license: 'jeweilige Verkehrsbehörden' },
  wsdot: { label: 'Washington · WSDOT', license: 'WSDOT' },
  tripcheck: { label: 'Oregon · TripCheck', license: 'Oregon DOT' },
  iowa: { label: 'Iowa · Iowa DOT', license: 'Iowa DOT' },
  drivebc: { label: 'British Columbia · DriveBC', license: 'BC Ministry of Transportation' },
  iceland: { label: 'Island · Vegagerðin', license: 'Vegagerðin' },
  nsw: { label: 'Australien · Live Traffic NSW', license: 'Transport for NSW' },
  usgs: { label: 'USA · USGS Flusskameras', license: 'USGS (gemeinfrei)' },
  mesonet: { label: 'USA · Iowa Mesonet', license: 'Iowa Environmental Mesonet' },
  krasnoyarsk: { label: 'Russland · Krasnojarsk', license: 'cam.krk.ru (CC BY-SA)' },
  weathernews: { label: 'Japan · Weathernews', license: 'Weathernews Inc.' },
};
