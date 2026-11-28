# OSINT//GLOBUS

Ein 3D-Globus im Matrix-Look, der öffentlich zugängliche Echtzeitdaten zeigt.
Frei dreh- und zoombar bis auf Straßenebene, komplett kostenlos und ohne eigenen Server.

| Ebene | Status |
|---|---|
| 📷 Öffentliche Kameras | ✅ Meilenstein 1 |
| ✈️ Flugzeuge in Echtzeit | ⏳ als Nächstes |
| 🚢 Schiffe in Echtzeit | ⏳ danach |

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
- **Suche:** Kameraname tippen, oder Ort eingeben und Enter drücken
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
| cam.krk.ru | Krasnojarsk, Russland | Stadtkameras (HLS) |
| Weathernews | Japan | Live-Kameras |
| `data/curated.json` | weltweit | eigene, kuratierte Einträge (z. B. YouTube-Livestreams) |

Manche Betreiber erlauben kein Einbetten. Solche Kameras öffnen sich beim Klick direkt in einem eigenen kleinen Browserfenster (Popups für die Seite erlauben). Jedes Kamerafenster hat außerdem ⧉ (eigenes Fenster) und ↗ (neuer Tab).

### Windy-Schlüssel einrichten (optional, sehr viele Webcams weltweit)

1. Kostenlos registrieren auf https://api.windy.com/keys und einen Schlüssel für die *Webcams API* erzeugen.
2. Im Repo: *Settings → Secrets and variables → Actions → New repository secret*, Name `WINDY_API_KEY`, Wert = Schlüssel.
3. *Actions → Run workflow*. Der Schlüssel bleibt in GitHub und wird nie an den Browser ausgeliefert.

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
  js/player.js      Fenster und Stream-Player (Bild, MP4, HLS, YouTube)
scripts/        update-cameras.mjs (Datenquellen), build.mjs, serve.mjs
data/           curated.json (eigene Einträge); cameras.json wird erzeugt
```

`dist/` ist eine rein statische Seite. Sie lässt sich später ohne Umbau mit Tauri oder Electron als Desktop-Programm (.exe) verpacken.

## Lizenzen & Nachweise

Kartenbilder © Esri, Maxar, Earthstar Geographics · © OpenStreetMap-Mitwirkende, © CARTO · Globus: [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache 2.0).
Kameradaten gehören den jeweiligen Betreibern (siehe Tabelle oben).
