/**
 * DashboardLiveMap — real-time team location & customer tracking map for the dashboard.
 *
 * Shows:
 * 1. All registered customers/people pins on the map:
 *    - With their profession / business nature icon (emoji + badge)
 *    - Status color-coded:
 *      * Green: Driver completed planned trips OR Collector collected dues (dueAmount <= 0)
 *      * Orange/Yellow: Driver in-progress trip OR collector nearby / partial
 *      * Red: Incomplete / pending trip OR pending dues
 * 2. Active collectors (🚚) and drivers (🛻) broadcasting their real-time GPS locations
 *    from /collection-map and /trip-driver.
 * 3. Real-time proximity calculation:
 *    - When a driver or collector comes within reach (~50m) of a customer pin,
 *      or marks it completed, it dynamically updates / highlights green.
 * 4. Filters & Toggle options:
 *    - View by role (Driver view / Collector view / All)
 *    - Filter by Ward / Status (All / Pending Red / Completed Green)
 *    - Fullscreen & search
 */

import { useEffect, useRef, useState, useMemo, useCallback, useDeferredValue } from "react";
import { useNavigate } from "@tanstack/react-router";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useServerFn } from "@tanstack/react-start";
import {
  DEFAULT_MAP_STYLE,
  applyMapTileStyle,
  type MapStyleKey,
} from "@/lib/map-styles";
import { supabase } from "@/integrations/supabase/client";
import {
  TEAM_LOCATION_CHANNEL,
  useTeamLocationSubscribe,
  type TeamMemberLocation,
  type TeamMemberRole,
} from "@/lib/team-location";
import {
  getTripSessions,
  getTripSessionPoints,
  getLatestTravelledTripPoints,
  getLocalityPhoto,
  type TripSession,
  type TripPoint,
} from "@/lib/workspace.functions";
import { Button } from "@/components/ui/button";
import { money } from "@/components/workspace";
import { SearchSelect } from "@/components/search-select";
import { AnimatedSegmented } from "@/components/animated-segmented";
import { AnimatedSelect } from "@/components/animated-select";
import {
  LocateFixed,
  Radio,
  Users,
  Map as MapIcon,
  Building2,
  Hash,
  MapPin,
  Navigation,
  AlertTriangle,
  Eye,
  EyeOff,
  CheckCircle2,
  Filter,
  Maximize2,
  Minimize2,
  Truck,
  Car,
  Search,
  Check,
  RotateCw,
  Wallet,
  Landmark,
  Radar,
  X,
} from "lucide-react";
import {
  BIRENDRANAGAR_CENTER,
  NEPAL_CENTER,
  getDistanceInMeters,
  formatDistance,
  resolveCustomerLocation,
  matchesLocationFilter,
  resolveToleDisplayMarkers,
  normalizeDistrictName,
  normalizeMunicipalityName,
  normalizeToleMatchKey,
  type ResolvedToleMarker,
} from "@/lib/geo";
import { BIRENDRANAGAR_WARD_10_TOLES, MUNICIPALITIES, SURKHET_DISTRICT } from "@/lib/locations";
import { natureEmoji, natureLabel } from "@/lib/nature";
import { buildToleShape, type ToleShape } from "@/lib/tole-shape";
import { createToleShapeLayer, renderToleShapesAndPinsOnMap } from "@/lib/tole-shape-layer";
import {
  np,
  en,
  tripStatus,
  plannedTripsForPerson,
  getDueMonths,
  mergeOpeningDues,
  indexPaidReceiptsByCustomer,
  getCustomerTotalRate,
  todayBS,
  type Person,
  type PlanItem,
  type TripLogEntry,
  type Receipt,
  type ToleMasterItem,
} from "@/lib/receipt-rules";

/** Role → emoji + color */
const ROLE_META: Record<TeamMemberRole, { emoji: string; color: string; label: string }> = {
  collector: { emoji: "🚚", color: "#2563eb", label: "संकलक" },
  driver: { emoji: "🛻", color: "#7c3aed", label: "चालक" },
  admin: { emoji: "🏢", color: "#059669", label: "प्रशासक" },
  other: { emoji: "👤", color: "#64748b", label: "अन्य" },
};

const tripDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
    : "—";

const tripDurationText = (s: TripSession) => {
  const from = new Date(s.started_at).getTime();
  const to = s.ended_at ? new Date(s.ended_at).getTime() : Date.now();
  const mins = Math.max(0, Math.round((to - from) / 60000));
  return `${Math.floor(mins / 60)} घण्टा ${mins % 60} मिनेट`;
};

interface CustomerMapPin extends Person {
  displayLat: number;
  displayLng: number;
  isApproximateArea: boolean;
  plannedTrips: number;
  doneTrips: number;
  isTripComplete: boolean;
  dueAmount: number;
  dueMonthCount: number;
  engagedMonths: number | null;
  isDuePaid: boolean;
  // Dynamic flags
  isNearCollector: boolean;
  isNearDriver: boolean;
  nearestWorkerDistance?: number | undefined;
}

/** Stable ward:card key shared by list rows and their map markers. */
const homeKeyOf = (h: { ward: string; card: string }) => `${h.ward}:${h.card}`;

/** Whole calendar months between a BS joining date ("YYYY/MM/DD") and today. */
const engagementMonthsSince = (joiningDateBS?: string): number | null => {
  if (!joiningDateBS) return null;
  const parse = (d: string) => {
    const p = en(d)
      .replace(/[^0-9/]/g, "")
      .split("/")
      .map(Number);
    return { y: p[0] || 0, m: p[1] || 0 };
  };
  const from = parse(joiningDateBS);
  const to = parse(todayBS());
  if (!from.y || !to.y || !from.m || !to.m) return null;
  return Math.max(0, to.y * 12 + to.m - (from.y * 12 + from.m));
};

/** Leaflet popup HTML for a home: photo, amount due and engagement months. */
const buildHomePopupHtml = (c: CustomerMapPin, photoUrl?: string | null): string => {
  const emoji = natureEmoji(c.nature) || "👤";
  const photo = photoUrl
    ? `<img src="${photoUrl}" alt="घर फोटो" style="width:54px;height:54px;object-fit:cover;border-radius:8px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3);" />`
    : `<div style="width:54px;height:54px;border-radius:8px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:24px;">🏠</div>`;
  const dueRow = c.isDuePaid
    ? `<div style="display:flex;justify-content:space-between;align-items:center;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:4px 8px;margin-top:6px;">
         <span style="color:#047857;font-weight:700;">बक्यौता</span>
         <b style="color:#047857;">✓ चुक्ता</b>
       </div>`
    : `<div style="display:flex;justify-content:space-between;align-items:center;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:4px 8px;margin-top:6px;">
         <span style="color:#991b1b;">बक्यौता</span>
         <b style="color:#dc2626;">${money(c.dueAmount)}</b>
       </div>`;
  return `
    <div style="min-width:200px;max-width:240px;font-size:12px;line-height:1.4;color:#0f172a;">
      <div style="display:flex;gap:8px;align-items:center;">
        ${photo}
        <div style="min-width:0;">
          <div style="font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${emoji} ${c.name}</div>
          <div style="color:#64748b;font-size:11px;">कार्ड ${c.card} • वडा ${c.ward}</div>
          <div style="color:#64748b;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${c.tole}</div>
        </div>
      </div>
      ${dueRow}
      <div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;margin-top:4px;">
        <span>बाँकी महिना</span><b>${c.dueMonthCount}</b>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;">
        <span>संलग्नता (Engaged)</span><b>${c.engagedMonths !== null ? `${c.engagedMonths} महिना` : "—"}</b>
      </div>
    </div>`;
};

interface Props {
  userId: string | null;
  userName: string;
  people: Person[];
  toles?: ToleMasterItem[];
  trips: TripLogEntry[];
  receipts: Receipt[];
  plans?: PlanItem[];
  selectedWard?: string;
  currentYear?: number;
  currentMonth?: number; // 0-indexed BS month
  onRefresh?: () => void;
}

export function DashboardLiveMap({
  userId,
  userName,
  people = [],
  toles = [],
  trips = [],
  receipts = [],
  plans = [],
  selectedWard,
  currentYear = 2081,
  currentMonth = 0,
  onRefresh,
}: Props) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const teamMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const peopleMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const peopleMarkersMapRef = useRef<Map<string, L.Marker>>(new Map());
  const customerIconBuilderRef = useRef<Map<string, (selected: boolean) => L.DivIcon>>(new Map());
  const prevSelectedKeyRef = useRef<string | null>(null);
  const membersRef = useRef<TeamMemberLocation[]>([]);
  const toleRangesLayerRef = useRef<L.LayerGroup | null>(null);
  const tolePinsLayerRef = useRef<L.LayerGroup | null>(null);
  const activePopupMarkerRef = useRef<L.Marker | null>(null);
  const homePhotoCacheRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const toleShapeLayerRef = useRef<L.LayerGroup | null>(null);
  const lastFittedToleRef = useRef<string>("");
  const tileLayerRef = useRef<L.Layer | null>(null);
  const navigate = useNavigate();

  const [mapReady, setMapReady] = useState(false);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>(DEFAULT_MAP_STYLE);
  const [refreshing, setRefreshing] = useState(false);
  const [members, setMembers] = useState<TeamMemberLocation[]>([]);
  membersRef.current = members;
  const [activeTab, setActiveTab] = useState<"all" | "driver" | "collector">("all");

  // ── Trip history (saved trip sessions per employee) ────────────────────
  const getTripSessionsFn = useServerFn(getTripSessions);
  const getTripSessionPointsFn = useServerFn(getTripSessionPoints);
  const getLocalityPhotoFn = useServerFn(getLocalityPhoto);
  const [tripSessions, setTripSessions] = useState<TripSession[]>([]);
  const [tripSessionsLoaded, setTripSessionsLoaded] = useState(false);
  const [tripHistoryOpen, setTripHistoryOpen] = useState(false);
  const [tripEmployeeFilter, setTripEmployeeFilter] = useState<string>("all");
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [tripTrail, setTripTrail] = useState<TripPoint[]>([]);
  const [tripTrailLoading, setTripTrailLoading] = useState(false);
  const tripTrailLayerRef = useRef<L.LayerGroup | null>(null);
  const lastKnownLayerRef = useRef<L.LayerGroup | null>(null);

  // Poll saved trip sessions every 8s so the LIVE badge and list stay fresh,
  // and show a "last known position" pin for any unfinished trip whose driver
  // dropped off the live presence channel (phone locked / app switched).
  const getLatestTravelledTripPointsFn = useServerFn(getLatestTravelledTripPoints);
  const [lastKnownPoints, setLastKnownPoints] = useState<Record<string, TripPoint | null>>({});

  const pollTripData = useCallback(async () => {
    if (document.hidden) return;
    try {
      const data = await getTripSessionsFn({ data: {} });
      setTripSessions(data.sessions);
      setTripSessionsLoaded(true);
      const latest = await getLatestTravelledTripPointsFn();
      setLastKnownPoints(latest);
    } catch {
      // migration 0039 not applied yet — nothing to show
    }
  }, [getTripSessionsFn, getLatestTravelledTripPointsFn]);

  useEffect(() => {
    void pollTripData();
    const t = setInterval(pollTripData, 8000);
    return () => clearInterval(t);
  }, [pollTripData, userId]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      if (onRefresh) onRefresh();
      await pollTripData();
    } finally {
      setRefreshing(false);
    }
  };

  // Draw last-known-position pins for live trips not currently on presence
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lastKnownLayerRef.current) {
      lastKnownLayerRef.current.clearLayers();
      lastKnownLayerRef.current = null;
    }

    const liveEmployeeIds = new Set(
      members.map((m) => m.employeeId).filter((v): v is string => Boolean(v)),
    );
    const layer = L.layerGroup().addTo(map);
    lastKnownLayerRef.current = layer;
    tripSessions
      .filter((s) => s.status === "active" && !liveEmployeeIds.has(s.employee_id || ""))
      .forEach((s) => {
        const p = lastKnownPoints[s.id];
        if (!p) return;
        L.marker([p.lat, p.lng], {
          icon: L.divIcon({
            className: "",
            html: `<div style="
              position:relative; width:40px; height:40px; border-radius:9999px;
              background:${s.trip_type === "dumping" ? "#d97706" : "#7c3aed"}; color:#fff;
              display:flex; align-items:center; justify-content:center; font-size:17px;
              border:3px solid #ffffff; box-shadow:0 3px 10px rgba(0,0,0,0.4);
            ">🛻
              <div style="
                position:absolute; top:-6px; right:-4px; width:14px; height:14px; border-radius:9999px;
                background:#d97706; border:2px solid #ffffff;"></div>
            </div>`,
            iconSize: [40, 40],
            iconAnchor: [20, 20],
          }),
          zIndexOffset: 2000,
        })
          .bindTooltip(
            `<b>${s.employee_name || "चालक"}${s.trip_type === "dumping" ? " — 🗑️ मल फाल्ने" : " — 🚚 संकलन"}</b><br/>
             <span style="font-size:10px; color:#d97706;">⚠️ अन्तिम थाहा (फोन अफ्लाइन) — ${p.recorded_at ? new Date(p.recorded_at).toLocaleTimeString("en-GB", { hour12: true }) : ""}</span><br/>
             <span style="font-size:9px; color:#64748b;">फोन अनलक हुनेबित्तिकै लाइभ स्थान आउँछ</span>`,
            { direction: "top", offset: [0, -24] },
          )
          .addTo(layer);
      });
    if (layer.getLayers().length === 0) {
      map.removeLayer(layer);
      lastKnownLayerRef.current = null;
    }
  }, [tripSessions, lastKnownPoints, members]);

  // Load saved trip sessions (per-employee trips) once
  useEffect(() => {
    if (!userId || tripSessionsLoaded) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await getTripSessionsFn({ data: {} });
        if (!cancelled) {
          setTripSessions(data.sessions);
          setTripSessionsLoaded(true);
        }
      } catch {
        // migration 0039 not applied yet — nothing to show
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, tripSessionsLoaded]);

  // Load the selected trip's GPS points and draw the green start marker +
  // red dotted travelled path on the map
  const showTripOnMap = async (session: TripSession) => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedTripId === session.id) {
      // Toggle off
      tripTrailLayerRef.current?.clearLayers();
      tripTrailLayerRef.current = null;
      setSelectedTripId(null);
      setTripTrail([]);
      return;
    }
    setSelectedTripId(session.id);
    setTripTrailLoading(true);
    try {
      const rawPoints = await getTripSessionPointsFn({ data: { session_id: session.id } });
      // Filter out coarse cell-tower/IP fixes (>120m accuracy) and impossible-speed GPS spikes
      const accuratePoints = rawPoints.filter((p) => p.accuracy == null || p.accuracy <= 120);
      const basePoints = accuratePoints.length > 0 ? accuratePoints : rawPoints;
      const points: typeof rawPoints = [];
      for (const p of basePoints) {
        const prev = points[points.length - 1];
        if (!prev) {
          points.push(p);
          continue;
        }
        const dist = getDistanceInMeters(prev.lat, prev.lng, p.lat, p.lng);
        const dtSec = Math.max(
          1,
          (new Date(p.recorded_at).getTime() - new Date(prev.recorded_at).getTime()) / 1000,
        );
        const speedKmh = (dist / dtSec) * 3.6;
        if (dist > 400 && speedKmh > 140) {
          continue; // skip impossible GPS jump
        }
        points.push(p);
      }
      setTripTrail(points);
      if (tripTrailLayerRef.current) {
        tripTrailLayerRef.current.clearLayers();
      }
      const layer = L.layerGroup().addTo(map);
      tripTrailLayerRef.current = layer;

      const start = points[0];
      if (points.length > 0 && start) {
        // Trip start point (green flag pin)
        L.marker([start.lat, start.lng], {
          icon: L.divIcon({
            className: "",
            html: `<div style="
              display:flex; align-items:center; justify-content:center;
              width:30px; height:30px; border-radius:9999px;
              background:#059669; color:#fff; font-size:15px;
              border:3px solid #ffffff; box-shadow:0 3px 10px rgba(5,150,105,0.5);
            ">🚩</div>`,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          }),
          zIndexOffset: 3000,
        })
          .bindTooltip(
            `<b>ट्रिप सुरु.${new Date(session.started_at).toLocaleString("en-GB", { hour12: true })}</b>`,
            { direction: "top", offset: [0, -20] },
          )
          .addTo(layer);

        // Travelled path: red dot-dot-dot dotted line + small red dots
        const line = L.polyline(
          points.map((p) => [p.lat, p.lng] as [number, number]),
          { color: "#dc2626", weight: 3, opacity: 0.95, dashArray: "1 8", lineCap: "round" },
        ).addTo(layer);
        for (let i = 1; i < points.length; i += 3) {
          const p = points[i];
          if (!p) continue;
          L.circleMarker([p.lat, p.lng], {
            radius: 3,
            color: "#dc2626",
            weight: 1,
            fillColor: "#dc2626",
            fillOpacity: 0.85,
          }).addTo(layer);
        }
        line.bindTooltip(
          `<b>${session.employee_name || "चालक"}</b> — ${session.trip_type === "dumping" ? "🗑️ मल फाल्ने" : "🚚 संकलन"} ट्रिप ट्रयाक (${points.length} बिन्दु)`,
          { direction: "center" },
        );
        map.fitBounds(line.getBounds(), { padding: [60, 60], maxZoom: 17 });
      }
    } catch {
      // points not available
    } finally {
      setTripTrailLoading(false);
    }
  };

  // Clear trail when leaving fullscreen/unmount
  useEffect(() => {
    return () => {
      tripTrailLayerRef.current?.clearLayers();
      tripTrailLayerRef.current = null;
    };
  }, []);

  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "done">("all");
  const [districtQuery, setDistrictQuery] = useState<string>("");
  const [municipalityQuery, setMunicipalityQuery] = useState<string>("");
  const [wardQuery, setWardQuery] = useState<string>(
    selectedWard && selectedWard !== "all" ? selectedWard : "",
  );
  const [toleQuery, setToleQuery] = useState<string>("");
  const [toleDropdownOpen, setToleDropdownOpen] = useState(false);
  const [toleHighlight, setToleHighlight] = useState(0);
  const toleComboRef = useRef<HTMLDivElement>(null);
  const toleListRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [withPeople, setWithPeople] = useState<boolean>(true);
  const [showTolesOnMap, setShowTolesOnMap] = useState<boolean>(true);
  const [selectedPerson, setSelectedPerson] = useState<CustomerMapPin | null>(null);
  const [selectedTolePin, setSelectedTolePin] = useState<ResolvedToleMarker | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [legendOpenLeft, setLegendOpenLeft] = useState(false);

  // Registered toles (falls back to official Ward 10 dataset when toles table has no rows yet)
  const registeredToles = useMemo<ToleMasterItem[]>(() => {
    if (toles && toles.length > 0) return toles;
    return BIRENDRANAGAR_WARD_10_TOLES.map((t, idx) => ({
      id: `default-w10-${idx}`,
      district: SURKHET_DISTRICT,
      municipality: "वीरेन्द्रनगर नगरपालिका",
      ward: "10",
      tole: t.tole,
      chairperson: t.chairperson,
      phone: t.phone,
      latitude: t.latitude,
      longitude: t.longitude,
      remarks: t.remarks,
      is_active: true,
    }));
  }, [toles]);

  // ── Tole panel hide/show (persisted) + scroll-driven home popup ────────
  const [tolePanelHidden, setTolePanelHidden] = useState(() => {
    try {
      return sessionStorage.getItem("hami_dash_tole_panel_v1") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("hami_dash_tole_panel_v1", tolePanelHidden ? "1" : "0");
    } catch {
      // private mode — state just won't persist
    }
  }, [tolePanelHidden]);
  // ward:card of the home whose popup is open (follows list scroll / hover)
  const [activeHomeKey, setActiveHomeKey] = useState<string | null>(null);
  // Bumped whenever markers are rebuilt so an open popup re-attaches to the fresh marker
  const [markersVersion, setMarkersVersion] = useState(0);

  // Datalist autocomplete suggestions for open search boxes
  const districtOptions = useMemo(() => {
    const s = new Set<string>([SURKHET_DISTRICT]);
    registeredToles.forEach((t) => {
      if (t.district?.trim()) s.add(normalizeDistrictName(t.district) || t.district.trim());
    });
    people.forEach((p) => {
      if (p.district?.trim()) s.add(normalizeDistrictName(p.district) || p.district.trim());
    });
    return Array.from(s).sort();
  }, [registeredToles, people]);

  const municipalityOptions = useMemo(() => {
    const s = new Set<string>(MUNICIPALITIES.map((m) => m.name));
    registeredToles.forEach((t) => {
      if (t.municipality?.trim()) {
        s.add(normalizeMunicipalityName(t.municipality) || t.municipality.trim());
      }
    });
    return Array.from(s).sort();
  }, [registeredToles]);

  const toleSuggestionOptions = useMemo(() => {
    const locFilter = { district: districtQuery, municipality: municipalityQuery, ward: wardQuery };
    const items = new Map<
      string,
      { value: string; landmark: string; ward: string; customerCount: number }
    >();
    const addItem = (value: string, landmark: string, ward: string) => {
      const key = value.trim().toLowerCase();
      if (!key) return;
      const existing = items.get(key);
      if (existing) {
        if (!existing.landmark && landmark) existing.landmark = landmark;
        if (!existing.ward && ward) existing.ward = ward;
        return;
      }
      items.set(key, { value: value.trim(), landmark, ward, customerCount: 0 });
    };
    const src = registeredToles.filter(
      (t) => t.is_active !== false && matchesLocationFilter(t, locFilter),
    );
    src.forEach((t) => {
      if (t.tole?.trim()) addItem(t.tole, t.landmark?.trim() || "", t.ward || "");
      if (t.landmark?.trim()) addItem(t.landmark, "", t.ward || "");
    });
    people
      .filter((p) =>
        matchesLocationFilter(
          {
            district: p.district || SURKHET_DISTRICT,
            municipality: p.municipality || "वीरेन्द्रनगर नगरपालिका",
            ward: p.ward,
            tole: p.tole,
          },
          locFilter,
        ),
      )
      .forEach((p) => {
        if (p.tole?.trim() && p.tole !== "अज्ञात") addItem(p.tole, "", p.ward || "");
      });
    const counts = new Map<string, number>();
    people.forEach((p) => {
      const key = (p.tole || "").trim().toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return Array.from(items.values())
      .map((item) => ({ ...item, customerCount: counts.get(item.value.toLowerCase()) ?? 0 }))
      .sort((a, b) => a.value.localeCompare(b.value, "ne"));
  }, [registeredToles, people, districtQuery, municipalityQuery, wardQuery]);

  const filteredToleSuggestions = useMemo(() => {
    const q = toleQuery.trim().toLowerCase();
    const qKey = normalizeToleMatchKey(toleQuery);
    const matches = q
      ? toleSuggestionOptions.filter((item) => {
          const hay = `${item.value} ${item.landmark}`.toLowerCase();
          const key = normalizeToleMatchKey(item.value);
          const landmarkKey = normalizeToleMatchKey(item.landmark);
          return (
            hay.includes(q) ||
            (qKey.length >= 2 && (key.includes(qKey) || landmarkKey.includes(qKey)))
          );
        })
      : toleSuggestionOptions;
    return matches;
  }, [toleSuggestionOptions, toleQuery]);

  useEffect(() => {
    setToleHighlight((i) => Math.min(i, Math.max(0, filteredToleSuggestions.length - 1)));
  }, [filteredToleSuggestions.length]);

  useEffect(() => {
    if (!toleDropdownOpen) return;
    const active = toleListRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [toleHighlight, toleDropdownOpen]);

  useEffect(() => {
    if (!toleDropdownOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (toleComboRef.current && !toleComboRef.current.contains(e.target as Node)) {
        setToleDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [toleDropdownOpen]);

  // Precompute dues, trips, and GPS coordinates ONCE when workspace data changes (O(M + N), not O(N*M))
  const baseCustomerPins = useMemo(() => {
    const tripCounts = new Map<string, number>();
    for (const t of trips) {
      if (t.fiscal_year === currentYear && t.month === currentMonth) {
        const k = `${t.ward}:${t.card}`;
        tripCounts.set(k, (tripCounts.get(k) ?? 0) + 1);
      }
    }

    const paidIndex = indexPaidReceiptsByCustomer(receipts);
    const today = todayBS();
    const activePlans = plans;

    return people.map((p) => {
      const loc = resolveCustomerLocation(p);
      const k = `${p.ward}:${p.card}`;
      const doneTrips = tripCounts.get(k) ?? 0;
      const plannedTrips = plannedTripsForPerson(p, activePlans);
      const isTripComplete = doneTrips >= plannedTrips;

      const customerPaidSet =
        paidIndex.get(`${p.ward}:${(p.card || "").toLowerCase()}`) ?? new Set<string>();
      const autoDues = p.joining_date ? getDueMonths(p.joining_date, customerPaidSet, today) : [];
      const dueMonths = mergeOpeningDues(autoDues, p.opening_dues, customerPaidSet);
      const monthlyFee = getCustomerTotalRate(p, activePlans);
      const dueAmount = dueMonths.reduce((s, dm) => s + (dm.amount ?? monthlyFee), 0);
      const isDuePaid = dueAmount <= 0;

      return {
        ...p,
        displayLat: loc.lat,
        displayLng: loc.lng,
        isApproximateArea: loc.isApproximateArea,
        plannedTrips,
        doneTrips,
        isTripComplete,
        dueAmount,
        dueMonthCount: dueMonths.length,
        engagedMonths: engagementMonthsSince(p.joining_date),
        isDuePaid,
      };
    });
  }, [people, trips, receipts, plans, currentYear, currentMonth]);

  // All registered Tole pins & People-Master shapes computed once per dataset change
  const allTolePins = useMemo(
    () => resolveToleDisplayMarkers(registeredToles, baseCustomerPins),
    [registeredToles, baseCustomerPins],
  );

  // Filtered Registered Toles (for GPS markers & range rings)
  const filteredRegisteredToles = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return registeredToles.filter((t) => {
      if (t.is_active === false) return false;
      if (
        !matchesLocationFilter(t, {
          district: districtQuery,
          municipality: municipalityQuery,
          ward: wardQuery,
          tole: toleQuery,
        })
      ) {
        return false;
      }
      if (q) {
        const pool =
          `${t.tole} ${t.landmark || ""} ${t.chairperson || ""} ${t.phone || ""} ${t.district} ${t.municipality} ${t.ward}`.toLowerCase();
        if (!pool.includes(q)) return false;
      }
      return true;
    });
  }, [registeredToles, districtQuery, municipalityQuery, wardQuery, toleQuery, deferredSearch]);

  const filteredTolePins = useMemo(() => {
    const allowedIds = new Set(filteredRegisteredToles.map((t) => t.id));
    return allTolePins.filter((pin) => allowedIds.has(pin.tole.id));
  }, [allTolePins, filteredRegisteredToles]);

  const chooseToleSuggestion = useCallback(
    (value: string) => {
      const q = value.trim().toLowerCase();
      const picked =
        filteredTolePins.find(
          (pin) =>
            pin.tole.tole.trim().toLowerCase() === q ||
            (pin.tole.landmark || "").trim().toLowerCase() === q,
        ) ||
        filteredTolePins.find(
          (pin) =>
            pin.tole.tole.toLowerCase().includes(q) ||
            (pin.tole.landmark || "").toLowerCase().includes(q),
        ) ||
        null;
      setToleQuery(value);
      setToleDropdownOpen(false);
      setSelectedPerson(null);
      if (!picked) return;
      setSelectedTolePin(picked);
      setShowTolesOnMap(true);
      const map = mapRef.current;
      if (!map) return;
      if (picked.shape && picked.shape.points.length > 0) {
        map.fitBounds(L.latLngBounds(picked.shape.points), {
          padding: [55, 55],
          maxZoom: 17,
        });
      } else {
        map.flyTo([picked.trueLat, picked.trueLng], 15.5, { duration: 0.7 });
      }
    },
    [filteredTolePins],
  );

  // Proximity threshold to consider driver/collector "reaching that place" (meters)
  const REACHED_THRESHOLD_METERS = 75;

  const locationCustomers = useMemo(() => {
    return baseCustomerPins.filter((p) =>
      matchesLocationFilter(
        {
          district: p.district || SURKHET_DISTRICT,
          municipality: p.municipality || "वीरेन्द्रनगर नगरपालिका",
          ward: p.ward,
          tole: p.tole,
        },
        {
          district: districtQuery,
          municipality: municipalityQuery,
          ward: wardQuery,
          tole: toleQuery,
        },
      ),
    );
  }, [baseCustomerPins, districtQuery, municipalityQuery, wardQuery, toleQuery]);

  // 1. Lightweight proximity enrichment on filtered locations only (no receipt/due recomputation)
  const customersWithStatus: CustomerMapPin[] = useMemo(() => {
    if (members.length === 0) {
      return locationCustomers.map((c) => ({
        ...c,
        isNearCollector: false,
        isNearDriver: false,
        nearestWorkerDistance: undefined,
      }));
    }

    return locationCustomers.map((c) => {
      let isNearCollector = false;
      let isNearDriver = false;
      let minDistance: number | undefined = undefined;

      for (const m of members) {
        const dist = getDistanceInMeters(m.lat, m.lng, c.displayLat, c.displayLng);
        if (minDistance === undefined || dist < minDistance) {
          minDistance = dist;
        }
        if (dist <= REACHED_THRESHOLD_METERS) {
          if (m.role === "collector") isNearCollector = true;
          if (m.role === "driver") isNearDriver = true;
        }
      }

      return {
        ...c,
        isNearCollector,
        isNearDriver,
        nearestWorkerDistance: minDistance,
      };
    });
  }, [locationCustomers, members]);

  // Filtered customers for map display
  const filteredCustomers = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return customersWithStatus.filter((c) => {
      // Role-based status evaluation:
      // In Driver view: check trip progress
      // In Collector view: check dues payment
      // In All view: green if either trip complete OR dues paid OR worker reached
      const isGreen =
        activeTab === "driver"
          ? c.isTripComplete || c.isNearDriver
          : activeTab === "collector"
            ? c.isDuePaid || c.isNearCollector
            : c.isTripComplete || c.isDuePaid || c.isNearDriver || c.isNearCollector;

      if (filterStatus === "done" && !isGreen) return false;
      if (filterStatus === "pending" && isGreen) return false;

      if (q) {
        const matches =
          c.name.toLowerCase().includes(q) ||
          c.card.toLowerCase().includes(q) ||
          c.tole.toLowerCase().includes(q) ||
          (c.district && c.district.toLowerCase().includes(q)) ||
          (c.municipality && c.municipality.toLowerCase().includes(q)) ||
          c.ward.toLowerCase().includes(q) ||
          (c.nature && c.nature.toLowerCase().includes(q)) ||
          (c.phone && c.phone.includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [customersWithStatus, activeTab, filterStatus, deferredSearch]);

  // Distinct customer tole selected (via toleQuery narrowing to 1 tole or selected Tole pin)
  const activeShapeToleLabel = useMemo(() => {
    if (selectedTolePin) return selectedTolePin.tole.tole;
    if (!toleQuery.trim()) return "";
    const distinct = new Set(customersWithStatus.map((c) => c.tole.trim()).filter(Boolean));
    if (distinct.size === 1) return Array.from(distinct)[0] || "";
    const exactReg = filteredRegisteredToles.find(
      (t) => t.tole.trim().toLowerCase() === toleQuery.trim().toLowerCase(),
    );
    return exactReg
      ? exactReg.tole
      : filteredRegisteredToles.length === 1
        ? filteredRegisteredToles[0]!.tole
        : "";
  }, [selectedTolePin, toleQuery, customersWithStatus, filteredRegisteredToles]);

  // Homes inside the selected tole — source of the accurate tole shape (real GPS homes only).
  const toleShape: ToleShape | null = useMemo(() => {
    if (!withPeople || !activeShapeToleLabel) return null;
    const shapeHomes = selectedTolePin
      ? customersWithStatus.filter((c) => c.tole.trim() === selectedTolePin.tole.tole.trim())
      : customersWithStatus;
    const realGpsHomes = shapeHomes.filter((c) => !c.isApproximateArea);
    if (realGpsHomes.length === 0) return null;
    const shape = buildToleShape(
      realGpsHomes.map((c) => ({
        card: c.card,
        ward: c.ward,
        name: c.name,
        lat: c.displayLat,
        lng: c.displayLng,
        dueAmount: c.dueAmount,
      })),
    );
    const totalDue = shapeHomes.reduce(
      (sum, c) => sum + (Number.isFinite(c.dueAmount) ? c.dueAmount : 0),
      0,
    );
    const topHomes = shapeHomes
      .filter((c) => c.dueAmount > 0)
      .sort((a, b) => b.dueAmount - a.dueAmount)
      .slice(0, 10)
      .map((c) => ({
        card: c.card,
        ward: c.ward,
        name: c.name,
        lat: c.displayLat,
        lng: c.displayLng,
        dueAmount: c.dueAmount,
      }));
    return { ...shape, totalDue, topHomes };
  }, [withPeople, activeShapeToleLabel, selectedTolePin, customersWithStatus]);

  // 2. Leaflet map initialization
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: NEPAL_CENTER,
      zoom: 7,
      minZoom: 2,
      preferCanvas: true,
      maxBounds: [
        [180, -Infinity],
        [-180, Infinity],
      ],
      maxBoundsViscosity: 1,
      zoomControl: false,
      attributionControl: false,
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);

    toleRangesLayerRef.current = L.layerGroup().addTo(map);
    peopleMarkersLayerRef.current = L.layerGroup().addTo(map);
    tolePinsLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setMapReady(true);

    setTimeout(() => {
      if (mapRef.current) {
        mapRef.current.invalidateSize();
        mapRef.current.flyTo(BIRENDRANAGAR_CENTER, 14, { duration: 1.5 });
      }
    }, 400);

    return () => {
      setMapReady(false);
      toleShapeLayerRef.current = null;
      toleRangesLayerRef.current = null;
      tolePinsLayerRef.current = null;
      lastFittedToleRef.current = "";
      if (tileLayerRef.current) {
        tileLayerRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // 2b. Map tile layer management (raster default; MapLibre GL lazy-loaded only on vector)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    return applyMapTileStyle({ L, map, styleKey: mapStyle, tileLayerRef });
  }, [mapReady, mapStyle]);

  // 3. Render and update team members (Collectors & Drivers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const liveIds = new Set(members.map((m) => m.id || `${m.userId}:${m.role}`));
    for (const [id, marker] of teamMarkersRef.current) {
      if (!liveIds.has(id)) {
        map.removeLayer(marker);
        teamMarkersRef.current.delete(id);
      }
    }

    members.forEach((m) => {
      const meta = ROLE_META[m.role] ?? ROLE_META.other;
      const markerId = m.id || `${m.userId}:${m.role}`;
      const stale = Date.now() - m.updatedAt > 90_000;
      const displayName = m.designation ? `${m.name} (${m.designation})` : m.name;

      const icon = L.divIcon({
        className: "team-member-icon",
        html: `
          <div style="position:relative; width:30px; height:30px; cursor:pointer;">
            ${
              !stale
                ? `<div style="position:absolute; inset:-4px; border-radius:9999px; background:${meta.color}; opacity:0.25; animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></div>`
                : ""
            }
            <div style="
              width:30px; height:30px; border-radius:9999px;
              background:${stale ? "#94a3b8" : meta.color};
              border:2px solid #ffffff;
              box-shadow:0 3px 10px rgba(0,0,0,0.35);
              display:flex; align-items:center; justify-content:center;
              font-size:14px;
            ">${meta.emoji}</div>
            <div style="
              position:absolute; bottom:-17px; left:50%; transform:translateX(-50%);
              background:${stale ? "#64748b" : meta.color}; color:#ffffff;
              font-size:9px; font-weight:800; padding:1px 5px; border-radius:4px;
              white-space:nowrap; box-shadow:0 2px 5px rgba(0,0,0,0.3); max-width:120px; overflow:hidden; text-overflow:ellipsis;
            ">${displayName}</div>
          </div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const tooltipContent = `<b>${m.name}</b>${m.designation ? ` (${m.designation})` : ` (${meta.label})`}<br/>
        ${
          m.tripType
            ? `<span style="font-size:10px;font-weight:800;color:#ffffff;background:${m.tripType === "dumping" ? "#d97706" : "#2563eb"};padding:1px 6px;border-radius:3px;">
                ${m.tripType === "dumping" ? "🗑️ मल फाल्ने ट्रिप (Dumping)" : "🚚 संकलन ट्रिप (Collection)"}
               </span><br/>`
            : ""
        }
        <span style="font-size:10px;color:${stale ? "#d97706" : "#059669"};">
          ${stale ? "⚠️ पुरानो स्थान" : "🟢 लाइभ GPS सक्रिय"}</span>`;

      const existing = teamMarkersRef.current.get(markerId);
      if (existing) {
        existing.setLatLng([m.lat, m.lng]);
        existing.setIcon(icon);
        existing.setTooltipContent(tooltipContent);
      } else {
        const marker = L.marker([m.lat, m.lng], { icon, zIndexOffset: 2500 })
          .addTo(map)
          .bindTooltip(tooltipContent, { direction: "top", offset: [0, -26] });
        teamMarkersRef.current.set(markerId, marker);
      }
    });
  }, [members, userId]);

  // Resolve a home's locality photo once per ward:card (cached promise).
  const getHomePhoto = useCallback(
    (c: CustomerMapPin): Promise<string | null> => {
      const key = homeKeyOf(c);
      let pending = homePhotoCacheRef.current.get(key);
      if (!pending) {
        pending = (async () => {
          const v = (c.locality_photo || "").trim();
          if (!v) return null;
          if (!v.startsWith("locality:")) return v;
          const [, ward, card] = v.split(":");
          if (!ward || !card) return null;
          try {
            const url = await getLocalityPhotoFn({ data: { ward, card } });
            return url || null;
          } catch {
            return null;
          }
        })();
        homePhotoCacheRef.current.set(key, pending);
      }
      return pending;
    },
    [getLocalityPhotoFn],
  );

  // Clear customer pins immediately when toggled off
  useEffect(() => {
    if (!withPeople) {
      setSelectedPerson(null);
      setActiveHomeKey(null);
    }
  }, [withPeople]);

  // 3b. Render Registered Toles, accurate People-Master shapes & Landmarks GPS pins
  useEffect(() => {
    const map = mapRef.current;
    const rangeLayer = toleRangesLayerRef.current;
    const pinLayer = tolePinsLayerRef.current;
    if (!map || !rangeLayer || !pinLayer || !mapReady) return;

    if (!showTolesOnMap) {
      rangeLayer.clearLayers();
      pinLayer.clearLayers();
      return;
    }

    renderToleShapesAndPinsOnMap({
      map,
      shapeLayer: rangeLayer,
      pinLayer,
      pins: filteredTolePins,
      selectedToleId: selectedTolePin?.tole.id,
      onSelectTole: (pin) => {
        setSelectedPerson(null);
        setSelectedTolePin(pin);
      },
    });
  }, [mapReady, showTolesOnMap, filteredTolePins, selectedTolePin]);

  // 4. Render customer pins with profession, turning GREEN on task reach / completion
  useEffect(() => {
    const map = mapRef.current;
    const layer = peopleMarkersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    peopleMarkersMapRef.current.clear();
    customerIconBuilderRef.current.clear();

    if (!withPeople) {
      prevSelectedKeyRef.current = null;
      setMarkersVersion((v) => v + 1);
      return;
    }

    const activeSelKey = selectedPerson ? homeKeyOf(selectedPerson) : null;
    prevSelectedKeyRef.current = activeSelKey;

    filteredCustomers.forEach((c) => {
      const emoji = natureEmoji(c.nature) || "👤";
      const key = homeKeyOf(c);
      const isSelected = activeSelKey === key;

      let isGreen = false;
      let statusText = "";

      if (activeTab === "driver") {
        isGreen = c.isTripComplete || c.isNearDriver;
        statusText = c.isNearDriver
          ? "चालक पुग्यो (Reached)"
          : c.isTripComplete
            ? "ट्रिप पूरा (Done)"
            : `ट्रिप बाँकी (${c.doneTrips}/${c.plannedTrips})`;
      } else if (activeTab === "collector") {
        isGreen = c.isDuePaid || c.isNearCollector;
        statusText = c.isNearCollector
          ? "संकलक पुग्यो (Reached)"
          : c.isDuePaid
            ? "चुक्ता (Paid)"
            : `बाँकी: रु. ${c.dueAmount.toLocaleString("en-IN")}`;
      } else {
        isGreen = c.isTripComplete || c.isDuePaid || c.isNearDriver || c.isNearCollector;
        if (c.isNearDriver || c.isNearCollector) {
          statusText = "टोली पुग्यो (Team Reached)";
        } else if (c.isTripComplete && c.isDuePaid) {
          statusText = "सबै पूरा (Completed)";
        } else if (c.isTripComplete) {
          statusText = "ट्रिप पूरा";
        } else if (c.isDuePaid) {
          statusText = "रकम चुक्ता";
        } else {
          statusText = "बाँकी (Pending)";
        }
      }

      const isHomeUnavailable = c.home_available === false;
      const bgColor = isHomeUnavailable ? "#8b5cf6" : isGreen ? "#10b981" : "#ef4444";
      const displayStatusText = isHomeUnavailable ? "घरमा नभेटिएको (Pending Details)" : statusText;
      const baseSize = isGreen ? 18 : 22;

      const buildIcon = (sel: boolean) => {
        const size = sel ? 26 : baseSize;
        const zIndex = sel ? 2000 : isGreen ? 200 : 500;
        return L.divIcon({
          className: "customer-person-pin",
          html: `
            <div style="position: relative; width: ${size}px; height: ${size}px; cursor: pointer; z-index: ${zIndex};">
              ${
                sel
                  ? `<div style="position: absolute; inset: -4px; border-radius: 9999px; background-color: ${bgColor}; opacity: 0.35; animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>`
                  : ""
              }
              <div style="
                width: ${size}px; height: ${size}px; border-radius: 9999px;
                background-color: ${bgColor};
                border: ${sel ? "2.5px solid #1d4ed8" : c.isApproximateArea ? "2px dashed #fbbf24" : "2px solid #ffffff"};
                box-shadow: 0 3px 8px rgba(0,0,0,0.35);
                display: flex; align-items: center; justify-content: center;
                font-size: ${size >= 24 ? "12px" : "10px"};
                color: #ffffff;
              ">
                ${emoji}
              </div>
              ${
                isGreen
                  ? `<span style="position: absolute; bottom: -2px; right: -2px; display: flex; align-items: center; justify-content: center; width: 11px; height: 11px; background: #047857; color: #ffffff; border: 1.5px solid #ffffff; border-radius: 9999px; font-size: 7px; font-weight: 900;">✓</span>`
                  : ""
              }
              ${
                c.isApproximateArea
                  ? `<div style="position: absolute; top: -13px; left: 50%; transform: translateX(-50%); background-color: #78350f; color: #fef3c7; font-size: 7px; font-weight: bold; padding: 1px 3px; border-radius: 3px; white-space: nowrap;">वडा ${c.ward}</div>`
                  : ""
              }
            </div>
          `,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      };

      customerIconBuilderRef.current.set(key, buildIcon);
      const marker = L.marker([c.displayLat, c.displayLng], {
        icon: buildIcon(isSelected),
        zIndexOffset: isSelected ? 2000 : 0,
      });
      marker.on("click", () => {
        setSelectedTolePin(null);
        setSelectedPerson(c);
        if (mapRef.current) {
          const nextZoom = Math.min(19, Math.max(mapRef.current.getZoom() + 1, 18));
          mapRef.current.flyTo([c.displayLat, c.displayLng], nextZoom, { duration: 0.7 });
        }
      });

      marker.bindTooltip(
        () =>
          `<b>${emoji} ${c.name}</b> (कार्ड: ${c.card})<br/>
           💼 पेसा/व्यवसाय: <b>${natureLabel(c.nature) || "घरायसी / अन्य"}</b><br/>
           वडा ${c.ward}, ${c.tole}${c.isApproximateArea ? ' <span style="color:#d97706;font-weight:bold;">(वडा क्षेत्र)</span>' : ""}<br/>
           <span style="color:${isHomeUnavailable ? "#7c3aed" : isGreen ? "#059669" : "#dc2626"}; font-weight:bold;">
             ${isHomeUnavailable ? "🟣 " : isGreen ? "🟢 " : "🔴 "}${displayStatusText}
           </span>
           ${
             c.nearestWorkerDistance !== undefined
               ? `<br/><span style="color:#2563eb;font-size:10px;">📍 नजिकको सवारी: ${formatDistance(c.nearestWorkerDistance)}</span>`
               : ""
           }`,
        { direction: "top", offset: [0, -baseSize / 2 - 4] },
      );

      marker.bindPopup(() => buildHomePopupHtml(c));
      marker.on("popupopen", () => {
        if (!c.locality_photo) return;
        void getHomePhoto(c).then((url) => {
          if (marker.isPopupOpen()) marker.setPopupContent(buildHomePopupHtml(c, url));
        });
      });

      peopleMarkersMapRef.current.set(key, marker);
      layer.addLayer(marker);
    });

    setMarkersVersion((v) => v + 1);
    // selectedPerson & getHomePhoto are read intentionally so clicking a pin only updates 2 markers in O(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, filteredCustomers, activeTab, withPeople]);

  // O(1) selection ring update — avoids rebuilding 1,275+ Leaflet markers on every pin tap
  useEffect(() => {
    const nextKey = selectedPerson ? homeKeyOf(selectedPerson) : null;
    const prevKey = prevSelectedKeyRef.current;
    if (prevKey === nextKey) return;

    if (prevKey) {
      const prevMarker = peopleMarkersMapRef.current.get(prevKey);
      const prevBuild = customerIconBuilderRef.current.get(prevKey);
      if (prevMarker && prevBuild) {
        prevMarker.setIcon(prevBuild(false));
        prevMarker.setZIndexOffset(0);
      }
    }
    if (nextKey) {
      const nextMarker = peopleMarkersMapRef.current.get(nextKey);
      const nextBuild = customerIconBuilderRef.current.get(nextKey);
      if (nextMarker && nextBuild) {
        nextMarker.setIcon(nextBuild(true));
        nextMarker.setZIndexOffset(2000);
      }
    }
    prevSelectedKeyRef.current = nextKey;
  }, [selectedPerson]);

  // 4a. Scroll/hover-driven popup: as the user moves through the top-10 dues
  // list, open the matching home's popup (photo, amount due, engagement months).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const closeActive = () => {
      activePopupMarkerRef.current?.closePopup();
      activePopupMarkerRef.current = null;
    };
    if (!activeHomeKey || !toleShape || tolePanelHidden) {
      closeActive();
      return;
    }
    const marker = peopleMarkersMapRef.current.get(activeHomeKey);
    if (!marker) {
      closeActive();
      return;
    }
    if (activePopupMarkerRef.current && activePopupMarkerRef.current !== marker) {
      activePopupMarkerRef.current.closePopup();
    }
    marker.openPopup();
    activePopupMarkerRef.current = marker;

    // The tole panel overlays the top-left corner — pan the pin clear of it so
    // the popup stays visible while the list scrolls underneath the cursor.
    const cp = map.latLngToContainerPoint(marker.getLatLng());
    const size = map.getSize();
    if (cp.x < 270 && cp.y < size.y * 0.9) {
      map.panBy([275 - cp.x, 0], { animate: true, duration: 0.35 });
    }
  }, [activeHomeKey, markersVersion, toleShape, tolePanelHidden]);

  // Clear the active popup when the selected tole changes.
  useEffect(() => {
    setActiveHomeKey(null);
  }, [toleQuery, wardQuery]);

  // 4b. Selected tole shape: blue house-to-house chain, hull outline and the
  // amount-to-collect tag popping out of the middle of the shape.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (toleShapeLayerRef.current) {
      map.removeLayer(toleShapeLayerRef.current);
      toleShapeLayerRef.current = null;
    }

    if (!toleShape) {
      lastFittedToleRef.current = "";
      return;
    }

    toleShapeLayerRef.current = createToleShapeLayer(map, toleShape, {
      amountText: `संकलन बाँकी ${money(toleShape.totalDue)}`,
    });

    // Fit the view once per tole selection so unrelated re-renders don't
    // keep dragging the map around.
    const fitKey = `${wardQuery}:${activeShapeToleLabel}`;
    if (lastFittedToleRef.current !== fitKey && toleShape.points.length > 0) {
      lastFittedToleRef.current = fitKey;
      map.fitBounds(L.latLngBounds(toleShape.points), {
        padding: [60, 60],
        maxZoom: 16,
      });
    }
  }, [toleShape, wardQuery, activeShapeToleLabel, mapReady]);

  // 5. Subscribe to Supabase Realtime channel for live team members
  useTeamLocationSubscribe(userId ?? null, setMembers);

  // Fullscreen toggle handler
  // Keep map size and tiles updated across fullscreen changes
  useEffect(() => {
    const handleFsChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      setIsFullscreen(isFs);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const timers = [
      setTimeout(() => map.invalidateSize({ animate: false }), 50),
      setTimeout(() => map.invalidateSize({ animate: false }), 150),
      setTimeout(() => map.invalidateSize({ animate: false }), 300),
      setTimeout(() => map.invalidateSize({ animate: false }), 600),
    ];
    return () => timers.forEach(clearTimeout);
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    const el = mapWrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    } else if (el.requestFullscreen) {
      void el
        .requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch(() => setIsFullscreen(true));
    } else {
      setIsFullscreen(!isFullscreen);
    }
    if (mapRef.current) setTimeout(() => mapRef.current!.invalidateSize(), 300);
  };

  const totalPeopleCount = customersWithStatus.length;
  const greenCount = customersWithStatus.filter((c) =>
    activeTab === "driver"
      ? c.isTripComplete || c.isNearDriver
      : activeTab === "collector"
        ? c.isDuePaid || c.isNearCollector
        : c.isTripComplete || c.isDuePaid || c.isNearDriver || c.isNearCollector,
  ).length;
  const pendingCount = totalPeopleCount - greenCount;

  const collectorCount = members.filter((m) => m.role === "collector").length;
  const driverCount = members.filter((m) => m.role === "driver").length;

  return (
    <div
      ref={mapWrapperRef}
      className={`rounded-xl border bg-card shadow-xs overflow-hidden transition-all ${
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col rounded-none border-none h-screen w-screen"
          : ""
      }`}
    >
      {/* ── Top Header & Tab Controls ── */}
      <div
        className={`relative z-30 flex flex-wrap items-center justify-between gap-3 border-b bg-card/95 px-4 py-3 backdrop-blur transition-colors supports-[backdrop-filter]:bg-card/85 ${isFullscreen ? "shrink-0" : ""}`}
      >
        <div className="flex items-center gap-2">
          <Radio className="size-4 text-success animate-pulse" />
          <div>
            <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
              नक्सा: ग्राहक पेसा/व्यवसाय तथा लाइभ चालक/संकलक
            </h3>
            <p className="text-[11px] text-muted-foreground">
              चालक वा संकलक पुग्दा वा कार्य सम्पन्न हुँदा पिन हरियो (🟢) मा परिवर्तन हुन्छ
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Active Broadcast Indicators */}
          {collectorCount > 0 && (
            <button
              type="button"
              onClick={() => {
                const c = members.find((m) => m.role === "collector");
                if (c && mapRef.current) mapRef.current.flyTo([c.lat, c.lng], 16, { duration: 1 });
              }}
              className="flex items-center gap-1 rounded-full bg-info/10 border border-info/20 px-2.5 py-0.5 text-[11px] font-bold text-info hover:bg-info/20 transition-colors cursor-pointer"
              title="संकलक भएको ठाउँमा नक्सा लैजानुहोस्"
            >
              🚚 {collectorCount} संकलक लाइभ
            </button>
          )}
          {driverCount > 0 && (
            <button
              type="button"
              onClick={() => {
                const d = members.find((m) => m.role === "driver");
                if (d && mapRef.current) mapRef.current.flyTo([d.lat, d.lng], 16, { duration: 1 });
              }}
              className="flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-[11px] font-bold text-primary hover:bg-primary/20 transition-colors cursor-pointer animate-pulse"
              title="चालक भएको ठाउँमा नक्सा लैजानुहोस्"
            >
              🛻 {driverCount} चालक लाइभ
            </button>
          )}

          {/* Perspective Selector (Driver / Collector / All) */}
          <AnimatedSegmented
            ariaLabel="Perspective"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { value: "all", label: "सबै दृश्य" },
              {
                value: "driver",
                label: (
                  <>
                    <Truck className="size-3" /> चालक (Trips)
                  </>
                ),
                activeClass: "text-primary",
              },
              {
                value: "collector",
                label: (
                  <>
                    <Car className="size-3" /> संकलक (Dues)
                  </>
                ),
                activeClass: "text-info",
              },
            ]}
          />

          {/* View Mode: With People OR Without People (Registered Toles & Ranges Only) */}
          <AnimatedSegmented
            ariaLabel="View mode"
            value={withPeople ? "people" : "toles"}
            onChange={(v) => setWithPeople(v === "people")}
            options={[
              {
                value: "people",
                label: (
                  <>
                    <Users className="size-3.5" /> ग्राहक सहित ({filteredCustomers.length})
                  </>
                ),
                title: "ग्राहक र टोल/ल्यान्डमार्क दुवै नक्सामा देखाउनुहोस्",
                activeClass: "text-primary",
              },
              {
                value: "toles",
                label: (
                  <>
                    <Landmark className="size-3.5" /> ग्राहक बिना (टोल मात्र)
                  </>
                ),
                title: "ग्राहक पिन लुकाएर टोल र ल्यान्डमार्क GPS दायरा मात्र देखाउनुहोस्",
                activeClass: "text-indigo-600 dark:text-indigo-400",
              },
            ]}
          />

          {/* Toggle Registered Toles & Landmarks GPS + Ranges */}
          <button
            type="button"
            onClick={() => setShowTolesOnMap((v) => !v)}
            className={`h-8 rounded-lg border px-2.5 text-xs font-bold flex items-center gap-1.5 transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${
              showTolesOnMap
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                : "bg-background text-muted-foreground hover:text-foreground"
            }`}
            title="दर्ता टोल, ल्यान्डमार्क GPS र दायरा देखाउनुहोस्/लुकाउनुहोस्"
          >
            <Radar className="size-3.5" />
            <span>टोल र दायरा ({filteredTolePins.length})</span>
          </button>

          {/* Status Filter */}
          {withPeople && (
            <AnimatedSelect
              ariaLabel="Filter status"
              value={filterStatus}
              onChange={(v) => setFilterStatus(v as "all" | "pending" | "done")}
              options={[
                { value: "all", label: `सबै अवस्था (${totalPeopleCount})` },
                { value: "done", label: `🟢 हरियो / पुगेको (${greenCount})` },
                { value: "pending", label: `🔴 रातो / बाँकी (${pendingCount})` },
              ]}
            />
          )}

          {/* Map Style & Layer Type Selector (Street / Satellite) */}
          <AnimatedSelect
            ariaLabel="Map style"
            title="नक्सा प्रकार छान्नुहोस् (Street / Satellite)"
            value={mapStyle}
            onChange={(v) => setMapStyle(v as MapStyleKey)}
            options={[
              {
                group: "🗺️ सडक नक्सा (Street View)",
                value: "liberty",
                label: "🗽 OpenFreeMap Liberty (Vector)",
              },
              {
                group: "🗺️ सडक नक्सा (Street View)",
                value: "voyager",
                label: "🗺️ CartoDB Voyager (HD)",
              },
              {
                group: "🗺️ सडक नक्सा (Street View)",
                value: "dark",
                label: "🌑 Dark Mode (गाढा)",
              },
              {
                group: "🗺️ सडक नक्सा (Street View)",
                value: "osm",
                label: "🌐 OpenStreetMap (क्लासिक)",
              },
              {
                group: "🛰️ स्याटेलाइट (Satellite Aerial)",
                value: "satellite_hybrid",
                label: "🛰️ स्याटेलाइट + सडक नाम (Hybrid)",
              },
              {
                group: "🛰️ स्याटेलाइट (Satellite Aerial)",
                value: "satellite",
                label: "🛰️ स्याटेलाइट फोटो मात्र",
              },
            ]}
          />

          {/* Refresh Button */}
          {onRefresh && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
              className="group h-8 px-2.5 text-xs font-bold gap-1 text-primary hover:bg-primary/10 transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
              title="नक्सा तथा ग्राहक विवरण ताजा गर्नुहोस् (Refresh)"
            >
              <RotateCw
                className={`size-3.5 transition-transform duration-300 ${
                  refreshing ? "animate-spin" : "group-hover:rotate-90"
                } motion-reduce:animate-none motion-reduce:transition-none`}
              />{" "}
              ताजा
            </Button>
          )}

          {/* Fullscreen Toggle */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleFullscreen}
            className="h-8 px-2.5"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Map"}
          >
            {isFullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </Button>
        </div>
      </div>

      {/* ── Open Search Box: District, Municipality, Ward, Tole & Landmark + People Search ── */}
      <div
        className={`space-y-2.5 border-b bg-gradient-to-b from-muted/60 via-muted/30 to-background px-3 py-3 sm:px-4 sm:py-3.5 text-xs animate-in fade-in slide-in-from-top-2 duration-300 motion-reduce:animate-none ${
          isFullscreen ? "shrink-0" : ""
        }`}
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="group relative">
            <label className="mb-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
              जिल्ला (District)
            </label>
            <div className="relative">
              <MapIcon className="pointer-events-none absolute left-2.5 sm:left-3 top-2.5 sm:top-3 size-3.5 sm:size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
              <input
                type="text"
                list="dash-district-list"
                placeholder="उदा: सुर्खेत"
                value={districtQuery}
                onChange={(e) => setDistrictQuery(e.target.value)}
                className="h-9 sm:h-10 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-8 sm:pl-9 pr-7 text-xs sm:text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-primary/15"
              />
              {districtQuery && (
                <button
                  type="button"
                  onClick={() => setDistrictQuery("")}
                  className="absolute right-1.5 top-1.5 sm:top-2 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Clear district"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <datalist id="dash-district-list">
              {districtOptions.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>

          <div className="group relative">
            <label className="mb-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
              नगरपालिका / गा.पा.
            </label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute left-2.5 sm:left-3 top-2.5 sm:top-3 size-3.5 sm:size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
              <input
                type="text"
                list="dash-muni-list"
                placeholder="उदा: वीरेन्द्रनगर..."
                value={municipalityQuery}
                onChange={(e) => setMunicipalityQuery(e.target.value)}
                className="h-9 sm:h-10 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-8 sm:pl-9 pr-7 text-xs sm:text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-primary/15"
              />
              {municipalityQuery && (
                <button
                  type="button"
                  onClick={() => setMunicipalityQuery("")}
                  className="absolute right-1.5 top-1.5 sm:top-2 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Clear municipality"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <datalist id="dash-muni-list">
              {municipalityOptions.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>

          <div className="group relative">
            <label className="mb-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
              वडा (Ward)
            </label>
            <div className="relative">
              <Hash className="pointer-events-none absolute left-2.5 sm:left-3 top-2.5 sm:top-3 size-3.5 sm:size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
              <input
                type="text"
                list="dash-ward-list"
                placeholder="उदा: 10 (सबै)"
                value={wardQuery}
                onChange={(e) => setWardQuery(e.target.value)}
                className="h-9 sm:h-10 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-8 sm:pl-9 pr-7 text-xs sm:text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-primary/15"
              />
              {wardQuery && (
                <button
                  type="button"
                  onClick={() => setWardQuery("")}
                  className="absolute right-1.5 top-1.5 sm:top-2 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Clear ward"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <datalist id="dash-ward-list">
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i + 1} value={String(i + 1)} />
              ))}
            </datalist>
          </div>

          <div className="group relative" ref={toleComboRef}>
            <label className="mb-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
              टोल / ल्यान्डमार्क
            </label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-2.5 sm:left-3 top-2.5 sm:top-3 size-3.5 sm:size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
              <input
                type="text"
                role="combobox"
                aria-expanded={toleDropdownOpen}
                aria-autocomplete="list"
                placeholder="उदा: बुलबुले, एकता..."
                value={toleQuery}
                onFocus={() => {
                  setToleHighlight(0);
                  setToleDropdownOpen(true);
                }}
                onChange={(e) => {
                  setToleQuery(e.target.value);
                  setToleHighlight(0);
                  setToleDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setToleDropdownOpen(true);
                    setToleHighlight((i) =>
                      Math.min(i + 1, Math.max(0, filteredToleSuggestions.length - 1)),
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setToleHighlight((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter") {
                    const picked = filteredToleSuggestions[toleHighlight];
                    if (toleDropdownOpen && picked) {
                      e.preventDefault();
                      chooseToleSuggestion(picked.value);
                    }
                  } else if (e.key === "Escape") {
                    setToleDropdownOpen(false);
                  }
                }}
                className="h-9 sm:h-10 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-8 sm:pl-9 pr-7 text-xs sm:text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-primary/15"
              />
              {toleQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setToleQuery("");
                    setSelectedTolePin(null);
                    setToleDropdownOpen(false);
                  }}
                  className="absolute right-1.5 top-1.5 sm:top-2 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Clear tole"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            {toleDropdownOpen && (
              <div
                role="listbox"
                aria-label="Tole suggestions"
                className="absolute left-0 right-0 z-50 mt-2 origin-top animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 overflow-hidden rounded-2xl border-2 border-primary/20 bg-popover text-xs shadow-2xl duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:animate-none sm:min-w-[320px]"
              >
                <div className="flex items-center justify-between border-b bg-gradient-to-r from-primary/10 to-transparent px-3 py-2 text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">
                  <span>
                    {toleQuery.trim()
                      ? `${filteredToleSuggestions.length} टोल / ल्यान्डमार्क भेटियो`
                      : `सबै उपलब्ध टोल / ल्यान्डमार्क (${filteredToleSuggestions.length})`}
                  </span>
                  {filteredToleSuggestions.length > 0 && <span>स्क्रोल गर्नुहोस्</span>}
                </div>
                <div
                  ref={toleListRef}
                  className="max-h-80 overflow-y-auto overscroll-contain p-1.5"
                >
                  {filteredToleSuggestions.map((item, index) => {
                    const key = `${item.value}-${item.landmark}-${index}`;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="option"
                        data-active={index === toleHighlight}
                        aria-selected={index === toleHighlight}
                        onMouseEnter={() => setToleHighlight(index)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => chooseToleSuggestion(item.value)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${
                          index === toleHighlight
                            ? "bg-primary/10 text-primary"
                            : "text-foreground hover:bg-accent"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 text-sm">{item.landmark ? "📍" : "🏘️"}</span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-bold">
                              {item.value}
                            </span>
                            <span className="block truncate text-[10px] font-medium text-muted-foreground">
                              {item.landmark ? `${item.landmark} · ` : ""}
                              {item.ward ? `वडा ${item.ward}` : "टोल"}
                            </span>
                          </span>
                        </span>
                        {item.customerCount > 0 && (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                            {item.customerCount} ग्राहक
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredToleSuggestions.length === 0 && (
                    <div className="px-2 py-4 text-center text-[11px] font-semibold text-muted-foreground">
                      "{toleQuery}" सँग मिल्ने टोल भेटिएन
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="group relative col-span-2 lg:col-span-1">
            <label className="mb-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
              नाम / कार्ड / फोन / अध्यक्ष खोज
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 sm:left-3 top-2.5 sm:top-3 size-3.5 sm:size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
              <input
                type="text"
                placeholder="नाम, कार्ड, पेसा, फोन..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 sm:h-10 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-8 sm:pl-9 pr-7 text-xs sm:text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-primary/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1.5 sm:top-2 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Metrics & Quick Reset Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
            <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300">
              <span className="size-2.5 rounded-full bg-indigo-600" />
              <span>दर्ता टोल / ल्यान्डमार्क GPS: {filteredTolePins.length}</span>
            </div>
            {withPeople ? (
              <>
                <div className="flex items-center gap-1.5 text-success">
                  <span className="size-2 rounded-full bg-success" />
                  <span>सम्पन्न/पुगेको: {greenCount}</span>
                </div>
                <div className="flex items-center gap-1.5 text-destructive">
                  <span className="size-2 rounded-full bg-destructive animate-pulse" />
                  <span>बाँकी/नपुगेको: {pendingCount}</span>
                </div>
                <div className="text-muted-foreground">
                  नक्सामा ग्राहक: {filteredCustomers.length} जना
                </div>
              </>
            ) : (
              <div className="rounded bg-indigo-500/10 border border-indigo-500/30 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                📍 ग्राहक पिन लुकाइएको छ (Without People — टोल, ल्यान्डमार्क र दायरा मात्र)
              </div>
            )}
          </div>

          {(districtQuery ||
            municipalityQuery ||
            wardQuery ||
            toleQuery ||
            searchQuery ||
            selectedTolePin) && (
            <button
              type="button"
              onClick={() => {
                setDistrictQuery("");
                setMunicipalityQuery("");
                setWardQuery("");
                setToleQuery("");
                setSearchQuery("");
                setSelectedTolePin(null);
              }}
              className="rounded border bg-background px-2 py-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
            >
              ✕ सबै खोज खाली गर्नुहोस्
            </button>
          )}
        </div>

        {/* Clickable Registered Tole & Landmark Chips (shown when filtering by location) */}
        {(districtQuery ||
          municipalityQuery ||
          wardQuery ||
          toleQuery ||
          searchQuery ||
          selectedTolePin) &&
          filteredTolePins.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
              <span className="text-[10px] font-bold text-muted-foreground mr-1">
                छानिएका टोलहरू:
              </span>
              {filteredTolePins.slice(0, 12).map((pin) => {
                const active = selectedTolePin?.tole.id === pin.tole.id;
                const shortTole =
                  pin.tole.tole.replace(/\s*टोल\s*बिकास\s*संस्था\s*/g, "").trim() || pin.tole.tole;
                return (
                  <button
                    key={pin.tole.id}
                    type="button"
                    onClick={() => {
                      setSelectedPerson(null);
                      setSelectedTolePin(pin);
                      setShowTolesOnMap(true);
                      if (mapRef.current) {
                        if (pin.shape && pin.shape.points.length > 0) {
                          mapRef.current.fitBounds(L.latLngBounds(pin.shape.points), {
                            padding: [55, 55],
                            maxZoom: 17,
                          });
                        } else {
                          mapRef.current.flyTo([pin.trueLat, pin.trueLng], 15.5, {
                            duration: 0.7,
                          });
                        }
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-indigo-500/30 bg-card text-foreground hover:border-indigo-500 hover:bg-indigo-500/10"
                    }`}
                    title={`${pin.tole.tole} (${pin.rangeLabel})`}
                  >
                    <span>{pin.tole.landmark ? "📍" : "🏘️"}</span>
                    <span>{shortTole}</span>
                    <span className="opacity-75">({pin.rangeLabel})</span>
                  </button>
                );
              })}
              {filteredTolePins.length > 12 && (
                <span className="text-[10px] text-muted-foreground font-semibold">
                  +{filteredTolePins.length - 12} अरू टोल (खोज बक्सबाट छान्नुहोस्)
                </span>
              )}
            </div>
          )}
      </div>

      {/* ── Trip History Panel (saved per-employee trips) ── */}
      <div className={`border-b bg-primary/5 px-4 py-2 ${isFullscreen ? "shrink-0" : ""}`}>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTripHistoryOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-md border border-primary/40 bg-card px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/10"
          >
            🛻 ट्रिप इतिहास (Trip History) ({tripSessions.length})
            {tripTrailLoading && (
              <span className="ml-1 inline-block size-2 animate-spin rounded-full border border-primary border-t-transparent" />
            )}
            <span className="text-[10px]">{tripHistoryOpen ? "▲" : "▼"}</span>
          </button>

          {(() => {
            const employees = Array.from(new Set(tripSessions.map((s) => s.employee_name || "—")));
            return (
              employees.length > 1 && (
                <SearchSelect
                  className="w-40"
                  value={tripEmployeeFilter}
                  onChange={(v) => setTripEmployeeFilter(v)}
                  placeholder="सबै कर्मचारी (All Employees)"
                  options={[
                    { value: "all", label: "सबै कर्मचारी (All Employees)" },
                    ...employees.map((name) => ({ value: name, label: name })),
                  ]}
                />
              )
            );
          })()}

          <button
            type="button"
            onClick={() => {
              setTripSessionsLoaded(false);
              setTripSessions([]);
            }}
            className="rounded-md border bg-card px-2 py-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
            title="ट्रिप इतिहास ताजा गर्नुहोस्"
          >
            <RotateCw className="inline size-3" /> ताजा
          </button>

          {selectedTripId && (
            <span className="text-[11px] font-bold text-destructive">
              🔴 नक्सामा ट्रिप ट्रयाक देखाइँदैछ (सुरु 🚩 + रातो डट मार्ग)
            </span>
          )}
        </div>

        {tripHistoryOpen && (
          <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border bg-card">
            {(() => {
              const filtered =
                tripEmployeeFilter === "all"
                  ? tripSessions
                  : tripSessions.filter((s) => (s.employee_name || "—") === tripEmployeeFilter);
              if (filtered.length === 0) {
                return (
                  <div className="p-3 text-xs text-muted-foreground">
                    {tripSessions.length === 0
                      ? "अझै कुनै ट्रिप सुरक्षित छैन। चालकले 'ट्रिप सुरु' गरेपछि प्रत्येक ट्रिप यहाँ इतिहासमा बचत हुन्छ।"
                      : "यो कर्मचारीको कुनै ट्रिप छैन।"}
                  </div>
                );
              }
              return (
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-muted/80 text-[10px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-1.5">चालक (कर्मचारी)</th>
                      <th className="px-2.5 py-1.5">प्रकार</th>
                      <th className="px-2.5 py-1.5">सुरु मिति र समय</th>
                      <th className="px-2.5 py-1.5">समाप्ति मिति र समय</th>
                      <th className="px-2.5 py-1.5">अवधि</th>
                      <th className="px-2.5 py-1.5">वडा</th>
                      <th className="px-2.5 py-1.5 text-right">नक्सा</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((s) => (
                      <tr
                        key={s.id}
                        className={`border-t ${selectedTripId === s.id ? "bg-primary/10" : "hover:bg-muted/40"}`}
                      >
                        <td className="px-2.5 py-1.5 font-bold">
                          {s.employee_name || "—"}{" "}
                          {s.employee_id && (
                            <span className="font-mono text-[9px] text-muted-foreground">
                              ({s.employee_id})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {s.trip_type === "dumping" ? (
                            <span className="rounded bg-warning px-1.5 py-0.5 text-[10px] font-bold text-warning-foreground">
                              🗑️ मल फाल्ने
                            </span>
                          ) : (
                            <span className="rounded bg-info px-1.5 py-0.5 text-[10px] font-bold text-info-foreground">
                              🚚 संकलन
                            </span>
                          )}
                          {s.status === "active" && (
                            <span className="ml-1 rounded bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-destructive-foreground animate-pulse">
                              लाइभ
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">
                          ▶ {tripDateTime(s.started_at)}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">
                          {s.status === "ended" ? (
                            <>
                              <CheckCircle2 className="mr-0.5 inline size-3 text-success" />
                              {tripDateTime(s.ended_at)}
                            </>
                          ) : (
                            <span className="font-bold text-destructive">
                              ⏳ चलिरहेको (अझै समाप्त भएन)
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">{tripDurationText(s)}</td>
                        <td className="px-2.5 py-1.5">{s.ward || "—"}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => void showTripOnMap(s)}
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              selectedTripId === s.id
                                ? "bg-destructive text-destructive-foreground"
                                : "bg-primary text-primary-foreground hover:bg-primary/90"
                            }`}
                            title="सुरु बिन्दु (🚩) र रातो डट डट मार्ग नक्सामा देखाउनुहोस्"
                          >
                            {selectedTripId === s.id ? "✕ लुकाउनुहोस्" : "🗺️ नक्सामा देखाउनुहोस्"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        )}
      </div>

      {/* ── Leaflet Map Area ── */}
      {(() => {
        const renderToleDuesPanel = (docked: boolean) => {
          if (!toleShape) return null;
          if (tolePanelHidden) {
            return (
              <button
                type="button"
                onClick={() => setTolePanelHidden(false)}
                className={
                  docked
                    ? "flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-card px-3 py-2 text-xs font-bold text-primary shadow-2xs hover:bg-primary/10"
                    : "absolute top-14 right-3 z-[810] flex items-center gap-1.5 rounded-full border border-primary/40 bg-card/95 px-3 py-1.5 text-[11px] font-bold text-primary shadow-lg backdrop-blur-md hover:bg-primary/10"
                }
                title="टोल विवरण प्यानल देखाउनुहोस् (Show panel)"
              >
                <Eye className="size-3.5" />
                टोल बक्यौता विवरण देखाउनुहोस् ({activeShapeToleLabel})
              </button>
            );
          }

          return (
            <div
              className={
                docked
                  ? "w-full max-h-[260px] overflow-y-auto rounded-xl border border-primary/40 bg-card p-3 text-xs shadow-sm"
                  : isFullscreen
                    ? "absolute bottom-2 left-2 right-12 z-[810] max-h-[40vh] overflow-y-auto rounded-xl border border-primary/40 bg-card/95 p-3 text-[11px] shadow-xl backdrop-blur-md sm:bottom-auto sm:top-14 sm:left-auto sm:right-3 sm:w-[255px] sm:max-h-[calc(100%-125px)]"
                    : "absolute top-14 right-3 z-[810] w-[255px] max-h-[calc(100%-125px)] overflow-y-auto rounded-xl border border-primary/40 bg-card/95 p-2.5 text-[11px] shadow-lg backdrop-blur-md"
              }
              onScroll={(e) => {
                const el = e.currentTarget;
                const rows = Array.from(el.querySelectorAll<HTMLElement>("[data-home-key]"));
                if (rows.length === 0) return;
                const rect = el.getBoundingClientRect();
                const focusY = rect.top + rect.height * 0.4;
                let best: HTMLElement | null = null;
                let bestDist = Infinity;
                for (const row of rows) {
                  const rr = row.getBoundingClientRect();
                  const dist = Math.abs((rr.top + rr.bottom) / 2 - focusY);
                  if (dist < bestDist) {
                    bestDist = dist;
                    best = row;
                  }
                }
                const key = best?.dataset["homeKey"];
                if (key) setActiveHomeKey((prev) => (prev === key ? prev : key));
              }}
              onMouseOver={(e) => {
                const row = (e.target as HTMLElement).closest<HTMLElement>("[data-home-key]");
                const key = row?.dataset["homeKey"];
                if (key) setActiveHomeKey((prev) => (prev === key ? prev : key));
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 font-bold text-foreground">
                  <Wallet className="size-3.5 shrink-0 text-destructive" />
                  <span className="truncate">टोल: {activeShapeToleLabel}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTolePanelHidden(true)}
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="प्यानल लुकाउनुहोस् (Hide panel)"
                  >
                    <EyeOff className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToleQuery("");
                      setSelectedTolePin(null);
                    }}
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="टोल छान्न बन्द गर्नुहोस्"
                  >
                    ✕
                  </button>
                </span>
              </div>

              <div className="mb-2 flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/10 px-2.5 py-1.5">
                <span className="font-semibold text-muted-foreground">संकलन बाँकी</span>
                <span className="font-mono font-extrabold text-destructive">
                  {money(toleShape.totalDue)}
                </span>
              </div>

              <div className="mb-1.5 font-bold text-foreground">शीर्ष १० बक्यौता घर</div>

              {toleShape.topHomes.length === 0 ? (
                <div className="rounded-md border border-success/20 bg-success/10 px-2 py-2 text-center font-semibold text-success">
                  ✓ यो टोलका सबै घर चुक्ता छन्
                </div>
              ) : (
                <div className="space-y-1">
                  {toleShape.topHomes.map((h, i) => (
                    <button
                      key={`${h.ward}-${h.card}`}
                      data-home-key={`${h.ward}:${h.card}`}
                      type="button"
                      onClick={() => navigate({ to: "/", search: { card: h.card, ward: h.ward } })}
                      className="flex w-full items-center gap-2 rounded-md border border-border/60 bg-background/70 px-2 py-1.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/10"
                      title="रसिद काट्न खोल्नुहोस् (Open new receipt)"
                    >
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-extrabold text-primary">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold text-foreground">{h.name}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          कार्ड {h.card} • वडा {h.ward}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono font-bold text-destructive">
                        {money(h.dueAmount)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <p className="mt-1.5 text-[10px] text-muted-foreground">
                घरमा क्लिक गरेर सीधै रसिद काट्नुहोस् →
              </p>
            </div>
          );
        };

        const renderSelectedToleCard = (docked: boolean) => {
          if (!selectedTolePin || selectedPerson) return null;
          return (
            <div
              className={
                docked
                  ? "w-full rounded-xl bg-card p-3.5 shadow-sm border-2 border-indigo-500/40"
                  : "absolute bottom-2.5 left-2.5 right-12 sm:bottom-3 sm:left-3 sm:right-auto sm:max-w-sm z-[820] rounded-xl bg-card/95 backdrop-blur-md p-3.5 shadow-xl border-2 border-indigo-500/50 animate-in fade-in slide-in-from-bottom-2"
              }
            >
              <div className="flex items-start justify-between gap-2 border-b pb-2 mb-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-base">{selectedTolePin.tole.landmark ? "📍" : "🏘️"}</span>
                    <h4 className="font-extrabold text-sm text-foreground">
                      {selectedTolePin.tole.tole}
                    </h4>
                    <span className="rounded bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                      वडा {np(selectedTolePin.tole.ward)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {selectedTolePin.tole.municipality}, {selectedTolePin.tole.district}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTolePin(null)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground text-xs"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-1.5 text-xs">
                {selectedTolePin.tole.landmark && (
                  <div>
                    <span className="text-muted-foreground">📍 ल्यान्डमार्क: </span>
                    <b>{selectedTolePin.tole.landmark}</b>
                  </div>
                )}
                {(selectedTolePin.tole.chairperson || selectedTolePin.tole.phone) && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {selectedTolePin.tole.chairperson && (
                      <span>
                        <span className="text-muted-foreground">अध्यक्ष: </span>
                        <b>{selectedTolePin.tole.chairperson}</b>
                      </span>
                    )}
                    {selectedTolePin.tole.phone && (
                      <a
                        href={`tel:${selectedTolePin.tole.phone.split(/[;,]/)[0]?.trim()}`}
                        className="font-mono font-bold text-primary hover:underline"
                      >
                        📞 {selectedTolePin.tole.phone}
                      </a>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                    GPS: {selectedTolePin.trueLat.toFixed(4)}, {selectedTolePin.trueLng.toFixed(4)}
                  </span>
                  <span className="rounded bg-indigo-500/10 border border-indigo-500/30 px-1.5 py-0.5 font-bold text-indigo-700 dark:text-indigo-300">
                    📡 दायरा: {selectedTolePin.rangeLabel}
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0.5 font-semibold">
                    🏠 ग्राहक GPS: {np(selectedTolePin.realHomeCount)}/
                    {np(selectedTolePin.totalHomeCount)}
                  </span>
                </div>
                {selectedTolePin.tole.remarks && (
                  <p className="text-[10px] text-muted-foreground">{selectedTolePin.tole.remarks}</p>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => {
                    const map = mapRef.current;
                    if (!map) return;
                    if (selectedTolePin.shape && selectedTolePin.shape.points.length > 0) {
                      map.fitBounds(L.latLngBounds(selectedTolePin.shape.points), {
                        padding: [45, 45],
                        maxZoom: 17,
                      });
                    } else {
                      map.flyTo([selectedTolePin.trueLat, selectedTolePin.trueLng], 16, {
                        duration: 0.7,
                      });
                    }
                  }}
                  className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                >
                  📐 आकार जुम गर्नुहोस्
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWardQuery(selectedTolePin.tole.ward);
                    setToleQuery(selectedTolePin.tole.tole);
                    setMunicipalityQuery(selectedTolePin.tole.municipality);
                  }}
                  className="rounded-md border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent"
                >
                  🔍 यो टोल मात्र फिल्टर गर्नुहोस्
                </button>
              </div>
            </div>
          );
        };

        const renderSelectedPersonCard = (docked: boolean) => {
          if (!selectedPerson) return null;
          return (
            <div
              className={
                docked
                  ? "w-full rounded-xl bg-card p-3.5 shadow-sm border-2 border-primary/40"
                  : "absolute bottom-2.5 left-2.5 right-12 sm:bottom-3 sm:left-3 sm:right-auto sm:max-w-sm z-[820] rounded-xl bg-card/95 backdrop-blur-md p-3.5 shadow-xl border-2 border-primary/50 animate-in fade-in slide-in-from-bottom-2"
              }
            >
              <div className="flex items-start justify-between gap-2 border-b pb-2 mb-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-base">{natureEmoji(selectedPerson.nature) || "👤"}</span>
                    <h4 className="font-extrabold text-sm text-foreground">{selectedPerson.name}</h4>
                    <span className="rounded bg-primary/10 border border-primary/30 px-1 py-0.2 font-mono text-[10px] font-bold text-primary">
                      कार्ड: {selectedPerson.card}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    💼 पेसा: <b>{natureLabel(selectedPerson.nature) || "घरायसी / अन्य"}</b> • वडा{" "}
                    {selectedPerson.ward}, {selectedPerson.tole}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPerson(null)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground text-xs"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-muted/60 p-2">
                  <span className="block text-[10px] text-muted-foreground">मासिक ट्रिप स्थिति</span>
                  <span
                    className={`font-bold ${selectedPerson.isTripComplete ? "text-success" : "text-warning"}`}
                  >
                    {selectedPerson.isTripComplete
                      ? "✓ पूरा भयो"
                      : `${selectedPerson.doneTrips}/${selectedPerson.plannedTrips} ट्रिप`}
                  </span>
                </div>
                <div className="rounded-lg bg-muted/60 p-2">
                  <span className="block text-[10px] text-muted-foreground">बक्यौता रकम</span>
                  <span
                    className={`font-bold ${selectedPerson.isDuePaid ? "text-success" : "text-destructive"}`}
                  >
                    {selectedPerson.isDuePaid
                      ? "✓ चुक्ता"
                      : `रु. ${selectedPerson.dueAmount.toLocaleString("en-IN")}`}
                  </span>
                </div>
              </div>

              {selectedPerson.nearestWorkerDistance !== undefined && (
                <div className="mt-2 text-[10px] font-semibold text-info">
                  📍 नजिकको संकलक/चालक दुरी: {formatDistance(selectedPerson.nearestWorkerDistance)}
                </div>
              )}
            </div>
          );
        };

        return (
          <>
            <div
              className={`leaflet-map-wrapper relative w-full ${
                isFullscreen ? "min-h-0 flex-1" : "!min-h-[340px] !h-[350px] sm:!h-[460px]"
              }`}
            >
              <div ref={mapContainerRef} className="h-full w-full bg-muted" />

              {/* Top-left Legend toggle (free of Leaflet zoom which now sits bottom-right) */}
              {!legendOpenLeft && (
                <button
                  type="button"
                  onClick={() => setLegendOpenLeft(true)}
                  className="absolute top-2.5 left-2.5 z-[800] rounded-full bg-card/95 backdrop-blur-md p-2 shadow-lg border border-border/80 text-foreground hover:bg-accent"
                  title="नक्सा संकेत (Legend) देखाउनुहोस्"
                >
                  <MapPin className="size-4 text-success" />
                </button>
              )}
              {legendOpenLeft && (
                <div className="absolute top-2.5 left-2.5 z-[850] rounded-lg bg-card/95 backdrop-blur-md p-2.5 pl-6 shadow-lg border border-border/80 text-[11px] max-w-[215px]">
                  <button
                    type="button"
                    onClick={() => setLegendOpenLeft(false)}
                    className="absolute top-1.5 left-1.5 rounded-full p-0.5 text-muted-foreground hover:bg-muted"
                    title="लुकाउनुहोस्"
                  >
                    ✕
                  </button>
                  <div className="font-bold text-foreground mb-1 flex items-center gap-1">
                    <MapPin className="size-3.5 text-success" />
                    <span>नक्सा संकेत (Legend)</span>
                  </div>
                  <div className="space-y-1 text-muted-foreground text-[10px]">
                    <div className="flex items-center gap-1.5">
                      <span className="size-3 rounded-full bg-success flex items-center justify-center text-success-foreground text-[8px] font-bold">
                        ✓
                      </span>
                      <span>हरियो: काम सम्पन्न वा सवारी पुग्यो</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="size-3 rounded-full bg-destructive" />
                      <span>रातो: बाँकी वा सवारी पुग्न बाँकी</span>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1 border-t">
                      <span className="size-3 rounded-full bg-indigo-600 inline-block shrink-0" />
                      <span>🏘️ / 📍 दर्ता टोल, ल्यान्डमार्क र दायरा</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="size-3 rounded-full bg-violet-600 inline-block shrink-0" />
                      <span>🟣 बैजनी: घरमा नभेटिएको (Pending)</span>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1 border-t">
                      <span>👤 🏨 🛒 💊</span>
                      <span>पिन आइकन: ग्राहकको पेसा/व्यवसाय</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span>🚚 🛻</span>
                      <span>गाडी आइकन: प्रत्यक्ष GPS स्थान</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Live worker quick-jump overlay — single compact horizontal row so it never covers cards */}
              <div className="absolute top-2.5 right-2.5 z-[820] flex flex-row items-center gap-1.5">
                {(() => {
                  const fmt = (role: TeamMemberRole, emoji: string, count: number) => {
                    const active = count > 0;
                    const first = members.find((m) => m.role === role);
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (first && mapRef.current)
                            mapRef.current.flyTo([first.lat, first.lng], 16, { duration: 1 });
                        }}
                        className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow-md border cursor-pointer transition-all hover:scale-105 disabled:cursor-default disabled:hover:scale-100"
                        style={
                          first
                            ? {
                                background: ROLE_META[role].color,
                                color: "#ffffff",
                                borderColor: "#ffffff",
                              }
                            : {
                                background: "rgba(248, 250, 252, 0.94)",
                                color: "#64748b",
                                borderColor: "#cbd5e1",
                              }
                        }
                        title={
                          active
                            ? "लाइभ कर्मचारी भएको ठाउँमा नक्सा लैजानुहोस्"
                            : undefined
                        }
                        disabled={!active}
                      >
                        <span>{emoji}</span>
                        <span className="hidden sm:inline">
                          {role === "driver" ? "चालक लाइभ:" : "संकलक लाइभ:"}
                        </span>
                        <span>{count}</span>
                      </button>
                    );
                  };
                  return (
                    <>
                      {fmt("driver", "🛻", members.filter((m) => m.role === "driver").length)}
                      {fmt("collector", "🚚", members.filter((m) => m.role === "collector").length)}
                    </>
                  );
                })()}
              </div>

              {/* Desktop / Fullscreen Floating Cards — placed cleanly without corner collisions */}
              {isFullscreen ? (
                <>
                  {selectedPerson
                    ? renderSelectedPersonCard(false)
                    : selectedTolePin
                      ? renderSelectedToleCard(false)
                      : renderToleDuesPanel(false)}
                </>
              ) : (
                <div className="hidden sm:block">
                  {renderToleDuesPanel(false)}
                  {renderSelectedToleCard(false)}
                  {renderSelectedPersonCard(false)}
                </div>
              )}
            </div>

            {/* Mobile Docked Cards (stacked cleanly BELOW the map with zero overlap) */}
            {!isFullscreen && (selectedPerson || selectedTolePin || toleShape) && (
              <div className="block sm:hidden border-t bg-muted/20 p-3 space-y-2.5">
                {renderSelectedPersonCard(true)}
                {renderSelectedToleCard(true)}
                {renderToleDuesPanel(true)}
              </div>
            )}
          </>
        );
      })()}

      {/* ── Footer Info Strip ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-success animate-pulse" />
          GPS सक्रिय हुँदा स्वतः प्रत्यक्ष ट्र्याक भई नजिक पुग्दा वा कार्य सम्पन्न हुँदा हरियो (🟢)
          हुन्छ
        </span>
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span>चालक ट्रिप + संकलक बक्यौता लाइभ सिंक</span>
        </div>
      </div>
    </div>
  );
}
