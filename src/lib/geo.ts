// Shared geo helpers for the collection and trip maps (Birendranagar, Surkhet)
// and GPS-based Tole identification in People Master.

import {
  BIRENDRANAGAR_MUNICIPALITY,
  BIRENDRANAGAR_WARD_10,
  MUNICIPALITIES,
  SURKHET_DISTRICT,
  resolveWard10ToleMapping,
} from "./locations";
import type { Person, ToleMasterItem } from "./receipt-rules";
import { buildToleShape, type ToleHome, type ToleShape } from "./tole-shape";

export const NEPAL_CENTER: [number, number] = [28.3949, 84.124];
export const BIRENDRANAGAR_CENTER: [number, number] = [28.6019, 81.6167];

// Central coordinates for Birendranagar wards (1 to 16)
export const BIRENDRANAGAR_WARDS: Record<string, [number, number]> = {
  "1": [28.618, 81.625],
  "2": [28.612, 81.632],
  "3": [28.609, 81.622],
  "4": [28.604, 81.618], // Birendra Chok / Khorke
  "5": [28.599, 81.626], // Chisapani
  "6": [28.598, 81.614], // Buddhapath / Buspark
  "7": [28.594, 81.621], // Itram
  "8": [28.591, 81.633], // Khadkagaun
  "9": [28.588, 81.628], // Lati-koili
  "10": [28.585, 81.642], // Kundi / Airport
  "11": [28.593, 81.655], // Dhullikun
  "12": [28.582, 81.66], // Naya Gau
  "13": [28.575, 81.615], // Matela
  "14": [28.562, 81.595], // Garphu
  "15": [28.625, 81.605], // Ratanangala
  "16": [28.635, 81.595], // Chhinchu boundary
};

// Haversine formula for distance between two lat/lng coordinates in meters
export function getDistanceInMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} मिटर`;
  return `${(meters / 1000).toFixed(1)} कि.मी.`;
}

export function formatDrivingTime(meters: number): string {
  // Average city driving speed ~25 km/h ≈ 400 meters/min
  const minutes = Math.max(1, Math.round(meters / 400));
  if (minutes < 60) return `लगभग ${minutes} मिनेट`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `लगभग ${hrs} घण्टा ${mins > 0 ? `${mins} मिनेट` : ""}`;
}

/** Resolve a customer's map position: exact GPS pin, or a deterministic ward-area spread. */
export function resolveCustomerLocation(c: {
  latitude?: number | null;
  longitude?: number | null;
  ward: string;
  card: string;
  name: string;
}): { lat: number; lng: number; isApproximateArea: boolean } {
  if (
    typeof c.latitude === "number" &&
    typeof c.longitude === "number" &&
    !isNaN(c.latitude) &&
    !isNaN(c.longitude)
  ) {
    return { lat: c.latitude, lng: c.longitude, isApproximateArea: false };
  }

  const wardKey = String(parseInt(c.ward || "1", 10));
  const base = BIRENDRANAGAR_WARDS[wardKey] || BIRENDRANAGAR_CENTER;

  const seed = (c.card || c.name || "1")
    .split("")
    .reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const spreadLat = ((seed % 17) - 8) * 0.00065;
  const spreadLng = (((seed * 7) % 19) - 9) * 0.00065;

  return {
    lat: base[0] + spreadLat,
    lng: base[1] + spreadLng,
    isApproximateArea: true,
  };
}

const MUNICIPALITY_ALIASES: Record<string, string> = {
  birendranagar: "वीरेन्द्रनगर नगरपालिका",
  "वीरेन्द्रनगर": "वीरेन्द्रनगर नगरपालिका",
  gurbhakot: "गुर्भाँकोट नगरपालिका",
  "गुर्भाँकोट": "गुर्भाँकोट नगरपालिका",
  bareng: "बरेङ नगरपालिका",
  "बरेङ": "बरेङ नगरपालिका",
  chaukune: "चौकुने गाउँपालिका",
  "चौकुने": "चौकुने गाउँपालिका",
  panchapuri: "पाँचपुरिया गाउँपालिका",
  panchpuri: "पाँचपुरिया गाउँपालिका",
  "पाँचपुरिया": "पाँचपुरिया गाउँपालिका",
  lekhbeshi: "लेकबेंसी गाउँपालिका",
  lekbesi: "लेकबेंसी गाउँपालिका",
  "लेकबेंसी": "लेकबेंसी गाउँपालिका",
  bheri: "भेरी गाउँपालिका",
  bheriganga: "भेरी गाउँपालिका",
  "भेरी": "भेरी गाउँपालिका",
  balliguba: "बल्लिगुबा गाउँपालिका",
  "बल्लिगुबा": "बल्लिगुबा गाउँपालिका",
};

/** Normalizes Nominatim/user district text (e.g. "Surkhet District") to Nepali standard. */
export function normalizeDistrictName(raw?: string | null): string {
  const clean = (raw || "").replace(/\s*(District|जिल्ला)/gi, "").trim();
  if (!clean) return "";
  if (clean.toLowerCase().includes("surkhet") || clean.includes("सुर्खेत")) {
    return SURKHET_DISTRICT;
  }
  return clean;
}

/** Normalizes Nominatim/short municipality names to official `MUNICIPALITIES` entries when matched. */
export function normalizeMunicipalityName(raw?: string | null): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const exact = MUNICIPALITIES.find((m) => m.name === trimmed);
  if (exact) return exact.name;

  const stripped = trimmed
    .replace(/\s*(Metropolitan City|Sub-Metropolitan City|Rural Municipality|Municipality|न\.?पा\.?|गा\.?पा\.?|नगरपालिका|गाउँपालिका)/gi, "")
    .trim();
  const lower = stripped.toLowerCase();
  if (MUNICIPALITY_ALIASES[lower]) return MUNICIPALITY_ALIASES[lower];
  if (MUNICIPALITY_ALIASES[stripped]) return MUNICIPALITY_ALIASES[stripped];

  for (const [alias, canonical] of Object.entries(MUNICIPALITY_ALIASES)) {
    if (lower.includes(alias) || stripped.includes(alias)) return canonical;
  }

  const byPrefix = MUNICIPALITIES.find(
    (m) => m.name.startsWith(stripped) || stripped.startsWith(m.name.split(" ")[0] || ""),
  );
  return byPrefix ? byPrefix.name : trimmed;
}

const DEVA_CHAR_MAP: Record<string, string> = {
  अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ऋ: "ri", ए: "e", ऐ: "e", ओ: "o", औ: "o",
  "ा": "", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "e", "ो": "o", "ौ": "o",
  "ं": "n", "ँ": "n", "्": "",
  क: "k", ख: "k", ग: "g", घ: "g", ङ: "n",
  च: "ch", छ: "ch", ज: "j", झ: "j", ञ: "n",
  ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n",
  त: "t", थ: "t", द: "d", ध: "d", न: "n",
  प: "p", फ: "f", ब: "b", भ: "b", म: "m",
  य: "y", र: "r", ल: "l", व: "b",
  श: "s", ष: "s", स: "s", ह: "h",
};

/**
 * Produces a comparable lowercase phonetic key from Nepali Devanagari or Romanized English
 * tole names (stripping common suffixes like "टोल बिकास संस्था" / "tol bikas sanstha").
 */
export function normalizeToleMatchKey(raw?: string | null): string {
  let s = (raw || "").trim().toLowerCase();
  if (!s) return "";
  s = s
    .replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)))
    .replace(/(टोल\s*(?:बिकास|विकास)?\s*(?:संस्था|समिति)?|बिकास\s*संस्था|विकास\s*संस्था)/g, " ")
    .replace(/\b(tol|tole|bikas|vikas|sanstha|samiti|marg|chowk|chok|road)\b/gi, " ")
    .trim();

  // Transliterate Devanagari characters into phonetic Latin skeleton
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch in DEVA_CHAR_MAP) {
      out += DEVA_CHAR_MAP[ch];
    } else {
      out += ch;
    }
  }

  return out
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word) =>
      word
        .replace(/ee/g, "i")
        .replace(/oo/g, "u")
        .replace(/ph/g, "f")
        .replace(/sh/g, "s")
        .replace(/chh/g, "ch")
        .replace(/th/g, "t")
        .replace(/dh/g, "d")
        .replace(/bh/g, "b")
        .replace(/gh/g, "g")
        .replace(/kh/g, "k")
        .replace(/jh/g, "j")
        .replace(/[vw]/g, "b")
        // Strip non-leading 'a' to align Nepali inherent-a differences ("Ekatanagar" vs "एकता नगर")
        .replace(/(?!^)a/g, "")
        // Collapse repeated adjacent letters
        .replace(/(.)\1+/g, "$1"),
    )
    .join("");
}

/** Finds the closest Birendranagar ward centroid within `maxMeters`. */
export function findNearestWardCentroid(
  latitude: number,
  longitude: number,
  maxMeters = 4000,
): { ward: string; distanceMeters: number } | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  let bestWard = "";
  let bestDist = Infinity;
  for (const [ward, [wLat, wLng]] of Object.entries(BIRENDRANAGAR_WARDS)) {
    const dist = getDistanceInMeters(latitude, longitude, wLat, wLng);
    if (dist < bestDist) {
      bestDist = dist;
      bestWard = ward;
    }
  }
  if (!bestWard || bestDist > maxMeters) return null;
  return { ward: bestWard, distanceMeters: Math.round(bestDist) };
}

export type ToleGpsMatchSource =
  | "tole_gps"
  | "customer_gps"
  | "address_match"
  | "ward_nearby";

export type ToleGpsSuggestion = {
  tole: ToleMasterItem;
  distanceMeters: number | null;
  matchSource: ToleGpsMatchSource;
  confidence: "high" | "medium" | "low";
  reason: string;
};

export type GpsToleInferenceResult = {
  suggestions: ToleGpsSuggestion[];
  autoDetected: {
    district: string;
    municipality: string;
    ward: string;
    tole: string;
    toleConfidence: "high" | "medium" | "low" | null;
  };
};

type GpsPersonLike = {
  ward: string;
  tole: string;
  district?: string | undefined;
  municipality?: string | undefined;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
};

type ReverseAddressLike = {
  district?: string | undefined;
  municipality?: string | undefined;
  ward?: string | undefined;
  tole?: string | undefined;
  full_address?: string | undefined;
} | null | undefined;

function toleKeyOf(t: Pick<ToleMasterItem, "municipality" | "ward" | "tole">): string {
  return `${(t.municipality || "").trim()}|${(t.ward || "").trim()}|${(t.tole || "").trim()}`;
}

/**
 * Ranks possible Toles from Tole Master using:
 * 1) Tole Master GPS coordinates (`latitude`, `longitude`)
 * 2) Nearest existing mapped customer GPS pins in `people`
 * 3) Reverse-geocoded address / landmark text matching
 * 4) Detected Ward fallback list
 */
export function suggestTolesFromGps({
  latitude,
  longitude,
  toles,
  people,
  reverseAddress,
  preferredMunicipality,
  preferredWard,
  limit = 6,
}: {
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  toles: ToleMasterItem[];
  people: GpsPersonLike[];
  reverseAddress?: ReverseAddressLike;
  preferredMunicipality?: string | undefined;
  preferredWard?: string | undefined;
  limit?: number | undefined;
}): GpsToleInferenceResult {
  const hasCoords =
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) > 0.01 &&
    Math.abs(longitude) > 0.01;

  const activeToles = toles.filter((t) => t.is_active !== false && (t.tole || "").trim() !== "");

  // Normalized address inputs
  const normDistrict =
    normalizeDistrictName(reverseAddress?.district) ||
    (hasCoords &&
    latitude! >= 28.35 &&
    latitude! <= 28.85 &&
    longitude! >= 81.2 &&
    longitude! <= 82.05
      ? SURKHET_DISTRICT
      : "");

  const normMuni =
    normalizeMunicipalityName(reverseAddress?.municipality) ||
    normalizeMunicipalityName(preferredMunicipality) ||
    (normDistrict === SURKHET_DISTRICT &&
    hasCoords &&
    latitude! >= 28.53 &&
    latitude! <= 28.67 &&
    longitude! >= 81.54 &&
    longitude! <= 81.7
      ? "वीरेन्द्रनगर नगरपालिका"
      : "");

  const revToleKey = normalizeToleMatchKey(reverseAddress?.tole);
  const revAddrKey = normalizeToleMatchKey(reverseAddress?.full_address);

  // Pre-compute phonetic keys for Tole Master rows
  const toleMeta = activeToles.map((t) => ({
    item: t,
    toleKey: normalizeToleMatchKey(t.tole),
    landmarkKey: normalizeToleMatchKey(t.landmark),
  }));

  // 1) Nearest distance per Tole from Tole Master GPS
  const candidateMap = new Map<string, ToleGpsSuggestion>();
  const coordShareCounts = new Map<string, number>();
  for (const t of activeToles) {
    if (
      typeof t.latitude === "number" &&
      typeof t.longitude === "number" &&
      Number.isFinite(t.latitude) &&
      Number.isFinite(t.longitude)
    ) {
      const ck = `${t.latitude.toFixed(4)},${t.longitude.toFixed(4)}`;
      coordShareCounts.set(ck, (coordShareCounts.get(ck) ?? 0) + 1);
    }
  }

  if (hasCoords) {
    for (const { item } of toleMeta) {
      if (
        typeof item.latitude === "number" &&
        typeof item.longitude === "number" &&
        Number.isFinite(item.latitude) &&
        Number.isFinite(item.longitude)
      ) {
        const dist = Math.round(getDistanceInMeters(latitude!, longitude!, item.latitude, item.longitude));
        if (dist <= 6000) {
          const ck = `${item.latitude.toFixed(4)},${item.longitude.toFixed(4)}`;
          const sharedCount = coordShareCounts.get(ck) ?? 1;
          const isPlaceholderGps =
            sharedCount >= 3 || (item.remarks || "").toLowerCase().includes("placeholder");
          const confidence: "high" | "medium" | "low" = isPlaceholderGps
            ? "low"
            : dist <= 500
              ? "high"
              : dist <= 1500
                ? "medium"
                : "low";
          candidateMap.set(toleKeyOf(item), {
            tole: item,
            distanceMeters: dist,
            matchSource: "tole_gps",
            confidence,
            reason: isPlaceholderGps
              ? `अनुमानित वडा GPS (${formatDistance(dist)})`
              : `टोल GPS बाट ${formatDistance(dist)} नजिक`,
          });
        }
      }
    }

    // 2) Nearest mapped customer pins per Tole
    const nearestCustomerByTole = new Map<
      string,
      { item: ToleMasterItem; distanceMeters: number }
    >();
    for (const p of people) {
      const pTole = (p.tole || "").trim();
      if (!pTole || pTole === "अज्ञात") continue;
      if (
        typeof p.latitude !== "number" ||
        typeof p.longitude !== "number" ||
        !Number.isFinite(p.latitude) ||
        !Number.isFinite(p.longitude) ||
        (p.latitude === 0 && p.longitude === 0)
      ) {
        continue;
      }
      const dist = Math.round(getDistanceInMeters(latitude!, longitude!, p.latitude, p.longitude));
      if (dist > 4000) continue;

      // Match this customer pin back to a Tole Master row when available
      let matchedTole: ToleMasterItem | undefined =
        activeToles.find(
          (t) =>
            t.tole.trim() === pTole &&
            t.ward.trim() === (p.ward || "").trim() &&
            (!p.municipality || t.municipality === p.municipality),
        ) ??
        activeToles.find((t) => t.tole.trim() === pTole);

      if (!matchedTole) {
        const pKey = normalizeToleMatchKey(pTole);
        if (pKey.length >= 3) {
          matchedTole = toleMeta.find(
            (m) =>
              m.toleKey === pKey &&
              (!p.ward || m.item.ward.trim() === p.ward.trim()),
          )?.item;
        }
      }

      if (!matchedTole && activeToles.length === 0) {
        matchedTole = {
          id: `cust-tole-${p.ward}-${pTole}`,
          district: p.district || normDistrict || SURKHET_DISTRICT,
          municipality: p.municipality || normMuni || "वीरेन्द्रनगर नगरपालिका",
          ward: p.ward,
          tole: pTole,
          is_active: true,
        };
      }

      if (!matchedTole) continue;
      const key = toleKeyOf(matchedTole);
      const prev = nearestCustomerByTole.get(key);
      if (!prev || dist < prev.distanceMeters) {
        nearestCustomerByTole.set(key, { item: matchedTole, distanceMeters: dist });
      }
    }

    for (const [key, { item, distanceMeters }] of nearestCustomerByTole.entries()) {
      const existing = candidateMap.get(key);
      if (!existing || (existing.distanceMeters ?? Infinity) > distanceMeters) {
        const confidence: "high" | "medium" | "low" =
          distanceMeters <= 400 ? "high" : distanceMeters <= 1200 ? "medium" : "low";
        candidateMap.set(key, {
          tole: item,
          distanceMeters,
          matchSource: existing?.matchSource === "tole_gps" ? "tole_gps" : "customer_gps",
          confidence,
          reason: `नजिकको घर पिन बाट ${formatDistance(distanceMeters)}`,
        });
      }
    }
  }

  // 3) Reverse-geocode address / landmark text matching
  if (revToleKey || revAddrKey) {
    for (const { item, toleKey, landmarkKey } of toleMeta) {
      if (!toleKey && !landmarkKey) continue;
      const toleMatched =
        (revToleKey.length >= 3 &&
          toleKey.length >= 3 &&
          (toleKey.includes(revToleKey) || revToleKey.includes(toleKey))) ||
        (toleKey.length >= 4 && revAddrKey.includes(toleKey));
      const landmarkMatched =
        landmarkKey.length >= 3 &&
        ((revToleKey.length >= 3 &&
          (landmarkKey.includes(revToleKey) || revToleKey.includes(landmarkKey))) ||
          revAddrKey.includes(landmarkKey));

      if (toleMatched || landmarkMatched) {
        const key = toleKeyOf(item);
        const existing = candidateMap.get(key);
        if (!existing) {
          candidateMap.set(key, {
            tole: item,
            distanceMeters: null,
            matchSource: "address_match",
            confidence: toleMatched ? "high" : "medium",
            reason: landmarkMatched
              ? `GPS स्थान / ल्यान्डमार्क (${item.landmark}) सँग मिल्यो`
              : "GPS ठेगाना सँग नाम मिल्यो",
          });
        } else if (existing.confidence !== "high" && toleMatched) {
          candidateMap.set(key, {
            ...existing,
            confidence: "high",
            reason: `${existing.reason} • ठेगाना मिल्यो`,
          });
        }
      }
    }
  }

  // Sort initial GPS + address matches: high confidence / closest distance first
  const ranked = Array.from(candidateMap.values()).sort((a, b) => {
    const score = (c: ToleGpsSuggestion) =>
      (c.confidence === "high" ? 0 : c.confidence === "medium" ? 1 : 2) * 100000 +
      (c.distanceMeters ?? 50000);
    return score(a) - score(b);
  });

  // Determine best ward from strongest GPS match -> reverse geocode -> nearest ward centroid -> preferredWard
  const topCandidate = ranked[0];
  const centroidMatch =
    hasCoords && (!normMuni || normMuni === "वीरेन्द्रनगर नगरपालिका")
      ? findNearestWardCentroid(latitude!, longitude!)
      : null;

  const detectedWard =
    (topCandidate && (topCandidate.confidence === "high" || (topCandidate.distanceMeters ?? 9999) <= 800)
      ? topCandidate.tole.ward
      : "") ||
    (reverseAddress?.ward ? String(reverseAddress.ward).trim() : "") ||
    centroidMatch?.ward ||
    (topCandidate?.tole.ward || "") ||
    (preferredWard || "");

  const detectedMuni =
    (topCandidate && (topCandidate.confidence === "high" || (topCandidate.distanceMeters ?? 9999) <= 1000)
      ? topCandidate.tole.municipality
      : "") ||
    normMuni ||
    topCandidate?.tole.municipality ||
    "";

  const detectedDistrict =
    topCandidate?.tole.district ||
    normDistrict ||
    (detectedMuni ? SURKHET_DISTRICT : "");

  // 4) Ward nearby fallback: include Tole Master entries for the detected (municipality, ward)
  // so field staff immediately see valid toles to pick when tole GPS isn't populated yet.
  if (detectedWard && ranked.length < limit) {
    const wardToles = activeToles.filter(
      (t) =>
        t.ward.trim() === detectedWard &&
        (!detectedMuni || t.municipality.trim() === detectedMuni),
    );
    for (const item of wardToles) {
      const key = toleKeyOf(item);
      if (candidateMap.has(key)) continue;
      ranked.push({
        tole: item,
        distanceMeters: null,
        matchSource: "ward_nearby",
        confidence: "low",
        reason: `अनुमानित वडा ${detectedWard} (${detectedMuni || item.municipality})`,
      });
      if (ranked.length >= limit) break;
    }
  }

  const secondCandidate = ranked[1];
  const isTiedWithSecond = Boolean(
    topCandidate &&
      secondCandidate &&
      secondCandidate.confidence === topCandidate.confidence &&
      secondCandidate.distanceMeters === topCandidate.distanceMeters &&
      secondCandidate.matchSource === topCandidate.matchSource,
  );

  const shouldAutoSelectTole = Boolean(
    topCandidate &&
      !isTiedWithSecond &&
      topCandidate.confidence !== "low" &&
      (topCandidate.confidence === "high" ||
        (topCandidate.distanceMeters !== null && topCandidate.distanceMeters <= 400)),
  );

  return {
    suggestions: ranked.slice(0, limit),
    autoDetected: {
      district: detectedDistrict,
      municipality: detectedMuni,
      ward: detectedWard,
      tole: shouldAutoSelectTole ? topCandidate!.tole.tole : "",
      toleConfidence: shouldAutoSelectTole ? topCandidate!.confidence : null,
    },
  };
}

function toAsciiDigits(raw?: string | null): string {
  return (raw || "").replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
}

export const DEFAULT_TOLE_RANGE_METERS = 0;

/** Checks if coordinates are finite real GPS points within Nepal bounds. */
export function isValidRealGps(
  latitude?: number | null,
  longitude?: number | null,
): latitude is number {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= 26 &&
    latitude <= 31 &&
    longitude >= 80 &&
    longitude <= 89
  );
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Filters extreme GPS glitches (> 5km from median) when at least 5 real-GPS homes exist. */
function filterValidClusterHomes<T extends { lat: number; lng: number }>(homes: T[]): T[] {
  if (homes.length < 5) return homes;
  const medLat = medianNumber(homes.map((h) => h.lat));
  const medLng = medianNumber(homes.map((h) => h.lng));
  const filtered = homes.filter(
    (h) => getDistanceInMeters(medLat, medLng, h.lat, h.lng) <= 5000,
  );
  return filtered.length > 0 ? filtered : homes;
}

/**
 * Computes accurate People-Master-derived range radius in meters from actual home GPS points.
 * Returns `0` ("ग्राहक GPS छैन") when no real-GPS People Master homes exist for the tole.
 */
export function getToleRangeMeters(
  tole: Pick<ToleMasterItem, "remarks" | "latitude" | "longitude">,
  realHomes: Array<{ latitude: number; longitude: number }> = [],
): { meters: number; label: string } {
  const validPts = realHomes.filter((h) => isValidRealGps(h.latitude, h.longitude));
  if (validPts.length === 0) {
    return { meters: 0, label: "ग्राहक GPS छैन" };
  }
  if (validPts.length === 1) {
    return { meters: 35, label: "३५ मिटर" };
  }
  const cluster = filterValidClusterHomes(
    validPts.map((p) => ({ lat: p.latitude, lng: p.longitude })),
  );
  const cLat = cluster.reduce((s, p) => s + p.lat, 0) / cluster.length;
  const cLng = cluster.reduce((s, p) => s + p.lng, 0) / cluster.length;
  const maxDist = cluster.reduce(
    (mx, p) => Math.max(mx, getDistanceInMeters(cLat, cLng, p.lat, p.lng)),
    0,
  );
  const meters = Math.max(25, Math.ceil(maxDist + 15));
  return { meters, label: formatDistance(meters) };
}

export type DashboardLocationFilters = {
  district?: string | undefined;
  municipality?: string | undefined;
  ward?: string | undefined;
  tole?: string | undefined;
};

/**
 * Flexible open-box matcher for District, Municipality, Ward, and Tole/Landmark.
 * Handles Nepali numerals, partial strings, normalized municipality names, and phonetic Tole spelling.
 */
export function matchesLocationFilter(
  target: {
    district?: string | null | undefined;
    municipality?: string | null | undefined;
    ward?: string | null | undefined;
    tole?: string | null | undefined;
    landmark?: string | null | undefined;
    chairperson?: string | null | undefined;
    phone?: string | null | undefined;
  },
  filters: DashboardLocationFilters,
): boolean {
  const dq = (filters.district || "").trim().toLowerCase();
  if (dq) {
    const td = (target.district || "").trim().toLowerCase();
    const normTd = normalizeDistrictName(target.district).toLowerCase();
    const normDq = normalizeDistrictName(filters.district).toLowerCase();
    if (!td.includes(dq) && !(normTd && normDq && normTd.includes(normDq))) return false;
  }

  const mq = (filters.municipality || "").trim().toLowerCase();
  if (mq) {
    const tm = (target.municipality || "").trim().toLowerCase();
    const normTm = normalizeMunicipalityName(target.municipality).toLowerCase();
    const normMq = normalizeMunicipalityName(filters.municipality).toLowerCase();
    if (!tm.includes(mq) && !(normTm && normTm.includes(mq)) && !(normTm && normMq && normTm === normMq)) {
      return false;
    }
  }

  const wqRaw = toAsciiDigits(filters.ward).trim().toLowerCase();
  if (wqRaw) {
    const wqDigits = wqRaw.replace(/^(ward|वडा)\s*(no\.?|नं\.?)?\s*/i, "").trim();
    const tw = toAsciiDigits(target.ward).trim().toLowerCase();
    if (/^\d+$/.test(wqDigits)) {
      if (tw !== wqDigits) return false;
    } else if (!tw.includes(wqRaw)) {
      return false;
    }
  }

  const tq = (filters.tole || "").trim().toLowerCase();
  if (tq) {
    const tName = (target.tole || "").trim().toLowerCase();
    const tLandmark = (target.landmark || "").trim().toLowerCase();
    const tKey = normalizeToleMatchKey(target.tole);
    const lKey = normalizeToleMatchKey(target.landmark);
    const qKey = normalizeToleMatchKey(filters.tole);
    const matchText = tName.includes(tq) || tLandmark.includes(tq);
    const matchPhonetic =
      qKey.length >= 2 && ((tKey && tKey.includes(qKey)) || (lKey && lKey.includes(qKey)));
    if (!matchText && !matchPhonetic) return false;
  }

  return true;
}

export type ResolvedToleMarker = {
  tole: ToleMasterItem;
  trueLat: number;
  trueLng: number;
  displayLat: number;
  displayLng: number;
  rangeMeters: number;
  rangeLabel: string;
  rangeSource: "people_gps" | "tole_gps";
  realHomeCount: number;
  totalHomeCount: number;
  shape: ToleShape | null;
  sharedCount: number;
};

export type TolePeopleMatchInput = Pick<
  Person,
  "ward" | "card" | "name" | "tole" | "latitude" | "longitude"
> & {
  dueAmount?: number;
};

function canonicalizeToleForMatch(raw?: string | null): string {
  const clean = (raw || "").trim();
  if (!clean || clean === "अज्ञात") return "";
  return resolveWard10ToleMapping(clean)?.canonicalTole ?? clean;
}

/**
 * Matches a customer row to a registered Tole Master entry using exact ward+tole first,
 * falling back to canonical Ward 10 alias matching when legacy wards still exist.
 */
export function groupPeopleByToleMaster(
  toles: ToleMasterItem[],
  people: TolePeopleMatchInput[],
): Map<string, TolePeopleMatchInput[]> {
  const byToleId = new Map<string, TolePeopleMatchInput[]>();
  const activeToles = toles.filter((t) => t.is_active !== false);

  const exactWardKeyMap = new Map<string, ToleMasterItem>();
  const canonicalFallbackMap = new Map<string, ToleMasterItem>();
  const phoneticFallbackMap = new Map<string, ToleMasterItem>();

  for (const t of activeToles) {
    byToleId.set(t.id, []);
    const w = toAsciiDigits(t.ward).trim();
    const canon = canonicalizeToleForMatch(t.tole);
    if (!canon) continue;
    const rawTrim = (t.tole || "").trim();
    exactWardKeyMap.set(`${w}|${canon}`, t);
    if (rawTrim !== canon) exactWardKeyMap.set(`${w}|${rawTrim}`, t);

    // Prefer Birendranagar Ward 10 for cross-ward legacy fallback
    const prev = canonicalFallbackMap.get(canon);
    if (!prev || toAsciiDigits(t.ward).trim() === BIRENDRANAGAR_WARD_10) {
      canonicalFallbackMap.set(canon, t);
    }
    const pKey = normalizeToleMatchKey(canon);
    if (pKey && !phoneticFallbackMap.has(`${w}|${pKey}`)) {
      phoneticFallbackMap.set(`${w}|${pKey}`, t);
    }
  }

  for (const p of people) {
    const w = toAsciiDigits(p.ward).trim();
    const raw = (p.tole || "").trim();
    const canon = canonicalizeToleForMatch(raw);
    if (!canon) continue;

    let matched: ToleMasterItem | undefined =
      exactWardKeyMap.get(`${w}|${canon}`) ?? exactWardKeyMap.get(`${w}|${raw}`);

    if (!matched) {
      const pKey = normalizeToleMatchKey(canon);
      if (pKey) matched = phoneticFallbackMap.get(`${w}|${pKey}`);
    }

    if (!matched) {
      const candidate = canonicalFallbackMap.get(canon);
      // Allow canonical Ward 10 customers on legacy wards when that tole isn't registered under their old ward
      if (candidate && toAsciiDigits(candidate.ward).trim() === BIRENDRANAGAR_WARD_10) {
        matched = candidate;
      }
    }

    if (matched) {
      byToleId.get(matched.id)?.push(p);
    }
  }

  return byToleId;
}

/**
 * Resolves registered Toles into accurate People-Master-backed centroids, exact enclosing
 * meter ranges (NOT hardcoded 600m), and convex-hull shapes derived solely from real GPS homes.
 * Unpopulated toles without real-GPS homes fall back to their Tole Master marker cleanly with `rangeMeters = 0`.
 */
export function resolveToleDisplayMarkers(
  toles: ToleMasterItem[],
  people: TolePeopleMatchInput[] = [],
): ResolvedToleMarker[] {
  const active = toles.filter((t) => t.is_active !== false);
  const groupedPeople = people.length > 0 ? groupPeopleByToleMaster(active, people) : new Map();

  const precomputed: Array<{
    tole: ToleMasterItem;
    trueLat: number;
    trueLng: number;
    rangeMeters: number;
    rangeLabel: string;
    rangeSource: "people_gps" | "tole_gps";
    realHomeCount: number;
    totalHomeCount: number;
    shape: ToleShape | null;
  }> = [];

  for (const t of active) {
    const matchedPeople: TolePeopleMatchInput[] = groupedPeople.get(t.id) ?? [];
    const realHomesAll: ToleHome[] = matchedPeople
      .filter((p) => isValidRealGps(p.latitude, p.longitude))
      .map((p) => ({
        card: p.card,
        ward: p.ward,
        name: p.name,
        lat: p.latitude!,
        lng: p.longitude!,
        dueAmount: typeof p.dueAmount === "number" ? p.dueAmount : 0,
      }));

    if (realHomesAll.length > 0) {
      const clusterHomes = filterValidClusterHomes(realHomesAll);
      const shape = buildToleShape(clusterHomes);
      const pts = shape.points;
      const centerLat = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const centerLng = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const maxDist = pts.reduce(
        (mx, [lat, lng]) => Math.max(mx, getDistanceInMeters(centerLat, centerLng, lat, lng)),
        0,
      );
      const rangeMeters = pts.length <= 1 ? 35 : Math.max(25, Math.ceil(maxDist + 15));

      precomputed.push({
        tole: t,
        trueLat: centerLat,
        trueLng: centerLng,
        rangeMeters,
        rangeLabel: formatDistance(rangeMeters),
        rangeSource: "people_gps",
        realHomeCount: realHomesAll.length,
        totalHomeCount: matchedPeople.length,
        shape,
      });
      continue;
    }

    if (isValidRealGps(t.latitude, t.longitude)) {
      precomputed.push({
        tole: t,
        trueLat: t.latitude!,
        trueLng: t.longitude!,
        rangeMeters: 0,
        rangeLabel: "ग्राहक GPS छैन",
        rangeSource: "tole_gps",
        realHomeCount: 0,
        totalHomeCount: matchedPeople.length,
        shape: null,
      });
    }
  }

  // Only fan out unpopulated fallback placeholders that share identical coordinates
  const placeholderGroups = new Map<string, typeof precomputed>();
  const out: ResolvedToleMarker[] = [];

  for (const item of precomputed) {
    if (item.rangeSource === "people_gps") {
      out.push({
        ...item,
        displayLat: item.trueLat,
        displayLng: item.trueLng,
        sharedCount: 1,
      });
    } else {
      const gk = `${item.trueLat.toFixed(4)},${item.trueLng.toFixed(4)}`;
      const list = placeholderGroups.get(gk) ?? [];
      list.push(item);
      placeholderGroups.set(gk, list);
    }
  }

  for (const list of placeholderGroups.values()) {
    const total = list.length;
    list.forEach((item, idx) => {
      let displayLat = item.trueLat;
      let displayLng = item.trueLng;
      if (total > 1) {
        const angle = idx * 2.3999632; // golden angle in radians
        const ring = total <= 4 ? 0.00028 : 0.00022 + Math.sqrt(idx + 1) * 0.00016;
        displayLat = item.trueLat + Math.sin(angle) * ring;
        displayLng = item.trueLng + Math.cos(angle) * ring * 1.12;
      }
      out.push({
        ...item,
        displayLat,
        displayLng,
        sharedCount: total,
      });
    });
  }

  return out;
}

export type LegacyCustomerConversionPlan = {
  id?: string | undefined;
  card: string;
  fromWard: string;
  toWard: string;
  fromTole: string;
  toTole: string;
  toMunicipality: string;
  toDistrict: string;
  wardAction: "already_ward10" | "move_to_ward10" | "keep_card_collision" | "keep_has_receipts";
};

export type LegacyToleSummaryRow = {
  fromTole: string;
  toTole: string;
  customerCount: number;
  moveToWard10Count: number;
  keptCollisionCount: number;
  keptHasReceiptsCount: number;
  receiptCount: number;
  toleMasterCount: number;
  attendanceCount: number;
};

export type LegacyWard10ConversionPlan = {
  customerUpdates: LegacyCustomerConversionPlan[];
  receiptUpdates: Array<{ id: string; ward: string; card: string; fromTole: string; toTole: string }>;
  toleMasterCleanupIds: string[];
  attendanceUpdates: Array<{ id: string; fromTole: string; toTole: string }>;
  movedCardRefs: Array<{ fromWard: string; toWard: string; card: string }>;
  summaryRows: LegacyToleSummaryRow[];
  totalPendingChanges: number;
};

/**
 * Computes a collision-safe conversion plan from legacy People Master / Tole Master /
 * receipt / attendance tole strings into the 32 canonical Birendranagar-10 Tol Bikas Sanstha names.
 * Customers with an existing receipt history under their current ward or whose card number
 * already exists in Ward 10 keep their current ward untouched so issued receipts & cards stay safe.
 */
export function buildLegacyWard10ConversionPlan(params: {
  people: Array<{
    id?: string | undefined;
    ward: string;
    card: string;
    tole: string;
    municipality?: string | undefined;
    district?: string | undefined;
  }>;
  receipts: Array<{
    id?: string | undefined;
    ward: string;
    card: string;
    tole: string;
    municipality?: string | undefined;
    district?: string | undefined;
  }>;
  toles: Array<Pick<ToleMasterItem, "id" | "district" | "municipality" | "ward" | "tole">>;
  attendanceLogs?: Array<{ id: string; tole_visited?: string | undefined }>;
}): LegacyWard10ConversionPlan {
  const receiptWardCards = new Set<string>();
  for (const r of params.receipts) {
    const w = (r.ward || "").trim();
    const c = (r.card || "").trim();
    if (w && c) receiptWardCards.add(`${w}|${c}`);
  }

  const claimedWard10Cards = new Set<string>();
  for (const p of params.people) {
    if ((p.ward || "").trim() === BIRENDRANAGAR_WARD_10 && (p.card || "").trim()) {
      claimedWard10Cards.add(p.card.trim());
    }
  }

  const summaryMap = new Map<string, LegacyToleSummaryRow>();
  const touchSummary = (fromTole: string, toTole: string): LegacyToleSummaryRow => {
    const key = `${fromTole}=>${toTole}`;
    let row = summaryMap.get(key);
    if (!row) {
      row = {
        fromTole,
        toTole,
        customerCount: 0,
        moveToWard10Count: 0,
        keptCollisionCount: 0,
        keptHasReceiptsCount: 0,
        receiptCount: 0,
        toleMasterCount: 0,
        attendanceCount: 0,
      };
      summaryMap.set(key, row);
    }
    return row;
  };

  const customerUpdates: LegacyCustomerConversionPlan[] = [];
  const movedCardRefs: Array<{ fromWard: string; toWard: string; card: string }> = [];

  for (const p of params.people) {
    const fromTole = (p.tole || "").trim();
    const mapping = resolveWard10ToleMapping(fromTole);
    if (!mapping) continue;

    const oldWard = (p.ward || "").trim();
    const oldMuni = (p.municipality || "").trim();
    const oldDist = (p.district || "").trim();
    const card = (p.card || "").trim();
    const toTole = mapping.canonicalTole;

    let toWard = oldWard;
    let wardAction: LegacyCustomerConversionPlan["wardAction"] = "already_ward10";

    if (oldWard !== BIRENDRANAGAR_WARD_10) {
      if (card && receiptWardCards.has(`${oldWard}|${card}`)) {
        toWard = oldWard;
        wardAction = "keep_has_receipts";
      } else if (card && claimedWard10Cards.has(card)) {
        toWard = oldWard;
        wardAction = "keep_card_collision";
      } else {
        toWard = BIRENDRANAGAR_WARD_10;
        wardAction = "move_to_ward10";
        if (card) claimedWard10Cards.add(card);
      }
    }

    const needsChange =
      fromTole !== toTole ||
      oldWard !== toWard ||
      oldMuni !== BIRENDRANAGAR_MUNICIPALITY ||
      oldDist !== SURKHET_DISTRICT;
    if (!needsChange) continue;

    customerUpdates.push({
      id: p.id,
      card,
      fromWard: oldWard,
      toWard,
      fromTole,
      toTole,
      toMunicipality: BIRENDRANAGAR_MUNICIPALITY,
      toDistrict: SURKHET_DISTRICT,
      wardAction,
    });

    if (wardAction === "move_to_ward10" && card) {
      movedCardRefs.push({ fromWard: oldWard, toWard: BIRENDRANAGAR_WARD_10, card });
    }

    const s = touchSummary(fromTole, toTole);
    s.customerCount += 1;
    if (wardAction === "move_to_ward10") s.moveToWard10Count += 1;
    else if (wardAction === "keep_card_collision") s.keptCollisionCount += 1;
    else if (wardAction === "keep_has_receipts") s.keptHasReceiptsCount += 1;
  }

  const receiptUpdates: Array<{
    id: string;
    ward: string;
    card: string;
    fromTole: string;
    toTole: string;
  }> = [];

  for (const r of params.receipts) {
    if (!r.id) continue;
    const fromTole = (r.tole || "").trim();
    const mapping = resolveWard10ToleMapping(fromTole);
    if (!mapping || !mapping.needsToleRename) continue;
    receiptUpdates.push({
      id: r.id,
      ward: (r.ward || "").trim(),
      card: (r.card || "").trim(),
      fromTole,
      toTole: mapping.canonicalTole,
    });
    const s = touchSummary(fromTole, mapping.canonicalTole);
    s.receiptCount += 1;
  }

  const toleMasterCleanupIds: string[] = [];
  for (const tm of params.toles) {
    const fromTole = (tm.tole || "").trim();
    const mapping = resolveWard10ToleMapping(fromTole);
    if (!mapping) continue;
    const isCanonicalRow =
      fromTole === mapping.canonicalTole &&
      (tm.ward || "").trim() === BIRENDRANAGAR_WARD_10 &&
      (tm.municipality || "").trim() === BIRENDRANAGAR_MUNICIPALITY &&
      (tm.district || "").trim() === SURKHET_DISTRICT;
    if (isCanonicalRow) continue;
    toleMasterCleanupIds.push(tm.id);
    const s = touchSummary(fromTole, mapping.canonicalTole);
    s.toleMasterCount += 1;
  }

  const attendanceUpdates: Array<{ id: string; fromTole: string; toTole: string }> = [];
  for (const log of params.attendanceLogs ?? []) {
    const fromTole = (log.tole_visited || "").trim();
    const mapping = resolveWard10ToleMapping(fromTole);
    if (!mapping || !mapping.needsToleRename) continue;
    attendanceUpdates.push({
      id: log.id,
      fromTole,
      toTole: mapping.canonicalTole,
    });
    const s = touchSummary(fromTole, mapping.canonicalTole);
    s.attendanceCount += 1;
  }

  const summaryRows = Array.from(summaryMap.values()).sort((a, b) =>
    a.fromTole.localeCompare(b.fromTole),
  );

  const totalPendingChanges =
    customerUpdates.length +
    receiptUpdates.length +
    toleMasterCleanupIds.length +
    attendanceUpdates.length;

  return {
    customerUpdates,
    receiptUpdates,
    toleMasterCleanupIds,
    attendanceUpdates,
    movedCardRefs,
    summaryRows,
    totalPendingChanges,
  };
}
