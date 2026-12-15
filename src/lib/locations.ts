// Seed location data linking municipalities, wards and toles.
// Shared by People Master form so selecting a tole auto-fills ward + municipality
// and selecting municipality/ward narrows the tole list.

export const SURKHET_DISTRICT = "सुर्खेत";

export interface MunicipalityInfo {
  name: string;
  wards: number;
}

export const MUNICIPALITIES: MunicipalityInfo[] = [
  { name: "वीरेन्द्रनगर नगरपालिका", wards: 16 },
  { name: "गुर्भाँकोट नगरपालिका", wards: 9 },
  { name: "बरेङ नगरपालिका", wards: 9 },
  { name: "चौकुने गाउँपालिका", wards: 7 },
  { name: "पाँचपुरिया गाउँपालिका", wards: 8 },
  { name: "लेकबेंसी गाउँपालिका", wards: 9 },
  { name: "भेरी गाउँपालिका", wards: 11 },
  { name: "बल्लिगुबा गाउँपालिका", wards: 8 },
];

export interface WardToleSeed {
  tole: string;
  chairperson: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  remarks: string;
}

const WARD_10_PLACEHOLDER_REMARK =
  "Ward-level placeholder between Manikapur and Bulbule - 3 km or more";
const BULBULE_REMARK = "Near Bulbule Lake (Wikipedia coordinates) - about 1 km";
const MANIKAPUR_REMARK = "Centre of Manikapur map area (topographic-map source) - about 2 km";

// Official Birendranagar Municipality Ward 10 Tol Bikas Sanstha seed list (32 unique toles)
export const BIRENDRANAGAR_WARD_10_TOLES: WardToleSeed[] = [
  { tole: "पन्चकोशी टोल बिकास संस्था", chairperson: "चन्द्र बहादुर बोगटी", phone: "9848075002", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "बौद्धिक टोल बिकास संस्था", chairperson: "टिकाराम पौडेल", phone: "9848280889", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "बुलबुले मिलडाँडा टोल बिकास संस्था", chairperson: "राम खत्री", phone: "9848040465", latitude: 28.5814, longitude: 81.6194, remarks: BULBULE_REMARK },
  { tole: "एकता नगर टोल बिकास संस्था", chairperson: "सन्त बहादुर के सी", phone: "9848218541", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "शिबनगर टोल बिकास संस्था", chairperson: "हस्त बहादुर गुरुङ", phone: "9813185660", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "शितलनगर टोल बिकास संस्था", chairperson: "शान्ती पोखरेल", phone: "9819580562", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "कृष्णनगर टोल बिकास संस्था", chairperson: "महेसराज कुमाल", phone: "9848025726", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "शान्तीनगर टोल बिकास संस्था", chairperson: "शरदा खाण", phone: "9864943099", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "चन्द्रनगर टोल बिकास संस्था", chairperson: "", phone: "", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "बुदबुदी टोल बिकास संस्था", chairperson: "शेर बहादुर थारु", phone: "9865142298", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "बुलबुले टोल बिकास संस्था", chairperson: "हिकमत ब शाही; कमलापति जैसी", phone: "9858031995; 9868227252", latitude: 28.5814, longitude: 81.6194, remarks: BULBULE_REMARK },
  { tole: "दिपनगर टोल बिकास संस्था", chairperson: "मंगल शर्मा", phone: "9848076666", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "पशुपतिनगर टोल बिकास संस्था", chairperson: "सुर्य खड्का", phone: "9848048477", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "लालीगुरास टोल बिकास संस्था", chairperson: "पंसशा हमाल", phone: "9848231807", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "काकेबिहार टोल बिकास संस्था", chairperson: "कृष्ण वली", phone: "9858077739", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "तल्लोपदमपुर टोल बिकास संस्था", chairperson: "हरि बहादुर खत्री", phone: "9848120971", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "बेलघारी टोल बिकास संस्था", chairperson: "जमाल बक्स", phone: "9848105458", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "गणेशपुर टोल बिकास संस्था", chairperson: "दिपेन्द्र खड्का", phone: "9868034802", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "गंगामाला टोल बिकास संस्था", chairperson: "गंगा बहादुर छन्तेल", phone: "9847070358", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "देउती बज्यै टोल बिकास संस्था", chairperson: "जिवन के सी", phone: "9858053355", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "नयाँगाउ टोल बिकास संस्था", chairperson: "सुधा चौधरी", phone: "9819570471", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "एकिकृत घुस्रा टोल बिकास संस्था", chairperson: "चक बहादुर थापा", phone: "9848397943", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "मनिकापुर टोल बिकास संस्था", chairperson: "कुल नारायण भट्टराई", phone: "9848122700", latitude: 28.5517, longitude: 81.6339, remarks: MANIKAPUR_REMARK },
  { tole: "मनकामना मनिकापुर टोल बिकास संस्था", chairperson: "विष्णु कुमार बुढा", phone: "9865541191", latitude: 28.5517, longitude: 81.6339, remarks: MANIKAPUR_REMARK },
  { tole: "रहरपुर टोल बिकास संस्था", chairperson: "मिन बहादुर बि सी", phone: "", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "नयाँघुस्रा टोल बिकास संस्था", chairperson: "भागीराम थारु", phone: "9848077682", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "श्रजनशिल टोल बिकास संस्था", chairperson: "सर्जन रावत", phone: "9848117729", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "शान्तिबिकास टोल बिकास संस्था", chairperson: "सरस्वती सुनार", phone: "9868371978", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "समाबेसी टोल बिकास संस्था", chairperson: "अमृता खड्का", phone: "9848139241", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "सुन्दरटोल बिकास संस्था", chairperson: "डम्मर बहादुर बोहोरा", phone: "9848049428", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "नमुना बामेखोला टोल बिकास संस्था", chairperson: "धन बहादुर घर्ति", phone: "9866895712", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
  { tole: "सानोसुर्खेत टोल बिकास संस्था", chairperson: "सुरथ खड्का", phone: "9848199710", latitude: 28.567, longitude: 81.627, remarks: WARD_10_PLACEHOLDER_REMARK },
];

export const BIRENDRANAGAR_MUNICIPALITY = "वीरेन्द्रनगर नगरपालिका";
export const BIRENDRANAGAR_WARD_10 = "10";

export interface LegacyToleMappingEntry {
  legacy: string;
  target: string;
}

// Explicit mapping from existing People Master / legacy toles to the 32 official
// Birendranagar Ward 10 Tol Bikas Sanstha names.
export const BIRENDRANAGAR_WARD_10_LEGACY_MAP: LegacyToleMappingEntry[] = [
  { legacy: "Budbudi", target: "बुदबुदी टोल बिकास संस्था" },
  { legacy: "Ekatanagar", target: "एकता नगर टोल बिकास संस्था" },
  { legacy: "Shantinagar", target: "शान्तीनगर टोल बिकास संस्था" },
  { legacy: "Chandranagar", target: "चन्द्रनगर टोल बिकास संस्था" },
  { legacy: "Bulbule tol", target: "बुलबुले टोल बिकास संस्था" },
  { legacy: "Mildada", target: "बुलबुले मिलडाँडा टोल बिकास संस्था" },
  { legacy: "Shiba Nagar Tole", target: "शिबनगर टोल बिकास संस्था" },
  { legacy: "Krishnanagar", target: "कृष्णनगर टोल बिकास संस्था" },
  { legacy: "Panchakoshi", target: "पन्चकोशी टोल बिकास संस्था" },
  { legacy: "Baudhik tole", target: "बौद्धिक टोल बिकास संस्था" },
  { legacy: "Deep nagar", target: "दिपनगर टोल बिकास संस्था" },
  { legacy: "Sitalnagar", target: "शितलनगर टोल बिकास संस्था" },
  { legacy: "Pashupatinagar", target: "पशुपतिनगर टोल बिकास संस्था" },
  { legacy: "Belghari", target: "बेलघारी टोल बिकास संस्था" },
  { legacy: "Padampur", target: "तल्लोपदमपुर टोल बिकास संस्था" },
  { legacy: "Airport chowk", target: "दिपनगर टोल बिकास संस्था" },
  { legacy: "Bulbule", target: "बुलबुले टोल बिकास संस्था" },
  { legacy: "Buspark", target: "पन्चकोशी टोल बिकास संस्था" },
  { legacy: "Ghusra", target: "एकिकृत घुस्रा टोल बिकास संस्था" },
  { legacy: "Gusura", target: "एकिकृत घुस्रा टोल बिकास संस्था" },
  { legacy: "Khajura", target: "दिपनगर टोल बिकास संस्था" },
  { legacy: "Manakapur", target: "मनिकापुर टोल बिकास संस्था" },
  { legacy: "krishnanagar", target: "कृष्णनगर टोल बिकास संस्था" },
];

const EXTRA_LEGACY_ALIAS_PAIRS: Array<[string, string]> = [
  ["ekta nagar", "एकता नगर टोल बिकास संस्था"],
  ["bulbule tole", "बुलबुले टोल बिकास संस्था"],
  ["shiba nagar", "शिबनगर टोल बिकास संस्था"],
  ["shibanagar", "शिबनगर टोल बिकास संस्था"],
  ["shiva nagar tole", "शिबनगर टोल बिकास संस्था"],
  ["shivanagar", "शिबनगर टोल बिकास संस्था"],
  ["baudhik tol", "बौद्धिक टोल बिकास संस्था"],
  ["deepnagar", "दिपनगर टोल बिकास संस्था"],
  ["bus park", "पन्चकोशी टोल बिकास संस्था"],
  ["पन्चकोषी टोल बिकास संस्था", "पन्चकोशी टोल बिकास संस्था"],
  ["पन्चकोषी टोल बिकास सस्था", "पन्चकोशी टोल बिकास संस्था"],
  ["पञ्चकोशी टोल बिकास संस्था", "पन्चकोशी टोल बिकास संस्था"],
  ["पञ्चकोषी टोल बिकास सस्था", "पन्चकोशी टोल बिकास संस्था"],
  ["पञ्चकोषी टोल बिकास संस्था", "पन्चकोशी टोल बिकास संस्था"],
  ["manikapur", "मनिकापुर टोल बिकास संस्था"],
  ["tallo padampur", "तल्लोपदमपुर टोल बिकास संस्था"],
  ["tallopadampur", "तल्लोपदमपुर टोल बिकास संस्था"],
  ["पशपतिनगर टोल बिकास संस्था", "पशुपतिनगर टोल बिकास संस्था"],
  ["पशपतिनगर टोल बिकास सस्था", "पशुपतिनगर टोल बिकास संस्था"],
];

function normalizeRawToleKey(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

const CANONICAL_WARD_10_SET = new Set(BIRENDRANAGAR_WARD_10_TOLES.map((t) => t.tole.trim()));

const LEGACY_TOLE_LOOKUP: Map<string, { canonicalTole: string; isLegacyAlias: boolean }> = (() => {
  const map = new Map<string, { canonicalTole: string; isLegacyAlias: boolean }>();
  for (const item of BIRENDRANAGAR_WARD_10_TOLES) {
    const canonical = item.tole.trim();
    map.set(normalizeRawToleKey(canonical), { canonicalTole: canonical, isLegacyAlias: false });
    // Match typoed "सस्था" (missing anusvara) and "विकास" variations against canonical 32 list
    const withoutAnusvara = canonical.replace(/संस्था$/, "सस्था");
    map.set(normalizeRawToleKey(withoutAnusvara), { canonicalTole: canonical, isLegacyAlias: true });
    const vikasVariant = canonical.replace(/बिकास/, "विकास");
    map.set(normalizeRawToleKey(vikasVariant), { canonicalTole: canonical, isLegacyAlias: true });
    const vikasNoAnusvara = vikasVariant.replace(/संस्था$/, "सस्था");
    map.set(normalizeRawToleKey(vikasNoAnusvara), { canonicalTole: canonical, isLegacyAlias: true });
  }
  for (const { legacy, target } of BIRENDRANAGAR_WARD_10_LEGACY_MAP) {
    map.set(normalizeRawToleKey(legacy), { canonicalTole: target, isLegacyAlias: true });
  }
  for (const [alias, target] of EXTRA_LEGACY_ALIAS_PAIRS) {
    map.set(normalizeRawToleKey(alias), { canonicalTole: target, isLegacyAlias: true });
  }
  return map;
})();

export function resolveWard10ToleMapping(rawTole: string): {
  canonicalTole: string;
  isLegacyAlias: boolean;
  needsToleRename: boolean;
} | null {
  const clean = (rawTole || "").trim();
  if (!clean) return null;
  const hit = LEGACY_TOLE_LOOKUP.get(normalizeRawToleKey(clean));
  if (!hit) return null;
  return {
    canonicalTole: hit.canonicalTole,
    isLegacyAlias: hit.isLegacyAlias,
    needsToleRename: clean !== hit.canonicalTole,
  };
}

export function isCanonicalWard10Tole(rawTole: string): boolean {
  return CANONICAL_WARD_10_SET.has((rawTole || "").trim());
}

// Legacy placeholder toles previously seeded by mistake — used only for duplicate/seed cleanup.
export const LEGACY_PLACEHOLDER_SEED_TOLES: string[] = [
  "बिदौर", "देवीस्थान", "डराम", "पुरानो बजार", "तारगाउँ", "कर्णाली चोक",
  "बीरेन्द्र चोक", "खोर्खे", "निर्मल चोक", "चिसापानी", "सिद्ध बजार", "बुद्धपथ",
  "बसपार्क", "फट्टे चोक", "इट्रम", "पिपलटार", "खड्कगाउँ", "मानिसको टार",
  "लटीकोइली", "कुल्थोक", "ढुल्लीकुँया", "भीमगिट्टे", "नयाँ गाउँ", "देउटी भन्ज्याङ",
  "माटेला", "भुमेश्वर", "गर्फु", "बराहताल", "रत्नाङ्गला", "बुल्भुले टार",
  "छिन्चु", "ताल्लो छिन्चु", "गुर्भाँकोट बजार", "कुसुमटार", "लेकगाउँ", "जमे",
  "डुँडीचौर", "काँदेरी", "गोपालपुर", "तातोपानी", "कोटगाउँ", "बरेङ बजार",
  "ताती", "जरसाली", "भेरीगाड", "कालीगण्डकी", "डोटीगाड", "कालिमाटी",
  "सेटीगाड", "राँगासाली", "चौकुने बजार", "डाँडागाउँ", "चिराइती", "हिलेटार",
  "खोलागाउँ", "माझीगाउँ", "लेकसानी", "पाँचपुरिया बजार", "कमराङ", "टारेङ",
  "तुर्से", "मेन्ची", "खैरी", "सुर्खेती", "कुसे", "लेकबेंसी बजार",
  "कुपिन्डे", "बेंसी", "घोरेटार", "ठुलो गाउँ", "सल्यानगाड", "डुम्रे",
  "रामपुर", "खडगभञ्ज्याङ", "भेरी बजार", "चिपुर", "नेपालगन्ज", "खरीगाड",
  "देउराली", "गुल्मीगाड", "कोइली", "भूरीगाड", "राप्तीगाड", "सिस्ने",
  "तामास", "बल्लिगुबा बजार", "कुँडा", "टाँडी", "गोरेटी", "धुवाँ",
  "टिमी", "खरी", "सल्घारी",
];

// Only verified official ward-to-tole mappings (no guessed placeholders).
export const TOLES_BY_MUNICIPALITY_WARD: Record<string, Record<string, string[]>> = {
  "वीरेन्द्रनगर नगरपालिका": {
    "10": BIRENDRANAGAR_WARD_10_TOLES.map((t) => t.tole),
  },
};

export function getWardOptions(municipality: string): { value: string; label: string }[] {
  const info = MUNICIPALITIES.find((m) => m.name === municipality);
  const count = info?.wards ?? 16;
  return Array.from({ length: count }, (_, i) => String(i + 1)).map((w) => ({
    value: w,
    label: `वडा ${w}`,
  }));
}

export function getToleOptions(
  municipality: string,
  ward: string,
): { value: string; label: string }[] {
  if (!municipality) return [];
  const byWard = TOLES_BY_MUNICIPALITY_WARD[municipality] ?? {};
  if (ward) return (byWard[ward] ?? []).map((t) => ({ value: t, label: t }));
  return Object.entries(byWard ?? {})
    .flatMap(([, toles]) => toles)
    .sort()
    .map((t) => ({ value: t, label: t }));
}

// Looks up the ward containing a tole within a municipality. Returns null when the
// tole is not in the seed data (caller keeps current values).
export function findWardForTole(municipality: string, tole: string): string | null {
  const byWard = TOLES_BY_MUNICIPALITY_WARD[municipality];
  if (!byWard) return null;
  const match = Object.entries(byWard).find(([, toles]) => toles.includes(tole));
  return match ? match[0] : null;
}

// Looks up the municipality containing a tole anywhere. Returns null when unknown.
export function findMunicipalityForTole(tole: string): string | null {
  for (const municipality of Object.keys(TOLES_BY_MUNICIPALITY_WARD)) {
    const byWard = TOLES_BY_MUNICIPALITY_WARD[municipality] ?? {};
    if (Object.values(byWard).some((toles) => toles.includes(tole))) return municipality;
  }
  return null;
}
