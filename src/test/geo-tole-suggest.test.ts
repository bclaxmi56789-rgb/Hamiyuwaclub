import { describe, expect, it } from "vitest";
import {
  normalizeDistrictName,
  normalizeMunicipalityName,
  normalizeToleMatchKey,
  suggestTolesFromGps,
  getToleRangeMeters,
  matchesLocationFilter,
  resolveToleDisplayMarkers,
  buildLegacyWard10ConversionPlan,
} from "@/lib/geo";
import {
  BIRENDRANAGAR_WARD_10_TOLES,
  BIRENDRANAGAR_WARD_10_LEGACY_MAP,
  resolveWard10ToleMapping,
} from "@/lib/locations";
import type { ToleMasterItem } from "@/lib/receipt-rules";

const makeTole = (
  overrides: Partial<ToleMasterItem> & Pick<ToleMasterItem, "ward" | "tole">,
): ToleMasterItem => ({
  id: `tole-${overrides.ward}-${overrides.tole}`,
  district: "सुर्खेत",
  municipality: "वीरेन्द्रनगर नगरपालिका",
  chairperson: "",
  phone: "",
  landmark: "",
  is_active: true,
  ...overrides,
});

describe("District, municipality and tole normalization", () => {
  it("normalizes Surkhet district and Birendranagar municipality variants", () => {
    expect(normalizeDistrictName("Surkhet District")).toBe("सुर्खेत");
    expect(normalizeMunicipalityName("Birendranagar")).toBe("वीरेन्द्रनगर नगरपालिका");
    expect(normalizeMunicipalityName("वीरेन्द्रनगर")).toBe("वीरेन्द्रनगर नगरपालिका");
    expect(normalizeMunicipalityName("Gurbhakot Municipality")).toBe("गुर्भाँकोट नगरपालिका");
  });

  it("matches Nepali Devanagari and Romanized English tole spellings phonetically", () => {
    expect(normalizeToleMatchKey("एकता नगर टोल बिकास संस्था")).toBe(
      normalizeToleMatchKey("Ekatanagar"),
    );
    expect(normalizeToleMatchKey("शितलनगर टोल बिकास संस्था")).toBe(
      normalizeToleMatchKey("Shitalnagar"),
    );
    expect(normalizeToleMatchKey("बुलबुले टोल बिकास संस्था")).toBe(
      normalizeToleMatchKey("Bulbulle"),
    );
  });

  it("contains 32 unique official Birendranagar Ward 10 toles with valid coordinates", () => {
    expect(BIRENDRANAGAR_WARD_10_TOLES).toHaveLength(32);
    const uniqueNames = new Set(BIRENDRANAGAR_WARD_10_TOLES.map((t) => t.tole.trim()));
    expect(uniqueNames.size).toBe(32);
    for (const item of BIRENDRANAGAR_WARD_10_TOLES) {
      expect(typeof item.latitude).toBe("number");
      expect(typeof item.longitude).toBe("number");
      expect(item.remarks.length).toBeGreaterThan(0);
    }
  });
});

describe("suggestTolesFromGps", () => {
  const sampleToles: ToleMasterItem[] = [
    makeTole({
      ward: "10",
      tole: "एकता नगर टोल बिकास संस्था",
      chairperson: "सन्त बहादुर के सी",
      phone: "9848218541",
      latitude: 28.5845,
      longitude: 81.6415,
    }),
    makeTole({
      ward: "10",
      tole: "शितलनगर टोल बिकास संस्था",
      chairperson: "शान्ती पोखरेल",
      phone: "9819580562",
      latitude: 28.5895,
      longitude: 81.6465,
    }),
    makeTole({
      ward: "10",
      tole: "काकेबिहार टोल बिकास संस्था",
      chairperson: "कृष्ण वली",
      phone: "9858077739",
      landmark: "Kakrebihar Gate",
    }),
    makeTole({
      ward: "10",
      tole: "नयाँगाउ टोल बिकास संस्था",
      chairperson: "सुधा चौधरी",
      phone: "9819570471",
    }),
  ];

  it("ranks closest Tole Master GPS and auto-fills district, municipality, ward, and high-confidence tole", () => {
    const res = suggestTolesFromGps({
      latitude: 28.5846,
      longitude: 81.6416,
      toles: sampleToles,
      people: [],
    });

    expect(res.suggestions[0]?.tole.tole).toBe("एकता नगर टोल बिकास संस्था");
    expect(res.suggestions[0]?.matchSource).toBe("tole_gps");
    expect(res.suggestions[0]?.confidence).toBe("high");
    expect(res.autoDetected).toMatchObject({
      district: "सुर्खेत",
      municipality: "वीरेन्द्रनगर नगरपालिका",
      ward: "10",
      tole: "एकता नगर टोल बिकास संस्था",
      toleConfidence: "high",
    });
  });

  it("matches nearby existing customer GPS pins (even with legacy Romanized tole names) back to Tole Master", () => {
    const tolesWithoutGps = sampleToles.map((t) => ({ ...t, latitude: null, longitude: null }));
    const res = suggestTolesFromGps({
      latitude: 28.5852,
      longitude: 81.6422,
      toles: tolesWithoutGps,
      people: [
        {
          ward: "10",
          tole: "Ekatanagar",
          municipality: "वीरेन्द्रनगर नगरपालिका",
          latitude: 28.5851,
          longitude: 81.6421,
        },
        {
          ward: "10",
          tole: "नयाँगाउ टोल बिकास संस्था",
          municipality: "वीरेन्द्रनगर नगरपालिका",
          latitude: 28.591,
          longitude: 81.649,
        },
      ],
    });

    expect(res.suggestions[0]?.tole.tole).toBe("एकता नगर टोल बिकास संस्था");
    expect(res.suggestions[0]?.matchSource).toBe("customer_gps");
    expect(res.suggestions[0]?.confidence).toBe("high");
    expect(res.autoDetected.tole).toBe("एकता नगर टोल बिकास संस्था");
  });

  it("matches reverse-geocode tole names and landmarks against Tole Master", () => {
    const tolesWithoutGps = sampleToles.map((t) => ({ ...t, latitude: null, longitude: null }));
    const res = suggestTolesFromGps({
      latitude: 28.585,
      longitude: 81.642,
      toles: tolesWithoutGps,
      people: [],
      reverseAddress: {
        district: "Surkhet District",
        municipality: "Birendranagar",
        ward: "10",
        tole: "Shitalnagar",
        full_address: "Shitalnagar, Ward 10, Birendranagar",
      },
    });

    expect(res.suggestions[0]?.tole.tole).toBe("शितलनगर टोल बिकास संस्था");
    expect(res.suggestions[0]?.matchSource).toBe("address_match");
    expect(res.autoDetected.municipality).toBe("वीरेन्द्रनगर नगरपालिका");
    expect(res.autoDetected.ward).toBe("10");
    expect(res.autoDetected.tole).toBe("शितलनगर टोल बिकास संस्था");
  });

  it("handles official Ward 10 shared placeholders without blindly auto-picking row #1, while prioritizing Bulbule Lake matches", () => {
    const ward10Items: ToleMasterItem[] = BIRENDRANAGAR_WARD_10_TOLES.map((t, idx) =>
      makeTole({
        id: `w10-${idx}`,
        ward: "10",
        tole: t.tole,
        chairperson: t.chairperson,
        phone: t.phone,
        latitude: t.latitude,
        longitude: t.longitude,
        remarks: t.remarks,
      }),
    );

    const nearPlaceholder = suggestTolesFromGps({
      latitude: 28.567,
      longitude: 81.627,
      toles: ward10Items,
      people: [],
    });
    expect(nearPlaceholder.autoDetected.district).toBe("सुर्खेत");
    expect(nearPlaceholder.autoDetected.municipality).toBe("वीरेन्द्रनगर नगरपालिका");
    expect(nearPlaceholder.autoDetected.ward).toBe("10");
    expect(nearPlaceholder.autoDetected.tole).toBe("");

    const nearBulbule = suggestTolesFromGps({
      latitude: 28.5815,
      longitude: 81.6195,
      toles: ward10Items,
      people: [],
    });
    expect(nearBulbule.suggestions.slice(0, 2).map((s) => s.tole.tole)).toEqual([
      "बुलबुले मिलडाँडा टोल बिकास संस्था",
      "बुलबुले टोल बिकास संस्था",
    ]);
    expect(nearBulbule.autoDetected.tole).toBe(""); // tied between the two Bulbule toles
  });
});

describe("Dashboard Tole ranges, People-Master shapes, open search filters, and marker layout", () => {
  it("computes accurate range from real-GPS People Master homes instead of fixed 600m", () => {
    // No People Master GPS homes -> 0m (never a fake 600m circle)
    expect(
      getToleRangeMeters({
        latitude: 28.567,
        longitude: 81.627,
        remarks: "Ward-level placeholder - 3 km or more",
      }).meters,
    ).toBe(0);

    // 1 real-GPS home -> compact 35m radius
    expect(
      getToleRangeMeters(
        { latitude: 28.567, longitude: 81.627, remarks: "" },
        [{ latitude: 28.581, longitude: 81.619 }],
      ).meters,
    ).toBe(35);

    // Multiple real-GPS homes ~200m apart -> accurate enclosing radius (~115m, NOT 600m)
    const range = getToleRangeMeters(
      { latitude: 28.567, longitude: 81.627, remarks: "" },
      [
        { latitude: 28.5800, longitude: 81.6180 },
        { latitude: 28.5800, longitude: 81.6200 },
        { latitude: 28.5815, longitude: 81.6190 },
      ],
    );
    expect(range.meters).toBeGreaterThan(80);
    expect(range.meters).toBeLessThan(200);
  });

  it("matches district, municipality, exact ward, and tole/landmark searches cleanly", () => {
    const item = {
      district: "सुर्खेत",
      municipality: "वीरेन्द्रनगर नगरपालिका",
      ward: "10",
      tole: "काकेबिहार टोल बिकास संस्था",
      landmark: "Kakrebihar Gate",
    };

    expect(matchesLocationFilter(item, { district: "सुर्खेत" })).toBe(true);
    expect(matchesLocationFilter(item, { municipality: "वीरेन्द्रनगर" })).toBe(true);
    expect(matchesLocationFilter(item, { municipality: "Birendranagar" })).toBe(true);
    expect(matchesLocationFilter(item, { ward: "10" })).toBe(true);
    expect(matchesLocationFilter(item, { ward: "1" })).toBe(false);
    expect(matchesLocationFilter(item, { tole: "kakrebihar" })).toBe(true);
    expect(matchesLocationFilter(item, { tole: "काकेबिहार" })).toBe(true);
  });

  it("anchors populated toles to real People Master home centroid & hull while keeping unpopulated fallbacks non-overlapping", () => {
    const ward10Items: ToleMasterItem[] = BIRENDRANAGAR_WARD_10_TOLES.map((t, idx) =>
      makeTole({
        id: `w10-${idx}`,
        ward: "10",
        tole: t.tole,
        latitude: t.latitude,
        longitude: t.longitude,
        remarks: t.remarks,
      }),
    );

    const markers = resolveToleDisplayMarkers(ward10Items, [
      // Populate Kakrebihar with 4 real-GPS homes near ~28.574, 81.616 (far from 28.567, 81.627 placeholder!)
      // plus 1 missing-GPS customer that must NOT pull the shape away.
      { ward: "10", card: "0001", name: "Home 1", tole: "काकेबिहार टोल बिकास संस्था", latitude: 28.5735, longitude: 81.6155 },
      { ward: "10", card: "0002", name: "Home 2", tole: "काकेबिहार टोल बिकास संस्था", latitude: 28.5735, longitude: 81.6170 },
      { ward: "10", card: "0003", name: "Home 3", tole: "काकेबिहार टोल बिकास संस्था", latitude: 28.5750, longitude: 81.6168 },
      { ward: "10", card: "0004", name: "Home 4", tole: "काकेबिहार टोल बिकास संस्था", latitude: 28.5748, longitude: 81.6152 },
      { ward: "10", card: "0005", name: "No GPS", tole: "काकेबिहार टोल बिकास संस्था", latitude: null, longitude: null },
    ]);
    expect(markers).toHaveLength(32);

    const kakre = markers.find((m) => m.tole.tole === "काकेबिहार टोल बिकास संस्था");
    expect(kakre?.rangeSource).toBe("people_gps");
    expect(kakre?.realHomeCount).toBe(4);
    expect(kakre?.totalHomeCount).toBe(5);
    expect(kakre?.trueLat).toBeCloseTo(28.5742, 3);
    expect(kakre?.trueLng).toBeCloseTo(81.6161, 3);
    expect(kakre?.rangeMeters).toBeGreaterThan(80);
    expect(kakre?.rangeMeters).toBeLessThan(250);
    expect(kakre?.shape?.hull.length).toBe(4);

    // Remaining unpopulated placeholders have rangeMeters = 0 and remain visually separated
    const placeholderPins = markers.filter((m) => m.trueLat === 28.567 && m.trueLng === 81.627);
    expect(placeholderPins).toHaveLength(27);
    const uniqueDisplayPositions = new Set(
      placeholderPins.map((p) => `${p.displayLat.toFixed(6)},${p.displayLng.toFixed(6)}`),
    );
    expect(uniqueDisplayPositions.size).toBe(27);
    expect(placeholderPins[0]?.rangeMeters).toBe(0);
  });
});

describe("Legacy tole conversion to canonical Birendranagar Ward 10", () => {
  it("resolves all 23 People Master legacy toles and spelling variants to the 32 official संस्था names", () => {
    expect(BIRENDRANAGAR_WARD_10_LEGACY_MAP).toHaveLength(23);
    const canonicalSet = new Set(BIRENDRANAGAR_WARD_10_TOLES.map((t) => t.tole));

    for (const entry of BIRENDRANAGAR_WARD_10_LEGACY_MAP) {
      const resolved = resolveWard10ToleMapping(entry.legacy);
      expect(resolved).not.toBeNull();
      expect(resolved?.canonicalTole).toBe(entry.target);
      expect(canonicalSet.has(resolved!.canonicalTole)).toBe(true);
      expect(resolved?.needsToleRename).toBe(true);
    }

    expect(resolveWard10ToleMapping("पशपतिनगर टोल बिकास संस्था")?.canonicalTole).toBe(
      "पशुपतिनगर टोल बिकास संस्था",
    );
    expect(resolveWard10ToleMapping("बुदबुदी टोल बिकास सस्था")?.canonicalTole).toBe(
      "बुदबुदी टोल बिकास संस्था",
    );
    expect(resolveWard10ToleMapping("Custom Ward 4 Hamlet")).toBeNull();
  });

  it("moves clean legacy rows to Ward 10 while keeping cards and receipts safe on collisions or prior receipts", () => {
    const plan = buildLegacyWard10ConversionPlan({
      people: [
        // Clean move: Ward 1 -> Ward 10, no receipts, card 0001 unused in Ward 10
        { id: "c1", ward: "1", card: "0001", tole: "Budbudi", municipality: "वीरेन्द्रनगर" },
        // Same-card collision with existing Ward 10 card 0050 -> keep Ward 1, update tole + municipality
        { id: "c2", ward: "1", card: "0050", tole: "Ekatanagar", municipality: "वीरेन्द्रनगर" },
        { id: "c-w10", ward: "10", card: "0050", tole: "एकता नगर टोल बिकास संस्था", municipality: "वीरेन्द्रनगर नगरपालिका", district: "सुर्खेत" },
        // Existing receipt in Ward 1 -> keep Ward 1 safely, update tole + municipality
        { id: "c3", ward: "1", card: "0002", tole: "Khajura", municipality: "वीरेन्द्रनगर" },
        // Already Ward 10 canonical -> zero changes needed
        { id: "c4", ward: "10", card: "0099", tole: "बुलबुले टोल बिकास संस्था", municipality: "वीरेन्द्रनगर नगरपालिका", district: "सुर्खेत" },
        // Unmapped Ward 4 tole -> untouched
        { id: "c5", ward: "4", card: "0100", tole: "नयाँ बस्ती", municipality: "वीरेन्द्रनगर नगरपालिका", district: "सुर्खेत" },
      ],
      receipts: [
        { id: "r1", ward: "1", card: "0002", tole: "Khajura" },
      ],
      toles: [
        makeTole({ id: "tm-old-1", ward: "1", tole: "Budbudi", municipality: "वीरेन्द्रनगर" }),
        makeTole({ id: "tm-typo", ward: "10", tole: "पशपतिनगर टोल बिकास संस्था" }),
        makeTole({ id: "tm-clean", ward: "10", tole: "बुदबुदी टोल बिकास संस्था" }),
      ],
      attendanceLogs: [
        { id: "att-1", tole_visited: "Deep nagar" },
        { id: "att-2", tole_visited: "दिपनगर टोल बिकास संस्था" },
      ],
    });

    const c1 = plan.customerUpdates.find((u) => u.id === "c1");
    expect(c1).toMatchObject({
      fromWard: "1",
      toWard: "10",
      toTole: "बुदबुदी टोल बिकास संस्था",
      toMunicipality: "वीरेन्द्रनगर नगरपालिका",
      wardAction: "move_to_ward10",
    });

    const c2 = plan.customerUpdates.find((u) => u.id === "c2");
    expect(c2).toMatchObject({
      fromWard: "1",
      toWard: "1",
      toTole: "एकता नगर टोल बिकास संस्था",
      toMunicipality: "वीरेन्द्रनगर नगरपालिका",
      wardAction: "keep_card_collision",
    });

    const c3 = plan.customerUpdates.find((u) => u.id === "c3");
    expect(c3).toMatchObject({
      fromWard: "1",
      toWard: "1",
      toTole: "दिपनगर टोल बिकास संस्था",
      toMunicipality: "वीरेन्द्रनगर नगरपालिका",
      wardAction: "keep_has_receipts",
    });

    expect(plan.customerUpdates.find((u) => u.id === "c4")).toBeUndefined();
    expect(plan.customerUpdates.find((u) => u.id === "c5")).toBeUndefined();
    expect(plan.receiptUpdates).toEqual([
      { id: "r1", ward: "1", card: "0002", fromTole: "Khajura", toTole: "दिपनगर टोल बिकास संस्था" },
    ]);
    expect(plan.toleMasterCleanupIds).toEqual(["tm-old-1", "tm-typo"]);
    expect(plan.attendanceUpdates).toEqual([
      { id: "att-1", fromTole: "Deep nagar", toTole: "दिपनगर टोल बिकास संस्था" },
    ]);
  });
});

