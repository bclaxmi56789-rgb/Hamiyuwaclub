// Leaflet renderer for the shared tole shape (blue house-to-house chain +
// convex-hull outline + optional amount-to-collect tag). Kept separate from
// the pure geometry helpers so those stay browser/node test friendly.

import L from "leaflet";
import type { ToleShape } from "./tole-shape";
import type { ResolvedToleMarker } from "./geo";
import { np } from "./receipt-rules";

const BLUE = "#2563eb";
const BLUE_FILL = "#3b82f6";

export interface ToleShapeLayerOptions {
  /**
   * Text for the tag that pops out of the shape centroid, e.g.
   * "संकलन बाँकी रु. 12,345". Omit (driver map) to hide the tag.
   */
  amountText?: string | undefined;
  /** Optional custom stroke/fill palette (e.g. overview vs focused Tole shape). */
  strokeColor?: string | undefined;
  fillColor?: string | undefined;
  fillOpacity?: number | undefined;
  weight?: number | undefined;
  /** Render only the enclosing hull/boundary shape (omit house-to-house chain). */
  boundaryOnly?: boolean | undefined;
  interactive?: boolean | undefined;
}

/** Adds the polygon/corridor/single-home boundary shape to an existing Leaflet LayerGroup and returns the enclosing shape layer(s). */
export function addToleBoundaryShape(
  layer: L.LayerGroup,
  shape: ToleShape,
  options: {
    color?: string;
    fillColor?: string;
    fillOpacity?: number;
    weight?: number;
    dashArray?: string;
    interactive?: boolean;
  } = {},
): L.Layer | null {
  const { hull, points } = shape;
  const color = options.color ?? BLUE;
  const fillColor = options.fillColor ?? BLUE_FILL;
  const fillOpacity = options.fillOpacity ?? 0.09;
  const weight = options.weight ?? 2.5;
  const dashArray = options.dashArray ?? "8, 6";
  const interactive = options.interactive ?? false;

  if (hull.length >= 3) {
    return L.polygon(hull, {
      color,
      weight,
      dashArray,
      fillColor,
      fillOpacity,
      interactive,
    }).addTo(layer);
  }
  if (hull.length === 2) {
    const group = L.layerGroup().addTo(layer);
    L.polyline(hull, {
      color: fillColor,
      weight: 18,
      opacity: Math.min(0.35, fillOpacity * 2.2),
      lineCap: "round",
      interactive,
    }).addTo(group);
    L.polyline(hull, {
      color,
      weight,
      dashArray,
      interactive,
    }).addTo(group);
    return group;
  }
  if (points.length === 1) {
    const only = points[0]!;
    return L.circle([only[0], only[1]], {
      radius: 35,
      color,
      weight: Math.max(1.5, weight - 0.5),
      dashArray: "6, 5",
      fillColor,
      fillOpacity,
      interactive,
    }).addTo(layer);
  }
  return null;
}

/** Draw the tole shape onto `map` and return the layer group (caller removes it). */
export function createToleShapeLayer(
  map: L.Map,
  shape: ToleShape,
  options: ToleShapeLayerOptions = {},
): L.LayerGroup {
  const layer = L.layerGroup().addTo(map);
  const { chain, points } = shape;
  const strokeColor = options.strokeColor ?? BLUE;

  addToleBoundaryShape(layer, shape, {
    color: strokeColor,
    fillColor: options.fillColor ?? BLUE_FILL,
    fillOpacity: options.fillOpacity ?? 0.1,
    weight: options.weight ?? 2.5,
    interactive: options.interactive ?? false,
  });

  // Blue line connecting house → house.
  if (!options.boundaryOnly && chain.length >= 2) {
    L.polyline(chain, {
      color: strokeColor,
      weight: 3,
      opacity: 0.85,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    }).addTo(layer);
  }

  // Amount-to-collect tag appearing from the middle of the shape.
  if (options.amountText && points.length > 0) {
    let lat = 0;
    let lng = 0;
    for (const p of points) {
      lat += p[0];
      lng += p[1];
    }
    const center: [number, number] = [lat / points.length, lng / points.length];

    L.marker(center, {
      interactive: false,
      zIndexOffset: 600,
      icon: L.divIcon({
        className: "tole-amount-tag",
        html: `<div style="transform: translate(-50%, -120%); white-space: nowrap; background: #1e40af; color: #ffffff; font-weight: 800; font-size: 12px; letter-spacing: -0.2px; padding: 4px 10px; border-radius: 9999px; border: 2px solid #ffffff; box-shadow: 0 4px 12px rgba(30,64,175,0.45); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; pointer-events: none;">${options.amountText}</div>`,
        iconSize: [1, 1],
        iconAnchor: [0, 0],
      }),
    }).addTo(layer);
  }

  return layer;
}

/**
 * Shared renderer for registered Tole Master polygon shapes (derived from real-GPS People Master homes)
 * and centroid/landmark pins across Dashboard, Collector, and Driver maps.
 */
export function renderToleShapesAndPinsOnMap(params: {
  map: L.Map;
  shapeLayer: L.LayerGroup;
  pinLayer: L.LayerGroup;
  pins: ResolvedToleMarker[];
  selectedToleId?: string | null | undefined;
  onSelectTole: (pin: ResolvedToleMarker) => void;
}): void {
  const { map, shapeLayer, pinLayer, pins, selectedToleId, onSelectTole } = params;
  shapeLayer.clearLayers();
  pinLayer.clearLayers();

  // 1. Accurate People-Master polygon boundaries
  for (const pin of pins) {
    if (!pin.shape || pin.shape.points.length === 0) continue;
    const t = pin.tole;
    const isSelected = selectedToleId === t.id;
    const layerObj = addToleBoundaryShape(shapeLayer, pin.shape, {
      color: isSelected ? "#0284c7" : "#4f46e5",
      fillColor: isSelected ? "#0ea5e9" : "#6366f1",
      fillOpacity: isSelected ? 0.16 : 0.08,
      weight: isSelected ? 2.5 : 1.75,
      dashArray: isSelected ? "8, 4" : "6, 5",
      interactive: true,
    });

    if (layerObj && "bindTooltip" in layerObj) {
      (layerObj as L.Layer).bindTooltip(
        `<div style="font-size:11px;line-height:1.4;">
           <b>🏘️ ${t.tole}</b><br/>
           <b>📡 वास्तविक दायरा:</b> ${pin.rangeLabel} · <b>ग्राहक GPS:</b> ${np(pin.realHomeCount)}/${np(pin.totalHomeCount)}
         </div>`,
        { sticky: true },
      );
      (layerObj as L.Layer).on("click", () => {
        onSelectTole(pin);
        if (pin.shape && pin.shape.points.length > 0) {
          map.fitBounds(L.latLngBounds(pin.shape.points), {
            padding: [55, 55],
            maxZoom: 17,
          });
        }
      });
    }
  }

  // 2. Registered Tole & Landmark centroid pins
  for (const pin of pins) {
    const t = pin.tole;
    const isSelected = selectedToleId === t.id;
    const hasLandmark = Boolean((t.landmark || "").trim());
    const hasPeopleGps = pin.rangeSource === "people_gps";
    const badgeColor = isSelected
      ? "#0284c7"
      : hasLandmark
        ? "#d97706"
        : hasPeopleGps
          ? "#4f46e5"
          : "#64748b";
    const iconEmoji = hasLandmark ? "📍" : "🏘️";
    const shortName = t.tole.replace(/\s*टोल\s*बिकास\s*संस्था\s*/g, "").trim() || t.tole;
    const showInlineLabel =
      isSelected || pins.length <= 12 || (hasPeopleGps && pin.sharedCount <= 1);

    const markerIcon = L.divIcon({
      className: "registered-tole-pin",
      html: `
        <div style="position:relative; display:flex; flex-direction:column; align-items:center; transform:translate(-50%, -50%); cursor:pointer;">
          <div style="
            width:${isSelected ? 26 : 20}px; height:${isSelected ? 26 : 20}px; border-radius:9999px;
            background:${badgeColor}; color:#ffffff; border:2px solid #ffffff;
            box-shadow:0 2px 6px rgba(0,0,0,0.35); display:flex; align-items:center; justify-content:center;
            font-size:${isSelected ? 12 : 10}px;
          ">${iconEmoji}</div>
          ${
            showInlineLabel
              ? `<div style="
                  margin-top:2px; background:${badgeColor}; color:#ffffff;
                  font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;
                  white-space:nowrap; box-shadow:0 1px 4px rgba(0,0,0,0.3); max-width:130px; overflow:hidden; text-overflow:ellipsis;
                ">${hasLandmark ? `${t.landmark}` : shortName}</div>`
              : ""
          }
        </div>
      `,
      iconSize: [22, 22],
      iconAnchor: [0, 0],
    });

    const marker = L.marker([pin.displayLat, pin.displayLng], {
      icon: markerIcon,
      zIndexOffset: isSelected ? 2200 : hasPeopleGps ? 950 : 600,
    }).addTo(pinLayer);

    marker.on("click", () => {
      onSelectTole(pin);
      if (pin.shape && pin.shape.points.length > 0) {
        map.fitBounds(L.latLngBounds(pin.shape.points), {
          padding: [55, 55],
          maxZoom: 17,
        });
      } else {
        map.flyTo([pin.trueLat, pin.trueLng], 15.5, { duration: 0.7 });
      }
    });

    marker.bindTooltip(
      `<div style="font-size:11px;line-height:1.4;">
         <b>${iconEmoji} ${t.tole}</b><br/>
         वडा ${t.ward} • ${t.municipality}, ${t.district}<br/>
         ${hasLandmark ? `<b>📍 ल्यान्डमार्क:</b> ${t.landmark}<br/>` : ""}
         ${t.chairperson ? `👤 अध्यक्ष: ${t.chairperson}<br/>` : ""}
         ${t.phone ? `📞 ${t.phone}<br/>` : ""}
         <b>📡 दायरा:</b> ${pin.rangeLabel} · <b>ग्राहक GPS:</b> ${np(pin.realHomeCount)}/${np(pin.totalHomeCount)}
       </div>`,
      { direction: "top", offset: [0, -14] },
    );
  }
}
