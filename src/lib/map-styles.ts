/**
 * Shared map style configuration for all Leaflet maps in the app.
 *
 * Uses OpenStreetMap / CartoDB / ESRI raster tiles cleanly with zero heavyweight
 * WebGL overhead by default, and lazy-loads MapLibre GL + its worker ONLY when
 * the user selects a vector style (`liberty` / `dark`).
 */
import type LType from "leaflet";

let vectorWorkerConfigured = false;

export type MapStyleKey =
  | "osm"
  | "voyager"
  | "satellite_hybrid"
  | "satellite"
  | "liberty"
  | "dark";

export interface MapStyleConfig {
  label: string;
  category: "street" | "satellite";
  type: "vector" | "raster" | "hybrid";
  url: string;
  overlayUrl?: string;
  subdomains?: string[];
  maxZoom?: number;
  isRetina?: boolean;
}

export const DEFAULT_MAP_STYLE: MapStyleKey = "osm";

export const MAP_STYLES: Record<MapStyleKey, MapStyleConfig> = {
  osm: {
    label: "🌐 OpenStreetMap (क्लासिक)",
    category: "street",
    type: "raster",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    subdomains: ["a", "b", "c"],
    maxZoom: 19,
  },
  voyager: {
    label: "🗺️ आधुनिक सडक (CartoDB Voyager HD)",
    category: "street",
    type: "raster",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    subdomains: ["a", "b", "c", "d"],
    maxZoom: 20,
    isRetina: true,
  },
  satellite_hybrid: {
    label: "🛰️ स्याटेलाइट + सडक नाम (Hybrid)",
    category: "satellite",
    type: "hybrid",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    overlayUrl:
      "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    maxZoom: 19,
  },
  satellite: {
    label: "🛰️ स्याटेलाइट फोटो मात्र (Satellite)",
    category: "satellite",
    type: "raster",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    maxZoom: 19,
  },
  liberty: {
    label: "🗽 OpenFreeMap Liberty (Vector)",
    category: "street",
    type: "vector",
    url: "https://tiles.openfreemap.org/styles/liberty",
  },
  dark: {
    label: "🌑 गाढा नक्सा (OpenFreeMap Dark)",
    category: "street",
    type: "vector",
    url: "https://tiles.openfreemap.org/styles/dark",
  },
};

/** Shared style-selector groups for <select> dropdowns */
export const MAP_STYLE_GROUPS: Array<{
  label: string;
  keys: MapStyleKey[];
}> = [
  {
    label: "🗺️ सडक नक्सा",
    keys: ["osm", "voyager", "liberty", "dark"],
  },
  {
    label: "🛰️ स्याटेलाइट",
    keys: ["satellite_hybrid", "satellite"],
  },
];

function createOsmFallbackLayer(L: typeof LType): LType.TileLayer {
  const osm = MAP_STYLES.osm;
  const opts: LType.TileLayerOptions = { maxZoom: osm.maxZoom ?? 19 };
  if (osm.subdomains) opts.subdomains = osm.subdomains;
  return L.tileLayer(osm.url, opts);
}

/**
 * Applies the selected tile style to a Leaflet map. Raster & hybrid layers attach
 * synchronously; MapLibre GL + its worker (~1.7 MB) are dynamically imported only
 * when a vector style is chosen. Returns a cancel cleanup callback for effects.
 */
export function applyMapTileStyle(params: {
  L: typeof LType;
  map: LType.Map;
  styleKey: MapStyleKey;
  tileLayerRef: { current: LType.Layer | null };
}): () => void {
  const { L, map, styleKey, tileLayerRef } = params;
  let cancelled = false;

  if (tileLayerRef.current) {
    try {
      map.removeLayer(tileLayerRef.current);
    } catch {
      // already removed
    }
    tileLayerRef.current = null;
  }

  const cfg = MAP_STYLES[styleKey] ?? MAP_STYLES.osm;

  if (cfg.type === "vector") {
    void (async () => {
      try {
        const [{ setWorkerUrl }, workerMod, glPlugin] = await Promise.all([
          import("maplibre-gl"),
          import("maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"),
          import("@maplibre/maplibre-gl-leaflet"),
          import("maplibre-gl/dist/maplibre-gl.css"),
        ]);
        if (cancelled) return;
        if (!vectorWorkerConfigured && typeof window !== "undefined") {
          setWorkerUrl(workerMod.default);
          vectorWorkerConfigured = true;
        }
        const glLayer = glPlugin.maplibreGL({ style: cfg.url }).addTo(map);
        tileLayerRef.current = glLayer;

        const maplibreMap = (glLayer as unknown as { getMaplibreMap?: () => { on: (e: string, cb: () => void) => void } }).getMaplibreMap?.();
        if (maplibreMap) {
          maplibreMap.on("error", () => {
            if (cancelled) return;
            try {
              map.removeLayer(glLayer);
            } catch {}
            tileLayerRef.current = createOsmFallbackLayer(L).addTo(map);
          });
        }
      } catch (err) {
        if (cancelled) return;
        console.warn("MapLibre vector tiles failed, using raster fallback:", err);
        tileLayerRef.current = createOsmFallbackLayer(L).addTo(map);
      }
    })();
  } else if (cfg.type === "hybrid") {
    const base = L.tileLayer(cfg.url, { maxZoom: cfg.maxZoom ?? 19 });
    const overlay = L.tileLayer(cfg.overlayUrl!, { maxZoom: cfg.maxZoom ?? 19 });
    tileLayerRef.current = L.layerGroup([base, overlay]).addTo(map);
  } else {
    const opts: LType.TileLayerOptions = { maxZoom: cfg.maxZoom ?? 19 };
    if (cfg.subdomains) opts.subdomains = cfg.subdomains;
    if (cfg.isRetina) opts.detectRetina = true;
    tileLayerRef.current = L.tileLayer(cfg.url, opts).addTo(map);
  }

  return () => {
    cancelled = true;
  };
}

