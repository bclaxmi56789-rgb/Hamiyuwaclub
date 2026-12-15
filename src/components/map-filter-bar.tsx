import { useMemo } from "react";
import {
  Building2,
  Hash,
  Landmark,
  Map,
  MapPin,
  Phone,
  Radar,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  matchesLocationFilter,
  normalizeDistrictName,
  normalizeMunicipalityName,
  type ResolvedToleMarker,
} from "@/lib/geo";
import { MUNICIPALITIES, SURKHET_DISTRICT } from "@/lib/locations";
import { np, type Person, type ToleMasterItem } from "@/lib/receipt-rules";
import { AnimatedSelect } from "@/components/animated-select";

export interface MapFilterStatusOption {
  value: string;
  label: string;
}

export interface MapFilterPanelProps {
  open: boolean;
  people: Person[];
  registeredToles: ToleMasterItem[];
  districtQuery: string;
  setDistrictQuery: (v: string) => void;
  municipalityQuery: string;
  setMunicipalityQuery: (v: string) => void;
  wardQuery: string;
  setWardQuery: (v: string) => void;
  toleQuery: string;
  setToleQuery: (v: string) => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  statusFilter: string;
  setStatusFilter: (v: string) => void;
  statusOptions: MapFilterStatusOption[];
  withPeople: boolean;
  setWithPeople: (v: boolean) => void;
  showTolesOnMap: boolean;
  setShowTolesOnMap: (v: boolean | ((prev: boolean) => boolean)) => void;
  filteredPeopleCount: number;
  tolePins: ResolvedToleMarker[];
  selectedTolePin: ResolvedToleMarker | null;
  onSelectTolePin: (pin: ResolvedToleMarker) => void;
  onClearAll: () => void;
  idPrefix: string;
}

/**
 * Unified open-box search & filter panel shared across Collector and Driver maps.
 * Supports District, Municipality, exact Ward (Nepali/ASCII digits), Tole/Landmark
 * (phonetic + alias aware), Name/Card/Phone/Business search, Role Status filter,
 * With/Without People mode, and clickable People-Master-backed Tole chips.
 */
export function MapFilterPanel({
  open,
  people,
  registeredToles,
  districtQuery,
  setDistrictQuery,
  municipalityQuery,
  setMunicipalityQuery,
  wardQuery,
  setWardQuery,
  toleQuery,
  setToleQuery,
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  statusOptions,
  withPeople,
  setWithPeople,
  showTolesOnMap,
  setShowTolesOnMap,
  filteredPeopleCount,
  tolePins,
  selectedTolePin,
  onSelectTolePin,
  onClearAll,
  idPrefix,
}: MapFilterPanelProps) {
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
    const src = registeredToles.filter((t) =>
      matchesLocationFilter(t, {
        district: districtQuery,
        municipality: municipalityQuery,
        ward: wardQuery,
      }),
    );
    const set = new Set<string>();
    src.forEach((t) => {
      if (t.tole?.trim()) set.add(t.tole.trim());
      if (t.landmark?.trim()) set.add(t.landmark.trim());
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
          { district: districtQuery, municipality: municipalityQuery, ward: wardQuery },
        ),
      )
      .forEach((p) => {
        if (p.tole?.trim() && p.tole !== "अज्ञात") set.add(p.tole.trim());
      });
    return Array.from(set).sort();
  }, [registeredToles, people, districtQuery, municipalityQuery, wardQuery]);

  if (!open) return null;

  const hasActiveFilters = Boolean(
    districtQuery ||
    municipalityQuery ||
    wardQuery ||
    toleQuery ||
    searchQuery ||
    statusFilter !== "all" ||
    selectedTolePin,
  );

  return (
    <div className="mb-3 space-y-3 rounded-2xl border-2 border-border/60 bg-gradient-to-b from-card via-card/95 to-muted/30 p-4 text-xs shadow-lg animate-in fade-in slide-in-from-top-2 duration-300 motion-reduce:animate-none">
      {/* Open 6-field Search & Filter Grid */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <div className="group relative">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
            जिल्ला (District)
          </label>
          <div className="relative">
            <Map className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
            <input
              type="text"
              list={`${idPrefix}-dist`}
              placeholder="उदा: सुर्खेत"
              value={districtQuery}
              onChange={(e) => setDistrictQuery(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-9 pr-8 text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 focus:shadow-md motion-reduce:transition-none"
            />
            {districtQuery && (
              <button
                type="button"
                onClick={() => setDistrictQuery("")}
                className="absolute right-2 top-2.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90 motion-reduce:active:scale-100"
                aria-label="Clear district"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <datalist id={`${idPrefix}-dist`}>
            {districtOptions.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>

        <div className="group relative">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
            नगरपालिका / गा.पा.
          </label>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
            <input
              type="text"
              list={`${idPrefix}-muni`}
              placeholder="उदा: वीरेन्द्रनगर..."
              value={municipalityQuery}
              onChange={(e) => setMunicipalityQuery(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-9 pr-8 text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 focus:shadow-md motion-reduce:transition-none"
            />
            {municipalityQuery && (
              <button
                type="button"
                onClick={() => setMunicipalityQuery("")}
                className="absolute right-2 top-2.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90 motion-reduce:active:scale-100"
                aria-label="Clear municipality"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <datalist id={`${idPrefix}-muni`}>
            {municipalityOptions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>

        <div className="group relative">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
            वडा (Ward)
          </label>
          <div className="relative">
            <Hash className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
            <input
              type="text"
              list={`${idPrefix}-ward`}
              placeholder="उदा: 10 (सबै खाली)"
              value={wardQuery}
              onChange={(e) => setWardQuery(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-9 pr-8 text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 focus:shadow-md motion-reduce:transition-none"
            />
            {wardQuery && (
              <button
                type="button"
                onClick={() => setWardQuery("")}
                className="absolute right-2 top-2.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90 motion-reduce:active:scale-100"
                aria-label="Clear ward"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <datalist id={`${idPrefix}-ward`}>
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i + 1} value={String(i + 1)} />
            ))}
          </datalist>
        </div>

        <div className="group relative">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
            टोल / ल्यान्डमार्क (Tole)
          </label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
            <input
              type="text"
              list={`${idPrefix}-tole`}
              placeholder="उदा: बुलबुले, काकेबिहार..."
              value={toleQuery}
              onChange={(e) => setToleQuery(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-9 pr-8 text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 focus:shadow-md motion-reduce:transition-none"
            />
            {toleQuery && (
              <button
                type="button"
                onClick={() => setToleQuery("")}
                className="absolute right-2 top-2.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90 motion-reduce:active:scale-100"
                aria-label="Clear tole"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <datalist id={`${idPrefix}-tole`}>
            {toleSuggestionOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        <div className="group relative">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground transition-colors duration-200 group-focus-within:text-primary">
            नाम / कार्ड / फोन / व्यवसाय
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground transition-colors duration-200 group-focus-within:text-primary" />
            <input
              type="text"
              placeholder="खोज्नुहोस्..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-border/70 bg-background/90 pl-9 pr-8 text-[13px] font-semibold text-foreground shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-out placeholder:font-medium placeholder:text-muted-foreground/80 hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 focus:shadow-md motion-reduce:transition-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-2.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-90 motion-reduce:active:scale-100"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div className="group">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted-foreground">
            अवस्था फिल्टर (Status)
          </label>
          <AnimatedSelect
            ariaLabel="Filter status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions.map((opt) => ({ value: opt.value, label: opt.label }))}
            className="[&>button]:h-11 [&>button]:rounded-xl [&>button]:border-2 [&>button]:border-border/70 [&>button]:px-3 [&>button]:text-[13px] [&>button]:shadow-sm [&>button]:hover:border-primary/40"
          />
        </div>
      </div>

      {/* View Mode & Shape Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border bg-muted p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setWithPeople(true)}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                withPeople
                  ? "bg-background text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Users className="size-3" />
              <span>ग्राहक सहित ({np(filteredPeopleCount)})</span>
            </button>
            <button
              type="button"
              onClick={() => setWithPeople(false)}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                !withPeople
                  ? "bg-background text-indigo-600 dark:text-indigo-400 shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Landmark className="size-3" />
              <span>ग्राहक बिना (टोल आकार)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowTolesOnMap((v) => !v)}
            className={`h-7 rounded-md border px-2.5 text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
              showTolesOnMap
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                : "bg-background text-muted-foreground hover:text-foreground"
            }`}
          >
            <Radar className="size-3" />
            <span>टोल आकार र दायरा ({np(tolePins.length)})</span>
          </button>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClearAll}
            className="rounded-md border bg-background px-2.5 py-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
          >
            ✕ सबै खोज खाली गर्नुहोस्
          </button>
        )}
      </div>

      {/* Clickable Tole & Accurate People Master Range Chips */}
      {(districtQuery || municipalityQuery || wardQuery || toleQuery || !withPeople) &&
        tolePins.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
            <span className="text-[10px] font-bold text-muted-foreground mr-1">
              टोल आकार ({np(tolePins.length)}):
            </span>
            {tolePins.slice(0, 12).map((pin) => {
              const active = selectedTolePin?.tole.id === pin.tole.id;
              const shortTole =
                pin.tole.tole.replace(/\s*टोल\s*बिकास\s*संस्था\s*/g, "").trim() || pin.tole.tole;
              return (
                <button
                  key={pin.tole.id}
                  type="button"
                  onClick={() => onSelectTolePin(pin)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                    active
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-indigo-500/30 bg-background text-foreground hover:border-indigo-500 hover:bg-indigo-500/10"
                  }`}
                  title={`${pin.tole.tole} (${pin.rangeLabel} · GPS घर: ${pin.realHomeCount}/${pin.totalHomeCount})`}
                >
                  <span>{pin.tole.landmark ? "📍" : "🏘️"}</span>
                  <span>{shortTole}</span>
                  <span className="opacity-75">({pin.rangeLabel})</span>
                </button>
              );
            })}
            {tolePins.length > 12 && (
              <span className="text-[10px] text-muted-foreground font-semibold">
                +{np(tolePins.length - 12)} अरू टोल
              </span>
            )}
          </div>
        )}
    </div>
  );
}

export function SelectedToleOverlayCard({
  pin,
  onClose,
  onZoomShape,
  onFilterOnlyThisTole,
}: {
  pin: ResolvedToleMarker;
  onClose: () => void;
  onZoomShape: () => void;
  onFilterOnlyThisTole: () => void;
}) {
  return (
    <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-sm z-[1000] rounded-xl bg-card/95 backdrop-blur-md p-3 shadow-xl border-2 border-indigo-500/50 animate-in fade-in slide-in-from-bottom-2">
      <div className="flex items-start justify-between gap-2 border-b pb-1.5 mb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm">{pin.tole.landmark ? "📍" : "🏘️"}</span>
            <h4 className="font-extrabold text-xs text-foreground truncate">{pin.tole.tole}</h4>
            <span className="rounded bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
              वडा {np(pin.tole.ward)}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            {pin.tole.municipality}, {pin.tole.district}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground text-xs"
          aria-label="Close tole info"
        >
          ✕
        </button>
      </div>

      <div className="space-y-1 text-[11px]">
        {pin.tole.landmark && (
          <div>
            <span className="text-muted-foreground">📍 ल्यान्डमार्क: </span>
            <b>{pin.tole.landmark}</b>
          </div>
        )}
        {(pin.tole.chairperson || pin.tole.phone) && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {pin.tole.chairperson && (
              <span>
                <span className="text-muted-foreground">अध्यक्ष: </span>
                <b>{pin.tole.chairperson}</b>
              </span>
            )}
            {pin.tole.phone && (
              <a
                href={`tel:${pin.tole.phone.split(/[;,]/)[0]?.trim()}`}
                className="inline-flex items-center gap-1 font-mono font-bold text-primary hover:underline"
              >
                <Phone className="size-3" />
                {pin.tole.phone}
              </a>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="rounded bg-indigo-500/10 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
            📡 दायरा: {pin.rangeLabel}
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">
            🏠 GPS घर: {np(pin.realHomeCount)}/{np(pin.totalHomeCount)}
          </span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5 pt-2 border-t">
        <button
          type="button"
          onClick={onZoomShape}
          className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
        >
          📐 आकार जुम गर्नुहोस्
        </button>
        <button
          type="button"
          onClick={onFilterOnlyThisTole}
          className="rounded-md border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent"
        >
          🔍 यो टोल मात्र छान्नुहोस्
        </button>
      </div>
    </div>
  );
}
