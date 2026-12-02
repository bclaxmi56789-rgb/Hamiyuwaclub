// Leaflet renderer for the shared tole shape (blue house-to-house chain +
// convex-hull outline + optional amount-to-collect tag). Kept separate from
// the pure geometry helpers so those stay browser/node test friendly.

import L from "leaflet";
import type { ToleShape } from "./tole-shape";

const BLUE = "#2563eb";
const BLUE_FILL = "#3b82f6";

export interface ToleShapeLayerOptions {
  /**
   * Text for the tag that pops out of the shape centroid, e.g.
   * "संकलन बाँकी रु. 12,345". Omit (driver map) to hide the tag.
   */
  amountText?: string;
}

/** Draw the tole shape onto `map` and return the layer group (caller removes it). */
export function createToleShapeLayer(
  map: L.Map,
  shape: ToleShape,
  options: ToleShapeLayerOptions = {},
): L.LayerGroup {
  const layer = L.layerGroup().addTo(map);
  const { hull, chain, points } = shape;

  // Outline of the tole — convex hull around its homes.
  if (hull.length >= 3) {
    L.polygon(hull, {
      color: BLUE,
      weight: 2.5,
      dashArray: "8, 6",
      fillColor: BLUE_FILL,
      fillOpacity: 0.09,
      interactive: false,
    }).addTo(layer);
  } else if (hull.length === 2) {
    L.polyline(hull, {
      color: BLUE,
      weight: 2.5,
      dashArray: "8, 6",
      interactive: false,
    }).addTo(layer);
  } else if (points.length === 1) {
    // Single home: a small circle still reads as "the shape of this tole".
    const only = points[0]!;
    L.circle([only[0], only[1]], {
      radius: 120,
      color: BLUE,
      weight: 2,
      dashArray: "6, 6",
      fillColor: BLUE_FILL,
      fillOpacity: 0.09,
      interactive: false,
    }).addTo(layer);
  }

  // Blue line connecting house → house.
  if (chain.length >= 2) {
    L.polyline(chain, {
      color: BLUE,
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
