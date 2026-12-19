import LayerSwitcher from 'ol-ext/control/LayerSwitcher';
import Bar from 'ol-ext/control/Bar';
import Toggle from 'ol-ext/control/Toggle';
import { TabulatorFull as Tabulator } from 'tabulator-tables';
import 'tabulator-tables/dist/css/tabulator.min.css';
import 'ol/ol.css';
import 'ol-ext/dist/ol-ext.css';   // 👈 unbedingt notwendig!
import { updateTableFromVisibleLayers } from './mapEvents.js';
import { closeTable, getTableChildWindow, getTableDocument } from './table.js';

import { isGpsTrackingActive, startGpsTracking, stopGpsTracking } from './gps.js';
import { handleCRSChange, ptnDelFindCoord, initPtn } from './ptn.js';

import { createDgmKachelLayer, createDomKachelLayer } from './layers.js';
import { createProfilSource, createProfilLayer } from './layers';
import { dgmGroup, domGroup } from './layers.js';
import { enableProfileDrawing, disableProfileDrawing } from './chart';

import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import PrintDialog from 'ol-ext/control/PrintDialog';
import CanvasAttribution from 'ol-ext/control/CanvasAttribution';
import CanvasTitle from 'ol-ext/control/CanvasTitle';
import CanvasScaleLine from 'ol-ext/control/CanvasScaleLine';

import { fileToggleInput } from './mapEvents.js';
import { downloadLayerSwitcherConfig, selectLayerSwitcherConfigFile } from './shareConfigLayerSwicher.js';


import { isDgmActive, setDgmActive, disableDgmInteraction  } from './dgmdom.js';
import { isDomActive, setDomActive, disableDomInteraction  } from './dgmdom.js';

import { layerSwitcher } from '../main.js';
import SearchJSON from 'ol-ext/control/SearchJSON';
import { transform } from 'ol/proj.js';

import WMSCapabilities from 'ol-ext/control/WMSCapabilities';
import WMSCapabilitiesFormat from 'ol/format/WMSCapabilities.js';
import { deactivateDrawing } from './myDraw.js'; 

import VectorLayer from 'ol/layer/Vector';

import { drawSource,drawLayer } from './myDraw.js'; // 💡 Import der drawSource für die Reanimation des Layers

class LayerCompatibleWMSCapabilities extends WMSCapabilities {
  testUrl(url) {
    try {
      const parsedUrl = new URL(url);
      return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
    } catch {
      return false;
    }
  }

  _getParser() {
    const parser = new WMSCapabilitiesFormat();
    return {
      read: response => {
        const capabilities = parser.read(response);
        const rootLayer = capabilities?.Capability?.Layer;
        if (rootLayer?.Name) {
          capabilities.Capability.Layer = { Layer: [rootLayer] };
        }
        capabilities?.Capability?.Request?.GetMap?.DCPType?.forEach(dcpType => {
          const onlineResource = dcpType.HTTP?.Get?.OnlineResource;
          if (!onlineResource) return;

          const url = new URL(onlineResource);
          if (url.hostname === 'www.inspire.niedersachsen.de') {
            url.protocol = window.location.protocol;
            url.host = window.location.host;
            url.pathname = `/wfs-proxy${url.pathname}`;
            dcpType.HTTP.Get.OnlineResource = url.href;
          }
        });
        return capabilities;
      }
    };
  }
}

let searchPlaceControl = null; //Erstmal die Ortssuche auf null
export let isTableActive = false;
let tableToggleBtnInstance = null;
let gpsToggleBtnInstance = null;
let ptnToogleBtnInstance = null;
let mainTableBtnInstance = null;

let printControlInstance = null;
let printToogleBtnInstance = null;


let drawToggleBtnInstance = null; // 💡 Instanz-Variablen für die Steuerung
let wfsToggleBtnInstance = null;

// Initialisierung (außerhalb der create-Funktion)
export const profileSource = createProfilSource();
export const profileLayer = createProfilLayer(profileSource);
let profileMode = false;

let isDrawActive = false; 
let isWfsActive = false; 


import { Style, Stroke, Fill, Circle as CircleStyle, Text } from 'ol/style';
export const selectStyle = new Style({
  stroke: new Stroke({
    color: '#00ffff', // Cyan/Hellblau leuchtend
    width: 4
  }),
  fill: new Fill({
    color: 'rgba(0, 255, 255, 0.2)' // Leicht transparent gefüllt
  }),
  image: new CircleStyle({
    radius: 7,
    fill: new Fill({ color: '#00ffff' })
  })
});

export function createLayerSwitcher(map) {
  const layerSwitcher = new LayerSwitcher({
    reordering: true, // Erlaubt Neuanordnung
    trash: true,
    activationMode: 'click',
    reverse: true,
    //trash: true,
    tipLabel: 'Legende',
    onchangeCheck: function () {
      if (isTableEnabled()) {
        console.log ('layerswitcher event');
        updateTableFromVisibleLayers(map);
      }
    },
  });

  layerSwitcher.element.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const removeButton = target.closest('.layerTrash');
    if (!removeButton || !layerSwitcher.element.contains(removeButton)) return;

    if (!window.confirm('Möchtest du diesen Layer wirklich entfernen? Wenn dadurch eine Gruppe leer wird, wird auch diese entfernt.')) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  return layerSwitcher;
}
export function createMainToolbar(map) {
  const bar = new Bar({
    className: 'main-toolbar',
  });

  // --- Toggle-Button Info ---
  const toggleBtn1 = new Toggle({
    html: 'I',
    title: 'Info Haupt',
    className: 'InfoHaupt',
    active: false,
    bar: createSubBarI(map),
  });

  //DGM/DOM Hauptbutton mit Sub-Bar ---
  const toggleBtn2 = new Toggle({
    html: 'W',
    title: 'DGM / DOM Auswahl',
    className: 'DgmDomHaupt',
    active: false,
    bar: createSubBarW(map), // Hier wird die neue Sub-Bar zugewiesen
  });

  // --- Toggle-Button Tabelle ---
  const toggleBtn3 = new Toggle({
    html: 'T',
    title: 'Verschiedenes',
    className: 'Verschiedenes',
    active: false,
    bar: createSubBarT(map),
  });

  mainTableBtnInstance = toggleBtn3;
  const allBtns = [toggleBtn1, toggleBtn2, toggleBtn3];

  // Nur einen der drei Haupt-Togglebuttons gleichzeitig aktiv halten.
  allBtns.forEach((btn) => {
    btn.on('change:active', (e) => {
      if (!e.active) return;
      allBtns.filter((b) => b !== btn).forEach((b) => {
        b.setActive(false);
      });
    });
  });

  bar.addControl(toggleBtn1);
  bar.addControl(toggleBtn2);
  bar.addControl(toggleBtn3);
  bar.setPosition('top-left');

  return bar;
}

export function createSubBarI(map) {
  // --- DIE ALTE SUCHE WURDE HIER ENTFERNT ---

  const gpsToggleBtn = new Toggle({
    html: '<i class="fa fa-map-marker"></i>',
    title: 'GPS Position anzeigen',
    onToggle: function (active) {
      if (active) {
        const started = startGpsTracking(map, {
          onUnavailable: () => alert('Geolocation wird nicht unterstützt.'),
          onError: (error) => alert(`ERROR: ${error.message}`),
        });
        if (!started) gpsToggleBtn.setActive(false);
        return;
      }
      if (isGpsTrackingActive()) stopGpsTracking();
    },
  });

  const ptnToogleBtn = new Toggle({
    html: '<i class="fa fa-circle"></i>',
    title: 'Punkt setzen',
    onToggle: function (active) { 
      if (active) {
        initPtn(map); 
        handleCRSChange();
      } else {  
        ptnDelFindCoord();
      }
    },
  });

  const fileToogleBtn = new Toggle({
    html: '<i class="fa fa-file"></i>',
    title: 'Datei laden',
    onToggle: function (active) { 
        if (active) {
            fileToggleInput(map); 
            setTimeout(() => { this.setActive(false); }, 100);
        }
    },  
  });

  let layerConfigToggleBtn;
  layerConfigToggleBtn = new Toggle({
    html: '💾',
    title: 'Layerswitcher-Konfiguration als JSON speichern',
    onToggle: function (active) {
      if (!active) return;

      try {
        downloadLayerSwitcherConfig(map);
      } catch (error) {
        console.error('Fehler beim Exportieren der Layerswitcher-Konfiguration:', error);
        zeigeNachricht('Die Layerswitcher-Konfiguration konnte nicht gespeichert werden.');
      } finally {
        layerConfigToggleBtn.setActive(false);
      }
    }
  });

  let loadLayerConfigToggleBtn;
  loadLayerConfigToggleBtn = new Toggle({
    html: '📂',
    title: 'Layerswitcher-Konfiguration aus JSON laden',
    onToggle: async function (active) {
      if (!active) return;

      try {
        const restoredCount = await selectLayerSwitcherConfigFile(map);
        if (restoredCount !== false) {
          zeigeNachricht(`Layerswitcher-Konfiguration geladen (${restoredCount} Haupteinträge).`, 4000);
        }
      } catch (error) {
        console.error('Fehler beim Laden der Layerswitcher-Konfiguration:', error);
        zeigeNachricht(error.message || 'Die Layerswitcher-Konfiguration konnte nicht geladen werden.', 4000);
      } finally {
        loadLayerConfigToggleBtn.setActive(false);
      }
    }
  });

  return new Bar({ 
    toggleOne: true, 
    controls: [gpsToggleBtn, ptnToogleBtn, fileToogleBtn, layerConfigToggleBtn, loadLayerConfigToggleBtn]
  });
}

// Hilfsfunktion (falls noch nicht vorhanden), um zu prüfen ob das Popout-Fenster wirklich offen ist
function isTableChildWindowOpen() {
  // Wenn ein Kind-Fenster aktiv ist, ist die Tabelle ausgelagert
  if (typeof getTableChildWindow === 'function') {
    const child = getTableChildWindow();
    if (child && !child.closed) return true;
  }
  // Falls kein Kind-Fenster verfügbar ist, prüfen wir, ob das Dokument anders ist
  if (typeof getTableDocument === 'function') {
    return getTableDocument() !== document;
  }
  return false;
}

export function createSubBarW(map) {
  const DgmKachelLayer = createDgmKachelLayer();
  const DomKachelLayer = createDomKachelLayer();
  const profilChart = createProfilLayer();

  // Button für DGM
 const dgmSubBtn = new Toggle({
    html: '<i class="fa fa-map"></i>',
    title: "DGM laden",
    onToggle: function (active) {
        // 1. Sicherstellen, dass die Gruppe in der Map existiert
        const layers = map.getLayers().getArray();
        if (!layers.includes(dgmGroup)) {
            map.addLayer(dgmGroup);
            // Falls der Switcher in main.js exportiert wurde:
            if (layerSwitcher) layerSwitcher.render();
        }

        // 2. Kachel-Layer (Übersicht) innerhalb der Gruppe verwalten
        // Wir prüfen, ob der Layer schon in der Gruppe (nicht in der Map!) ist
        const groupLayers = dgmGroup.getLayers().getArray();
        if (!groupLayers.includes(DgmKachelLayer)) {
            dgmGroup.getLayers().push(DgmKachelLayer);
        }

        // 3. Sichtbarkeit und Interaktion steuern
        if (active) {
            DgmKachelLayer.setVisible(true);
            // Falls du willst, dass die Kacheln im Switcher unter der Gruppe auftauchen:
            DgmKachelLayer.set('displayInLayerSwitcher', true);
            setDgmActive(true); 
        } else {
            DgmKachelLayer.setVisible(false);
            setDgmActive(false); 
            disableDgmInteraction();
        }

        // 4. LayerSwitcher explizit aktualisieren
        if (typeof layerSwitcher !== 'undefined') {
            layerSwitcher.render();
        }
    },
});

  // Button für DOM
  const domSubBtn = new Toggle({
    html: '<i class="fa-solid fa-file"></i>',
    title: "DOM laden",
    onToggle: function (active) {
        // 1. Sicherstellen, dass die Gruppe in der Map existiert
        const layers = map.getLayers().getArray();
        if (!layers.includes(domGroup)) {
            map.addLayer(domGroup);
            // Falls der Switcher in main.js exportiert wurde:
            if (layerSwitcher) layerSwitcher.render();
        }

        // 2. Kachel-Layer (Übersicht) innerhalb der Gruppe verwalten
        // Wir prüfen, ob der Layer schon in der Gruppe (nicht in der Map!) ist
        const groupLayers = domGroup.getLayers().getArray();
        if (!groupLayers.includes(DomKachelLayer)) {
            domGroup.getLayers().push(DomKachelLayer);
        }

        // 3. Sichtbarkeit und Interaktion steuern
        if (active) {
            DomKachelLayer.setVisible(true);
            // Falls du willst, dass die Kacheln im Switcher unter der Gruppe auftauchen:
            DomKachelLayer.set('displayInLayerSwitcher', true);
            setDomActive(true); 
        } else {
            DomKachelLayer.setVisible(false);
            setDomActive(false); 
            disableDomInteraction();
        }

        // 4. LayerSwitcher explizit aktualisieren
        if (typeof layerSwitcher !== 'undefined') {
            layerSwitcher.render();
        }
    },
  });

  // Button für Profil
 // Innerhalb deines Sub-Buttons:
  const profilSubBtn = new Toggle({
    html: '<i class="fa fa-area-chart"></i>',
    title: "Höhenprofil",
    onToggle: function (active) {
        if (active) {
            if (!map.getLayers().getArray().includes(profileLayer)) {
                map.addLayer(profileLayer);
            }
            profileLayer.setVisible(true);
            profileSource.clear();
            enableProfileDrawing(map, profileSource);
        } else {
            profileLayer.setVisible(false);
            disableProfileDrawing(map);
        }
    },
  });

  return new Bar({ 
    toggleOne: true, // Stellt sicher, dass man nicht DGM und DOM gleichzeitig in dieser Bar aktiviert
    controls: [dgmSubBtn, domSubBtn, profilSubBtn] 
  });
}

export function createSubBarT(map) {
  // 1. TABELLEN-BUTTON
  const tableToggleBtn = new Toggle({
    html: '<i class="fa fa-table" aria-hidden="true"></i>',
    title: 'Tabelle anzeigen',
    className: 'tabelle',
    onToggle: function (active) {
      isTableActive = active;
      if (active) {
        // Andere Sub-Buttons ausschalten
        if (isDrawActive && drawToggleBtnInstance) drawToggleBtnInstance.setActive(false);
        if (isWfsActive && wfsToggleBtnInstance) wfsToggleBtnInstance.setActive(false);

        if (mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.add('is-running');
        }
        updateTableFromVisibleLayers(map);
      } else {
        if (!isDrawActive && !isWfsActive && mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.remove('is-running');
        }
        closeTable(); 
      }
    },
  });
  tableToggleBtnInstance = tableToggleBtn;
  
  // 2. ZEICHEN-BUTTON
  const drawToggleBtn = new Toggle({
    html: '<i class="fa fa-pencil"></i>',
    title: 'Zeichenmodus',
    className: 'zeichnen',  
    onToggle: function (active) {
      isDrawActive = active;
      const drawBtns = document.getElementById('draw-bar');
      const wfsContainer = document.getElementById('wfs-loader'); // 💡 WFS-Container holen
      //  Den drawLayer aus der Karte suchen
      const drawLayer = map.getLayers().getArray().find(l => l.get('name') === 'drawLayer');
      if (active) {
        // Andere Sub-Buttons ausschalten
        if (isTableActive && tableToggleBtnInstance) tableToggleBtnInstance.setActive(false);
        if (isWfsActive && wfsToggleBtnInstance) wfsToggleBtnInstance.setActive(false);

        //  WFS-Eingabefenster explizit ausblenden und Liste leeren, falls noch offen
        if (wfsContainer) {
          wfsContainer.style.setProperty('display', 'none', 'important');
          const list = document.getElementById('wfs-layer-list');
          if (list) list.innerHTML = '';
        }

        // Zeichenleiste einblenden
        if (drawBtns) {
          drawBtns.style.setProperty('display', 'flex', 'important');
          drawBtns.classList.add('is-running');
          // drawLayer im Layer-Switcher einschalten
          if (drawLayer) {
            // Fall A: Layer existiert auf der Karte, nur einschalten
            drawLayer.set('displayInLayerSwitcher', true);
            drawLayer.setVisible(true);
          } else {
            // Fall B: 💡 Der Layer wurde vom Switcher gelöscht.
            // Wir bauen ihn hier einfach live neu und binden ihn an deine drawSource!
            const recreatedDrawLayer = new VectorLayer({ 
              source: drawSource, // Deine drawSource aus myDraw.js (die ist ja bekannt)
              title: 'drawLayer',
              name: 'drawLayer',
              displayInLayerSwitcher: true,
              visible: true
            });
            map.addLayer(recreatedDrawLayer);
            console.log("drawLayer wurde erfolgreich reanimiert und an die drawSource gekoppelt!");
          }
        }
        if (mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.add('is-running');
        }
  } else {
        // 💡 1. Sicherheitsabfrage: Prüfen, ob gezeichnete Objekte vorhanden sind
        let hatFeatures = false;
        
        if (typeof drawSource !== 'undefined' && drawSource) {
            hatFeatures = drawSource.getFeatures().length > 0;
        } else if (drawLayer && typeof drawLayer.getSource === 'function') {
            const source = drawLayer.getSource();
            if (source && typeof source.getFeatures === 'function') {
                hatFeatures = source.getFeatures().length > 0;
            }
        }

        // 💡 2. Wenn Objekte da sind, den Nutzer um Bestätigung bitten
        if (hatFeatures) {
            const abbrechenBestaetigen = confirm(
                "Möchtest du die Zeichenleiste wirklich schließen?\n\nAlle noch nicht gespeicherten Elemente gehen dabei unwiderruflich verloren!"
            );
            
            // Wenn der Nutzer auf "Abbrechen" klickt, beenden wir die Funktion vorzeitig
            if (!abbrechenBestaetigen) {
                console.log("Schließen abgebrochen, Daten gesichert.");
                return; 
            }
        }

        // --- Ab hier läuft dein bisheriger Code unverändert weiter, falls die Karte leer war ODER bestätigt wurde ---

        // Zeichenleiste ausblenden
        if (drawBtns) { 
          drawBtns.style.setProperty('display', 'none', 'important');
          drawBtns.classList.remove('is-running');
          if (drawLayer) {
            // 💡 HIER DIE QUELLE LEEREN:
            if (typeof drawSource !== 'undefined' && drawSource) {
              drawSource.clear(); 
              console.log("drawSource erfolgreich geleert.");
            } else {
              const source = drawLayer.getSource();
              if (source && typeof source.clear === 'function') {
                source.clear();
                console.log("Source über drawLayer erfolgreich geleert.");
              }
            }
            drawLayer.set('displayInLayerSwitcher', false);
            drawLayer.setVisible(false); // 👈 Schaltet die Darstellung auf der Karte ab
            
            map.changed(); 
          }
        }
        deactivateDrawing();
        if (!isTableActive && !isWfsActive && mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.remove('is-running');
        }
    }
    // Ende ontoggle
    }
  // Ende drawToggleBtn
  });
  drawToggleBtnInstance = drawToggleBtn;

  // 3. WFS-LOADER-BUTTON
  const wfsToggleBtn = new Toggle({
    html: '<i class="fa fa-cloud-download" aria-hidden="true"></i>',
    title: 'WFS-/ArcGIS-REST-Dienst laden',
    className: 'wfs-loader-btn',
    onToggle: function (active) {
      isWfsActive = active;
      const wfsContainer = document.getElementById('wfs-loader');
      const drawBtns = document.getElementById('draw-bar'); // 💡 Zeichenleiste holen

      if (active) {
        // Andere Sub-Buttons ausschalten
        if (isTableActive && tableToggleBtnInstance) tableToggleBtnInstance.setActive(false);
        if (isDrawActive && drawToggleBtnInstance) drawToggleBtnInstance.setActive(false);

        // 💡 NEU: Zeichenleiste explizit ausblenden, falls sie noch aktiv war
        if (drawBtns) {
          drawBtns.style.setProperty('display', 'none', 'important');
          drawBtns.classList.remove('is-running');
        }
        deactivateDrawing();

        // WFS-Eingabefenster anzeigen
        if (wfsContainer) {
          wfsContainer.style.setProperty('display', 'flex', 'important');
        }
        
        if (mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.add('is-running');
        }
      } else {
        // WFS-Eingabefenster ausblenden
        if (wfsContainer) {
          wfsContainer.style.setProperty('display', 'none', 'important');
          const list = document.getElementById('wfs-layer-list');
          if (list) list.innerHTML = '';
        }
        
        if (!isTableActive && !isDrawActive && mainTableBtnInstance) {
          const mainBtnEl = mainTableBtnInstance.element.querySelector('button') || mainTableBtnInstance.element;
          mainBtnEl.classList.remove('is-running');
        }
      }
    }
  });
  wfsToggleBtnInstance = wfsToggleBtn;

  const printToggleBtn = new Toggle({
    html: '<i class="fa fa-print" aria-hidden="true"></i>',
    title: 'Drucken',
    className: 'drucken',
    onToggle: function (active) {
      if (!active) return;

      if (printControlInstance) {
        printControlInstance.print();
      } else {
        printToggleBtn.setActive(false);
        console.error('Druckdialog ist noch nicht initialisiert.');
      }
    },
  });
  printToogleBtnInstance = printToggleBtn;

  return new Bar({ 
    toggleOne: false, 
    controls: [tableToggleBtn, drawToggleBtn, wfsToggleBtn, printToggleBtn] 
  });
}

export function createDataTable(map) {
  const table = new Tabulator('#wms_data_table', {
    height: '100%',
    placeholder: "Warte auf Daten...",
  });
  return table;
}

export function isTableEnabled() {
  return isTableActive;
}

// In control.js oder table.js (wo deactivateTableToggle definiert ist)
export function deactivateTableToggle() {
  isTableActive = false;
  // 1. Dem Toggle-Button auf der Karte sagen, dass er wieder "deaktiviert" ist
  if (tableToggleBtnInstance && typeof tableToggleBtnInstance.setActive === 'function') {
    // Falls deine Toggle-Bibliothek (z.B. ol-ext) "setActive" nutzt:
    tableToggleBtnInstance.setActive(false); 
  } else if (tableToggleBtnInstance && tableToggleBtnInstance.element) {
    // Fallback: Falls die Bibliothek die CSS-Klasse manuell verwaltet:
    tableToggleBtnInstance.element.classList.remove('active');
    tableToggleBtnInstance.element.classList.remove('ol-active');
  }

  // 2. Den Hauptbutton optisch zurücksetzen (dein bestehender Code)
  if (mainTableBtnInstance) {
    mainTableBtnInstance.element.classList.remove('is-running');
  }
}

const GEOAPIFY_API_KEY = (import.meta.env.VITE_GEOAPIFY_API_KEY || '').trim();
const GEOAPIFY_AUTOCOMPLETE_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const GEOAPIFY_REVERSE_URL = 'https://api.geoapify.com/v1/geocode/reverse';

class SearchGeoapify extends SearchJSON {
  constructor() {
    super({
      className: 'geoapify',
      url: GEOAPIFY_AUTOCOMPLETE_URL,
      reverse: true,
      minLength: 3,
      maxItems: 10,
      typing: 800,
      copy: '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> · &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
    });

    this.apiKey = GEOAPIFY_API_KEY;
    this.missingApiKeyReported = false;
    this.set('lang', 'de');
    this.set('position', true);
  }

  autocomplete(query, callback) {
    if (!this.apiKey) {
      if (!this.missingApiKeyReported) {
        console.error('Geoapify search is disabled. Set VITE_GEOAPIFY_API_KEY before building the app.');
        this.missingApiKeyReported = true;
      }
      callback([]);
      return false;
    }

    return super.autocomplete(query, callback);
  }

  requestData(query) {
    const data = {
      text: query,
      lang: this.get('lang'),
      limit: this.get('maxItems'),
      format: 'geojson',
      apiKey: this.apiKey
    };
    const map = this.getMap();
    const center = map && map.getView().getCenter();

    if (center) {
      const [lon, lat] = transform(center, map.getView().getProjection(), 'EPSG:4326');
      data.bias = `proximity:${lon},${lat}`;
    }

    return data;
  }

  handleResponse(response) {
    if (!response || !Array.isArray(response.features)) {
      throw new Error('Geoapify returned an unexpected autocomplete response.');
    }

    return response.features.map((feature) => ({
      ...feature,
      properties: {
        ...feature.properties,
        type: feature.properties?.result_type || feature.properties?.type
      }
    }));
  }

  getTitle(feature) {
    const properties = feature.properties || {};
    const title = properties.formatted
      || [properties.name, properties.street, properties.housenumber, properties.postcode, properties.city, properties.country]
        .filter(Boolean)
        .join(', ');
    const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

    return String(title).replace(/[&<>"']/g, (character) => htmlEntities[character]);
  }

  select(feature, reverse, coordinate, options) {
    const map = this.getMap();
    const projectedCoordinate = transform(
      feature.geometry.coordinates,
      'EPSG:4326',
      map.getView().getProjection()
    );

    super.select(feature, reverse, projectedCoordinate, options);
  }

  reverseGeocode(coordinate, callback) {
    if (!this.apiKey) {
      if (!this.missingApiKeyReported) {
        console.error('Geoapify reverse search is disabled. Set VITE_GEOAPIFY_API_KEY before building the app.');
        this.missingApiKeyReported = true;
      }
      return;
    }

    const map = this.getMap();
    const [lon, lat] = transform(coordinate, map.getView().getProjection(), 'EPSG:4326');
    this.ajax(GEOAPIFY_REVERSE_URL, {
      lat,
      lon,
      limit: 1,
      lang: this.get('lang'),
      format: 'geojson',
      apiKey: this.apiKey
    }, (response) => {
      const features = this.handleResponse(response);
      if (callback) {
        callback.call(this, features);
      } else {
        this._handleSelect(features[0], true);
      }
    });
  }
}

export function searchPlaceControlFunc() {
  return new SearchGeoapify();
}

//Print
export function initPrintControl(map) {
  // 1. Zusätzliche Canvas-Controls für das Druckbild hinzufügen
  //map.addControl(new CanvasAttribution());
  map.addControl(new CanvasTitle({ 
    title: 'Print-Preview', 
    visible: false,
    style: new Style({ 
      text: new Text({ font: 'bold 12pt Arial, sans-serif' })
    }),
  }));
  map.addControl(new CanvasScaleLine());

  // 2. Den eigentlichen PrintDialog erstellen
  printControlInstance = new PrintDialog({
    title: 'Drucken',
    lang: 'de',
    className: 'ol-print-dialog' // Für eigenes CSS
  });
  map.addControl(printControlInstance);
  // Der Druckdialog wird über den Button in der Subbar geöffnet.
  const printButton = printControlInstance.element.querySelector('button');
  if (printButton) {
    printButton.remove(); // Button aus dem DOM entfernen
  }

  
  printControlInstance.setSize('A4');
  printControlInstance.setOrientation('portrait');

  // 3. Den Dialog der Karte hinzufügen
  map.addControl(printControlInstance);

  // 4. Print-Event Handler
  printControlInstance.on(['print', 'error'], function(e) {
    if (e.image) {
      if (e.pdf) {
        const pdf = new jsPDF({
          orientation: e.print.orientation,
          unit: e.print.unit,
          format: e.print.size
        });
        pdf.addImage(e.image, 'JPEG', e.print.position[0], e.print.position[1], e.print.imageWidth, e.print.imageHeight);
        pdf.save(e.print.legend ? 'legende.pdf' : 'karte.pdf');
      } else {
        // Bild-Export
        e.canvas.toBlob(function(blob) {
          const name = (e.print.legend ? 'legende.' : 'karte.') + e.imageType.replace('image/', '');
          saveAs(blob, name);
        }, e.imageType, e.quality);
      }
    } else {
      console.warn('Kein Canvas zum Exportieren gefunden');
    }
  });

  // Wenn der Dialog manuell geschlossen wird (X-Button), Toggle deaktivieren
  printControlInstance.on('hide', () => {
    if (printToogleBtnInstance) printToogleBtnInstance.setActive(false);
  });
}


 
export function initializeWMS(map) {
  var cap = new LayerCompatibleWMSCapabilities({
    target: document.body, // Oder ein spezielles Div
    srs: ['EPSG:3857', 'EPSG:4326', 'EPSG:25832'], // Deine Projektionen
    cors: true,
    popupLayer: true,
    placeholder: 'WMS link hier einfügen...',
    title: 'WMS-Dienste',
    name: 'WMS-Dienste',
    searchLabel: 'Suche',
    optional: 'token,PkgId,NodeId',
    services: {
      'ALKIS Flurstücke/Grundstücke NI': new URL(
        '/wfs-proxy/doorman/noauth/alkis-vs-cp',
        window.location.origin
      ).href,
      'Verwaltungsgrenzen NI ': 'https://opendata.lgln.niedersachsen.de/doorman/noauth/verwaltungsgrenzen_wms',            
        'Hydro, Umweltkarten NI ': 'https://www.umweltkarten-niedersachsen.de/arcgis/services/Hydro_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',  
        'WRRL, Umweltkarten NI ': 'https://www.umweltkarten-niedersachsen.de/arcgis/services/WRRL_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',
        'Natur, Umweltkarten NI': 'https://www.umweltkarten-niedersachsen.de/arcgis/services/Natur_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',
        'Natur, LK':'https://geodaten.emsland.de:443/core-services/services/lkel_fb67_naturschutz_und_forsten_wms?',
        'HW-Schutz, Umwelkarten NI':'https://www.umweltkarten-niedersachsen.de/arcgis/services/HWSchutz_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',
        'schutzgebiete, NL': 'https://service.pdok.nl/provincies/aardkundige-waarden/wms/v1_0?request=GetCapabilities&service=WMS',
        'krw wateren, NL': 'https://service.pdok.nl/ihw/gebiedsbeheer/krw-oppervlaktewaterlichamen/wms/v1_0?SERVICE=WMS&VERSION=1.3.0&request=getcapabilities',
        'luchtfotos, NL': 'https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?',
        'EU-Waterbodies 3rd RBMP': 'https://water.discomap.eea.europa.eu/arcgis/services/WISE_WFD/WFD2022_SurfaceWaterBody_WM/MapServer/WMSServer?request=GetCapabilities&service=WMS',
        //'Luft u. Lärm': 'https://www.umweltkarten-niedersachsen.de/arcgis/services/Luft_Laerm_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',
        'Boden, Umweltkarten NI': 'https://www.umweltkarten-niedersachsen.de/arcgis/services/Boden_wms/MapServer/WMSServer?VERSION=1.3.0.&SERVICE=WMS&REQUEST=GetCapabilities',
        'Pegelonline, DE': 'https://www.pegelonline.wsv.de/webservices/gis/wms/aktuell/mnwmhw?request=GetCapabilities&service=WMS&version=1.3.0',
        'Inspire Hydro': 'https://sg.geodatenzentrum.de/wms_dlm250_inspire?Request=GetCapabilities&SERVICE=WMS',
        'Drenthe Geodata': 'https://services.geodataoverijssel.nl/geoserver/ows?'
    },
  trace: true
  });

  map.addControl(cap);
  // Event-Handling wenn ein Layer ausgewählt wurde
    cap.on('load', (e) => {
      const layer = e.layer;
      const rawTitle = (e.options.data && (e.options.data.title || e.options.data.Name)) || "WMS Layer";
      layer.set('title', rawTitle);
      layer.set('name', rawTitle); 
      map.addLayer(layer);
      //console.log('externer WMS-Layer hinzugefügt:', layer);
  });
}

export function zeigeNachricht(txt, dauer = 2000) {
  var x = document.getElementById("myShortMessage");
  x.className = "toast show";
  x.textContent = txt;
  console.log (x);
  setTimeout(function(){ 
    x.className = x.className.replace("toast show", "toast");   
  }, dauer);
}

export function initializeWFS(map) {
  
  const wfsUrl = prompt("Bitte WFS URL eingeben:");
  if (!wfsUrl) {
    alert("Keine URL eingegeben!");
    return;
  } else {
    // Hier könntest du die URL validieren, bevor du fortfährst
    const vectorLayer = new VectorLayer({     
      source: new VectorSource({
        format: new GeoJSON(),
        url: wfsUrl,  
        strategy: bboxStrategy
      }),
      style: new Style({
        fill: new Fill({ color: 'rgba(255, 0, 0, 0.5)' }),
        stroke: new Stroke({ color: 'red', width: 1 })
      })
    })
  };
    map.addLayer(vectorLayer);    
  }
  

 
import Swipe from 'ol-ext/control/Swipe';

export let swipeControl = null;
// Referenzen auf das DOM-Element und den Event-Handler, damit wir Listener sauber entfernen können
let swipeSeparatorElement = null;
let swipeSeparatorListener = null;
// Touch-spezifische Referenzen für mobiles Long-Press
let swipeSeparatorTouchTimer = null;
let swipeSeparatorTouchStartListener = null;
let swipeSeparatorTouchEndListener = null;

// --- Hilfsfunktion: Split-Screen aktivieren ---
export function activateLayerSwipe(map, rightLayer) {
  // Falls schon ein Swipe-Control aktiv ist, entfernen wir es zuerst (sauber über die Deaktivierungs-Funktion)
  if (swipeControl) {
    deactivateLayerSwipe(map);
  }

  // 1. Erstelle das Swipe-Control
  swipeControl = new Swipe({
    orientation: 'vertical', // 'vertical' oder 'horizontal'
    position: 0.5            // Startet genau in der Mitte (50%)
  });

  // 2. Füge den Layer hinzu, der NUR RECHTS sichtbar sein soll
  // (In deinem Fall z.B. das frisch geladene GeoTIFF- oder GeoPackage-Layer)
  swipeControl.addLayer(rightLayer, true); // true steht für "rechts"

  // 3. Control der Karte hinzufügen
  map.addControl(swipeControl);
  // 🎯 NEU: Rechtsklick auf den Trenner abfangen
  // Wir warten einen winzigen Moment, bis das Control im DOM gerendert wurde
  setTimeout(() => {
    // ol-ext erstellt ein Div mit der Klasse 'ol-swipe' für den Schieberegler
    const swipeSeparator = document.querySelector('.ol-swipe');
    
    if (swipeSeparator) {
      // Entferne alten Listener falls vorhanden
      if (swipeSeparatorElement && swipeSeparatorListener) {
        try { swipeSeparatorElement.removeEventListener('contextmenu', swipeSeparatorListener); } catch (err) { /* ignore */ }
      }

      const onSwipeContextmenu = (e) => {
        e.preventDefault(); // Verhindert das Standard-Browser-Menü
        // Split-Screen direkt beenden
        deactivateLayerSwipe(map);
        console.log("Split über Rechtsklick auf Trenner aufgehoben.");
      };

      swipeSeparator.addEventListener('contextmenu', onSwipeContextmenu);
      swipeSeparatorElement = swipeSeparator;
      swipeSeparatorListener = onSwipeContextmenu;

      // Mobile: Long-Press auf dem Trenner beendet ebenfalls den Split
      const onSwipeTouchStart = (e) => {
        // Start Timer für Long-Press (600ms)
        if (swipeSeparatorTouchTimer) clearTimeout(swipeSeparatorTouchTimer);
        swipeSeparatorTouchTimer = setTimeout(() => {
          deactivateLayerSwipe(map);
          console.log("Split über Long-Press auf Trenner aufgehoben.");
        }, 1600);
      };

      const onSwipeTouchEnd = (e) => {
        if (swipeSeparatorTouchTimer) {
          clearTimeout(swipeSeparatorTouchTimer);
          swipeSeparatorTouchTimer = null;
        }
      };

      swipeSeparator.addEventListener('touchstart', onSwipeTouchStart, { passive: true });
      swipeSeparator.addEventListener('touchend', onSwipeTouchEnd);
      swipeSeparator.addEventListener('touchcancel', onSwipeTouchEnd);
      swipeSeparatorTouchStartListener = onSwipeTouchStart;
      swipeSeparatorTouchEndListener = onSwipeTouchEnd;

      // Optional: Dem Nutzer zeigen, dass er hier rechtsklicken kann (Tooltip)
      swipeSeparator.title = "Rechtsklick (Desktop) oder langer Druck (Mobil) beendet den Split-Screen";
    }
  }, 100);
}

export function deactivateLayerSwipe(map) {
  // Zuerst Listener entfernen, falls noch vorhanden
  if (swipeSeparatorElement && swipeSeparatorListener) {
    try { swipeSeparatorElement.removeEventListener('contextmenu', swipeSeparatorListener); } catch (err) { /* ignore */ }
    try { swipeSeparatorElement.title = ''; } catch (err) { /* ignore */ }
    swipeSeparatorElement = null;
    swipeSeparatorListener = null;
  }

  // Touch-Listener entfernen
  if (swipeSeparatorElement && swipeSeparatorTouchStartListener) {
    try { swipeSeparatorElement.removeEventListener('touchstart', swipeSeparatorTouchStartListener); } catch (err) { /* ignore */ }
  }
  if (swipeSeparatorElement && swipeSeparatorTouchEndListener) {
    try { swipeSeparatorElement.removeEventListener('touchend', swipeSeparatorTouchEndListener); } catch (err) { /* ignore */ }
    try { swipeSeparatorElement.removeEventListener('touchcancel', swipeSeparatorTouchEndListener); } catch (err) { /* ignore */ }
  }
  swipeSeparatorTouchStartListener = null;
  swipeSeparatorTouchEndListener = null;
  if (swipeSeparatorTouchTimer) {
    try { clearTimeout(swipeSeparatorTouchTimer); } catch (err) { /* ignore */ }
    swipeSeparatorTouchTimer = null;
  }

  if (swipeControl) {
    try { map.removeControl(swipeControl); } catch (err) { /* ignore */ }
    swipeControl = null;
  }
}

 