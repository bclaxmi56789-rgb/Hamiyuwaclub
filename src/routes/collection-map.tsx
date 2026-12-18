import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, useMemo, useCallback, useDeferredValue } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  MAP_STYLES,
  MAP_STYLE_GROUPS,
  DEFAULT_MAP_STYLE,
  applyMapTileStyle,
  type MapStyleKey,
} from "@/lib/map-styles";
import { useWorkspace, WorkspacePage, money } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SearchSelect } from "@/components/search-select";
import { MapFilterPanel, SelectedToleOverlayCard } from "@/components/map-filter-bar";
import {
  useTeamLocationBroadcast,
  useTeamLocationSubscribe,
  TEAM_ROLE_STYLE,
  type TeamMemberLocation,
} from "@/lib/team-location";
import {
  MapPin,
  Navigation,
  ExternalLink,
  LocateFixed,
  Phone,
  Search,
  Filter,
  Layers,
  ChevronRight,
  Receipt,
  Car,
  Compass,
  AlertTriangle,
  MousePointer,
  EyeOff,
  Eye,
  RotateCw,
  Target,
  Play,
  CheckCircle2,
  XCircle,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
  Flag,
  ArrowRight,
  Clock,
  Info,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import {
  todayBS,
  np,
  getDueMonths,
  mergeOpeningDues,
  indexPaidReceiptsByCustomer,
  getCustomerTotalRate,
  type Person,
  type PlanItem,
  type DueMonth,
  type ToleMasterItem,
} from "@/lib/receipt-rules";
import {
  NEPAL_CENTER,
  BIRENDRANAGAR_CENTER,
  getDistanceInMeters,
  formatDistance,
  formatDrivingTime,
  resolveCustomerLocation,
  matchesLocationFilter,
  resolveToleDisplayMarkers,
  type ResolvedToleMarker,
} from "@/lib/geo";
import { BIRENDRANAGAR_WARD_10_TOLES, SURKHET_DISTRICT } from "@/lib/locations";
import { natureEmoji } from "@/lib/nature";
import { CustomerPhotoButton } from "@/components/customer-photo-button";
import { buildToleShape, type ToleShape } from "@/lib/tole-shape";
import { createToleShapeLayer, renderToleShapesAndPinsOnMap } from "@/lib/tole-shape-layer";

// ── Collection Journey Types ──────────────────────────────────────────────────
interface JourneyCustomer {
  card: string;
  ward: string;
  name: string;
  tole: string;
  phone?: string;
  dueAmount: number;
  dueMonthCount: number;
  collectedAmount: number; // 0 until reconciled
  status: "pending" | "collected" | "skipped";
}

interface CollectionJourney {
  id: string;             // date-ward-tole key
  date: string;           // BS date string e.g. "२०८१/०८/०४"
  dateKey: string;        // ISO date YYYY-MM-DD for keying
  ward: string;           // ward filter ("all" or "1"–"16")
  tole: string;           // selected tole name
  targetAmount: number;   // sum of all due amounts at start
  targetCount: number;    // number of customers targeted
  customers: JourneyCustomer[];
  startedAt: string;      // ISO timestamp
  status: "active" | "reconciled";
  note: string;
}

function journeyStorageKey(userId: string, dateKey: string) {
  return `hami_journey_v1_${userId}_${dateKey}`;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const Route = createFileRoute("/collection-map")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Collection & Driver Map — Sangstha" },
      {
        name: "description",
        content:
          "Interactive map for waste collectors and drivers showing customer dues, bubble sizes, live location and direct receipt creation.",
      },
      { property: "og:title", content: "Waste Collection Map — Sangstha" },
    ],
  }),
  component: CollectionMapPage,
});

// Compact amount label e.g. 500 -> "500", 2500 -> "2.5k", 15000 -> "15k"
function formatCompactAmount(amt: number): string {
  if (amt <= 0) return "✓";
  if (amt < 1000) return String(amt);
  if (amt < 10000) return `${(amt / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${Math.round(amt / 1000)}k`;
}

interface CustomerWithDue extends Person {
  dueMonths: DueMonth[];
  dueAmount: number;
  overdueCount: number;
  monthlyFee: number;
  displayLat: number;
  displayLng: number;
  isApproximateArea: boolean;
  distanceFromDriver?: number | undefined;
}

// ── Journey Customer Row Component ──────────────────────────────────────────
function JourneyCustomerRow({
  c,
  updateCustomer,
  navigate,
}: {
  c: JourneyCustomer;
  updateCustomer: (card: string, ward: string, patch: Partial<JourneyCustomer>) => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const [editMode, setEditMode] = useState(false);
  const [editAmt, setEditAmt] = useState(String(c.dueAmount));

  const bgClass =
    c.status === "collected"
      ? "bg-success/5"
      : c.status === "skipped"
        ? "bg-muted/40"
        : "";

  return (
    <div className={`p-3 text-xs ${bgClass} transition-colors`}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-foreground text-sm">{c.name}</span>
            <span className="text-muted-foreground">कार्ड: {c.card}</span>
            {c.status === "collected" && (
              <Badge className="text-[10px] bg-success/15 text-success border-success/30 border h-4">✓ संकलित</Badge>
            )}
            {c.status === "skipped" && (
              <Badge variant="outline" className="text-[10px] text-muted-foreground h-4">नभेटिए</Badge>
            )}
          </div>
          <p className="text-muted-foreground">{c.tole} • वडा {c.ward} • {c.dueMonthCount} महिना बाँकी</p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-mono font-extrabold text-destructive">{money(c.dueAmount)}</p>
          {c.status === "collected" && c.collectedAmount !== c.dueAmount && (
            <p className="text-[10px] text-success font-mono">संकलित: {money(c.collectedAmount)}</p>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      {c.status === "pending" && !editMode && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {c.phone && (
            <Button asChild size="sm" variant="outline" className="h-7 text-[11px] gap-1 px-2">
              <a href={`tel:${c.phone}`}><Phone className="size-3 text-success" />{c.phone}</a>
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => updateCustomer(c.card, c.ward, { status: "collected", collectedAmount: c.dueAmount })}
            className="h-7 text-[11px] gap-1 bg-success hover:bg-success/90 text-success-foreground px-3 font-bold"
          >
            <CheckCircle2 className="size-3" /> पूरै संकलित ({money(c.dueAmount)})
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { setEditMode(true); setEditAmt(""); }}
            className="h-7 text-[11px] gap-1 px-2 border-primary/40 text-primary font-medium"
          >
            आंशिक रकम
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => updateCustomer(c.card, c.ward, { status: "skipped" })}
            className="h-7 text-[11px] gap-1 px-2 text-muted-foreground hover:text-destructive"
          >
            <XCircle className="size-3" /> नभेटिए
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate({ to: "/", search: { card: c.card, ward: c.ward } })}
            className="h-7 text-[11px] gap-1 px-2 text-primary hover:bg-primary/10"
          >
            <Receipt className="size-3" /> रसिद काट्नुहोस्
          </Button>
        </div>
      )}

      {c.status === "pending" && editMode && (
        <div className="flex items-center gap-2 mt-1">
          <div className="flex items-center gap-1 flex-1">
            <span className="text-muted-foreground font-mono">रु.</span>
            <input
              type="number"
              className="flex-1 rounded border bg-background px-2 py-1 text-xs focus:outline-none focus:border-primary font-mono"
              placeholder="संकलित रकम"
              value={editAmt}
              onChange={(e) => setEditAmt(e.target.value)}
              min={0}
              max={c.dueAmount}
              autoFocus
            />
          </div>
          <Button
            size="sm"
            onClick={() => {
              const amt = Number(editAmt);
              if (amt > 0) {
                updateCustomer(c.card, c.ward, { status: "collected", collectedAmount: amt });
                setEditMode(false);
              }
            }}
            className="h-7 text-[11px] bg-success text-success-foreground px-3 font-bold"
          >
            बचत
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2" onClick={() => setEditMode(false)}>
            रद्द
          </Button>
        </div>
      )}

      {c.status !== "pending" && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => updateCustomer(c.card, c.ward, { status: "pending", collectedAmount: 0 })}
          className="h-6 text-[11px] text-muted-foreground hover:text-foreground px-1 mt-1"
        >
          ↩ पूर्ववत् गर्नुहोस्
        </Button>
      )}
    </div>
  );
}

// ── Collection Journey Tab Component ─────────────────────────────────────────
function CollectionJourneyTab({
  customersWithDues,
  userId,
  navigate,
}: {
  customersWithDues: CustomerWithDue[];
  userId: string | null | undefined;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const dateKey = todayKey();
  const storageKey = userId ? journeyStorageKey(userId, dateKey) : null;

  // Load persisted journey for today
  const [journey, setJourney] = useState<CollectionJourney | null>(() => {
    if (!storageKey) return null;
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as CollectionJourney) : null;
    } catch {
      return null;
    }
  });

  // Setup-screen state
  const [setupWard, setSetupWard] = useState("all");
  const [setupTole, setSetupTole] = useState("");
  const [searchQ, setSearchQ] = useState("");

  // Persist whenever journey changes
  const persistJourney = useCallback((j: CollectionJourney | null) => {
    setJourney(j);
    if (!storageKey) return;
    try {
      if (j) localStorage.setItem(storageKey, JSON.stringify(j));
      else localStorage.removeItem(storageKey);
    } catch {}
  }, [storageKey]);

  // Distinct wards and toles available from data
  const wardOptions = useMemo(() => {
    const wards = new Set(customersWithDues.map((c) => c.ward));
    return Array.from(wards).sort((a, b) => Number(a) - Number(b));
  }, [customersWithDues]);

  const toleOptions = useMemo(() => {
    const src = setupWard === "all"
      ? customersWithDues
      : customersWithDues.filter((c) => c.ward === setupWard);
    const toles = new Set(src.map((c) => c.tole.trim()).filter(Boolean));
    return Array.from(toles).sort();
  }, [customersWithDues, setupWard]);

  // Preview: customers in selected tole with dues
  const previewCustomers = useMemo(() => {
    if (!setupTole) return [];
    return customersWithDues.filter((c) => {
      if (setupWard !== "all" && c.ward !== setupWard) return false;
      if (c.tole.trim() !== setupTole) return false;
      return c.dueAmount > 0;
    });
  }, [customersWithDues, setupWard, setupTole]);

  const previewTotal = useMemo(() => previewCustomers.reduce((s, c) => s + c.dueAmount, 0), [previewCustomers]);

  // Start journey — lock in the target
  const handleStartJourney = () => {
    if (!setupTole || previewCustomers.length === 0) return;
    const today = todayBS();
    const j: CollectionJourney = {
      id: `${dateKey}-W${setupWard}-${setupTole}`,
      date: `${today.year}/${String(today.month).padStart(2, "0")}/${String(today.day).padStart(2, "0")}`,
      dateKey,
      ward: setupWard,
      tole: setupTole,
      targetAmount: previewTotal,
      targetCount: previewCustomers.length,
      customers: previewCustomers.map((c) => ({
        card: c.card,
        ward: c.ward,
        name: c.name,
        tole: c.tole,
        phone: c.phone,
        dueAmount: c.dueAmount,
        dueMonthCount: c.dueMonths.length,
        collectedAmount: 0,
        status: "pending",
      })),
      startedAt: new Date().toISOString(),
      status: "active",
      note: "",
    };
    persistJourney(j);
  };

  // Update a customer's collected amount & status
  const updateCustomer = (card: string, ward: string, patch: Partial<JourneyCustomer>) => {
    if (!journey) return;
    const updated: CollectionJourney = {
      ...journey,
      customers: journey.customers.map((c) =>
        c.card === card && c.ward === ward ? { ...c, ...patch } : c,
      ),
    };
    // Auto-mark reconciled if all done
    const allDone = updated.customers.every((c) => c.status !== "pending");
    persistJourney({ ...updated, status: allDone ? "reconciled" : "active" });
  };

  // Reset journey for today
  const resetJourney = () => persistJourney(null);

  // ── Filtered active-journey customers ────────────────────────────────────
  const filteredJourneyCustomers = useMemo(() => {
    if (!journey) return [];
    if (!searchQ.trim()) return journey.customers;
    const q = searchQ.toLowerCase();
    return journey.customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.card.toLowerCase().includes(q),
    );
  }, [journey, searchQ]);

  // Stats
  const collectedTotal = useMemo(
    () => journey?.customers.reduce((s, c) => s + (c.status === "collected" ? c.collectedAmount : 0), 0) ?? 0,
    [journey],
  );
  const skippedCount = useMemo(
    () => journey?.customers.filter((c) => c.status === "skipped").length ?? 0,
    [journey],
  );
  const pendingCount = useMemo(
    () => journey?.customers.filter((c) => c.status === "pending").length ?? 0,
    [journey],
  );
  const collectedCount = useMemo(
    () => journey?.customers.filter((c) => c.status === "collected").length ?? 0,
    [journey],
  );
  const progressPct = journey ? Math.min(100, Math.round((collectedTotal / journey.targetAmount) * 100)) : 0;

  // ─────────────────────────── RENDER ──────────────────────────────────────

  // If no journey started today, show setup screen
  if (!journey) {
    return (
      <div className="space-y-5">
        {/* Header */}
        <div className="rounded-xl border bg-gradient-to-r from-primary/5 to-primary/10 p-4">
          <div className="flex items-center gap-3 mb-1">
            <div className="rounded-lg bg-primary/15 p-2">
              <Target className="size-5 text-primary" />
            </div>
            <div>
              <h2 className="font-extrabold text-base text-foreground">संकलन यात्रा सुरु गर्नुहोस्</h2>
              <p className="text-xs text-muted-foreground">टोल छानेर आजको संकलन लक्ष्य तोक्नुहोस् र Reconcile गर्नुहोस्</p>
            </div>
          </div>
        </div>

        {/* Step 1: Select Ward + Tole */}
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-extrabold">१</span>
            टोल (Tole) छान्नुहोस्
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">वडा नं. (Ward)</label>
              <SearchSelect
                value={setupWard}
                onChange={(v) => { setSetupWard(v); setSetupTole(""); }}
                placeholder="सबै वडा"
                options={[
                  { value: "all", label: "सबै वडा (All)" },
                  ...wardOptions.map((w) => ({ value: w, label: `वडा नं. ${w}` })),
                ]}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">टोल (Tole)</label>
              <SearchSelect
                value={setupTole}
                onChange={setSetupTole}
                placeholder="टोल छान्नुहोस्..."
                options={toleOptions.map((t) => ({ value: t, label: t }))}
              />
            </div>
          </div>
        </div>

        {/* Step 2: Preview */}
        {setupTole && (
          <div className="rounded-xl border bg-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 p-3 border-b bg-muted/30">
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[11px] font-extrabold">२</span>
                लक्ष्य पूर्वावलोकन — {setupTole}
                {setupWard !== "all" && <span className="text-xs font-normal text-muted-foreground">(वडा {setupWard})</span>}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-muted-foreground">
                  <Users className="size-3.5 inline mr-0.5" /> {previewCustomers.length} ग्राहक
                </span>
              </div>
            </div>

            {previewCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                <CheckCircle2 className="size-8 mx-auto mb-2 text-success opacity-60" />
                यस टोलमा कुनै बक्यौता छैन — सबै चुक्ता!
              </div>
            ) : (
              <>
                {/* Target Summary Banner */}
                <div className="p-3 bg-destructive/5 border-b border-destructive/15 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">आजको संकलन लक्ष्य (Target)</p>
                    <p className="font-mono text-2xl font-extrabold text-destructive">{money(previewTotal)}</p>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <p><b className="text-foreground">{previewCustomers.length}</b> जनाको बाँकी</p>
                    <p>औसत {money(Math.round(previewTotal / previewCustomers.length))} / जना</p>
                  </div>
                </div>

                {/* Customer List */}
                <div className="divide-y max-h-72 overflow-y-auto">
                  {previewCustomers.map((c) => (
                    <div key={`${c.ward}-${c.card}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-muted/30">
                      <div>
                        <span className="font-bold text-foreground">{c.name}</span>
                        <span className="text-muted-foreground ml-1.5">कार्ड: {c.card}</span>
                        {c.phone && (
                          <a href={`tel:${c.phone}`} className="ml-1.5 text-info hover:underline">
                            {c.phone}
                          </a>
                        )}
                        <div className="text-muted-foreground">{c.dueMonths.length} महिना बाँकी</div>
                      </div>
                      <span className="font-mono font-extrabold text-destructive shrink-0">{money(c.dueAmount)}</span>
                    </div>
                  ))}
                </div>

                {/* CTA */}
                <div className="p-3 border-t">
                  <Button
                    onClick={handleStartJourney}
                    className="w-full h-11 font-extrabold gap-2 bg-primary text-primary-foreground shadow-md hover:opacity-90"
                  >
                    <Play className="size-4" />
                    यात्रा सुरु गर्नुहोस् — लक्ष्य: {money(previewTotal)}
                    <ArrowRight className="size-4" />
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {!setupTole && (
          <div className="rounded-xl border border-dashed bg-muted/20 p-8 text-center text-sm text-muted-foreground">
            <Flag className="size-8 mx-auto mb-2 text-primary/40" />
            माथि वडा र टोल छानेपछि संकलन लक्ष्य देखिनेछ
          </div>
        )}
      </div>
    );
  }

  // ── Active / Reconciled Journey View ─────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* Journey Header */}
      <div className={`rounded-xl border p-4 ${journey.status === "reconciled" ? "bg-success/5 border-success/30" : "bg-primary/5 border-primary/20"}`}>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-extrabold text-base text-foreground">
                {journey.status === "reconciled" ? "✅ Reconciled" : "🚀 यात्रा जारी छ"}
              </h2>
              <Badge variant="outline" className="text-[11px]">
                {journey.tole} {journey.ward !== "all" && `• वडा ${journey.ward}`}
              </Badge>
              <Badge variant="secondary" className="text-[11px]">
                <Clock className="size-2.5 mr-0.5" />{journey.date}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {journey.targetCount} ग्राहक • {new Date(journey.startedAt).toLocaleTimeString("ne-NP", { hour: "2-digit", minute: "2-digit" })} मा सुरु
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={resetJourney}
            className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1 shrink-0"
            title="आजको यात्रा मेट्नुहोस्"
          >
            <RefreshCw className="size-3" /> नयाँ यात्रा
          </Button>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-muted-foreground">संकलन प्रगति</span>
            <span className={progressPct >= 100 ? "text-success" : "text-primary"}>{progressPct}%</span>
          </div>
          <div className="h-3 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${progressPct >= 100 ? "bg-success" : "bg-primary"}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
          <div className="rounded-lg bg-card border p-2 text-center">
            <p className="text-[10px] text-muted-foreground">लक्ष्य</p>
            <p className="font-mono font-extrabold text-sm text-destructive">{money(journey.targetAmount)}</p>
          </div>
          <div className="rounded-lg bg-card border p-2 text-center">
            <p className="text-[10px] text-muted-foreground">संकलित</p>
            <p className="font-mono font-extrabold text-sm text-success">{money(collectedTotal)}</p>
          </div>
          <div className="rounded-lg bg-card border p-2 text-center">
            <p className="text-[10px] text-muted-foreground">बाँकी</p>
            <p className="font-mono font-bold text-sm text-warning">{pendingCount} जना</p>
          </div>
          <div className="rounded-lg bg-card border p-2 text-center">
            <p className="text-[10px] text-muted-foreground">नभेटिएका</p>
            <p className="font-mono font-bold text-sm text-muted-foreground">{skippedCount} जना</p>
          </div>
        </div>

        {journey.status === "reconciled" && (
          <div className="mt-3 rounded-lg bg-success/10 border border-success/30 p-2.5 text-xs text-success font-bold flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            सम्पूर्ण संकलन Reconcile सम्पन्न! संकलित: {money(collectedTotal)} / लक्ष्य: {money(journey.targetAmount)}
          </div>
        )}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <input
          className="w-full rounded-lg border bg-background pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
          placeholder="नाम वा कार्ड खोज्नुहोस्..."
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
        />
      </div>

      {/* Customer Reconciliation List */}
      <div className="rounded-xl border bg-card overflow-hidden divide-y">
        {filteredJourneyCustomers.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">कुनै ग्राहक फेला परेन</div>
        ) : (
          filteredJourneyCustomers.map((c) => (
            <JourneyCustomerRow
              key={`${c.ward}-${c.card}`}
              c={c}
              updateCustomer={updateCustomer}
              navigate={navigate}
            />
          ))
        )}
      </div>

      {/* Bottom summary */}
      <div className="rounded-xl border bg-card p-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <TrendingUp className="size-4 text-primary" />
          <span className="font-bold text-foreground">दिनको अन्तिम Reconciliation</span>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">संकलित / लक्ष्य</p>
          <p className="font-mono font-extrabold text-sm">
            <span className="text-success">{money(collectedTotal)}</span>
            <span className="text-muted-foreground"> / </span>
            <span className="text-destructive">{money(journey.targetAmount)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

function CollectionMapPage() {
  const { query, signedIn, userId, userEmail, activeEmployeeId, employees } = useWorkspace();
  const navigate = useNavigate();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const toleShapesLayerRef = useRef<L.LayerGroup | null>(null);
  const tolePinsLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLineRef = useRef<L.Polyline | null>(null);
  const toleShapeLayerRef = useRef<L.LayerGroup | null>(null);
  const lastFittedToleRef = useRef<string>("");
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const tileLayerRef = useRef<L.Layer | null>(null);
  const customerMarkersMapRef = useRef<
    Map<string, { marker: L.Marker; buildIcon: (sel: boolean) => L.DivIcon }>
  >(new Map());
  const prevSelectedKeyRef = useRef<string | null>(null);

  // Driver/Collector Location
  const [driverLocation, setDriverLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const driverLocationRef = useRef(driverLocation);
  driverLocationRef.current = driverLocation;
  const [trackingLocation, setTrackingLocation] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [locatingStatus, setLocatingStatus] = useState("");
  const [settingDriverMode, setSettingDriverMode] = useState(false);
  const settingDriverModeRef = useRef(false);
  settingDriverModeRef.current = settingDriverMode;

  const watchIdRef = useRef<number | null>(null);
  const firstFixRef = useRef(false);

  // ── Live team locations from other workers (drivers etc.) ──────────────
  const [teamMembers, setTeamMembers] = useState<TeamMemberLocation[]>([]);
  const teamMemberMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  // Latched count of live members for the on-map legend (updates in real time)
  useTeamLocationSubscribe(userId ?? null, setTeamMembers);

  // Map instance generation — bumped whenever the Leaflet map is re-created
  // (e.g. entering/exiting fullscreen) so marker effects re-add their layers.
  const [mapReady, setMapReady] = useState(0);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>(DEFAULT_MAP_STYLE);

  // Compute broadcaster's actual employee name and designation
  const activeEmployee = employees?.find((e) => e.id === activeEmployeeId);
  const broadcasterName = activeEmployee?.name || (userEmail ? userEmail.split("@")[0] : (userId ? "संकलक" : "संकलक"));
  const broadcasterDesignation = activeEmployee?.designation || "संकलक";

  // ── Broadcast this collector's live location to the dashboard map ──────
  const broadcastToDashboard = useTeamLocationBroadcast({
    userId: userId ?? null,
    userEmail: userEmail ?? null,
    employeeId: activeEmployeeId ?? "collector",
    name: broadcasterName,
    designation: broadcasterDesignation,
    role: "collector",
    active: trackingLocation,
  });

  // Always keep dashboard updated whenever collector location updates
  useEffect(() => {
    if (driverLocation) {
      broadcastToDashboard(driverLocation.latitude, driverLocation.longitude);
    }
  }, [driverLocation, broadcastToDashboard]);

  // ── Screen Wake Lock: keep the phone screen on while GPS tracking runs so
  // the browser never suspends the tab (which would kill live location sharing) ──
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    let released = !trackingLocation;
    const acquire = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: WakeLock };
        if (!released && wakeLockRef.current === null && nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request("screen");
          wakeLockRef.current.addEventListener("release", () => {
            wakeLockRef.current = null;
          });
        }
      } catch {
        // wake lock unsupported — tracking still works without it
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && trackingLocation) {
        released = false;
        void acquire();
      }
    };
    if (trackingLocation) {
      released = false;
      void acquire();
      document.addEventListener("visibilitychange", onVisibility);
    } else {
      released = true;
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
    }
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
    };
  }, [trackingLocation]);

  // Selected customer for navigation / route
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerWithDue | null>(null);

  // ─── Map view controls: fullscreen & collapsible legend/toolbar ───
  const mapWrapperRef = useRef<HTMLDivElement>(null);
  const [mapFull, setMapFull] = useState(false);

  // ─── Hide entire top controls/metrics bar to make the map bigger ───
  const [hideTopBar, setHideTopBar] = useState(() => {
    try {
      return sessionStorage.getItem("hami_map_hide_topbar_v1") === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem("hami_map_hide_topbar_v1", hideTopBar ? "1" : "0");
    } catch {}
    if (mapRef.current) {
      setTimeout(() => mapRef.current?.invalidateSize(), 200);
    }
  }, [hideTopBar]);

  // While the map is fullscreen, lock the page scroll so tabs underneath
  // can't drift; restore when leaving.
  useEffect(() => {
    if (!mapFull) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mapFull]);

  const toggleMapFullscreen = () => {
    const el = mapWrapperRef.current;
    if (!el) return;
    if (mapFull) {
      // Exiting: close native fullscreen if active, clear the CSS fallback flag
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setMapFull(false);
    } else if (el.requestFullscreen) {
      void el.requestFullscreen()
        .then(() => setMapFull(true))
        .catch(() => setMapFull(true)); // API blocked (e.g. preview iframe): CSS fallback
    } else {
      setMapFull(true); // Fullscreen API unavailable (e.g. iOS Safari): CSS fallback
    }
    if (mapRef.current) setTimeout(() => mapRef.current!.invalidateSize(), 350);
  };

  useEffect(() => {
    const onFsChange = () => setMapFull(Boolean(document.fullscreenElement));
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mapFull && !document.fullscreenElement) setMapFull(false);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("keydown", onEsc);
    };
  }, [mapFull]);

  // ── Main Page Tab State: "map" | "journey" ───────────────────────────────
  const [activeTab, setActiveTab] = useState<"map" | "journey">("map");

  // Invalidate map size when switching back to the map tab
  useEffect(() => {
    if (activeTab === "map" && mapRef.current) {
      setTimeout(() => mapRef.current?.invalidateSize(), 150);
    }
  }, [activeTab]);

  // Unified Filter Modality (open 6-field search + role status + view toggles)
  const [districtQuery, setDistrictQuery] = useState<string>("");
  const [municipalityQuery, setMunicipalityQuery] = useState<string>("");
  const [wardQuery, setWardQuery] = useState<string>("");
  const [toleQuery, setToleQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("dues");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [withPeople, setWithPeople] = useState<boolean>(true);
  const [showTolesOnMap, setShowTolesOnMap] = useState<boolean>(true);
  const [selectedTolePin, setSelectedTolePin] = useState<ResolvedToleMarker | null>(null);
  const [filterPanelOpen, setFilterPanelOpen] = useState<boolean>(true);
  const [legendOpen, setLegendOpen] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  const [sidebarLimit, setSidebarLimit] = useState(100);

  const plans: PlanItem[] = query.data?.plans ?? [];
  const allPeople: Person[] = query.data?.people ?? [];
  const allReceipts = query.data?.receipts ?? [];
  const rawToles = (query.data?.toles ?? []) as ToleMasterItem[];

  const registeredToles = useMemo<ToleMasterItem[]>(() => {
    if (rawToles.length > 0) return rawToles;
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
  }, [rawToles]);

  // Compute customers with their calculated dues and GPS coordinates in O(M + N),
  // decoupled from live GPS location so vehicle movement never recomputes dues.
  const customersWithDues: CustomerWithDue[] = useMemo(() => {
    const paidIndex = indexPaidReceiptsByCustomer(allReceipts);
    const today = todayBS();
    return allPeople.map((person) => {
      const customerPaidSet =
        paidIndex.get(`${person.ward}:${(person.card || "").toLowerCase()}`) ??
        new Set<string>();

      const autoDues = person.joining_date
        ? getDueMonths(person.joining_date, customerPaidSet, today)
        : [];
      const dueMonths = mergeOpeningDues(autoDues, person.opening_dues, customerPaidSet);
      const monthlyFee = getCustomerTotalRate(person, plans);
      const dueAmount = dueMonths.reduce((s, dm) => s + (dm.amount ?? monthlyFee), 0);
      const overdueCount = dueMonths.filter((d) => d.isOverdue).length;

      const loc = resolveCustomerLocation(person);

      return {
        ...person,
        dueMonths,
        dueAmount,
        overdueCount,
        monthlyFee,
        displayLat: loc.lat,
        displayLng: loc.lng,
        isApproximateArea: loc.isApproximateArea,
      };
    });
  }, [allPeople, allReceipts, plans]);

  // All registered Tole pins & People-Master shapes computed once per dataset change
  const allTolePins = useMemo(
    () => resolveToleDisplayMarkers(registeredToles, customersWithDues),
    [registeredToles, customersWithDues],
  );

  // Filtered Registered Toles (for People Master shapes, pins, & chips)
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

  // Filtered customers for map and list
  const filteredCustomers = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return customersWithDues.filter((c) => {
      if (
        !matchesLocationFilter(
          {
            district: c.district || SURKHET_DISTRICT,
            municipality: c.municipality || "वीरेन्द्रनगर नगरपालिका",
            ward: c.ward,
            tole: c.tole,
          },
          {
            district: districtQuery,
            municipality: municipalityQuery,
            ward: wardQuery,
            tole: toleQuery,
          },
        )
      ) {
        return false;
      }
      if (statusFilter === "dues" && c.dueAmount <= 0) return false;
      if (statusFilter === "paid" && (c.dueAmount > 0 || c.home_available === false)) return false;
      if (statusFilter === "pending_home" && c.home_available !== false) return false;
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
  }, [
    customersWithDues,
    districtQuery,
    municipalityQuery,
    wardQuery,
    toleQuery,
    statusFilter,
    deferredSearch,
  ]);

  const activeShapeToleLabel = useMemo(() => {
    if (selectedTolePin) return selectedTolePin.tole.tole;
    if (!toleQuery.trim()) return "";
    const exactReg = filteredRegisteredToles.find(
      (t) => t.tole.trim().toLowerCase() === toleQuery.trim().toLowerCase(),
    );
    return exactReg
      ? exactReg.tole
      : filteredRegisteredToles.length === 1
        ? filteredRegisteredToles[0]!.tole
        : "";
  }, [selectedTolePin, toleQuery, filteredRegisteredToles]);

  // Focused tole shape: derived strictly from real-GPS homes so missing-GPS placeholders never distort the hull.
  const toleShape: ToleShape | null = useMemo(() => {
    if (!withPeople || !activeShapeToleLabel) return null;
    const homes = customersWithDues.filter(
      (c) =>
        (!wardQuery.trim() || c.ward === wardQuery.trim()) &&
        c.tole.trim() === activeShapeToleLabel.trim(),
    );
    const realGpsHomes = homes.filter((c) => !c.isApproximateArea);
    if (realGpsHomes.length === 0) return null;
    const baseShape = buildToleShape(
      realGpsHomes.map((c) => ({
        card: c.card,
        ward: c.ward,
        name: c.name,
        lat: c.displayLat,
        lng: c.displayLng,
        dueAmount: c.dueAmount,
      })),
    );
    const totalDue = homes.reduce(
      (sum, c) => sum + (Number.isFinite(c.dueAmount) ? c.dueAmount : 0),
      0,
    );
    const topHomes = homes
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
    return { ...baseShape, totalDue, topHomes };
  }, [withPeople, activeShapeToleLabel, wardQuery, customersWithDues]);

  // Count exact GPS vs approximate Ward area
  const exactGpsCount = useMemo(() => {
    return filteredCustomers.filter((c) => !c.isApproximateArea).length;
  }, [filteredCustomers]);

  const approximateCount = useMemo(() => {
    return filteredCustomers.filter((c) => c.isApproximateArea).length;
  }, [filteredCustomers]);

  // Statistics
  const totalDuesAmount = useMemo(() => {
    return filteredCustomers.reduce((acc, c) => acc + c.dueAmount, 0);
  }, [filteredCustomers]);

  const customersWithDueCount = useMemo(() => {
    return filteredCustomers.filter((c) => c.dueAmount > 0).length;
  }, [filteredCustomers]);

  // Initialize Leaflet Map
  // NOTE: on first visit the container is not mounted yet (records still
  // loading), so re-run when the workspace query settles — map inits then.
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;
    let resizeObserver: ResizeObserver | null = null;

    // Start centered on Nepal, will smoothly zoom in
    const map = L.map(el, {
      center: NEPAL_CENTER,
      zoom: 7,
      preferCanvas: true,
      zoomControl: false,
      attributionControl: false,
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);

    toleShapesLayerRef.current = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;
    tolePinsLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setMapReady((v) => (v ? v + 1 : 1));

    // Keep tiles correctly sized when layout changes (sidebar, fullscreen)
    resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(el);

    // Click on map: if setting driver mode, sets vehicle position; otherwise clears selection
    map.on("click", (e) => {
      if (settingDriverModeRef.current) {
        const lat = Number(e.latlng.lat.toFixed(7));
        const lng = Number(e.latlng.lng.toFixed(7));
        setDriverLocation({ latitude: lat, longitude: lng });
        setSettingDriverMode(false);
        setLocationError("");
        setLocatingStatus("गाडीको स्थान नक्सामा तोकियो (Vehicle location set).");
        setTimeout(() => setLocatingStatus(""), 4000);
      }
    });

    // Smooth zoom into Birendranagar after brief delay
    setTimeout(() => {
      if (mapRef.current) {
        mapRef.current.flyTo(BIRENDRANAGAR_CENTER, 14, { duration: 1.8 });
      }
    }, 500);

    return () => {
      resizeObserver?.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markersLayerRef.current = null;
      toleShapesLayerRef.current = null;
      tolePinsLayerRef.current = null;
      driverMarkerRef.current = null;
      routeLineRef.current = null;
      toleShapeLayerRef.current = null;
      lastFittedToleRef.current = "";
      teamMemberMarkersRef.current.clear();
      setMapReady(0);
    };
  }, [query.isPending]);

  // Keep tiles and viewport properly sized across fullscreen transitions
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
  }, [mapFull]);

  // Tile layer switching (raster default; MapLibre GL lazy-loaded only on vector)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    return applyMapTileStyle({ L, map, styleKey: mapStyle, tileLayerRef });
  }, [mapReady, mapStyle]);

  // Render live team members (other workers) as vehicle cards — real
  // 🚚/🛻 vehicle markers, never plain pins.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const myKey = `${userId}:${activeEmployeeId ?? "collector"}`;
    const liveIds = new Set(teamMembers.map((m) => m.id || `${m.userId}:${m.role}`));
    for (const [id, marker] of teamMemberMarkersRef.current) {
      if (!liveIds.has(id)) {
        map.removeLayer(marker);
        teamMemberMarkersRef.current.delete(id);
      }
    }

    teamMembers.forEach((m) => {
      const markerId = m.id || `${m.userId}:${m.role}`;
      if (markerId === myKey) return; // own marker handled by driver marker effect

      const st = TEAM_ROLE_STYLE[m.role] ?? TEAM_ROLE_STYLE.other;
      const stale = Date.now() - m.updatedAt > 90_000;
      const badgeBg = stale ? "#94a3b8" : st.color;
      const label = m.designation ? `${m.name} (${m.designation})` : (m.name || st.label);

      const icon = L.divIcon({
        className: "team-vehicle-icon",
        html: `
          <div style="position:relative; width:46px; height:42px; cursor:pointer;">
            ${
              !stale
                ? `<div style="position:absolute; inset:-6px; border-radius:12px; background:${st.color}; opacity:0.25; animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></div>`
                : ""
            }
            <div style="
              width:46px; height:42px; border-radius:12px;
              background:#ffffff;
              border:3px solid ${badgeBg};
              box-shadow:0 4px 14px rgba(0,0,0,0.4);
              display:flex; align-items:center; justify-content:center;
              font-size:24px; line-height:1;
            ">${st.emoji}</div>
            <div style="
              position:absolute; bottom:-20px; left:50%; transform:translateX(-50%);
              background:${badgeBg}; color:#ffffff;
              font-size:10px; font-weight:800; padding:2px 6px; border-radius:4px;
              white-space:nowrap; box-shadow:0 2px 6px rgba(0,0,0,0.3);
              max-width:140px; overflow:hidden; text-overflow:ellipsis;
            ">${label}</div>
          </div>`,
        iconSize: [46, 42],
        iconAnchor: [23, 21],
      });

      const tooltipHtml = `<b>${m.name}</b>${m.designation ? ` (${m.designation})` : ` (${st.label})`}<br/>
        <span style="font-size:10px;color:${stale ? "#d97706" : "#059669"};">
          ${stale ? "⚠️ पुरानो स्थान" : "🟢 लाइभ GPS सक्रिय"}</span>`;

      const existing = teamMemberMarkersRef.current.get(markerId);
      if (existing) {
        existing.setLatLng([m.lat, m.lng]);
        existing.setIcon(icon);
        existing.setTooltipContent(tooltipHtml);
      } else {
        const marker = L.marker([m.lat, m.lng], { icon, zIndexOffset: 2200 })
          .addTo(map)
          .bindTooltip(tooltipHtml, { direction: "top", offset: [0, -24] });
        teamMemberMarkersRef.current.set(markerId, marker);

        // First sighting of a teammate: bring the view to them
        map.setView([m.lat, m.lng], Math.max(map.getZoom(), 14));
      }
    });
  }, [teamMembers, userId, activeEmployeeId, mapReady]);

  // Update Driver Marker on Map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !driverLocation) {
      if (driverMarkerRef.current && map) {
        map.removeLayer(driverMarkerRef.current);
        driverMarkerRef.current = null;
      }
      return;
    }

    const { latitude, longitude } = driverLocation;

    const driverIcon = L.divIcon({
      className: "driver-live-location-icon",
      html: `
        <div style="position: relative; width: 44px; height: 44px; cursor: grab;">
          <div style="position: absolute; inset: 0; border-radius: 9999px; background-color: #2563eb; opacity: 0.3; animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <div style="width: 44px; height: 44px; border-radius: 9999px; background-color: #1e40af; border: 3px solid #ffffff; box-shadow: 0 4px 14px rgba(37,99,235,0.6); display: flex; align-items: center; justify-content: center; font-size: 20px;">
            🚚
          </div>
          <div style="position: absolute; bottom: -20px; left: 50%; transform: translateX(-50%); background-color: #1e3a8a; color: #ffffff; font-size: 10px; font-weight: bold; padding: 2px 6px; border-radius: 4px; white-space: nowrap; box-shadow: 0 2px 5px rgba(0,0,0,0.3);">
            ${broadcasterName} (${broadcasterDesignation})
          </div>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });

    if (driverMarkerRef.current) {
      driverMarkerRef.current.setLatLng([latitude, longitude]);
    } else {
      const marker = L.marker([latitude, longitude], {
        icon: driverIcon,
        zIndexOffset: 2000,
        draggable: true,
      }).addTo(map);

      marker.on("dragend", (e) => {
        const ll = (e.target as L.Marker).getLatLng();
        setDriverLocation({ latitude: ll.lat, longitude: ll.lng });
      });

      driverMarkerRef.current = marker;
    }
  }, [driverLocation, mapReady]);

  // Render Registered Toles, accurate People-Master shapes & Landmarks GPS pins
  useEffect(() => {
    const map = mapRef.current;
    const shapeLayer = toleShapesLayerRef.current;
    const pinLayer = tolePinsLayerRef.current;
    if (!map || !shapeLayer || !pinLayer || !mapReady) return;

    if (!showTolesOnMap) {
      shapeLayer.clearLayers();
      pinLayer.clearLayers();
      return;
    }

    renderToleShapesAndPinsOnMap({
      map,
      shapeLayer,
      pinLayer,
      pins: filteredTolePins,
      selectedToleId: selectedTolePin?.tole.id,
      onSelectTole: (pin) => {
        setSelectedCustomer(null);
        setSelectedTolePin(pin);
      },
    });
  }, [mapReady, showTolesOnMap, filteredTolePins, selectedTolePin]);

  // Clear selected customer when switched to Tole-shapes-only view
  useEffect(() => {
    if (!withPeople) setSelectedCustomer(null);
  }, [withPeople]);

  // Update Customer Bubbles on Map (both exact GPS & Ward area)
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();
    customerMarkersMapRef.current.clear();
    if (!withPeople) {
      prevSelectedKeyRef.current = null;
      return;
    }

    const activeSelKey = selectedCustomer ? `${selectedCustomer.ward}:${selectedCustomer.card}` : null;
    prevSelectedKeyRef.current = activeSelKey;

    filteredCustomers.forEach((c) => {
      const lat = c.displayLat;
      const lng = c.displayLng;
      const key = `${c.ward}:${c.card}`;
      const isSelected = activeSelKey === key;
      const isHomeUnavailable = c.home_available === false;
      const hasDue = c.dueAmount > 0;

      let baseSize = 26;
      let color = "#ef4444";
      let baseZIndex = 100;

      if (isHomeUnavailable) {
        baseSize = 24;
        color = "#8b5cf6";
        baseZIndex = 120;
      } else if (!hasDue) {
        baseSize = 18;
        color = "#10b981";
        baseZIndex = 50;
      } else if (c.dueAmount < 2000) {
        baseSize = 24;
        color = "#f87171";
        baseZIndex = 150;
      } else if (c.dueAmount < 5000) {
        baseSize = 30;
        color = "#ef4444";
        baseZIndex = 200;
      } else if (c.dueAmount < 10000) {
        baseSize = 36;
        color = "#dc2626";
        baseZIndex = 300;
      } else {
        baseSize = 44;
        color = "#991b1b";
        baseZIndex = 400;
      }

      const compactText = formatCompactAmount(c.dueAmount);

      const buildIcon = (sel: boolean) => {
        const size = sel ? baseSize + 6 : baseSize;
        const zIndex = sel ? 1000 : baseZIndex;
        return L.divIcon({
          className: "customer-due-bubble-container",
          html: `
            <div style="position: relative; width: ${size}px; height: ${size}px; cursor: pointer; z-index: ${zIndex};">
              ${
                sel
                  ? `<div style="position: absolute; inset: -4px; border-radius: 9999px; background-color: ${color}; opacity: 0.35; animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>`
                  : ""
              }
              <div style="
                width: ${size}px;
                height: ${size}px;
                border-radius: 9999px;
                background-color: ${color};
                border: ${sel ? "3px solid #2563eb" : c.isApproximateArea ? "2px dashed #fbbf24" : "2px solid #ffffff"};
                box-shadow: 0 4px 10px rgba(0,0,0,0.35);
                display: flex;
                align-items: center;
                justify-content: center;
                color: #ffffff;
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                font-weight: 800;
                font-size: ${size >= 36 ? "11px" : size >= 28 ? "10px" : "9px"};
                letter-spacing: -0.5px;
              ">
                ${compactText}
              </div>
              ${
                natureEmoji(c.nature)
                  ? `<span style="position: absolute; top: -6px; right: -6px; display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; font-size: 11px; line-height: 1; background-color: #ffffff; border: 1px solid #d4d4d8; border-radius: 9999px; box-shadow: 0 1px 3px rgba(0,0,0,0.3);">${natureEmoji(c.nature)}</span>`
                  : ""
              }
              ${
                sel
                  ? `<div style="position: absolute; bottom: -8px; left: 50%; transform: translateX(-50%); width: 0; height: 0; border-left: 5px solid transparent; border-right: 5px solid transparent; border-top: 6px solid #2563eb;"></div>`
                  : ""
              }
              ${
                c.isApproximateArea
                  ? `<div style="position: absolute; top: -14px; left: 50%; transform: translateX(-50%); background-color: #78350f; color: #fef3c7; font-size: 8px; font-weight: bold; padding: 1px 4px; border-radius: 3px; white-space: nowrap; box-shadow: 0 1px 3px rgba(0,0,0,0.3);">वडा ${c.ward}</div>`
                  : ""
              }
            </div>
          `,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      };

      const marker = L.marker([lat, lng], {
        icon: buildIcon(isSelected),
        zIndexOffset: isSelected ? 1000 : 0,
      });
      customerMarkersMapRef.current.set(key, { marker, buildIcon });

      marker.on("click", () => {
        setSelectedTolePin(null);
        handleSelectCustomer(c);
      });

      marker.bindTooltip(
        () => {
          const dLoc = driverLocationRef.current;
          const liveDist = dLoc
            ? getDistanceInMeters(dLoc.latitude, dLoc.longitude, lat, lng)
            : undefined;
          return `<b>${c.name}</b> (कार्ड: ${c.card})<br/>वडा ${c.ward}, ${c.tole}${c.isApproximateArea ? ' <span style="color:#d97706;font-weight:bold;">(वडा क्षेत्र)</span>' : ""}${c.nature ? `<br/>🏷️ व्यवसाय: ${natureEmoji(c.nature)} ${c.nature}` : ""}<br/>${
            isHomeUnavailable
              ? `<span style="color:#7c3aed;font-weight:bold;">🟣 घरमा नभेटिएको (Pending Details)</span>`
              : hasDue
                ? `<span style="color:#ef4444;font-weight:bold;">बाँकी रकम: रु. ${c.dueAmount.toLocaleString("en-IN")}</span>`
                : `<span style="color:#10b981;">✓ सबै चुक्ता</span>`
          }${liveDist !== undefined ? `<br/><span style="color:#2563eb;font-weight:bold;">🚗 दुरी: ${formatDistance(liveDist)}</span>` : ""}`;
        },
        { direction: "top", offset: [0, -baseSize / 2 - 4] },
      );

      markersLayer.addLayer(marker);
    });
    // selectedCustomer is updated in O(1) by the dedicated selection effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredCustomers, withPeople, mapReady]);

  // O(1) pin highlight update on customer tap without clearing 1,275+ markers
  useEffect(() => {
    const nextKey = selectedCustomer ? `${selectedCustomer.ward}:${selectedCustomer.card}` : null;
    const prevKey = prevSelectedKeyRef.current;
    if (prevKey === nextKey) return;

    if (prevKey) {
      const prevEntry = customerMarkersMapRef.current.get(prevKey);
      if (prevEntry) {
        prevEntry.marker.setIcon(prevEntry.buildIcon(false));
        prevEntry.marker.setZIndexOffset(0);
      }
    }
    if (nextKey) {
      const nextEntry = customerMarkersMapRef.current.get(nextKey);
      if (nextEntry) {
        nextEntry.marker.setIcon(nextEntry.buildIcon(true));
        nextEntry.marker.setZIndexOffset(1000);
      }
    }
    prevSelectedKeyRef.current = nextKey;
  }, [selectedCustomer]);

  // Selected tole shape: blue house-to-house chain, hull outline and the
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
        padding: [70, 70],
        maxZoom: 16,
      });
    }
  }, [toleShape, wardQuery, activeShapeToleLabel, mapReady]);

  // Update Route Polyline and Distance Display on Map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (routeLineRef.current) {
      map.removeLayer(routeLineRef.current);
      routeLineRef.current = null;
    }

    if (driverLocation && selectedCustomer) {
      const cLat = selectedCustomer.displayLat;
      const cLng = selectedCustomer.displayLng;
      const dist = getDistanceInMeters(
        driverLocation.latitude,
        driverLocation.longitude,
        cLat,
        cLng,
      );

      const line = L.polyline(
        [
          [driverLocation.latitude, driverLocation.longitude],
          [cLat, cLng],
        ],
        {
          color: "#2563eb",
          weight: 4,
          dashArray: "8, 8",
          opacity: 0.9,
        },
      ).addTo(map);

      // Tooltip showing driving distance & time directly on the map line
      line
        .bindTooltip(
          `<div style="font-size:11px; font-weight:800; color:#1e40af; background:#eff6ff; border:1.5px solid #60a5fa; padding:3px 8px; border-radius:6px; box-shadow:0 3px 8px rgba(37,99,235,0.25); white-space:nowrap;">
          🚗 ${formatDistance(dist)} (${formatDrivingTime(dist)})
        </div>`,
          { permanent: true, direction: "center", className: "route-distance-tooltip" },
        )
        .openTooltip();

      routeLineRef.current = line;

      // Fit map bounds nicely to show both driver and customer
      map.fitBounds(
        [
          [driverLocation.latitude, driverLocation.longitude],
          [cLat, cLng],
        ],
        { padding: [70, 70], maxZoom: 16 },
      );
    }
  }, [driverLocation, selectedCustomer, mapReady]);

  // Keep the live-team legend count fresh during fullscreen so it stays readable
  const liveMembers = useMemo(
    () => teamMembers.filter((m) => m.userId !== userId && Date.now() - m.updatedAt <= 90_000),
    [teamMembers, userId],
  );
  // Driver Location Tracking with 3-Stage Fallback (eliminates Timeout expired)
  const toggleLocationTracking = () => {
    if (trackingLocation) {
      // Stop tracking
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setTrackingLocation(false);
      setLocatingStatus("");
      firstFixRef.current = false;
    } else {
      // Start tracking
      if (!navigator.geolocation) {
        setLocationError(
          "तपाईंको ब्राउजरमा GPS लोकेसन सुविधा उपलब्ध छैन। कृपया 'नक्सामा गाडी राख्नुहोस्' प्रयोग गर्नुहोस्।",
        );
        return;
      }

      setLocationError("");
      setLocatingStatus("GPS लोकेसन खोज्दैछ...");
      setTrackingLocation(true);
      firstFixRef.current = false;

      const updatePos = (position: GeolocationPosition, msg = "") => {
        const { latitude, longitude } = position.coords;
        setDriverLocation({ latitude, longitude });
        setLocatingStatus(msg || "✓ लोकेसन सक्रिय छ");

        // Broadcast to dashboard live map
        broadcastToDashboard(latitude, longitude);

        // Center on the driver only once (the first fix); watch updates must not
        // keep dragging the map while the driver moves or pans manually.
        const map = mapRef.current;
        if (map && !firstFixRef.current && !selectedCustomer) {
          firstFixRef.current = true;
          map.flyTo([latitude, longitude], 16, { duration: 1.2 });
        }
      };

      // Stage 1: Try high accuracy with 8s timeout
      navigator.geolocation.getCurrentPosition(
        (pos) => updatePos(pos, "✓ GPS लोकेसन प्राप्त भयो"),
        (errHigh) => {
          // Stage 2: Automatic fallback to standard network GPS (no timeout!)
          setLocatingStatus("सामान्य नेटवर्क GPS खोजिँदैछ...");
          navigator.geolocation.getCurrentPosition(
            (pos) => updatePos(pos, "✓ सामान्य GPS/नेटवर्क मार्फत स्थान प्राप्त भयो"),
            async (errLow) => {
              // Stage 3: Network IP geolocation fallback
              setLocatingStatus("इन्टरनेट नेटवर्क स्थान खोजिँदैछ...");
              try {
                const ipRes = await fetch("https://get.geojs.io/v1/ip/geo.json", {
                  signal: AbortSignal.timeout(4000),
                });
                if (ipRes.ok) {
                  const ipData = await ipRes.json();
                  if (ipData.latitude && ipData.longitude) {
                    const lat = Number(Number(ipData.latitude).toFixed(7));
                    const lng = Number(Number(ipData.longitude).toFixed(7));
                    setDriverLocation({ latitude: lat, longitude: lng });
                    setLocatingStatus(
                      "✓ नेटवर्क आधारित स्थान प्राप्त (गाडी तानेर स्थान मिलाउन सक्नुहुन्छ)",
                    );
                    if (mapRef.current && !firstFixRef.current && !selectedCustomer) {
                      firstFixRef.current = true;
                      mapRef.current.flyTo([lat, lng], 15, { duration: 1.2 });
                    }
                    return;
                  }
                }
              } catch {
                // Fall through to error
              }

              setTrackingLocation(false);
              setLocatingStatus("");
              setLocationError(
                "GPS समय समाप्त भयो। कृपया तलको '📍 नक्सामा गाडी राख्नुहोस्' बटन थिचेर नक्सामा जहाँ हुनुहुन्छ त्यहाँ क्लिक गर्नुहोस्।",
              );
            },
            {
              enableHighAccuracy: false,
              timeout: 15000,
              maximumAge: 120000, // accept recent cached position
            },
          );
        },
        {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 30000,
        },
      );

      // Watch continuously for movement
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => updatePos(pos),
        (err) => console.warn("Watch pos error:", err),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    }
  };

  // Center on Driver location
  const centerOnDriver = () => {
    if (driverLocation && mapRef.current) {
      mapRef.current.flyTo([driverLocation.latitude, driverLocation.longitude], 17, {
        duration: 1,
      });
    }
  };

  // Zoom to Birendranagar
  const zoomToBirendranagar = () => {
    if (mapRef.current) {
      mapRef.current.flyTo(BIRENDRANAGAR_CENTER, 14, { duration: 1.2 });
    }
  };

  // Select customer & zoom in to them (never zoom out)
  const handleSelectCustomer = (c: CustomerWithDue) => {
    setSelectedTolePin(null);
    setSelectedCustomer(c);
    const map = mapRef.current;
    if (!map) return;
    const nextZoom = Math.min(19, Math.max(map.getZoom() + 1, 18));
    map.flyTo([c.displayLat, c.displayLng], nextZoom, { duration: 0.7 });
  };

  // One-click Navigate to New Receipt
  const handleCreateReceipt = (c: CustomerWithDue) => {
    void navigate({
      to: "/",
      search: {
        card: c.card,
        ward: c.ward,
      },
    });
  };

  // Open Driving Directions safely without Google Maps API errors
  const handleOpenDirections = (c: CustomerWithDue) => {
    const destLat = c.displayLat;
    const destLng = c.displayLng;
    if (
      typeof destLat !== "number" ||
      typeof destLng !== "number" ||
      isNaN(destLat) ||
      isNaN(destLng)
    ) {
      return;
    }

    // 1. Zoom and highlight route in our in-app map
    const map = mapRef.current;
    if (map) {
      if (driverLocation) {
        map.fitBounds(
          [
            [driverLocation.latitude, driverLocation.longitude],
            [destLat, destLng],
          ],
          { padding: [80, 80], maxZoom: 16 },
        );
      } else {
        map.flyTo([destLat, destLng], 16, { duration: 1 });
      }
    }

    // 2. Open Google Maps safely with explicit coordinates (never throws directions error)
    let mapsUrl = "";
    if (
      driverLocation &&
      typeof driverLocation.latitude === "number" &&
      typeof driverLocation.longitude === "number"
    ) {
      mapsUrl = `https://www.google.com/maps/dir/${driverLocation.latitude},${driverLocation.longitude}/${destLat},${destLng}`;
    } else {
      mapsUrl = `https://www.google.com/maps?q=${destLat},${destLng}`;
    }

    window.open(mapsUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <WorkspacePage title="संकलन तथा चालक नक्सा (Collection & Driver Map)">
      {/* ────────────────── Main Tab Switcher ────────────────── */}
      <div className="mb-3 flex items-center gap-2 border-b border-border pb-2.5">
        <button
          type="button"
          onClick={() => setActiveTab("map")}
          className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-all ${
            activeTab === "map"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-card hover:bg-muted text-muted-foreground border border-border"
          }`}
        >
          <MapPin className="size-3.5" />
          <span>🗺️ नक्सा दृश्य (Map View)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("journey")}
          className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-all ${
            activeTab === "journey"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-card hover:bg-muted text-muted-foreground border border-border"
          }`}
        >
          <Target className="size-3.5" />
          <span>🚀 संकलन यात्रा सुरु गर्नुहोस् (Start Collection Journey)</span>
        </button>
      </div>

      {/* Journey Tab Content */}
      <div className={activeTab === "journey" ? "block" : "hidden"}>
        <CollectionJourneyTab
          customersWithDues={customersWithDues}
          userId={userId}
          navigate={navigate}
        />
      </div>

      {/* Map Tab Content */}
      <div className={activeTab === "map" ? "block" : "hidden"}>
        {/* Slim Restore Bar when top panel is hidden to make map bigger */}
        {hideTopBar && (
          <div className="mb-2 flex items-center justify-between rounded-xl border bg-card/95 backdrop-blur-md px-3.5 py-1.5 shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground flex-wrap">
              <span className="size-2 rounded-full bg-success animate-pulse" />
              <span>नक्सा पूर्ण दृश्य (Expanded Map)</span>
              <span className="text-muted-foreground font-semibold">
                • कुल बाँकी: <b className="text-destructive font-mono">{money(totalDuesAmount)}</b> ({customersWithDueCount} ग्राहक)
              </span>
              {wardQuery.trim() && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-bold">वडा {wardQuery}</span>
              )}
              {(activeShapeToleLabel || toleQuery.trim()) && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-bold">
                  {activeShapeToleLabel || toleQuery}
                </span>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setHideTopBar(false)}
              className="h-7 px-3 text-xs font-bold gap-1.5 text-primary border-primary/40 hover:bg-primary/10 shadow-xs"
              title="कन्ट्रोल तथा विवरण बार देखाउनुहोस्"
            >
              <Eye className="size-3.5" />
              <span>कन्ट्रोल देखाउनुहोस्</span>
            </Button>
          </div>
        )}

        {/* Professional Top Action & KPI Bar */}
        {!hideTopBar && (
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-2.5 shadow-xs animate-in fade-in">
            {/* Left: Clean KPI Metrics */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 rounded-lg bg-destructive/10 border border-destructive/20 px-2.5 py-1 text-destructive font-bold">
                <span className="size-2 rounded-full bg-destructive animate-pulse" />
                <span>बाँकी: {money(totalDuesAmount)}</span>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-muted-foreground font-semibold">
                <AlertTriangle className="size-3 text-warning" />
                <span>{np(customersWithDueCount)} ग्राहक</span>
              </div>
              <div className="hidden sm:flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-muted-foreground font-semibold">
                <MapPin className="size-3 text-primary" />
                <span>
                  {np(filteredCustomers.length)} मध्ये {np(exactGpsCount)} GPS
                </span>
              </div>
              {liveMembers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const m = liveMembers[0];
                    if (m && mapRef.current) mapRef.current.flyTo([m.lat, m.lng], 16, { duration: 0.9 });
                  }}
                  className="flex items-center gap-1 rounded-full bg-info/10 border border-info/30 px-2 py-0.5 text-[11px] font-bold text-info hover:bg-info/20"
                  title="लाइभ टोली भएको स्थानमा जुम गर्नुहोस्"
                >
                  <span>🚚 {np(liveMembers.length)} टोली लाइभ</span>
                </button>
              )}
            </div>

            {/* Right: Essential Field Controls (No duplicates) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={filterPanelOpen ? "secondary" : "outline"}
                onClick={() => setFilterPanelOpen((v) => !v)}
                className={`h-8 px-2.5 text-xs font-bold gap-1.5 ${
                  filterPanelOpen ? "border-primary/40 text-primary" : ""
                }`}
              >
                <SlidersHorizontal className="size-3.5" />
                <span>फिल्टर</span>
                {(districtQuery ||
                  municipalityQuery ||
                  wardQuery ||
                  toleQuery ||
                  searchQuery ||
                  statusFilter !== "dues") && (
                  <Badge variant="default" className="ml-0.5 h-4 px-1 text-[10px]">
                    सक्रिय
                  </Badge>
                )}
              </Button>

              <Button
                type="button"
                size="sm"
                variant={trackingLocation ? "default" : "outline"}
                onClick={toggleLocationTracking}
                className={`h-8 gap-1.5 text-xs font-bold ${
                  trackingLocation
                    ? "bg-info hover:bg-info/90 text-info-foreground shadow-sm"
                    : "border-primary/40 text-primary hover:bg-primary/10"
                }`}
              >
                <LocateFixed className={`size-3.5 ${trackingLocation ? "animate-spin" : ""}`} />
                {trackingLocation ? "GPS सक्रिय" : "GPS सुरु"}
              </Button>

              <Button
                type="button"
                size="sm"
                variant={settingDriverMode ? "secondary" : "outline"}
                onClick={() => {
                  setSettingDriverMode(!settingDriverMode);
                  if (!settingDriverMode) {
                    setLocationError("");
                    setLocatingStatus("👉 नक्सामा गाडी भएको ठाउँमा क्लिक गर्नुहोस्...");
                  } else {
                    setLocatingStatus("");
                  }
                }}
                className={`h-8 text-xs gap-1 ${settingDriverMode ? "border-warning/50 bg-warning/10 text-warning font-bold" : ""}`}
                title="नक्सामा जहाँ हुनुहुन्छ त्यहाँ क्लिक गरेर गाडी राख्न सक्नुहुन्छ"
              >
                <MousePointer className="size-3.5" />
                <span>{settingDriverMode ? "नक्सामा थिच्नुहोस्..." : "गाडी राख्नुहोस्"}</span>
              </Button>

              {driverLocation && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={centerOnDriver}
                  className="h-8 text-xs gap-1 text-info border-info/50 hover:bg-info/10"
                  title="गाडी भएको ठाउँमा जानुहोस्"
                >
                  <Car className="size-3.5" /> मेरो स्थान
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={zoomToBirendranagar}
                className="h-8 px-2 text-xs gap-1"
                title="वीरेन्द्रनगर केन्द्र"
              >
                <Compass className="size-3.5 text-primary" />
              </Button>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => query.refetch()}
                className="h-8 px-2 text-xs text-primary hover:bg-primary/10"
                title="ताजा गर्नुहोस् (Refresh)"
              >
                <RotateCw className="size-3.5" />
              </Button>

              <Button
                type="button"
                size="sm"
                variant={sidebarOpen ? "secondary" : "outline"}
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="h-8 text-xs gap-1 font-bold"
              >
                <Filter className="size-3" /> सूची ({np(filteredCustomers.length)})
              </Button>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setHideTopBar(true)}
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                title="नक्सा ठूलो पार्न माथिको बार लुकाउनुहोस्"
              >
                <EyeOff className="size-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Unified Open Filter Bar (with People / Tole Shapes / District / Municipality / Ward / Tole / Search) */}
        {!hideTopBar && (
          <MapFilterPanel
            open={filterPanelOpen}
            idPrefix="coll"
            people={allPeople}
            registeredToles={registeredToles}
            districtQuery={districtQuery}
            setDistrictQuery={setDistrictQuery}
            municipalityQuery={municipalityQuery}
            setMunicipalityQuery={setMunicipalityQuery}
            wardQuery={wardQuery}
            setWardQuery={setWardQuery}
            toleQuery={toleQuery}
            setToleQuery={(v) => {
              setToleQuery(v);
              setSelectedTolePin(null);
            }}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            statusOptions={[
              { value: "dues", label: "🔴 बाँकी बक्यौता मात्र" },
              { value: "all", label: "सबै ग्राहक" },
              { value: "paid", label: "🟢 चुक्ता मात्र" },
              { value: "pending_home", label: "🟣 घरमा नभेटिएको" },
            ]}
            withPeople={withPeople}
            setWithPeople={setWithPeople}
            showTolesOnMap={showTolesOnMap}
            setShowTolesOnMap={setShowTolesOnMap}
            filteredPeopleCount={filteredCustomers.length}
            tolePins={filteredTolePins}
            selectedTolePin={selectedTolePin}
            onSelectTolePin={(pin) => {
              setSelectedCustomer(null);
              setSelectedTolePin(pin);
              setShowTolesOnMap(true);
              if (mapRef.current) {
                if (pin.shape && pin.shape.points.length > 0) {
                  mapRef.current.fitBounds(L.latLngBounds(pin.shape.points), {
                    padding: [55, 55],
                    maxZoom: 17,
                  });
                } else {
                  mapRef.current.flyTo([pin.trueLat, pin.trueLng], 15.5, { duration: 0.7 });
                }
              }
            }}
            onClearAll={() => {
              setDistrictQuery("");
              setMunicipalityQuery("");
              setWardQuery("");
              setToleQuery("");
              setSearchQuery("");
              setStatusFilter("dues");
              setSelectedTolePin(null);
            }}
          />
        )}

      {locatingStatus && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-info/10 border border-info/20 p-2 text-xs text-info font-medium">
          <LocateFixed className="size-3.5 shrink-0 animate-spin text-info" />
          <span>{locatingStatus}</span>
        </div>
      )}

      {locationError && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-warning/10 border border-warning/30 p-2.5 text-xs text-warning">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-warning" />
            <span>{locationError}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[11px] font-bold border-warning/50 text-warning hover:bg-warning/10"
            onClick={() => {
              setSettingDriverMode(true);
              setLocationError("");
              setLocatingStatus("👉 नक्सामा चालक/गाडी भएको ठाउँमा क्लिक गर्नुहोस्...");
            }}
          >
            नक्सामा थिच्नुहोस्
          </Button>
        </div>
      )}

      {/* Main Map View Area + Responsive Mobile Docked Cards */}
      {(() => {
        const renderToleDuesPanel = (docked: boolean) => {
          if (!toleShape) return null;
          return (
            <div
              className={
                docked
                  ? "w-full max-h-[260px] overflow-y-auto rounded-xl border border-primary/40 bg-card p-3 text-xs shadow-sm"
                  : mapFull
                    ? "absolute bottom-2.5 left-2.5 right-12 z-[1000] max-h-[42vh] overflow-y-auto rounded-xl border border-primary/40 bg-card/95 p-3 text-[11px] shadow-xl backdrop-blur-md sm:bottom-auto sm:top-14 sm:left-auto sm:right-3 sm:w-[250px] sm:max-h-[calc(100%-135px)]"
                    : "absolute top-14 right-3 z-[1000] w-[250px] max-h-[calc(100%-135px)] overflow-y-auto rounded-xl border border-primary/40 bg-card/95 p-2.5 text-[11px] shadow-lg backdrop-blur-md"
              }
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 font-bold text-foreground">
                  <Wallet className="size-3.5 shrink-0 text-destructive" />
                  <span className="truncate">टोल: {activeShapeToleLabel}</span>
                </span>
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
          if (!selectedTolePin || selectedCustomer) return null;
          return (
            <SelectedToleOverlayCard
              docked={docked}
              pin={selectedTolePin}
              onClose={() => setSelectedTolePin(null)}
              onZoomShape={() => {
                const map = mapRef.current;
                if (!map) return;
                if (selectedTolePin.shape && selectedTolePin.shape.points.length > 0) {
                  map.fitBounds(L.latLngBounds(selectedTolePin.shape.points), {
                    padding: [45, 45],
                    maxZoom: 17,
                  });
                } else {
                  map.flyTo([selectedTolePin.trueLat, selectedTolePin.trueLng], 16, { duration: 0.7 });
                }
              }}
              onFilterOnlyThisTole={() => {
                setWardQuery(selectedTolePin.tole.ward);
                setToleQuery(selectedTolePin.tole.tole);
                setMunicipalityQuery(selectedTolePin.tole.municipality);
              }}
            />
          );
        };

        const renderSelectedCustomerCard = (docked: boolean) => {
          if (!selectedCustomer) return null;
          return (
            <div
              className={
                docked
                  ? "w-full rounded-xl bg-card p-3.5 shadow-sm border-2 border-primary/40"
                  : "absolute bottom-2.5 left-2.5 right-12 sm:bottom-3 sm:left-3 sm:right-auto sm:max-w-md z-[1000] max-h-[45vh] overflow-y-auto rounded-xl bg-card/95 backdrop-blur-md p-3.5 sm:p-4 shadow-2xl border-2 border-primary/50 animate-in fade-in slide-in-from-bottom-4"
              }
            >
              <div className="flex items-start justify-between gap-2 border-b pb-2 mb-2.5">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-base text-foreground">
                      {selectedCustomer.name}
                    </h3>
                    <span className="rounded bg-primary/10 border border-primary/30 px-1.5 py-0.5 font-mono text-xs font-bold text-primary">
                      कार्ड: {selectedCustomer.card}
                    </span>
                    {selectedCustomer.isApproximateArea && (
                      <span className="rounded bg-warning/10 border border-warning/30 px-1.5 py-0.5 text-[10px] font-bold text-warning">
                        वडा {selectedCustomer.ward} क्षेत्र
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    वडा {selectedCustomer.ward}, टोल: {selectedCustomer.tole}
                    {selectedCustomer.full_address && ` • ${selectedCustomer.full_address}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  ✕
                </button>
              </div>

              {/* Customer Due Highlight & Distance */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-2 text-center">
                  <span className="block text-[10px] text-muted-foreground">
                    बाँकी बक्यौता (Due Amount)
                  </span>
                  <span className="font-mono text-base font-extrabold text-destructive">
                    {selectedCustomer.dueAmount > 0
                      ? money(selectedCustomer.dueAmount)
                      : "✓ कुनै छैन"}
                  </span>
                  {selectedCustomer.dueMonths.length > 0 && (
                    <span className="block text-[10px] font-semibold text-destructive">
                      {selectedCustomer.dueMonths.length} महिना बाँकी ({selectedCustomer.overdueCount}{" "}
                      Overdue)
                    </span>
                  )}
                </div>

                <div className="rounded-lg bg-muted/60 p-2 text-center flex flex-col justify-center">
                  <span className="block text-[10px] text-muted-foreground">
                    मासिक दर (Monthly Rate)
                  </span>
                  <span className="font-mono text-sm font-bold text-foreground">
                    {money(selectedCustomer.monthlyFee)}/महिना
                  </span>
                  {(() => {
                    const selectedDist = driverLocation
                      ? getDistanceInMeters(
                          driverLocation.latitude,
                          driverLocation.longitude,
                          selectedCustomer.displayLat,
                          selectedCustomer.displayLng,
                        )
                      : undefined;
                    return selectedDist !== undefined ? (
                      <div className="mt-1 pt-1 border-t border-border/60">
                        <span className="block text-xs font-extrabold text-info">
                          📍 {formatDistance(selectedDist)} टाढा
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {formatDrivingTime(selectedDist)}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingDriverMode(true);
                          setLocatingStatus("👉 नक्सामा चालक/गाडी भएको ठाउँमा क्लिक गर्नुहोस्...");
                        }}
                        className="mt-1 text-[10px] font-bold text-info hover:underline"
                      >
                        + गाडीको स्थान तोक्नुहोस्
                      </button>
                    );
                  })()}
                </div>
              </div>

              {/* Actions: Navigation & Receipt Creation */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
                {selectedCustomer.phone && (
                  <Button asChild size="sm" variant="outline" className="h-9 gap-1 text-xs">
                    <a href={`tel:${selectedCustomer.phone}`}>
                      <Phone className="size-3.5 text-success" />
                      <span>फोन ({selectedCustomer.phone})</span>
                    </a>
                  </Button>
                )}

                <CustomerPhotoButton value={selectedCustomer.locality_photo} />

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenDirections(selectedCustomer)}
                  className="h-9 gap-1 text-xs border-info/40 text-info hover:bg-info/10"
                  title="Google Maps मा दिशा हेर्नुहोस्"
                >
                  <Navigation className="size-3.5" />
                  <span>दिशा (Drive)</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleCreateReceipt(selectedCustomer)}
                  className="flex-1 h-9 gap-1.5 bg-primary font-extrabold text-primary-foreground hover:opacity-90 shadow-md"
                >
                  <Receipt className="size-4" />
                  <span>रसिद काट्नुहोस्</span>
                </Button>
              </div>
            </div>
          );
        };

        return (
          <>
            <div
              ref={mapWrapperRef}
              className={`leaflet-map-wrapper relative w-full overflow-hidden rounded-xl border-2 border-border shadow-lg ${
                mapFull ? "map-fullscreen" : ""
              } ${hideTopBar ? "map-expanded" : ""}`}
            >
              {/* Leaflet Map Canvas */}
              <div
                ref={mapContainerRef}
                className={`h-full w-full bg-muted ${settingDriverMode ? "cursor-crosshair" : ""}`}
              />

              {/* Clean Map View Controls (Navigate, Legend toggle, Map Style, Fullscreen) */}
              <div className="absolute top-2.5 right-2.5 z-[1001] flex max-w-[calc(100%-1.25rem)] items-center gap-1 sm:gap-1.5 bg-card/95 backdrop-blur-md p-1 pl-1.5 rounded-full border border-border shadow-md">
                {selectedCustomer && (
                  <button
                    type="button"
                    title="ग्राहकसम्म Google Maps navigation (Navigate)"
                    onClick={() => handleOpenDirections(selectedCustomer)}
                    className="rounded-full bg-primary p-1.5 text-white shadow-xs hover:bg-primary/90"
                  >
                    <Navigation className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="नक्सा संकेत (Legend) खोल्नुहोस्/बन्द गर्नुहोस्"
                  onClick={() => setLegendOpen((v) => !v)}
                  className={`rounded-full p-1.5 text-xs font-bold transition-all ${
                    legendOpen
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-muted/70 hover:bg-muted text-foreground"
                  }`}
                >
                  <Info className="size-3.5" />
                </button>
                <select
                  value={mapStyle}
                  onChange={(e) => setMapStyle(e.target.value as MapStyleKey)}
                  className="max-w-[115px] sm:max-w-[165px] truncate rounded-full bg-card px-2 py-1 text-[11px] text-foreground border border-border/80 hover:bg-accent cursor-pointer focus:outline-none"
                  title="नक्सा प्रकार छान्नुहोस् (Select map style)"
                >
                  {MAP_STYLE_GROUPS.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.keys.map((key) => (
                        <option key={key} value={key}>{MAP_STYLES[key].label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  title={mapFull ? "Exit Fullscreen" : "Fullscreen Map"}
                  onClick={toggleMapFullscreen}
                  className="rounded-full p-1.5 text-foreground bg-muted/70 hover:bg-muted transition-all"
                >
                  {mapFull ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                </button>
              </div>

              {/* Collapsible Legend Pill — docked cleanly below the top-right bar */}
              {legendOpen && (
                <div className="absolute top-14 right-2.5 z-[1005] rounded-lg bg-card/95 backdrop-blur-md p-2.5 shadow-lg border border-border/80 text-[11px] max-w-[215px]">
                  <div className="font-bold text-foreground mb-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-full bg-destructive" />
                      <span>बक्यौता संकेत</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setLegendOpen(false)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                  <div className="space-y-1 text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span className="size-4 rounded-full bg-destructive text-white text-[8px] font-bold flex items-center justify-center shrink-0">
                        5k+
                      </span>
                      <span>बाँकी बक्यौता</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-success shrink-0" />
                      <span>चुक्ता / बाँकी छैन</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-[#8b5cf6] shrink-0" />
                      <span>घरमा नभेटिएको</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded border-2 border-indigo-600 bg-indigo-500/20 shrink-0" />
                      <span>टोल वास्तविक आकार (GPS)</span>
                    </div>
                  </div>
                </div>
              )}

              {settingDriverMode && (
                <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[1000] max-w-[90%] truncate rounded-lg bg-warning text-warning-foreground font-bold text-xs px-3 py-1.5 shadow-xl flex items-center gap-1.5">
                  <MousePointer className="size-4 shrink-0" />
                  <span className="truncate">नक्सामा जहाँ गाडी छ त्यहाँ क्लिक गर्नुहोस्</span>
                </div>
              )}

              {/* Desktop / Fullscreen Overlays */}
              {mapFull ? (
                <>
                  {selectedCustomer
                    ? renderSelectedCustomerCard(false)
                    : selectedTolePin
                      ? renderSelectedToleCard(false)
                      : renderToleDuesPanel(false)}
                </>
              ) : (
                <div className="hidden sm:block">
                  {renderToleDuesPanel(false)}
                  {renderSelectedToleCard(false)}
                  {renderSelectedCustomerCard(false)}
                </div>
              )}

              {/* Customer List Drawer (Collapsible Right Side) */}
              {sidebarOpen && (
          <div
            className={`absolute top-0 right-0 bottom-0 z-[1000] w-full sm:w-80 bg-card/95 backdrop-blur-md shadow-2xl border-l border-border flex flex-col animate-in slide-in-from-right duration-200`}
          >
            <div className="p-3 border-b">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">बक्यौता (Dues)</span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <>
            <div className="p-3 border-b bg-muted/20 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-muted-foreground">
                फिल्टर अनुसार {np(filteredCustomers.length)} ग्राहक
              </span>
              <button
                type="button"
                onClick={() => {
                  setHideTopBar(false);
                  setFilterPanelOpen(true);
                }}
                className="font-bold text-primary hover:underline"
              >
                फिल्टर सम्पादन
              </button>
            </div>

                {/* Scrollable Customer Rows */}
                <div className="flex-1 overflow-y-auto divide-y divide-border">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted-foreground">
                      कुनै ग्राहक फेला परेन।
                    </div>
                  ) : (
                    <>
                      {filteredCustomers.slice(0, sidebarLimit).map((c) => {
                        const isSelected =
                          selectedCustomer?.card === c.card && selectedCustomer?.ward === c.ward;
                        const rowDist = driverLocation
                          ? getDistanceInMeters(
                              driverLocation.latitude,
                              driverLocation.longitude,
                              c.displayLat,
                              c.displayLng,
                            )
                          : undefined;

                        return (
                          <div
                            key={`${c.ward}-${c.card}`}
                            onClick={() => handleSelectCustomer(c)}
                            className={`p-3 text-xs cursor-pointer transition-colors hover:bg-accent/60 ${
                              isSelected ? "bg-primary/10 border-l-4 border-primary" : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <div>
                                <div className="font-bold text-foreground flex items-center gap-1.5">
                                  <span>{c.name}</span>
                                  {!c.isApproximateArea ? (
                                    <span title="निश्चित GPS पिन">
                                      <MapPin className="size-3 text-success" />
                                    </span>
                                  ) : (
                                    <span
                                      title="वडा क्षेत्र अनुसार"
                                      className="text-[10px] text-warning font-normal"
                                    >
                                      (वडा {c.ward})
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  कार्ड: <b>{c.card}</b> • वडा {c.ward}, {c.tole}
                                </div>
                              </div>

                              <div className="text-right">
                                <span
                                  className={`font-mono font-bold block ${
                                    c.dueAmount > 0
                                      ? "text-destructive"
                                      : "text-success"
                                  }`}
                                >
                                  {c.dueAmount > 0 ? money(c.dueAmount) : "चुक्ता"}
                                </span>
                                {rowDist !== undefined && (
                                  <span className="text-[10px] font-semibold text-info">
                                    {formatDistance(rowDist)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {c.dueMonths.length > 0 && (
                              <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                                <span>{c.dueMonths.length} महिना बाँकी</span>
                                <span className="text-primary font-semibold flex items-center gap-0.5">
                                  नक्सामा दुरी हेर्नुहोस् <ChevronRight className="size-3" />
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {filteredCustomers.length > sidebarLimit && (
                        <div className="p-3 text-center">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs w-full"
                            onClick={() => setSidebarLimit((n) => n + 150)}
                          >
                            थप लोड गर्नुहोस् ({np(filteredCustomers.length - sidebarLimit)} बाँकी)
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Docked Cards (stacked cleanly BELOW the map without overlap) */}
      {!mapFull && (selectedCustomer || selectedTolePin || toleShape) && (
        <div className="mt-2.5 sm:hidden space-y-2.5">
          {renderSelectedCustomerCard(true)}
          {renderSelectedToleCard(true)}
          {renderToleDuesPanel(true)}
        </div>
      )}
    </>
  );
})()}
      </div>
    </WorkspacePage>
  );
}
