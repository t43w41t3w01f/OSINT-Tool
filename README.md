# OSINT//GLOBUS

Ein 3D-Globus im Matrix-Look, der öffentlich zugängliche Echtzeitdaten zeigt.
Frei dreh- und zoombar bis auf Straßenebene, komplett kostenlos und ohne eigenen Server.

| Ebene | Status |
|---|---|
| 📷 Öffentliche Kameras | ✅ Meilenstein 1 |
| ✈️ Flugzeuge in Echtzeit + Flughäfen | ✅ Meilenstein 2 |
| 🛰 Satelliten und ISS live, ISS-Sicht | ✅ v0.3 |
| 🌋 Erdbeben (mit betroffener Fläche), Waldbrände, Vulkane, Stürme | ✅ v0.3 |
| 🌧 Wetterradar, Satellitenbild des Tages, Tag/Nacht | ✅ v0.3 |

## Benutzen

**Im Browser:** `https://t43w41t3w01f.github.io/OSINT-Tool/`

**Auf einem anderen Computer (lokal):**

1. [Node.js](https://nodejs.org) installieren (LTS).
2. Dieses Repository herunterladen (grüner Button *Code → Download ZIP*) und entpacken.
3. Windows: `start.cmd` doppelklicken. Linux/macOS: `./start.sh`.
4. Der Browser öffnet `http://localhost:8080`.

Von Hand: `npm install`, `npm run update` (Kameras und Satellitenbahnen laden), `npm start`.

### Bedienung

- **Linke Maustaste ziehen:** Globus drehen · **Mausrad:** zoomen · **Rechte Maustaste / Strg + ziehen:** neigen
- **Kamera-Symbol anklicken:** öffnet ein Fenster mit dem Livestream (mehrere gleichzeitig, verschiebbar, Größe änderbar)
- Farben: 🔴 Live-Video · 🟢 Live-Bild (lädt automatisch neu) · dunkelgrün = nur extern · 🔵 eigene Kamera
- **Flugzeug anklicken:** Infofenster mit Route (Start → Ziel, Fortschritt, Restzeit), Typ, Kennzeichen, Halter, Registrierungsland, Höhe, Steigrate, Geschwindigkeit, Squawk und Foto. *Verfolgen* hängt die Kamera an das Flugzeug.
- Flugzeugfarbe = Flughöhe (Legende im Panel) · 🟡 Militär · 🔴 Notfall-Squawk (wird zusätzlich im Protokoll gemeldet) · grau = am Boden
- **Flughafen-Symbol anklicken:** Infos und alle Flugzeuge im Umkreis von 60 km, auf Knopfdruck mit An-/Abflug-Kennzeichnung
- **Suche:** Kameraname, Rufzeichen (z. B. `DLH400`), Kennzeichen, Flughafen (Name/IATA/ICAO) tippen, oder Ort eingeben und Enter drücken. *„Flug weltweit suchen“* findet ein Flugzeug auch außerhalb des Sichtbereichs
- **Quellen** im Panel anklicken blendet sie ein/aus. Punktfarbe: grün = aktuell, gelb = Update fehlgeschlagen (alter Stand), rot = keine Daten
- **Kameras filtern:** nach Art (Live-Video, Live-Bild, extern, eigene) und Land. ☆ im Kamerafenster merkt sie als Favorit (gelbes Symbol, Liste im Panel). *Offline-Kameras ausblenden* versteckt Kameras, die bei mehreren automatischen Prüfungen nicht geantwortet haben
- **Satelliten:** alle aktiven Satelliten bewegen sich in Echtzeit, nach Art einzeln ein-/ausschaltbar (Starlink und OneWeb sind anfangs aus, weil es über 8.000 sind). Anklicken zeigt Höhe, Geschwindigkeit, Bahn und Sichtkreis
- **ISS:** *⌖ ISS* springt zur Station. *◉ ISS-Sicht* setzt die Kamera an die echte ISS-Position und schaut in Flugrichtung zum Horizont oder senkrecht nach unten (Esc beendet). *NASA-Livestream* öffnet den offiziellen NASA-Kanal, echtes Bild gibt es dort nur, wenn NASA gerade sendet
- **Naturereignisse:** Erdbeben ab wählbarer Stärke (24 h, 7 oder 30 Tage). Der Kreis zeigt grob, wo das Beben spürbar war. Beim Anklicken werden, falls vorhanden, die gemessenen Erschütterungszonen der USGS-ShakeMap eingezeichnet. Dazu Waldbrände, Vulkane, Stürme mit Zugbahn und weitere Ereignisse von NASA EONET
- **Wetter & Erde:** Wetterradar, Satellitenbild von gestern (zeigt Wolken) und Tag/Nacht-Grenze, jeweils per Haken und mit Regler für die Deckkraft
- **Panel-Abschnitte** lassen sich per Klick auf den Titel einklappen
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
- **GitHub Pages (Standard)**: Die Seite lädt einen **Schnappschuss**, den GitHub Actions (`.github/workflows/flights.yml`) sammelt: alle 2 Minuten: OpenSky (ganze Welt, höchstens alle 15 min wegen des Limits) plus Militär und 48 Drehkreuze über adsb.lol und adsb.fi. Das Ergebnis liegt als einzelne Datei `flights.json` auf dem Zweig `flight-data` (wird jedes Mal ersetzt, `main` bleibt sauber) und kommt über die GitHub-API in den Browser (60 Abrufe/h je IP frei, unveränderte Antworten zählen nicht; bei Überschreitung Ersatzweg raw.githubusercontent.com mit bis zu 5 min Puffer). Nichts einzurichten. Unten rechts zählt ein Zähler die 120 s bis zum nächsten Schnappschuss herunter. **Nachteil:** Daten sind 1 bis 3 Minuten alt, bei verspäteten GitHub-Läufen auch länger (Zähler wird dann gelb); dazwischen werden Positionen bis zu 15 min per Kurs und Geschwindigkeit fortgeschrieben. Die Suche findet nur Flugzeuge im Schnappschuss. Panel zeigt *DATENWEG: GitHub Actions ✓* und den Stand.

Die Weiterleitung leitet nur an die freigegebenen Flugdaten-Dienste weiter (kein offener Proxy). Lokal leitet sie zusätzlich Kamerastreams und -bilder weiter, die der Browser sonst sperrt (`/proxy/cam`, nur Hosts aus der Kameraliste). In der Web-Version öffnen sich solche Kameras im eigenen Fenster.

**Ladestrategie:** Herangezoomt wird nur der sichtbare Ausschnitt in Kacheln à 250 NM abgefragt (Mitte zuerst, alle 4 bis 15 s).
In der Globus-Ansicht kommt die ganze Welt von OpenSky. Ist OpenSky nicht erreichbar, werden reihum 48 große Luftverkehrs-Drehkreuze abgefragt.
Zwischen zwei Meldungen fliegen die Flugzeuge per Koppelnavigation (Kurs + Geschwindigkeit) flüssig weiter.
Der Status jedes Dienstes steht im Panel unter *Flugverkehr* (grün = ok, rot = Fehler, Mauszeiger zeigt die Meldung).
`npm run check:apis` bzw. der Workflow prüft, ob alle Dienste erreichbar sind und Browser-Zugriffe (CORS) erlauben.

## Satelliten, Naturereignisse, Wetter

| Dienst | Wofür | Weg |
|---|---|---|
| [CelesTrak](https://celestrak.org) | Bahndaten aller aktiven Satelliten | GitHub Actions alle 6 h → `data/satellites.json`, Position rechnet der Browser (SGP4, [satellite.js](https://github.com/shashwatak/satellite-js)) |
| [USGS](https://earthquake.usgs.gov) | Erdbeben und ShakeMaps | direkt aus dem Browser, alle 5 min |
| [NASA EONET](https://eonet.gsfc.nasa.gov) | Waldbrände, Vulkane, Stürme, Eis … | direkt aus dem Browser, alle 5 min |
| [RainViewer](https://www.rainviewer.com/api.html) | Wetterradar | direkt, alle 10 min |
| [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | Satellitenbild des Vortags (VIIRS) | direkt |

## Automatische Aktualisierung

GitHub Actions (`.github/workflows/pages.yml`) lädt **alle 6 Stunden** Kameralisten und Satellitenbahnen neu, prüft einen Teil der Kameras auf Ausfall und veröffentlicht die Seite. Angestoßen wird das von der Flugdaten-Kette (`flights.yml`), weil GitHub in diesem Repo keine Zeitpläne startet: Ist der letzte erfolgreiche Seiten-Lauf älter als 6 Stunden, startet sie einen neuen.
Dabei werden auch die Satellitenbahnen erneuert und ein Teil der Kameras auf Erreichbarkeit geprüft (pro Lauf ca. 4 Minuten, höchstens 4 Abrufe gleichzeitig je Server). Eine Kamera gilt erst als offline, wenn sie zweimal hintereinander 404/unbekannter Server bzw. dreimal anders fehlgeschlagen ist.
Fällt eine Quelle aus, bleibt ihr letzter Stand erhalten. Im geöffneten Tool wird die Liste alle 30 Minuten neu geladen.
Manuell auslösen: *Actions → Kameras aktualisieren & Seite veröffentlichen → Run workflow*.

Der Flugdaten-Schnappschuss (`flights.yml`) sammelt pro Lauf ca. 9 Minuten lang alle 2 Minuten. Jeder Lauf stößt seinen Nachfolger selbst an (der Zeitplan alle 5 Minuten ist nur Reserve, GitHub startet ihn unzuverlässig). Jeder Lauf prüft zu Beginn und am Ende (auch nach Fehler oder Abbruch), ob ein Nachfolger wartet, und stößt sonst einen an. Zusätzlich prüft der **Flugdaten-Wächter** (`flights-watchdog.yml`) bei jeder Änderung auf `main`, nach Seiten-Läufen und laut Zeitplan alle 15 Minuten, ob noch ein Lauf aktiv ist oder wartet, und startet die Kette sonst neu. Von Hand: *Actions → Flugdaten-Schnappschuss → Run workflow*.

**Einmalig nötig:** *Settings → Pages → Build and deployment → Source: GitHub Actions*.

## Aufbau

```
src/            Oberfläche (HTML/CSS/JS, keine Build-Tools nötig)
  js/globe.js       3D-Globus (CesiumJS, Esri-Satellitenbilder, ohne Token)
  js/layers/        Datenebenen; base.js enthält MovingLayer für bewegte Objekte (Flugzeuge)
  js/layers/flights.js   Flugzeug-Ebene mit Abruf-Planer (Sichtbereich → Kacheln → Anbieter)
  js/layers/airports.js  Flughäfen
  js/layers/satellites.js  Satelliten und ISS-Sicht
  js/layers/events.js    Erdbeben und NASA-EONET-Ereignisse
  js/overlays.js    Wetterradar, Satellitenbild, Tag/Nacht
  js/flights/       Anbieter (providers.js), Zusatzinfos (lookup.js), Infofenster (window.js)
  js/player.js      Fenster und Stream-Player (Bild, MP4, HLS, YouTube)
scripts/        update-cameras.mjs, update-satellites.mjs, update-airports.mjs, check-cameras.mjs, check-apis.mjs, build.mjs, serve.mjs, camproxy.mjs
data/           curated.json (eigene Einträge), airports.json; cameras.json wird erzeugt
```

`dist/` ist eine rein statische Seite. Sie lässt sich später ohne Umbau mit Tauri oder Electron als Desktop-Programm (.exe) verpacken.

## Lizenzen & Nachweise

Kartenbilder © Esri, Maxar, Earthstar Geographics · © OpenStreetMap-Mitwirkende, © CARTO · Globus: [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache 2.0).
Kameradaten gehören den jeweiligen Betreibern (siehe Tabelle oben).
Flugdaten: adsb.lol (ODbL), airplanes.live, adsb.fi, OpenSky Network, adsbdb.com, Fotos © jeweilige Fotografen via planespotters.net, Flughäfen: OurAirports (Public Domain).
Satellitenbahnen: CelesTrak · Erdbeben: USGS (gemeinfrei) · Ereignisse: NASA EONET · Satellitenbild: NASA GIBS/VIIRS · Wetterradar: RainViewer · Bahnberechnung: satellite.js (MIT).
