// Tole shape helpers shared by the dashboard, collection and driver maps.
// A tole has no saved boundary geometry — its shape is derived from the
// homes registered inside it: a convex hull outline plus a nearest-neighbour
// chain that connects house to house with a blue line.

export type LatLn = [number, number];

export interface ToleHome {
  card: string;
  ward: string;
  name: string;
  lat: number;
  lng: number;
  dueAmount: number;
}

export interface ToleShape {
  /** Convex hull ring around every home (≥3 points, or fewer when degenerate). */
  hull: LatLn[];
  /** Homes ordered house→house starting nearest the tole centroid. */
  chain: LatLn[];
  /** Deduplicated home coordinates (used for bounds / fallbacks). */
  points: LatLn[];
  /** Sum of dues across every home in the tole. */
  totalDue: number;
  /** Homes with dues, highest first, capped at 10. */
  topHomes: ToleHome[];
}

const TOP_HOMES_LIMIT = 10;

function isValidPoint(p: { lat: number; lng: number }): boolean {
  return (
    typeof p.lat === "number" &&
    typeof p.lng === "number" &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng)
  );
}

/** Drop invalid and exactly-duplicated coordinates (approximate ward-area homes can collide). */
function dedupePoints(homes: ToleHome[]): { points: LatLn[]; byPoint: Map<string, ToleHome[]> } {
  const byPoint = new Map<string, ToleHome[]>();
  const points: LatLn[] = [];
  for (const h of homes) {
    if (!isValidPoint(h)) continue;
    const key = `${h.lat.toFixed(7)},${h.lng.toFixed(7)}`;
    const bucket = byPoint.get(key);
    if (bucket) {
      bucket.push(h);
    } else {
      byPoint.set(key, [h]);
      points.push([h.lat, h.lng]);
    }
  }
  return { points, byPoint };
}

/**
 * Andrew's monotone chain convex hull.
 * Input/output are [lat, lng]; ordering is counter-clockwise.
 * Returns 0–2 points for degenerate inputs so callers can fall back.
 */
export function convexHull(input: LatLn[]): LatLn[] {
  const pts = dedupeRaw(input);
  if (pts.length <= 2) return pts;

  // Sort by longitude then latitude (x = lng, y = lat keeps geometry correct).
  const sorted = [...pts].sort((a, b) => (a[1] === b[1] ? a[0] - b[0] : a[1] - b[1]));

  const cross = (o: LatLn, a: LatLn, b: LatLn): number =>
    (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);

  const lower: LatLn[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: LatLn[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function dedupeRaw(input: LatLn[]): LatLn[] {
  const seen = new Set<string>();
  const out: LatLn[] = [];
  for (const p of input) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const key = `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function centroid(points: LatLn[]): LatLn {
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    lat += p[0];
    lng += p[1];
  }
  return [lat / points.length, lng / points.length];
}

/**
 * Order the homes house→house: start at the home nearest the centroid,
 * then repeatedly jump to the nearest unvisited home.
 */
export function nearestNeighborChain(input: LatLn[]): LatLn[] {
  const pts = dedupeRaw(input);
  if (pts.length <= 2) return pts;

  const center = centroid(pts);
  const remaining = [...pts];
  let idx = 0;
  let best = Infinity;
  remaining.forEach((p, i) => {
    const d = (p[0] - center[0]) ** 2 + (p[1] - center[1]) ** 2;
    if (d < best) {
      best = d;
      idx = i;
    }
  });

  const chain: LatLn[] = [remaining[idx]!];
  remaining.splice(idx, 1);
  while (remaining.length > 0) {
    const last = chain[chain.length - 1]!;
    let nearestIdx = 0;
    let nearestDist = Infinity;
    remaining.forEach((p, i) => {
      const d = (p[0] - last[0]) ** 2 + (p[1] - last[1]) ** 2;
      if (d < nearestDist) {
        nearestDist = d;
        nearestIdx = i;
      }
    });
    chain.push(remaining[nearestIdx]!);
    remaining.splice(nearestIdx, 1);
  }
  return chain;
}

/** Build the full tole shape (outline, blue chain, totals, top-10 homes). */
export function buildToleShape(homes: ToleHome[]): ToleShape {
  const { points } = dedupePoints(homes);

  const hull = convexHull(points);
  const chain = nearestNeighborChain(points);

  const totalDue = homes.reduce(
    (sum, h) => sum + (Number.isFinite(h.dueAmount) ? h.dueAmount : 0),
    0,
  );

  const topHomes = homes
    .filter((h) => h.dueAmount > 0)
    .sort((a, b) => b.dueAmount - a.dueAmount)
    .slice(0, TOP_HOMES_LIMIT);

  return { hull, chain, points, totalDue, topHomes };
}
