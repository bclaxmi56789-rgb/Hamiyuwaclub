import { describe, expect, it } from "vitest";
import { buildToleShape, convexHull, nearestNeighborChain, type ToleHome } from "@/lib/tole-shape";

const home = (card: string, lat: number, lng: number, dueAmount = 0): ToleHome => ({
  card,
  ward: "4",
  name: `Home ${card}`,
  lat,
  lng,
  dueAmount,
});

describe("convexHull", () => {
  it("returns the outer ring of a square and drops interior points", () => {
    const hull = convexHull([
      [28.6, 81.61],
      [28.6, 81.63],
      [28.62, 81.63],
      [28.62, 81.61],
      [28.61, 81.62], // interior
    ]);
    expect(hull).toHaveLength(4);
  });

  it("dedupes identical coordinates", () => {
    expect(
      convexHull([
        [1, 2],
        [1, 2],
        [1, 2],
      ]),
    ).toHaveLength(1);
  });

  it("returns at most 2 points for degenerate input", () => {
    expect(
      convexHull([
        [1, 2],
        [3, 4],
      ]),
    ).toHaveLength(2);
    expect(convexHull([])).toHaveLength(0);
    expect(
      convexHull([
        [1, 2],
        [1, 2],
      ]),
    ).toHaveLength(1);
  });

  it("ignores non-finite coordinates", () => {
    expect(
      convexHull([
        [Number.NaN, 1],
        [1, Number.POSITIVE_INFINITY],
        [28.6, 81.61],
        [28.61, 81.62],
        [28.62, 81.61],
      ]),
    ).toHaveLength(3);
  });
});

describe("nearestNeighborChain", () => {
  it("visits every unique point exactly once", () => {
    const pts: [number, number][] = [
      [28.6, 81.61],
      [28.61, 81.62],
      [28.62, 81.63],
      [28.605, 81.615],
    ];
    const chain = nearestNeighborChain(pts);
    expect(chain).toHaveLength(4);
    expect(new Set(chain.map((p) => p.join(","))).size).toBe(4);
  });

  it("handles 0–2 points without reordering loss", () => {
    expect(nearestNeighborChain([])).toHaveLength(0);
    expect(
      nearestNeighborChain([
        [1, 1],
        [2, 2],
      ]),
    ).toHaveLength(2);
  });
});

describe("buildToleShape", () => {
  it("sums dues and returns the top 10 homes by amount", () => {
    const homes = Array.from({ length: 14 }, (_, i) =>
      home(String(i + 1), 28.6 + i * 0.001, 81.61 + i * 0.001, (i + 1) * 100),
    );
    const shape = buildToleShape(homes);
    expect(shape.totalDue).toBe(homes.reduce((s, h) => s + h.dueAmount, 0));
    expect(shape.topHomes).toHaveLength(10);
    expect(shape.topHomes[0]?.dueAmount).toBe(1400);
    expect(shape.topHomes[9]?.dueAmount).toBe(500);
  });

  it("excludes paid homes from topHomes but keeps them in the shape", () => {
    const homes = [home("1", 28.6, 81.61, 500), home("2", 28.61, 81.62, 0)];
    const shape = buildToleShape(homes);
    expect(shape.topHomes).toHaveLength(1);
    expect(shape.points).toHaveLength(2);
    expect(shape.totalDue).toBe(500);
    expect(shape.hull.length).toBeGreaterThanOrEqual(2);
  });

  it("handles a single home without crashing", () => {
    const shape = buildToleShape([home("1", 28.6, 81.61, 300)]);
    expect(shape.hull).toHaveLength(1);
    expect(shape.chain).toHaveLength(1);
    expect(shape.totalDue).toBe(300);
    expect(shape.topHomes).toHaveLength(1);
  });

  it("collapses duplicate coordinates into one shape point", () => {
    const shape = buildToleShape([
      home("1", 28.6, 81.61, 100),
      home("2", 28.6, 81.61, 200),
      home("3", 28.6, 81.61, 300),
    ]);
    expect(shape.points).toHaveLength(1);
    expect(shape.totalDue).toBe(600);
  });
});
