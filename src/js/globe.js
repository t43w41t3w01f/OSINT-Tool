// 3D-Globus (CesiumJS) mit freien Kartendiensten ohne API-Schlüssel.
/* global Cesium */
import { log } from './log.js';

const IMAGERY = {
  satellite: () =>
    new Cesium.UrlTemplateImageryProvider({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 19,
      credit: 'Satellitenbilder © Esri, Maxar, Earthstar Geographics',
    }),
  dark: () =>
    new Cesium.UrlTemplateImageryProvider({
      url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
      subdomains: 'abcd',
      maximumLevel: 19,
      credit: '© OpenStreetMap-Mitwirkende © CARTO',
    }),
};

const LABELS = () =>
  new Cesium.UrlTemplateImageryProvider({
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    maximumLevel: 19,
    credit: 'Grenzen & Orte © Esri',
  });

const MATRIX_SHADER = `
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;
void main() {
  vec4 c = texture(colorTexture, v_textureCoordinates);
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  vec3 green = vec3(l * 0.12, pow(l, 0.85) * 1.1, l * 0.38);
  out_FragColor = vec4(mix(c.rgb, green, 0.82), c.a);
}`;

export class Globe {
  constructor(containerId, { imagery = 'satellite' } = {}) {
    // Kein Cesium-ion: alles läuft ohne Token.
    Cesium.Ion.defaultAccessToken = '';

    this.viewer = new Cesium.Viewer(containerId, {
      baseLayer: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      shouldAnimate: true,
      requestRenderMode: false,
    });
    const v = this.viewer;
    const scene = v.scene;
    scene.globe.enableLighting = false;
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#020a05');
    scene.backgroundColor = Cesium.Color.BLACK;
    scene.skyAtmosphere.hueShift = 0.15;
    scene.globe.showGroundAtmosphere = true;
    scene.fog.enabled = true;
    scene.screenSpaceCameraController.minimumZoomDistance = 80;   // bis auf Straßenebene
    scene.screenSpaceCameraController.maximumZoomDistance = 4.5e7;
    v.cesiumWidget.creditContainer.style.display = 'block';

    this.layers = [];          // registrierte Datenebenen
    this.imageryKind = null;
    this.baseImagery = null;
    this.labelImagery = null;
    this.matrixStage = null;
    this.autoRotate = false;
    this.lastClick = null;

    this.setImagery(IMAGERY[imagery] ? imagery : 'satellite');
    this.setLabels(true);
    this.home(0);
    this._wireInput();
    this._wireRotation();
  }

  // ------------------------------------------------------------ Karte
  setImagery(kind) {
    const layers = this.viewer.imageryLayers;
    if (this.baseImagery) layers.remove(this.baseImagery, true);
    this.baseImagery = layers.addImageryProvider(IMAGERY[kind](), 0);
    if (kind === 'dark') {
      this.baseImagery.brightness = 1.4;
      this.baseImagery.contrast = 1.2;
    }
    this.imageryKind = kind;
    document.querySelectorAll('[data-imagery]').forEach((b) => b.classList.toggle('active', b.dataset.imagery === kind));
    log(`Kartenmodus: ${kind === 'satellite' ? 'SATELLIT' : 'DUNKEL'}`);
  }

  setLabels(on) {
    const layers = this.viewer.imageryLayers;
    if (on && !this.labelImagery) {
      this.labelImagery = layers.addImageryProvider(LABELS());
      this.labelImagery.alpha = 0.85;
    } else if (!on && this.labelImagery) {
      layers.remove(this.labelImagery, true);
      this.labelImagery = null;
    }
  }

  setMatrixFilter(on) {
    const stages = this.viewer.scene.postProcessStages;
    if (on && !this.matrixStage) {
      this.matrixStage = stages.add(new Cesium.PostProcessStage({ fragmentShader: MATRIX_SHADER }));
    } else if (!on && this.matrixStage) {
      stages.remove(this.matrixStage);
      this.matrixStage = null;
    }
  }

  // ------------------------------------------------------------ Kamera
  home(duration = 2) {
    this.viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(10, 35, 2.2e7),
      duration,
    });
  }

  flyTo(lon, lat, height = 1500, duration = 2.5) {
    // Ziel in die Bildmitte, leicht schräg von Süden betrachtet
    this.viewer.camera.flyToBoundingSphere(
      new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(lon, lat, 0), 1),
      { offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-65), height), duration },
    );
  }

  heightKm() {
    return this.viewer.camera.positionCartographic.height / 1000;
  }

  // ------------------------------------------------------------ Ebenen
  addLayer(layer) {
    this.layers.push(layer);
    layer.attach(this);
  }

  _pickItem(position) {
    const picked = this.viewer.scene.pick(position);
    const id = picked?.id;
    if (id && id.__layer) return id;
    // Ersatz für bewegte Objekte (Flugzeuge), die das GPU-Picking nicht immer trifft
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const hit = this.layers[i].nearest?.(position);
      if (hit) return hit;
    }
    return null;
  }

  _wireInput() {
    const v = this.viewer;
    const handler = new Cesium.ScreenSpaceEventHandler(v.scene.canvas);
    const tooltip = document.getElementById('tooltip');
    const posEl = document.getElementById('cursor-pos');
    let pending = null;

    handler.setInputAction((m) => {
      pending = m.endPosition;
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // Hover nur einmal pro Frame auswerten
    v.scene.postRender.addEventListener(() => {
      if (!pending) return;
      const p = pending;
      pending = null;
      const hit = this._pickItem(p);
      if (hit) {
        tooltip.textContent = hit.__layer.tooltip(hit.item);
        tooltip.style.left = p.x + 16 + 'px';
        tooltip.style.top = p.y + 16 + 'px';
        tooltip.classList.remove('hidden');
        v.scene.canvas.style.cursor = 'pointer';
      } else {
        tooltip.classList.add('hidden');
        v.scene.canvas.style.cursor = '';
      }
      const c = this._cartoAt(p);
      if (c) posEl.textContent = `${c.lat.toFixed(4)}° ${c.lon.toFixed(4)}°`;
    });

    handler.setInputAction((e) => {
      const hit = this._pickItem(e.position);
      if (hit) {
        hit.__layer.open(hit.item);
        return;
      }
      const c = this._cartoAt(e.position);
      if (c) {
        this.lastClick = c;
        log(`Position markiert: ${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Benutzer greift ein → Auto-Rotation pausieren
    ['LEFT_DOWN', 'RIGHT_DOWN', 'MIDDLE_DOWN', 'WHEEL', 'PINCH_START'].forEach((t) =>
      handler.setInputAction(() => (this._interactUntil = performance.now() + 4000), Cesium.ScreenSpaceEventType[t]),
    );

    const altEl = document.getElementById('cam-alt');
    v.camera.changed.addEventListener(() => {
      const h = this.heightKm();
      altEl.textContent = h >= 10 ? `${Math.round(h).toLocaleString('de-DE')} km` : `${Math.round(h * 1000).toLocaleString('de-DE')} m`;
    });
    v.camera.percentageChanged = 0.01;
  }

  _cartoAt(position) {
    const v = this.viewer;
    const ray = v.camera.getPickRay(position);
    const cart = ray && v.scene.globe.pick(ray, v.scene);
    if (!cart) return null;
    const c = Cesium.Cartographic.fromCartesian(cart);
    return { lat: Cesium.Math.toDegrees(c.latitude), lon: Cesium.Math.toDegrees(c.longitude) };
  }

  _wireRotation() {
    let last = performance.now();
    this.viewer.clock.onTick.addEventListener(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      if (!this.autoRotate || now < (this._interactUntil || 0)) return;
      if (this.heightKm() < 3000) return; // nur in der Globus-Ansicht drehen
      this.viewer.scene.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.05 * dt);
    });
  }
}
