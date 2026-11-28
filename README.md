# OSINT//GLOBUS

Ein 3D-Globus im Matrix-Look, der öffentlich zugängliche Echtzeitdaten zeigt.
Frei dreh- und zoombar bis auf Straßenebene, komplett kostenlos und ohne eigenen Server.

| Ebene | Status |
|---|---|
| 📷 Öffentliche Kameras | ✅ Meilenstein 1 |
| ✈️ Flugzeuge in Echtzeit + Flughäfen | ✅ Meilenstein 2 |
| 🚢 Schiffe in Echtzeit + Häfen | ✅ Meilenstein 3 |

## Benutzen

**Im Browser:** `https://t43w41t3w01f.github.io/OSINT-Tool/`

**Auf einem anderen Computer (lokal):**

1. [Node.js](https://nodejs.org) installieren (LTS).
2. Dieses Repository herunterladen (grüner Button *Code → Download ZIP*) und entpacken.
3. Windows: `start.cmd` doppelklicken. Linux/macOS: `./start.sh`.
4. Der Browser öffnet `http://localhost:8080`.

Von Hand: `npm install`, `npm run update` (Kameras laden), `npm start`.

### Bedienung

- **Linke Maustaste ziehen:** Globus drehen · **Mausrad:** zoomen · **Rechte Maustaste / Strg + ziehen:** neigen
- **Kamera-Symbol anklicken:** öffnet ein Fenster mit dem Livestream (mehrere gleichzeitig, verschiebbar, Größe änderbar)
- Farben: 🔴 Live-Video · 🟢 Live-Bild (lädt automatisch neu) · dunkelgrün = nur extern · 🔵 eigene Kamera
- **Flugzeug anklicken:** Infofenster mit Route (Start → Ziel, Fortschritt, Restzeit), Typ, Kennzeichen, Halter, Registrierungsland, Höhe, Steigrate, Geschwindigkeit, Squawk und Foto. *Verfolgen* hängt die Kamera an das Flugzeug.
- Flugzeugfarbe = Flughöhe (Legende im Panel) · 🟡 Militär · 🔴 Notfall-Squawk (wird zusätzlich im Protokoll gemeldet) · grau = am Boden
- **Schiff anklicken:** Infofenster mit Name, MMSI, IMO, Rufzeichen, Typ, Flagge, Maße, Tiefgang, Fahrt, Kurs, Navigationsstatus, Ziel und ETA. *Verfolgen* hängt die Kamera an das Schiff, *Spur* zeigt den bisherigen Weg
- Schiffsfarbe = Schiffsart (Legende im Panel unter *Schiffsverkehr*, Klick blendet eine Art aus) · Pfeilform = in Fahrt, Raute = liegt still
- **Hafen-Symbol anklicken:** Infos und alle Schiffe im Umkreis von 15 km (festgemacht, vor Anker, in Fahrt)
- **Flughafen-Symbol anklicken:** Infos und alle Flugzeuge im Umkreis von 60 km, auf Knopfdruck mit An-/Abflug-Kennzeichnung
- **Suche:** Kameraname, Rufzeichen (z. B. `DLH400`), Kennzeichen, Flughafen (Name/IATA/ICAO), Schiffsname, MMSI/IMO oder Hafen tippen, oder Ort eingeben und Enter drücken. *„Flug weltweit suchen“* findet ein Flugzeug auch außerhalb des Sichtbereichs
- **Quellen** im Panel anklicken blendet sie ein/aus. Punktfarbe: grün = aktuell, gelb = Update fehlgeschlagen (alter Stand), rot = keine Daten
- **Eigene Kamera:** auf den Globus klicken (Position wird übernommen), dann *+ Hinzufügen* und YouTube-, HLS-, MP4- oder Bild-Link eintragen

## Kameraquellen

Nur offiziell öffentliche Kameras von Behörden und Betreibern, keine ungesicherten Privatkameras.

| Quelle | Region | Art |
|---|---|---|
| Fintraffic Digitraffic | Finnland | Wetter-/Straßenkameras (Bild) |
| Transport for London JamCams | London | kurze Videoclips |
| LTA über data.gov.sg | Singapur | Verkehrskameras (Bild) |
| NYC DOT | New York City | Verkehrskameras (Bild, alle 3 s) |
| Caltrans CCTV | Kalifornien | Livestreams (HLS) bzw. Bild |
| Transport Department | Hongkong | Verkehrskameras (Bild) |
| Waka Kotahi NZTA | Neuseeland | Verkehrskameras (Bild) |
| Windy Webcams (optional) | weltweit | Webcam-Player; braucht kostenlosen Schlüssel als Secret `WINDY_API_KEY` |
| Autobahn GmbH des Bundes | Deutschland | Webcams (die API liefert derzeit keine Kameras, wird aber weiter abgefragt) |
| OpenStreetMap (Overpass) | weltweit | alle in OSM eingetragenen Webcam-Links, viele davon in Deutschland |
| foto-webcam.eu | Alpen (DE/AT/IT/CH) | hochauflösende Bergkameras |
| 511-Portale (24 Stück) | USA, Kanada | Verkehrskameras, teils HLS |
| WSDOT, Oregon TripCheck, Iowa DOT, DriveBC | USA, Kanada | Verkehrskameras |
| Vegagerðin | Island | Straßenkameras |
| Live Traffic NSW | Australien | Verkehrskameras |
| USGS HIVIS, Iowa Mesonet | USA | Fluss- und Wetterkameras |
| Weathernews | Japan | Live-Kameras |
| `data/curated.json` | weltweit | eigene, kuratierte Einträge (z. B. YouTube-Livestreams) |

Manche Betreiber erlauben kein Einbetten. Solche Kameras öffnen sich beim Klick direkt in einem eigenen kleinen Browserfenster (Popups für die Seite erlauben). Jedes Kamerafenster hat außerdem ⧉ (eigenes Fenster) und ↗ (neuer Tab).

### Windy-Schlüssel einrichten (optional, sehr viele Webcams weltweit)

1. Kostenlos registrieren auf https://api.windy.com/keys und einen Schlüssel für die *Webcams API* erzeugen.
2. Im Repo: *Settings → Secrets and variables → Actions → New repository secret*, Name `WINDY_API_KEY`, Wert = Schlüssel.
3. *Actions → Run workflow*. Der Schlüssel bleibt in GitHub und wird nie an den Browser ausgeliefert.

## Flugdaten

Alle Abfragen laufen direkt aus dem Browser an kostenlose Community-Netze, ohne Schlüssel und ohne eigenen Server.

| Dienst | Wofür |
|---|---|
| [adsb.lol](https://adsb.lol) (ODbL), [airplanes.live](https://airplanes.live), [adsb.fi](https://adsb.fi) | Positionen im Sichtbereich, Militärflüge, Suche. Werden reihum genutzt, fällt einer aus, übernehmen die anderen |
| [OpenSky Network](https://opensky-network.org) (anonym) | ganze Welt in der Globus-Ansicht, alle 5 Minuten (Limit ca. 400 Credits/Tag je IP) |
| [adsbdb.com](https://www.adsbdb.com), adsb.lol Routen | Start-/Zielflughafen, Airline, Halter (Angaben ohne Gewähr) |
| [planespotters.net](https://www.planespotters.net) | Fotos (mit Fotograf und Link) |
| [OurAirports](https://ourairports.com) (Public Domain) | 3.289 Flughäfen (`npm run update:airports`) |

### Wichtig: Browser-Sperre (CORS) und Weiterleitung

adsb.lol, adsb.fi, airplanes.live und OpenSky liefern Daten, erlauben aber keine Abrufe **direkt aus einer fremden Webseite** (geprüft im Workflow, Schritt *Flugdaten-Dienste prüfen*). Deshalb gibt es eine kleine Weiterleitung, die nur diese Dienste abruft:

- **Lokal (`start.cmd` / `npm start`)**: eingebaut in `scripts/serve.mjs`, nichts zu tun. Panel zeigt *DATENWEG: lokaler Server ✓*.
- **Cloudflare (mit dem Repo verbunden)**: `wrangler.toml` baut Seite + Weiterleitung als *einen* Worker. Die Worker-Adresse ist dann die komplette App, Flugdaten laufen automatisch.
- **GitHub Pages**: einmalig einen kostenlosen Cloudflare-Worker anlegen (Anleitung oben in `proxy/cloudflare-worker.js`, ca. 5 Minuten, 100.000 Anfragen/Tag frei) und dessen Adresse im Panel unter *FLUGVERKEHR → Proxy-URL* eintragen. Ohne Worker bleiben in der Web-Version nur Routen und Fotos verfügbar, keine Positionen.

Die Weiterleitung leitet nur an die freigegebenen Flugdaten-Dienste weiter (kein offener Proxy).

**Ladestrategie:** Herangezoomt wird nur der sichtbare Ausschnitt in Kacheln à 250 NM abgefragt (Mitte zuerst, alle 4 bis 15 s).
In der Globus-Ansicht kommt die ganze Welt von OpenSky. Ist OpenSky nicht erreichbar, werden reihum 48 große Luftverkehrs-Drehkreuze abgefragt.
Zwischen zwei Meldungen fliegen die Flugzeuge per Koppelnavigation (Kurs + Geschwindigkeit) flüssig weiter.
Der Status jedes Dienstes steht im Panel unter *Flugverkehr* (grün = ok, rot = Fehler, Mauszeiger zeigt die Meldung).
`npm run check:apis` bzw. der Workflow prüft, ob alle Dienste erreichbar sind und Browser-Zugriffe (CORS) erlauben.

## Schiffsdaten

| Dienst | Gebiet | Wofür |
|---|---|---|
| [Digitraffic (Fintraffic)](https://www.digitraffic.fi/en/marine-traffic/) (CC BY 4.0) | Ostsee, Finnischer Meerbusen | alle Schiffe ohne Schlüssel, alle 10 s aktualisiert, mit Namen, Typ, Ziel, ETA |
| [AISStream.io](https://aisstream.io) | weltweit (Küsten mit Empfängern) | Live-Stream des sichtbaren Ausschnitts über den eigenen Cloudflare-Worker |
| [Natural Earth](https://www.naturalearthdata.com) (Public Domain), [UN/LOCODE](https://unece.org/trade/uncefact/unlocode) | weltweit | 1.081 große Seehäfen + ca. 10.900 kleinere Häfen (`npm run update:ports`) |

Ohne AISStream-Schlüssel zeigt der Globus nur die Ostsee. Für die ganze Welt einmalig:

1. Auf https://aisstream.io mit GitHub-Konto anmelden → *API Keys* → *Create API Key* → Schlüssel kopieren.
2. Im Cloudflare-Dashboard: *Workers & Pages* → Worker `osint-tool` → *Settings* → *Variables and Secrets* → *Add* → Typ **Secret**, Name `AISSTREAM_API_KEY`, Wert = Schlüssel → *Deploy*.
3. Seite neu laden. Im Panel steht unter *Schiffsverkehr* dann „WELTWEIT: … ✓“.

Der Schlüssel bleibt im Worker und wird nie an den Browser ausgeliefert. Der Worker (`proxy/ships.mjs`) nimmt nur das Abo des Browsers an (sichtbarer Ausschnitt), setzt den Schlüssel ein und reicht die Meldungen durch.
Die Seite sucht den Worker in dieser Reihenfolge: im Panel eingetragener Proxy → die eigene Adresse (wenn die Seite vom Worker kommt) → `https://osint-tool.blutsturz.workers.dev`.
Hinweis: Die Schiffs-Routen brauchen den mit dem Repo verbundenen Worker (Workers Builds), weil `proxy/ships.mjs` mitgebündelt wird. Beim Einfügen von Hand fehlt diese Datei.

## Automatische Aktualisierung

GitHub Actions (`.github/workflows/pages.yml`) lädt **alle 6 Stunden** die Kameralisten neu und veröffentlicht die Seite.
Fällt eine Quelle aus, bleibt ihr letzter Stand erhalten. Im geöffneten Tool wird die Liste alle 30 Minuten neu geladen.
Manuell auslösen: *Actions → Kameras aktualisieren & Seite veröffentlichen → Run workflow*.

**Einmalig nötig:** *Settings → Pages → Build and deployment → Source: GitHub Actions*.

## Aufbau

```
src/            Oberfläche (HTML/CSS/JS, keine Build-Tools nötig)
  js/globe.js       3D-Globus (CesiumJS, Esri-Satellitenbilder, ohne Token)
  js/layers/        Datenebenen; base.js enthält MovingLayer für Flugzeuge/Schiffe
  js/layers/flights.js   Flugzeug-Ebene mit Abruf-Planer (Sichtbereich → Kacheln → Anbieter)
  js/layers/airports.js  Flughäfen
  js/flights/       Anbieter (providers.js), Zusatzinfos (lookup.js), Infofenster (window.js)
  js/layers/ships.js, ports.js   Schiffe (Digitraffic + AISStream-Livestream) und Häfen
  js/ships/         Schiffs-Anbieter, AIS-Typen/Flaggen (providers.js), Infofenster (window.js)
proxy/          Cloudflare-Worker: Weiterleitung (cloudflare-worker.js), Schiffs-Livestream (ships.mjs)
  js/player.js      Fenster und Stream-Player (Bild, MP4, HLS, YouTube)
scripts/        update-cameras.mjs, update-airports.mjs, update-ports.mjs, check-apis.mjs, build.mjs, serve.mjs
data/           curated.json (eigene Einträge), airports.json, ports.json; cameras.json wird erzeugt
```

`dist/` ist eine rein statische Seite. Sie lässt sich später ohne Umbau mit Tauri oder Electron als Desktop-Programm (.exe) verpacken.

## Lizenzen & Nachweise

Kartenbilder © Esri, Maxar, Earthstar Geographics · © OpenStreetMap-Mitwirkende, © CARTO · Globus: [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache 2.0).
Kameradaten gehören den jeweiligen Betreibern (siehe Tabelle oben).
Flugdaten: adsb.lol (ODbL), airplanes.live, adsb.fi, OpenSky Network, adsbdb.com, Fotos © jeweilige Fotografen via planespotters.net, Flughäfen: OurAirports (Public Domain).
Schiffsdaten: Fintraffic Digitraffic (CC BY 4.0), AISStream.io · Häfen: Natural Earth (Public Domain), UN/LOCODE (UNECE).
