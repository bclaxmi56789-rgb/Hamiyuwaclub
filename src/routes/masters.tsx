import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect } from "react";
import { useWorkspace, WorkspacePage, EmptyRows } from "@/components/workspace";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import {
  saveCustomer,
  deleteCustomer,
  uploadLocalityPhoto,
  deleteLocalityPhoto,
  getLocalityPhoto,
  bulkRenameTole,
} from "@/lib/workspace.functions";
import { BUSINESS_NATURES, natureEmoji } from "@/lib/nature";
import {
  MUNICIPALITIES,
  SURKHET_DISTRICT,
  BIRENDRANAGAR_WARD_10_TOLES,
  findMunicipalityForTole,
  findWardForTole,
  getToleOptions,
  getWardOptions,
} from "@/lib/locations";
import { SearchSelect } from "@/components/search-select";
import { Button } from "@/components/ui/button";
import {
  Search,
  Plus,
  Trash2,
  X,
  MapPin,
  Edit2,
  ExternalLink,
  Calendar as CalendarIcon,
  Layers,
  Check,
  Minus,
  CreditCard,
  AlertTriangle,
  Camera,
  ImagePlus,
  Eye,
  BookOpen,
  Printer,
  ArrowRightLeft,
  Phone,
  Navigation,
  Building2,
  Copy,
  Table,
  LayoutGrid,
  Grid3x3,
  List,
  Compass,
  LocateFixed,
  Home,
  User,
} from "lucide-react";
import { LocationMap, type LocationAddressResult } from "@/components/location-map";
import {
  suggestTolesFromGps,
  formatDistance,
  normalizeDistrictName,
  normalizeMunicipalityName,
} from "@/lib/geo";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { BSDatePicker } from "@/components/bs-date-picker";
import {
  todayBS,
  np,
  matchPlan,
  getCustomerTotalRate,
  getDueMonths,
  mergeOpeningDues,
  remainingDuesForPerson,
  indexPaidReceiptsByCustomer,
  MONTHS,
  FISCAL_YEARS,
  fiscalLabel,
  type Person,
  type PlanItem,
  type CustomerPlanSubscription,
  type DueMonth,
  type OpeningDue,
  type Receipt,
  type ToleMasterItem,
} from "@/lib/receipt-rules";
import { DigitalCard } from "@/components/digital-card";

export const Route = createFileRoute("/masters")({
  head: () => ({
    meta: [
      { title: "People Master — Sangstha" },
      {
        name: "description",
        content:
          "Saved people’s names, wards, toles, card numbers, plans, joining date, PAN and GPS locations.",
      },
      { property: "og:title", content: "Sangstha People Master" },
      {
        property: "og:description",
        content:
          "Customer records with plan, joining date, PAN, detailed address and live GPS mapping.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Masters,
});

const getEmptyForm = (defaultWard = "1"): Person => {
  return {
    district: "",
    municipality: "",
    ward: defaultWard || "1",
    card: "",
    name: "",
    plan: "",
    plan_id: "",
    plans: [],
    joining_date: todayBS() >= "2083/04/01" ? todayBS() : "2083/04/01", // Registration 2083-04-01 onwards
    tole: "",
    phone: "",
    email: "",
    pan: "",
    full_address: "",
    latitude: null,
    longitude: null,
    gps_accuracy: null,
    opening_dues: [],
    locality_photo: "",
    nature: "",
    place_detail: "",
    home_area_sqft: null,
    no_of_floors: null,
    no_of_rooms: null,
    no_of_rental_rooms: null,
    ghardhani_name: "",
    ghardhani_ref: "",
    home_available: true,
  };
};

// Ghardhani (house owner) is optional and always selectable from People Master.

function placeDetailLabel(p: Person): string {
  return p.place_detail?.trim() || "";
}

// Resolves locality photo values: `locality:{ward}:{card}` refs are fetched from the
// owner-scoped locality_photos table; anything else (legacy Storage URL, data URL,
// empty string) is passed through directly.
function useLocalityPhotoSrc(value: string): string {
  const fetchPhotoFn = useServerFn(getLocalityPhoto);
  const isRef = value.startsWith("locality:");
  const [direct, setDirect] = useState(isRef ? "" : value);
  const [fetched, setFetched] = useState("");

  useEffect(() => {
    if (!value || !isRef) {
      setDirect(value);
      setFetched("");
      return;
    }
    setDirect("");
    const [, ward, card] = value.split(":");
    if (!ward || !card) return;
    let alive = true;
    fetchPhotoFn({ data: { ward, card } })
      .then((url: string) => {
        if (alive) setFetched(url || "");
      })
      .catch(() => {
        if (alive) setFetched("");
      });
    return () => {
      alive = false;
    };
  }, [value, isRef, fetchPhotoFn]);

  return direct || fetched;
}

function openIrdPanSearch(pan: string, onCopied?: (msg: string) => void) {
  const clean = pan.trim();
  if (clean && typeof navigator !== "undefined" && navigator.clipboard) {
    void navigator.clipboard.writeText(clean).then(() => {
      onCopied?.(`PAN "${clean}" कपी भयो — IRD पेजमा Paste गर्नुहोस्।`);
    }).catch(() => {});
  }
  if (typeof window !== "undefined") {
    window.open("https://ird.gov.np/pan-search/", "_blank", "noopener,noreferrer");
  }
}

function PersonPhoto({
  value,
  name,
  className = "size-10",
  onClick,
}: {
  value: string;
  name: string;
  className?: string;
  onClick?: () => void;
}) {
  const src = useLocalityPhotoSrc(value || "");
  const base = `${className} shrink-0 overflow-hidden rounded-lg border bg-muted/50 flex items-center justify-center text-muted-foreground`;
  const inner = src ? (
    <img src={src} alt={name} loading="lazy" className="size-full object-cover" />
  ) : (
    <Building2 className="size-5" />
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${base} hover:opacity-90 transition-opacity`}
        title="फोटो र विवरण हेर्नुहोस्"
      >
        {inner}
      </button>
    );
  }
  return (
    <div className={base} title={name}>
      {inner}
    </div>
  );
}

function PersonTile({
  person,
  dueInfo,
  variant,
  plans,
  onDetails,
  onMap,
  onCard,
  onEdit,
  onDelete,
}: {
  person: Person;
  dueInfo: { months: DueMonth[]; total: number } | undefined;
  variant: "box" | "grid" | "list";
  plans: PlanItem[];
  onDetails: () => void;
  onMap: () => void;
  onCard: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const hasGps = typeof person.latitude === "number" && typeof person.longitude === "number";
  const planLabel =
    person.home_available === false
      ? "—"
      : (person.plans ?? []).map((sp) => sp.name).join(", ") || person.plan || "—";
  const rate = getCustomerTotalRate(person, plans);
  const hasDue = Boolean(dueInfo && dueInfo.months.length > 0);
  const dueText = hasDue
    ? `बाँकी: रु. ${dueInfo!.total.toLocaleString("en-IN")} (${dueInfo!.months.length} महिना)`
    : "✓ चुक्ता";

  if (variant === "list") {
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-card p-2.5 transition-colors hover:bg-accent/40">
        <PersonPhoto
          value={person.locality_photo || ""}
          name={person.name}
          className="size-12 rounded-md"
          onClick={onDetails}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] font-black bg-primary/10 text-primary px-1.5 py-0.5 rounded">
              #{person.card}
            </span>
            <span className="font-bold text-sm truncate">{person.name}</span>
            {natureEmoji(person.nature) && (
              <span title={person.nature} aria-label={person.nature}>
                {natureEmoji(person.nature)}
              </span>
            )}
            {person.pan && (
              <span className="inline-block rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-500/30 px-1.5 py-0.2 font-mono text-[10px] font-bold text-amber-800 dark:text-amber-200">
                PAN {person.pan}
              </span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            वडा {person.ward} · {person.municipality || person.district || "—"} ·{" "}
            {person.tole || person.full_address || "—"}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            {planLabel}
            {rate > 0 && ` · रु. ${rate.toLocaleString("en-IN")}/महिना`}
          </div>
        </div>
        <div className="hidden sm:flex flex-col items-end gap-0.5 shrink-0">
          {person.phone && (
            <a
              href={`tel:${person.phone}`}
              className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
            >
              📞 {person.phone}
            </a>
          )}
          <span className={`text-[10px] font-bold ${hasDue ? "text-warning" : "text-success"}`}>
            {dueText}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {person.phone && (
            <Button asChild size="icon" variant="ghost" className="size-8" title="फोन गर्नुहोस्">
              <a href={`tel:${person.phone}`}>
                <Phone className="size-4 text-success" />
              </a>
            </Button>
          )}
          {hasGps && (
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              onClick={onMap}
              title="नक्सामा हेर्नुहोस्"
            >
              <MapPin className="size-4 text-success" />
            </Button>
          )}
          <Button size="icon" variant="ghost" className="size-8" onClick={onEdit} title="सम्पादन">
            <Edit2 className="size-4" />
          </Button>
        </div>
      </div>
    );
  }

  const isGrid = variant === "grid";
  return (
    <div className="flex flex-col justify-between overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md">
      <div className={isGrid ? "space-y-2 p-2.5" : "space-y-3 p-3.5"}>
        <div className="flex items-center gap-2.5">
          <PersonPhoto
            value={person.locality_photo || ""}
            name={person.name}
            className={isGrid ? "size-12" : "size-16"}
            onClick={onDetails}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[10px] font-black bg-primary/10 text-primary px-1.5 py-0.5 rounded">
                #{person.card}
              </span>
              {person.nature && (
                <span className="truncate text-[10px] font-semibold text-muted-foreground">
                  {natureEmoji(person.nature)} {person.nature}
                </span>
              )}
            </div>
            <h3
              className={`mt-0.5 truncate font-extrabold text-foreground ${isGrid ? "text-xs" : "text-sm"}`}
              title={person.name}
            >
              {person.name}
            </h3>
            <div className="truncate text-[11px] text-muted-foreground">
              वडा {person.ward} · {person.tole || person.full_address || "—"}
            </div>
          </div>
        </div>

        {person.pan && (
          <div className="rounded-md border border-amber-500/30 bg-amber-50/60 px-2 py-1 dark:bg-amber-950/20">
            <div className="text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              PAN
            </div>
            <div className="truncate font-mono text-xs font-black text-foreground">{person.pan}</div>
          </div>
        )}

        {isGrid ? (
          <div className={`truncate text-[10px] font-bold ${hasDue ? "text-warning" : "text-success"}`}>
            {dueText}
          </div>
        ) : (
          <div className="space-y-0.5 text-[11px] text-muted-foreground">
            {planLabel !== "—" && (
              <div className="truncate">
                {planLabel}
                {rate > 0 && ` · रु. ${rate.toLocaleString("en-IN")}/महिना`}
              </div>
            )}
            {person.phone && (
              <div className="truncate font-mono text-foreground">📞 {person.phone}</div>
            )}
            <div className={`font-bold ${hasDue ? "text-warning" : "text-success"}`}>{dueText}</div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1 border-t bg-muted/30 px-2 py-1.5">
        {person.phone && (
          <Button
            asChild
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400"
          >
            <a href={`tel:${person.phone}`}>
              <Phone className="size-3" />
              <span className="hidden xl:inline">Call</span>
            </a>
          </Button>
        )}
        {hasGps && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-1.5 text-[10px] font-bold"
            onClick={onMap}
          >
            <MapPin className="size-3 text-success" />
            <span className="hidden xl:inline">Map</span>
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-1.5 text-[10px] font-bold"
          onClick={onDetails}
        >
          <Eye className="size-3" />
          <span className="hidden xl:inline">Details</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-1.5 text-[10px] font-bold"
          onClick={onCard}
        >
          <CreditCard className="size-3" />
          <span className="hidden xl:inline">Card</span>
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto h-7 px-1.5" onClick={onEdit} title="सम्पादन">
          <Edit2 className="size-3.5" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-1.5 text-destructive"
          onClick={onDelete}
          title="हटाउनुहोस्"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

function Masters() {
  const { query, ward: appWard, setWard, signedIn, isAdmin } = useWorkspace();
  const [selectedWard, setSelectedWard] = useState<string>("all");
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "available" | "not_available" | "business" | "all"
  >("available");
  const [panToast, setPanToast] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "box" | "grid" | "list">("table");
  const [openModal, setOpenModal] = useState(false);
  const [editingCard, setEditingCard] = useState<string | null>(null);
  const [editingWard, setEditingWard] = useState<string | null>(null);
  const [viewingMapPerson, setViewingMapPerson] = useState<Person | null>(null);
  const [viewingCardPerson, setViewingCardPerson] = useState<Person | null>(null);
  const [viewingPerson, setViewingPerson] = useState<Person | null>(null);
  const [ledgerTab, setLedgerTab] = useState<"details" | "ledger">("details");
  const plans: PlanItem[] = query.data?.plans ?? [];
  const [form, setForm] = useState<Person>(getEmptyForm(appWard || "1"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const queryClient = useQueryClient();
  const saveRecord = useServerFn(saveCustomer);
  const deleteRecord = useServerFn(deleteCustomer);
  const uploadPhotoFn = useServerFn(uploadLocalityPhoto);
  const deletePhotoFn = useServerFn(deleteLocalityPhoto);

  // Locality photo state
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [photoSizeKb, setPhotoSizeKb] = useState<number | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [camOpening, setCamOpening] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [lastReverseAddress, setLastReverseAddress] = useState<LocationAddressResult | null>(null);
  const toleManualRef = useRef(false);
  const locationManualRef = useRef(false);
  const toleMasterList = useMemo<ToleMasterItem[]>(() => {
    const rows = (query.data?.toles ?? []) as ToleMasterItem[];
    if (rows.length > 0) return rows;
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
  }, [query.data?.toles]);
  const gpsInference = useMemo(
    () =>
      suggestTolesFromGps({
        latitude: form.latitude,
        longitude: form.longitude,
        toles: toleMasterList,
        people: query.data?.people ?? [],
        reverseAddress: lastReverseAddress,
        preferredMunicipality: form.municipality,
        preferredWard: editingWard ?? form.ward,
        limit: 8,
      }),
    [
      form.latitude,
      form.longitude,
      toleMasterList,
      query.data?.people,
      lastReverseAddress,
      form.municipality,
      editingWard,
      form.ward,
    ],
  );
  const selectedToleInfo = useMemo(() => {
    const cleanTole = (form.tole || "").trim();
    if (!cleanTole) return null;
    const normMuni = normalizeMunicipalityName(form.municipality);
    return (
      toleMasterList.find(
        (t) =>
          (t.tole || "").trim() === cleanTole &&
          (!form.ward || (t.ward || "").trim() === form.ward.trim()) &&
          (!normMuni ||
            !t.municipality ||
            normalizeMunicipalityName(t.municipality) === normMuni),
      ) ??
      toleMasterList.find((t) => (t.tole || "").trim() === cleanTole) ??
      null
    );
  }, [toleMasterList, form.tole, form.ward, form.municipality]);

  const filteredWardMasterToles = useMemo(() => {
    const tmActive = toleMasterList.filter((t) => t.is_active !== false && t.tole);
    const normMuni = normalizeMunicipalityName(form.municipality);
    return tmActive.filter(
      (t) =>
        (!normMuni || normalizeMunicipalityName(t.municipality) === normMuni) &&
        (!form.ward || (t.ward || "").trim() === form.ward.trim()),
    );
  }, [toleMasterList, form.municipality, form.ward]);
  const ghardhaniOptions = useMemo(() => {
    const rows = query.data?.people ?? [];
    const cleanTole = (form.tole || "").trim();
    const cleanWard = (form.ward || "").trim();
    let filtered = cleanTole
      ? rows.filter(
          (p) =>
            (!cleanWard || String(p.ward ?? "").trim() === cleanWard) &&
            String(p.tole ?? "").trim() === cleanTole,
        )
      : rows.slice();
    const currentRef = form.ghardhani_ref || "";
    if (currentRef && !filtered.some((p) => `${p.ward}:${p.card}` === currentRef)) {
      const selected = rows.find((p) => `${p.ward}:${p.card}` === currentRef);
      if (selected) filtered = [...filtered, selected];
    }
    return filtered
      .slice()
      .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")))
      .map((p) => ({
        value: `${p.ward}:${p.card}`,
        label: `${p.name} — वडा ${p.ward}, कार्ड नं. ${p.card}`,
      }));
  }, [query.data?.people, form.tole, form.ward, form.ghardhani_ref]);
  const formPhotoSrc = useLocalityPhotoSrc(form.locality_photo);
  const viewerPhotoSrc = useLocalityPhotoSrc(viewingMapPerson?.locality_photo || "");
  const viewPhotoSrc = useLocalityPhotoSrc(viewingPerson?.locality_photo || "");
  // Size shown from the upload, or derived from the loaded data URL so it is
  // visible on mobile and after the form is reopened/reloaded.
  const shownPhotoKb =
    photoSizeKb ??
    (formPhotoSrc.startsWith("data:")
      ? Math.round(((formPhotoSrc.length - formPhotoSrc.indexOf(",") - 1) * 3) / 4 / 1024)
      : null);

  /** Mobile browsers hang on getUserMedia inside webviews/previews; the native
   *  camera input is instant and reliable there, so use it on touch devices. */
  const isMobileDevice = () =>
    typeof navigator !== "undefined" &&
    (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)));

  const openCamera = async () => {
    if (isMobileDevice()) {
      // Native OS camera app — no permission prompt stalls
      cameraInputRef.current?.click();
      return;
    }
    setCamErr("");
    setCamOpening(true);
    const timeout = setTimeout(() => {
      setCamOpening(false);
      setCamErr(
        "क्यामेरा खोल्न सकिएन। फोन/कम्प्युटरको क्यामेरा अनुमति दिनुहोस् वा ग्यालरीबाट छान्नुहोस्।",
      );
    }, 6000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      clearTimeout(timeout);
      setCamOpening(false);
      streamRef.current = stream;
      setCamOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      clearTimeout(timeout);
      setCamOpening(false);
      setCamErr(
        "क्यामेरा खोल्न सकिएन। फोन/कम्प्युटरको क्यामेरा अनुमति दिनुहोस् वा ग्यालरीबाट छान्नुहोस्।",
      );
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOpen(false);
  };

  const resizeToJpeg = (source: Blob, maxDim = 1280, quality = 0.78): Promise<Blob> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(source);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("क्यानभासमा फोटो बनाउन सकिएन।"))),
          "image/jpeg",
          quality,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("फोटो फाइल पढ्न सकिएन।"));
      };
      img.src = url;
    });

  /** Iteratively re-encodes the JPEG until it fits the byte target (quality first, then size). */
  const compressToTarget = async (source: Blob, targetBytes = 20 * 1024): Promise<Blob> => {
    let maxDim = 1024;
    let blob = await resizeToJpeg(source, maxDim, 0.8);
    for (const q of [0.7, 0.6, 0.5, 0.4, 0.3, 0.22, 0.15]) {
      if (blob.size <= targetBytes) return blob;
      blob = await resizeToJpeg(source, maxDim, q);
    }
    for (const dim of [640, 480, 400, 320, 240]) {
      if (blob.size <= targetBytes) return blob;
      maxDim = dim;
      blob = await resizeToJpeg(source, maxDim, 0.4);
      for (const q of [0.3, 0.22, 0.15]) {
        if (blob.size <= targetBytes) return blob;
        blob = await resizeToJpeg(source, maxDim, q);
      }
    }
    return blob;
  };

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("फोटो फाइल पढ्न सकिएन।"));
      reader.readAsDataURL(blob);
    });

  const uploadPhoto = async (blob: Blob) => {
    setPhotoBusy(true);
    setPhotoErr("");
    setPhotoSizeKb(null);
    try {
      const small = await compressToTarget(blob);
      setPhotoSizeKb(Math.round(small.size / 1024));
      const dataUrl = await blobToDataUrl(small);
      const res = await uploadPhotoFn({
        data: { ward: form.ward || "1", card: form.card || "", dataUrl },
      });
      setForm((prev) => ({ ...prev, locality_photo: res.ref }));
    } catch (e) {
      setPhotoErr(
        e instanceof Error && e.message
          ? e.message
          : "फोटो अपलोड गर्न सकिएन। पुनः प्रयास गर्नुहोस्।",
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const handlePhotoFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setPhotoErr("कृपया फोटो (image) फाइल छान्नुहोस्।");
      return;
    }
    await uploadPhoto(file);
  };

  const captureCamera = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) {
      setCamErr("क्यामेरा तयार भइरहेको छ, एकछिन पर्खनुहोस्।");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        stopCamera();
        if (blob) void uploadPhoto(blob);
      },
      "image/jpeg",
      0.85,
    );
  };

  const removePhoto = () => {
    const existing = form.locality_photo;
    setForm((prev) => ({ ...prev, locality_photo: "" }));
    if (existing) {
      // Best-effort delete through the authenticated server function; failures are ignored.
      void deletePhotoFn({ data: { ref: existing } }).catch(() => undefined);
    }
  };

  // Tole Merge / Rename state
  const bulkRenameToleFn = useServerFn(bulkRenameTole);
  const [toleMergeOpen, setToleMergeOpen] = useState(false);
  const [selectedSourceToles, setSelectedSourceToles] = useState<string[]>([]);
  const [targetToleName, setTargetToleName] = useState("");
  const [mergingTole, setMergingTole] = useState(false);
  const [toleMergeMsg, setToleMergeMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Opening dues state (for the modal form UI)
  const [openingDueFY, setOpeningDueFY] = useState<number>(2082);
  const [openingDueMonth, setOpeningDueMonth] = useState<number>(3); // Shrawan = index 3
  const [openingDueAmount, setOpeningDueAmount] = useState<string>("");

  // Dues calculation for the active customer form (auto-updates when receipts are billed)
  const allReceipts = useMemo(() => query.data?.receipts ?? [], [query.data?.receipts]);
  const formPaidSet = useMemo(() => {
    if (!form.card) return new Set<string>();
    return new Set(
      allReceipts
        .filter((r) => r.ward === form.ward && r.card.toLowerCase() === form.card.toLowerCase())
        .flatMap((r) => r.months.map((m) => `${m.year ?? r.year}:${m.m}`)),
    );
  }, [allReceipts, form.ward, form.card]);

  const formDueMonths: DueMonth[] = useMemo(() => {
    const auto = form.joining_date ? getDueMonths(form.joining_date, formPaidSet, todayBS()) : [];
    return mergeOpeningDues(auto, form.opening_dues, formPaidSet);
  }, [form.joining_date, form.opening_dues, formPaidSet]);

  const formMonthlyFee = useMemo(() => {
    return (form.plans || []).reduce(
      (acc, sp) => acc + sp.chargeable_amount * (sp.quantity || 1),
      0,
    );
  }, [form.plans]);

  const formDueByFY = useMemo(() => {
    const map = new Map<number, DueMonth[]>();
    formDueMonths.forEach((dm) => {
      if (!map.has(dm.fy)) map.set(dm.fy, []);
      map.get(dm.fy)!.push(dm);
    });
    return map;
  }, [formDueMonths]);

  const formTotalDueAmount = formDueMonths.reduce((s, dm) => s + (dm.amount ?? formMonthlyFee), 0);
  const formOverdueCount = formDueMonths.filter((d) => d.isOverdue).length;

  const allPeopleList = useMemo(() => query.data?.people ?? [], [query.data?.people]);
  const { availableCount, notAvailableCount, businessCount } = useMemo(() => {
    let available = 0;
    let notAvailable = 0;
    let business = 0;
    for (const p of allPeopleList) {
      if (p.home_available === false) notAvailable += 1;
      else available += 1;
      if (p.pan?.trim()) business += 1;
    }
    return { availableCount: available, notAvailableCount: notAvailable, businessCount: business };
  }, [allPeopleList]);

  // Pre-build search haystack + numeric card key once per customer list change
  const indexedPeople = useMemo(() => {
    return allPeopleList.map((p) => {
      const planNames = p.plans?.map((x) => x.name).join(" ") || "";
      const haystack =
        `${p.name} ${p.card} ${p.district ?? ""} ${p.municipality ?? ""} ${p.tole} ${p.ward} ${p.phone} ${p.email ?? ""} ${p.pan ?? ""} ${p.full_address ?? ""} ${p.plan ?? ""} ${planNames} ${p.joining_date ?? ""} ${p.nature ?? ""} ${p.place_detail ?? ""}`.toLowerCase();
      const cardNum = Number(String(p.card).replace(/\D/g, "")) || 0;
      return { p, haystack, cardNum };
    });
  }, [allPeopleList]);

  const people = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = indexedPeople
      .filter(({ p, haystack }) => {
        if (availabilityFilter === "available" && p.home_available === false) return false;
        if (availabilityFilter === "not_available" && p.home_available !== false) return false;
        if (availabilityFilter === "business" && !p.pan?.trim()) return false;
        if (selectedWard !== "all" && p.ward !== selectedWard) return false;
        if (term && !haystack.includes(term)) return false;
        return true;
      })
      .sort((a, b) => {
        if (b.cardNum !== a.cardNum) return b.cardNum - a.cardNum;
        return String(b.p.ward).localeCompare(String(a.p.ward), undefined, { numeric: true });
      });
    return filtered.map((item) => item.p);
  }, [indexedPeople, availabilityFilter, selectedWard, search]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedWard, availabilityFilter]);

  const totalPages = Math.ceil(people.length / pageSize) || 1;
  const paginatedPeople = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return people.slice(start, start + pageSize);
  }, [people, currentPage]);

  // Remaining dues per customer (O(N) with pre-indexed paid receipts)
  const peopleDues = useMemo(() => {
    const today = todayBS();
    const paidIndex = indexPaidReceiptsByCustomer(allReceipts);
    const map = new Map<string, { months: DueMonth[]; total: number }>();
    (query.data?.people ?? []).forEach((p) => {
      map.set(
        `${p.ward}-${p.card}`,
        remainingDuesForPerson(
          p.joining_date,
          p.opening_dues,
          allReceipts,
          p.ward,
          p.card,
          getCustomerTotalRate(p, plans),
          today,
          paidIndex,
        ),
      );
    });
    return map;
  }, [query.data?.people, allReceipts, plans]);

  const handleOpenAdd = () => {
    setForm(getEmptyForm(selectedWard !== "all" ? selectedWard : appWard || "1"));
    setLastReverseAddress(null);
    toleManualRef.current = false;
    locationManualRef.current = false;
    setEditingCard(null);
    setEditingWard(null);
    setErr("");
    setOpenModal(true);
  };

  const handleOpenEdit = (p: Person, forceConvertToYes = false) => {
    const isHomeAvailableForEdit = forceConvertToYes ? true : p.home_available !== false;
    let initialPlans: CustomerPlanSubscription[] = [];
    if (!isHomeAvailableForEdit) {
      initialPlans = [];
    } else if (p.plans && Array.isArray(p.plans) && p.plans.length > 0) {
      initialPlans = p.plans.map((sp) => {
        const matched = plans.find((x) => x.id === sp.plan_id);
        return {
          plan_id: sp.plan_id,
          name: sp.name,
          amount: Number(sp.amount) || 0,
          incentive: Number(sp.incentive) || 0,
          chargeable_amount: Number(sp.chargeable_amount) || 0,
          uom: sp.uom || matched?.uom || "महिना (Month)",
          quantity: Math.max(1, Number(sp.quantity) || 1),
          trips:
            Number(sp.trips ?? sp.no_of_trips ?? matched?.trips ?? matched?.no_of_trips ?? 1) || 1,
          no_of_trips:
            Number(sp.no_of_trips ?? sp.trips ?? matched?.no_of_trips ?? matched?.trips ?? 1) || 1,
        };
      });
    } else {
      // No stored plan subscriptions — leave empty so the customer's plan must be
      // selected explicitly (no automatic plan assignment).
      const matchedPlan = matchPlan(plans, p.plan_id, p.plan);
      initialPlans = matchedPlan
        ? [
            {
              plan_id: matchedPlan.id,
              name: matchedPlan.name,
              amount: matchedPlan.amount,
              incentive: matchedPlan.incentive,
              chargeable_amount: matchedPlan.chargeable_amount,
              uom: matchedPlan.uom || "महिना (Month)",
              quantity: 1,
              trips: matchedPlan.trips || matchedPlan.no_of_trips || 1,
              no_of_trips: matchedPlan.trips || matchedPlan.no_of_trips || 1,
            },
          ]
        : [];
    }

    const isPlaceholderName = (p.name || "").trim() === "घरमा नभेटिएको (Pending)";
    const isPlaceholderTole = (p.tole || "").trim() === "अज्ञात";
    setLastReverseAddress(null);
    toleManualRef.current = !(forceConvertToYes && isPlaceholderTole) && Boolean(p.tole?.trim());
    locationManualRef.current = Boolean(p.district?.trim() || p.municipality?.trim());

    setForm({
      card: p.card,
      name: forceConvertToYes && isPlaceholderName ? "" : p.name,
      district: normalizeDistrictName(p.district) || p.district || "",
      municipality: normalizeMunicipalityName(p.municipality) || "",
      ward: p.ward,
      tole: forceConvertToYes && isPlaceholderTole ? "" : p.tole,
      phone: p.phone || "",
      email: p.email || "",
      pan: p.pan || "",
      full_address: p.full_address || "",
      plans: initialPlans,
      plan: initialPlans.map((ip) => ip.name).join(", "),
      plan_id: initialPlans[0]?.plan_id || "",
      joining_date: p.joining_date || todayBS(),
      latitude: p.latitude ?? null,
      longitude: p.longitude ?? null,
      gps_accuracy: p.gps_accuracy ?? null,
      opening_dues: Array.isArray(p.opening_dues) ? p.opening_dues : [],
      locality_photo: p.locality_photo || "",
      nature: p.nature || "",
      place_detail: p.place_detail || "",
      home_area_sqft: p.home_area_sqft ?? null,
      no_of_floors: p.no_of_floors ?? null,
      no_of_rooms: p.no_of_rooms ?? null,
      no_of_rental_rooms: p.no_of_rental_rooms ?? null,
      ghardhani_name: p.ghardhani_name || "",
      ghardhani_ref: p.ghardhani_ref || "",
      home_available: isHomeAvailableForEdit,
    });
    setEditingCard(p.card);
    setEditingWard(p.ward);
    setErr("");
    setOpenModal(true);
  };

  const addPlanToCustomer = (planItem: PlanItem) => {
    setForm((prev) => {
      const existing = prev.plans || [];
      const foundIdx = existing.findIndex((x) => x.plan_id === planItem.id);
      let updated: CustomerPlanSubscription[];
      if (foundIdx >= 0) {
        updated = existing.map((sp, idx) =>
          idx === foundIdx ? { ...sp, quantity: (sp.quantity || 1) + 1 } : sp,
        );
      } else {
        updated = [
          ...existing,
          {
            plan_id: planItem.id,
            name: planItem.name,
            amount: planItem.amount,
            incentive: planItem.incentive,
            chargeable_amount: planItem.chargeable_amount,
            uom: planItem.uom || "महिना (Month)",
            quantity: 1,
            trips: planItem.trips || planItem.no_of_trips || 1,
            no_of_trips: planItem.trips || planItem.no_of_trips || 1,
          },
        ];
      }
      return {
        ...prev,
        plans: updated,
        plan: updated.map((sp) => sp.name).join(", "),
        plan_id: updated[0]?.plan_id || prev.plan_id,
      };
    });
  };

  const updatePlanTrips = (planId: string, trips: number) => {
    const t = Math.max(1, trips);
    setForm((prev) => {
      const updated = (prev.plans || []).map((sp) =>
        sp.plan_id === planId ? { ...sp, trips: t, no_of_trips: t } : sp,
      );
      return {
        ...prev,
        plans: updated,
      };
    });
  };

  const removePlanFromCustomer = (planId: string) => {
    setForm((prev) => {
      const existing = prev.plans || [];
      if (existing.length <= 1) {
        return prev; // keep at least 1 plan
      }
      const updated = existing.filter((x) => x.plan_id !== planId);
      return {
        ...prev,
        plans: updated,
        plan: updated.map((sp) => sp.name).join(", "),
        plan_id: updated[0]?.plan_id || "",
      };
    });
  };

  const updatePlanQuantity = (planId: string, quantity: number) => {
    const q = Math.max(1, quantity);
    setForm((prev) => {
      const updated = (prev.plans || []).map((sp) =>
        sp.plan_id === planId ? { ...sp, quantity: q } : sp,
      );
      return {
        ...prev,
        plans: updated,
      };
    });
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const isHomeAvailable = form.home_available !== false;
    if (!form.ward) {
      setErr("वडा नं. अनिवार्य छ (Ward is required).");
      return;
    }
    if (isHomeAvailable && (!form.name.trim() || !form.tole.trim())) {
      setErr("वडा नं., नाम र टोल अनिवार्य छन् (Ward, name and tole are required).");
      return;
    }
    if (form.phone.trim() && !/^9\d{9}$/.test(form.phone.trim())) {
      setErr(
        "सम्पर्क नं. ९ बाट सुरु हुने १० अंकको हुनुपर्दछ (Phone must be 10 digits starting with 9).",
      );
      return;
    }
    if (form.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setErr("इमेल ठेगाना अमान्य छ (Invalid email address format).");
      return;
    }
    if (isHomeAvailable && (!form.plans || form.plans.length === 0)) {
      setErr("कम्तिमा एउटा सेवा योजना छनोट गर्नुहोस् (Please select at least one plan).");
      return;
    }
    if (editingCard && editingWard && form.ward !== editingWard) {
      setErr(
        "सम्पादनमा वडा नं परिवर्तन गर्न मिल्दैन — पुरानो वडाबाट मेटेर नयाँ वडामा थप्नुहोस् (Ward cannot be changed while editing; delete from the old ward and add again).",
      );
      return;
    }
    if (form.card.trim()) {
      const dup = (query.data?.people ?? []).find(
        (p) => p.ward === form.ward && p.card === form.card.trim() && p.card !== editingCard,
      );
      if (dup) {
        setErr(
          `वडा ${form.ward} मा कार्ड नं. ${form.card.trim()} पहिले नै दर्ता छ (${dup.name}) (Card number already used in ward ${form.ward}).`,
        );
        return;
      }
    }

    if (form.ghardhani_ref) {
      const [gWard, gCard] = form.ghardhani_ref.split(":");
      const ghardhani = (query.data?.people ?? []).find(
        (p) => p.ward === gWard && p.card === gCard,
      );
      if (!ghardhani) {
        setErr(
          "छानिएको घरधनी ग्राहक मास्टरमा फेला परेन (Selected ghardhani was not found in People Master).",
        );
        return;
      }
      form.ghardhani_name = ghardhani.name;
    }

    setBusy(true);
    setErr("");
    try {
      const plansForSave = isHomeAvailable ? form.plans || [] : [];
      form.plans = plansForSave;
      form.plan = plansForSave
        .map((sp) =>
          sp.quantity && sp.quantity > 1 ? `${sp.name} (${sp.quantity} ${sp.uom || ""})` : sp.name,
        )
        .join(", ");
      form.plan_id = plansForSave[0]?.plan_id || "";

      await saveRecord({
        data: {
          ...form,
          home_available: form.home_available !== false,
          name:
            form.name.trim() ||
            (form.home_available === false ? "घरमा नभेटिएको (Pending)" : ""),
          tole: form.tole.trim() || (form.home_available === false ? "अज्ञात" : ""),
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setOpenModal(false);
      setForm(getEmptyForm(selectedWard !== "all" ? selectedWard : appWard || "1"));
      setEditingCard(null);
      setEditingWard(null);
    } catch (e) {
      setErr(
        e instanceof Error ? e.message : "ग्राहक सुरक्षित गर्न सकिएन (Could not save customer).",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(person: Person) {
    if (
      !window.confirm(
        `Are you sure you want to delete customer ${person.name} (Card: ${person.card})?`,
      )
    )
      return;
    try {
      await deleteRecord({ data: { ward: person.ward, card: person.card } });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Could not delete customer.");
    }
  }

  return (
    <WorkspacePage title="People Master">
      {/* Top Header & Navigation Tabs */}
      <div className="mb-4 flex flex-wrap items-center gap-2 border-b pb-3">
        <Button
          type="button"
          size="sm"
          variant={availabilityFilter === "available" ? "default" : "outline"}
          onClick={() => {
            setAvailabilityFilter("available");
            setCurrentPage(1);
          }}
          className={`font-bold ${
            availabilityFilter === "available"
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          उपलब्ध ग्राहक ({availableCount})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={availabilityFilter === "not_available" ? "default" : "outline"}
          onClick={() => {
            setAvailabilityFilter("not_available");
            setCurrentPage(1);
          }}
          className={`font-bold ${
            availabilityFilter === "not_available"
              ? "bg-violet-600 text-white hover:bg-violet-700"
              : "border-violet-500/50 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-950/30 dark:text-violet-300"
          }`}
        >
          घरमा नभेटिएका / अपूर्ण ({notAvailableCount})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={availabilityFilter === "business" ? "default" : "outline"}
          onClick={() => {
            setAvailabilityFilter("business");
            setCurrentPage(1);
          }}
          className={`gap-1.5 font-bold ${
            availabilityFilter === "business"
              ? "bg-amber-600 text-white hover:bg-amber-700"
              : "border-amber-500/50 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-300"
          }`}
        >
          <Building2 className="size-3.5" />
          <span>व्यवसाय / PAN ({businessCount})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={availabilityFilter === "all" ? "default" : "outline"}
          onClick={() => {
            setAvailabilityFilter("all");
            setCurrentPage(1);
          }}
          className="font-bold"
        >
          सबै ({allPeopleList.length})
        </Button>
      </div>

      {panToast && (
        <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Copy className="size-3.5" /> {panToast}
          </span>
          <button type="button" onClick={() => setPanToast(null)} className="text-xs underline">
            बन्द
          </button>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {/* Ward filter dropdown */}
          <div className="flex items-center gap-1.5 bg-card border rounded-md px-2 py-1.5 text-xs">
            <span className="font-semibold text-muted-foreground">वडा (Ward):</span>
            <SearchSelect
              value={selectedWard}
              onChange={(value) => setSelectedWard(value)}
              className="w-auto"
              options={[
                { value: "all", label: "सबै वडा (All Wards)" },
                ...Array.from({ length: 16 }, (_, i) => String(i + 1)).map((w) => ({
                  value: w,
                  label: `वडा ${w}`,
                })),
              ]}
            />
          </div>

          <div className="relative max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Search people"
              className="w-full rounded-md border bg-card py-2 pl-9 pr-3 text-sm"
              placeholder="खोज्नुहोस्: नाम, कार्ड नं., योजना, इमेल, जिल्ला, न.पा., टोल वा सम्पर्क"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="text-sm text-muted-foreground">{people.length} people</span>
          <div className="inline-flex items-center rounded-md border bg-card p-0.5">
            {(
              [
                { id: "table", label: "तालिका", icon: Table },
                { id: "box", label: "बक्स", icon: LayoutGrid },
                { id: "grid", label: "ग्रिड", icon: Grid3x3 },
                { id: "list", label: "सूची", icon: List },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setViewMode(id);
                  setCurrentPage(1);
                }}
                title={label}
                aria-pressed={viewMode === id}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold transition-colors ${
                  viewMode === id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent"
                }`}
              >
                <Icon className="size-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!signedIn}
            onClick={() => {
              setSelectedSourceToles([]);
              setTargetToleName("");
              setToleMergeMsg(null);
              setToleMergeOpen(true);
            }}
            className="gap-1.5"
          >
            <ArrowRightLeft className="size-4" />
            <span>टोल मिलाउनुहोस् (Merge Tole)</span>
          </Button>
          <Button onClick={handleOpenAdd} disabled={!signedIn}>
            <Plus className="mr-1 size-4" /> नयाँ ग्राहक थप्नुहोस् (Add Person)
          </Button>
        </div>
      </div>

      {viewMode !== "table" && (
        <div className="space-y-4">
          <div
            className={
              viewMode === "grid"
                ? "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                : viewMode === "box"
                  ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                  : "flex flex-col gap-2"
            }
          >
            {paginatedPeople.map((p) => (
              <PersonTile
                key={`${p.ward}-${p.card}`}
                person={p}
                variant={viewMode as "box" | "grid" | "list"}
                plans={plans}
                dueInfo={peopleDues.get(`${p.ward}-${p.card}`)}
                onDetails={() => {
                  setViewingPerson(p);
                  setLedgerTab("details");
                }}
                onMap={() => setViewingMapPerson(p)}
                onCard={() => setViewingCardPerson(p)}
                onEdit={() => handleOpenEdit(p)}
                onDelete={() => handleDelete(p)}
              />
            ))}
          </div>

          {!people.length && (
            <div className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">
              {search
                ? "कुनै ग्राहक फेला परेन (No matching people)."
                : "कुनै ग्राहक भेटिएन। 'Add Person' थिची नयाँ ग्राहक दर्ता गर्नुहोस्।"}
            </div>
          )}

          {people.length > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-xs">
              <span className="font-semibold text-muted-foreground">
                देखाउँदै {(currentPage - 1) * pageSize + 1}–
                {Math.min(currentPage * pageSize, people.length)} / जम्मा {people.length} ग्राहक
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-7 px-2.5 text-xs font-semibold"
                >
                  अघिल्लो (Prev)
                </Button>
                <span className="px-2 font-mono font-bold text-foreground">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-7 px-2.5 text-xs font-semibold"
                >
                  पछिल्लो (Next)
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {viewMode === "table" && (
        availabilityFilter === "business" ? (
        <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/60 font-bold text-foreground text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3.5">कार्ड र व्यवसाय (Business)</th>
                <th className="px-3 py-3.5">प्यान (PAN)</th>
                <th className="px-3 py-3.5">योजना तथा दर (Plan & Rate)</th>
                <th className="px-3 py-3.5">ठेगाना (Address & Ward)</th>
                <th className="px-3 py-3.5">सम्पर्क (Contact)</th>
                <th className="px-3 py-3.5">दर्ता र स्थिति (Status & Dues)</th>
                <th className="px-4 py-3.5 text-right">कार्य (Actions)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {paginatedPeople.map((p) => {
                const hasGps = typeof p.latitude === "number" && typeof p.longitude === "number";
                const remain = peopleDues.get(`${p.ward}-${p.card}`);
                return (
                  <tr key={`${p.ward}-${p.card}`} className="transition-colors hover:bg-accent/40">
                    {/* 1. Business & Card */}
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <PersonPhoto
                          value={p.locality_photo || ""}
                          name={p.name}
                          className="size-9 rounded-md"
                          onClick={() => {
                            setViewingPerson(p);
                            setLedgerTab("details");
                          }}
                        />
                        <span className="font-mono text-xs font-black bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded-md shrink-0 shadow-2xs">
                          #{p.card}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-sm text-foreground">
                            <span className="truncate">{p.name}</span>
                            {natureEmoji(p.nature) && (
                              <span
                                className="text-base shrink-0 leading-none"
                                title={p.nature}
                                aria-label={p.nature}
                              >
                                {natureEmoji(p.nature)}
                              </span>
                            )}
                          </div>
                          {p.nature && (
                            <div className="text-[10px] text-muted-foreground mt-0.5">{p.nature}</div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* 2. PAN */}
                    <td className="p-3.5">
                      <div className="flex flex-col gap-1 items-start">
                        <span className="font-mono text-xs font-black text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-500/40 px-2 py-0.5 rounded-md">
                          {p.pan}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            openIrdPanSearch(p.pan || "", (msg) => {
                              setPanToast(msg);
                              setTimeout(() => setPanToast(null), 5000);
                            })
                          }
                          className="h-7 gap-1 text-[10px] font-bold border-amber-500/50 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                          title="PAN कपी गरी IRD पोर्टलमा खोज्नुहोस्"
                        >
                          <ExternalLink className="size-3" />
                          <span>Search PAN</span>
                        </Button>
                      </div>
                    </td>

                    {/* 3. Plan & Rate */}
                    <td className="p-3.5">
                      {p.home_available === false ? (
                        <span className="text-muted-foreground text-xs">—</span>
                      ) : p.plans && p.plans.length > 0 ? (
                        <div className="flex flex-col gap-1 items-start max-w-[200px]">
                          <span className="text-xs font-semibold text-primary truncate">
                            {p.plans.map((sp) => sp.name).join(", ")}
                          </span>
                          <span className="text-[11px] font-extrabold text-foreground">
                            रु. {getCustomerTotalRate(p, plans).toLocaleString("en-IN")}/महिना
                          </span>
                        </div>
                      ) : p.plan ? (
                        <span className="inline-block rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-xs font-bold text-primary">
                          {p.plan}
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </td>

                    {/* 4. Address & Ward */}
                    <td className="p-3.5">
                      <div className="flex flex-col gap-0.5 max-w-[200px]">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-muted px-1.5 py-0.2 text-[11px] font-bold text-foreground">
                            वडा {p.ward}
                          </span>
                          <span className="text-xs font-semibold text-foreground truncate">
                            {p.municipality || p.district || "—"}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {p.tole || p.full_address || "—"}
                        </div>
                      </div>
                    </td>

                    {/* 5. Contact */}
                    <td className="p-3.5">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {p.phone ? `📞 ${p.phone}` : "—"}
                        </span>
                        {p.email && (
                          <span
                            className="text-[11px] text-muted-foreground truncate max-w-[160px]"
                            title={p.email}
                          >
                            ✉️ {p.email}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 6. Joined Date & Dues Status */}
                    <td className="p-3.5">
                      <div className="flex flex-col gap-1 items-start">
                        {p.joining_date && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                            <CalendarIcon className="size-3" />
                            {np(p.joining_date)}
                          </span>
                        )}
                        {remain && remain.months.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                            className="inline-block rounded-full bg-warning/10 border border-warning/30 px-2 py-0.5 text-[10px] font-bold text-warning hover:bg-warning/20 transition-colors text-left"
                            title="लेजर हेर्नुहोस् (View Customer Ledger)"
                          >
                            बाँकी: रु. {remain.total.toLocaleString("en-IN")} ({remain.months.length} महिना)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                            className="inline-block rounded-full bg-success/10 border border-success/30 px-2 py-0.5 text-[10px] font-bold text-success hover:bg-success/20 transition-colors"
                            title="लेजर हेर्नुहोस् (View Customer Ledger)"
                          >
                            ✓ चुक्ता (लेजर)
                          </button>
                        )}
                      </div>
                    </td>

                    {/* 7. Actions */}
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {p.phone && (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 border-success/40 bg-success/10 px-2 text-xs font-semibold text-success hover:bg-success/20"
                            title="फोन गर्नुहोस् (Call)"
                          >
                            <a href={`tel:${p.phone}`}>
                              <Phone className="size-3.5" />
                              <span className="hidden lg:inline">Call</span>
                            </a>
                          </Button>
                        )}
                        {hasGps && (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 border-info/40 bg-info/10 px-2 text-xs font-semibold text-info hover:bg-info/20"
                            title="दिशा (Google Maps Direction)"
                          >
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Navigation className="size-3.5" />
                            </a>
                          </Button>
                        )}
                        {hasGps && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 border-success/40 bg-success/10 px-2 text-xs font-semibold text-success hover:bg-success/20"
                            title="नक्सामा हेर्नुहोस् (View on GPS Map)"
                            onClick={() => setViewingMapPerson(p)}
                          >
                            <MapPin className="size-3.5 text-success" />
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 border-info/40 bg-info/10 px-2 text-xs font-semibold text-info hover:bg-info/20"
                          title="फोटो र विवरण (Photo & Details)"
                          onClick={() => { setViewingPerson(p); setLedgerTab("details"); }}
                        >
                          <Eye className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 border-primary/40 bg-primary/10 px-2 text-xs font-semibold text-primary hover:bg-primary/20"
                          title="डिजिटल परिचय पत्र (Digital ID Card)"
                          onClick={() => setViewingCardPerson(p)}
                        >
                          <CreditCard className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg"
                          title="सम्पादन गर्नुहोस् (Edit business)"
                          onClick={() => handleOpenEdit(p)}
                        >
                          <Edit2 className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                          title="हटाउनुहोस् (Delete business)"
                          onClick={() => handleDelete(p)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!people.length && (
                <EmptyRows columns={7} text="PAN नम्बर दर्ता भएको कुनै व्यवसाय फेला परेन।" />
              )}
            </tbody>
          </table>

          {people.length > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 bg-muted/20 text-xs">
              <span className="text-muted-foreground font-semibold">
                देखाउँदै {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, people.length)} / जम्मा {people.length} व्यवसाय
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-7 px-2.5 text-xs font-semibold"
                >
                  अघिल्लो (Prev)
                </Button>
                <span className="px-2 font-mono font-bold text-foreground">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-7 px-2.5 text-xs font-semibold"
                >
                  पछिल्लो (Next)
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/60 font-bold text-foreground text-xs uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3.5">कार्ड र ग्राहक (Customer)</th>
              <th className="px-3 py-3.5">योजना तथा दर (Plan & Rate)</th>
              <th className="px-3 py-3.5">ठेगाना (Address & Ward)</th>
              <th className="px-3 py-3.5">सम्पर्क (Contact)</th>
              <th className="px-3 py-3.5">दर्ता र स्थिति (Status & Dues)</th>
              <th className="px-4 py-3.5 text-right">कार्य (Actions)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {paginatedPeople.map((p) => {
              const hasGps = typeof p.latitude === "number" && typeof p.longitude === "number";
              return (
                <tr key={`${p.ward}-${p.card}`} className="transition-colors hover:bg-accent/40">
                  {/* 1. Customer & Card */}
                  <td className="p-3.5">
                    <div className="flex items-center gap-2.5">
                      <PersonPhoto
                        value={p.locality_photo || ""}
                        name={p.name}
                        className="size-9 rounded-md"
                        onClick={() => {
                          setViewingPerson(p);
                          setLedgerTab("details");
                        }}
                      />
                      <span className="font-mono text-xs font-black bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded-md shrink-0 shadow-2xs">
                        #{p.card}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-sm text-foreground">
                          <span className="truncate">{p.name}</span>
                          {p.home_available === false && (
                            <span className="inline-flex items-center rounded-full bg-violet-100 dark:bg-violet-950/60 border border-violet-300 dark:border-violet-700 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300 shrink-0">
                              घरमा नभेटिएको (Pending)
                            </span>
                          )}
                          {natureEmoji(p.nature) && (
                            <span
                              className="text-base shrink-0 leading-none"
                              title={p.nature}
                              aria-label={p.nature}
                            >
                              {natureEmoji(p.nature)}
                            </span>
                          )}
                        </div>
                        {p.pan && (
                          <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                            प्यान: {p.pan}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* 2. Plan & Rate */}
                  <td className="p-3.5">
                    {p.home_available === false ? (
                      <span className="text-muted-foreground text-xs">—</span>
                    ) : p.plans && p.plans.length > 0 ? (
                      <div className="flex flex-col gap-1 items-start max-w-[220px]">
                        {p.plans.map((sp, idx) => {
                          const qty = sp.quantity || 1;
                          const totalAmt = (sp.chargeable_amount || 0) * qty;
                          return (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-xs font-semibold text-primary"
                              title={`${sp.name}: रु. ${sp.chargeable_amount}/${sp.uom || "महिना"}`}
                            >
                              <span>{sp.name}</span>
                              <span
                                className="rounded bg-primary/20 px-1 py-0.2 text-[10px] font-bold"
                                title="ट्रिप संख्या"
                              >
                                {sp.trips ?? sp.no_of_trips ?? 1} ट्रिप
                              </span>
                              {qty > 1 && (
                                <span className="rounded bg-primary/20 px-1 py-0.2 text-[10px] font-bold">
                                  {qty}x
                                </span>
                              )}
                              <span className="text-[10px] text-muted-foreground font-mono">
                                (रु. {totalAmt.toLocaleString("en-IN")})
                              </span>
                            </span>
                          );
                        })}
                        {p.plans.length > 1 && (
                          <span className="text-[11px] font-extrabold text-foreground">
                            कुल: रु. {getCustomerTotalRate(p, plans).toLocaleString("en-IN")}/महिना
                          </span>
                        )}
                      </div>
                    ) : p.plan ? (
                      <span className="inline-block rounded-md bg-primary/10 border border-primary/20 px-2 py-0.5 text-xs font-bold text-primary">
                        {p.plan}
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </td>

                  {/* 3. Address & Ward */}
                  <td className="p-3.5">
                    <div className="flex flex-col gap-0.5 max-w-[200px]">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-muted px-1.5 py-0.2 text-[11px] font-bold text-foreground">
                          वडा {p.ward}
                        </span>
                        <span className="text-xs font-semibold text-foreground truncate">
                          {p.municipality || p.district || "—"}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {p.tole || p.full_address || "—"}
                      </div>
                      {placeDetailLabel(p) && (
                        <div className="text-[10px] text-muted-foreground font-medium truncate">
                          🏠 {placeDetailLabel(p)}
                        </div>
                      )}
                    </div>
                  </td>

                  {/* 4. Contact */}
                  <td className="p-3.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {p.phone ? `📞 ${p.phone}` : "—"}
                      </span>
                      {p.email && (
                        <span
                          className="text-[11px] text-muted-foreground truncate max-w-[160px]"
                          title={p.email}
                        >
                          ✉️ {p.email}
                        </span>
                      )}
                    </div>
                  </td>

                  {/* 5. Joined Date & Dues Status */}
                  <td className="p-3.5">
                    <div className="flex flex-col gap-1 items-start">
                      {p.joining_date && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                          <CalendarIcon className="size-3" />
                          {np(p.joining_date)}
                        </span>
                      )}
                      {(() => {
                        const remain = peopleDues.get(`${p.ward}-${p.card}`);
                        if (!remain) {
                          return (
                            <button
                              type="button"
                              onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                              className="inline-block rounded-full bg-success/10 border border-success/30 px-2 py-0.5 text-[10px] font-bold text-success hover:bg-success/20 transition-colors"
                              title="लेजर हेर्नुहोस् (View Customer Ledger)"
                            >
                              ✓ चुक्ता (लेजर)
                            </button>
                          );
                        }
                        return remain.months.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                            className="inline-block rounded-full bg-warning/10 border border-warning/30 px-2 py-0.5 text-[10px] font-bold text-warning hover:bg-warning/20 transition-colors text-left"
                            title="लेजर हेर्नुहोस् (View Customer Ledger)"
                          >
                            बाँकी: रु. {remain.total.toLocaleString("en-IN")} (
                            {remain.months.length} महिना)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                            className="inline-block rounded-full bg-success/10 border border-success/30 px-2 py-0.5 text-[10px] font-bold text-success hover:bg-success/20 transition-colors"
                            title="लेजर हेर्नुहोस् (View Customer Ledger)"
                          >
                            ✓ चुक्ता (लेजर)
                          </button>
                        );
                      })()}
                    </div>
                  </td>

                  {/* 6. Actions & Quick Tools */}
                  <td className="p-3.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {p.home_available === false && (
                        <Button
                          size="sm"
                          type="button"
                          className="h-8 gap-1 bg-violet-600 px-2.5 text-xs font-bold text-white hover:bg-violet-700"
                          title="मानिस भेटियो — पूर्ण फारम खोल्नुहोस् (Convert to Yes & Fill Details)"
                          onClick={() => handleOpenEdit(p, true)}
                        >
                          <span>Convert to Yes</span>
                        </Button>
                      )}
                      {hasGps && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 border-success/40 bg-success/10 px-2 text-xs font-semibold text-success hover:bg-success/20"
                          title="नक्सामा हेर्नुहोस् (View on GPS Map)"
                          onClick={() => setViewingMapPerson(p)}
                        >
                          <MapPin className="size-3.5 text-success" />
                          <span className="hidden sm:inline">नक्सा</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 border-info/40 bg-info/10 px-2 text-xs font-semibold text-info hover:bg-info/20"
                        title="डिजिटल परिचय पत्र (Digital ID Card)"
                        onClick={() => setViewingCardPerson(p)}
                      >
                        <CreditCard className="size-3.5" />
                        <span className="hidden sm:inline">कार्ड</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 border-primary/40 bg-primary/10 px-2 text-xs font-semibold text-primary hover:bg-primary/20"
                        title="ग्राहक लेजर (Customer Ledger: Debit Due, Credit Collected)"
                        onClick={() => { setViewingPerson(p); setLedgerTab("ledger"); }}
                      >
                        <BookOpen className="size-3.5" />
                        <span className="hidden sm:inline">लेजर</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg"
                        title="विवरण हेर्नुहोस् (View customer details)"
                        onClick={() => { setViewingPerson(p); setLedgerTab("details"); }}
                      >
                        <Eye className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg"
                        title="सम्पादन गर्नुहोस् (Edit customer)"
                        onClick={() => handleOpenEdit(p)}
                      >
                        <Edit2 className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                        title="हटाउनुहोस् (Delete customer)"
                        onClick={() => handleDelete(p)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!people.length && (
              <EmptyRows
                columns={6}
                text={
                  search
                    ? "कुनै ग्राहक फेला परेन (No matching people)."
                    : "कुनै ग्राहक भेटिएन। 'Add Person' थिची नयाँ ग्राहक दर्ता गर्नुहोस्।"
                }
              />
            )}
          </tbody>
        </table>

        {people.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 bg-muted/20 text-xs">
            <span className="text-muted-foreground font-semibold">
              देखाउँदै {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, people.length)} / जम्मा {people.length} ग्राहक
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2.5 text-xs font-semibold"
              >
                अघिल्लो (Prev)
              </Button>
              <span className="px-2 font-mono font-bold text-foreground">
                {currentPage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="h-7 px-2.5 text-xs font-semibold"
              >
                पछिल्लो (Next)
              </Button>
            </div>
          </div>
        )}
      </div>
      ))}

      {/* Add / Edit Customer Modal */}
      {openModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-6 backdrop-blur-xs">
          <div className="relative flex w-full max-w-2xl max-h-[92vh] flex-col rounded-xl border bg-card shadow-2xl overflow-hidden">
            <div className="flex shrink-0 items-center justify-between border-b px-6 py-4 bg-card">
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  {editingCard
                    ? `ग्राहक विवरण सम्पादन (Edit Card: ${editingCard})`
                    : "नयाँ ग्राहक दर्ता (Add Person)"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  १. टोल/GPS पहिचान → २. ग्राहक/व्यवसाय → ३. घरको फोटो र तल्ला → ४. सेवा योजना र बक्यौता।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
                {/* Step 0: Are people available at home? */}
                <div className="rounded-xl border-2 border-primary/20 bg-primary/5 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-black text-foreground">
                        घरमा मानिस उपलब्ध छन्? (Are people available at home?) *
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        घरमा मानिस नभेटिएमा GPS, टोल, घरको फोटो, तल्ला र उपलब्ध विवरण मात्र सेभ गरी पछि पूरा गर्न सकिन्छ।
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={form.home_available !== false ? "default" : "outline"}
                        onClick={() => setForm((prev) => ({ ...prev, home_available: true }))}
                        className="font-bold"
                      >
                        छ (Yes)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={form.home_available === false ? "default" : "outline"}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            home_available: false,
                            plans: [],
                            plan: "",
                            plan_id: "",
                          }))
                        }
                        className={`font-bold ${
                          form.home_available === false
                            ? "bg-violet-600 text-white hover:bg-violet-700"
                            : ""
                        }`}
                      >
                        छैन (No — Not Available)
                      </Button>
                    </div>
                  </div>
                  {form.home_available === false && (
                    <div className="rounded-lg border border-violet-300 bg-violet-50 dark:bg-violet-950/40 dark:border-violet-800 px-3 py-2 text-xs font-medium text-violet-800 dark:text-violet-200">
                      घरमा मानिस अनुपस्थित मोड: केवल <b>टोल/वडा, GPS, घरको फोटो, तल्ला</b> र सम्भव भएका विवरण मात्र भर्नुहोस्। नाम, फोन र योजना अर्को पटक भर्न मिल्नेछ (नक्सामा छुट्टै बैजनी रङमा देखिनेछ)।
                    </div>
                  )}
                </div>

                {/* ══════ SECTION 1: TOLE & LOCATION IDENTIFICATION (MAP, GPS & AUTO DETAILS) ══════ */}
                <div className="rounded-xl border-2 border-primary/25 bg-card p-4 space-y-4 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-xs font-black text-primary-foreground">
                        १
                      </span>
                      <div>
                        <h3 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                          <Compass className="size-4 text-primary" />
                          <span>टोल र स्थान पहिचान (Tole & Location Identification)</span>
                        </h3>
                        <p className="text-[11px] text-muted-foreground">
                          सुरुमा GPS ले लोकेसन खोज्छ र नजिकका टोल, वडा, नगरपालिका र जिल्ला स्वतः सुझाव/भरिदिन्छ।
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Interactive Map + Auto GPS Lookup */}
                  <LocationMap
                    latitude={form.latitude}
                    longitude={form.longitude}
                    accuracy={form.gps_accuracy}
                    autoLocate={openModal && !editingCard && form.latitude == null && form.longitude == null}
                    customerName={form.name}
                    nature={form.nature}
                    addressInfo={
                      form.tole
                        ? `${form.district ? form.district + ", " : ""}${form.municipality ? form.municipality + ", " : ""}Ward ${form.ward}, ${form.tole}`
                        : ""
                    }
                    height="220px"
                    onChange={({ latitude, longitude, accuracy, address }) => {
                      if (address) setLastReverseAddress(address);
                      const effectiveAddr = address ?? lastReverseAddress;
                      setForm((prev) => {
                        const next: Person = {
                          ...prev,
                          latitude,
                          longitude,
                          gps_accuracy: accuracy !== undefined ? accuracy : prev.gps_accuracy,
                        };
                        const inferred = suggestTolesFromGps({
                          latitude,
                          longitude,
                          toles: toleMasterList,
                          people: query.data?.people ?? [],
                          reverseAddress: effectiveAddr,
                          preferredMunicipality: locationManualRef.current
                            ? prev.municipality
                            : undefined,
                          preferredWard: editingCard
                            ? prev.ward
                            : locationManualRef.current
                              ? prev.ward
                              : undefined,
                          limit: 8,
                        });

                        if (!locationManualRef.current || !prev.district) {
                          if (inferred.autoDetected.district) {
                            next.district = inferred.autoDetected.district;
                          } else if (address?.district) {
                            next.district = address.district;
                          }
                        }
                        if (!locationManualRef.current || !prev.municipality) {
                          if (inferred.autoDetected.municipality) {
                            next.municipality = inferred.autoDetected.municipality;
                          } else if (address?.municipality) {
                            next.municipality = address.municipality;
                          }
                        }
                        if (!editingCard && (!locationManualRef.current || !prev.ward)) {
                          if (inferred.autoDetected.ward) {
                            next.ward = inferred.autoDetected.ward;
                          } else if (address?.ward) {
                            next.ward = address.ward;
                          }
                        }
                        if (!toleManualRef.current || !prev.tole) {
                          if (inferred.autoDetected.tole) {
                            const topMatch = inferred.suggestions[0]?.tole;
                            if (!editingCard || !topMatch || topMatch.ward === prev.ward) {
                              next.tole = inferred.autoDetected.tole;
                              if (topMatch?.district) next.district = topMatch.district;
                              if (topMatch?.municipality) next.municipality = topMatch.municipality;
                              if (!editingCard && topMatch?.ward) next.ward = topMatch.ward;
                            }
                          }
                        }
                        if (address?.full_address && (!prev.full_address || !locationManualRef.current)) {
                          next.full_address = address.full_address;
                        }
                        return next;
                      });
                    }}
                  />

                  {/* Possible Toles Suggested from GPS & Tole Master */}
                  {gpsInference.suggestions.length > 0 && (
                    <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                          <LocateFixed className="size-3.5 text-primary" />
                          <span>GPS बाट सम्भावित टोलहरू (Possible Toles)</span>
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          ट्याप गर्दा टोल, वडा, पालिका र जिल्ला स्वतः भरिन्छ
                        </span>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        {gpsInference.suggestions.map((s) => {
                          const isSelected =
                            (form.tole || "").trim() === s.tole.tole.trim() &&
                            (!s.tole.ward || form.ward === s.tole.ward);
                          return (
                            <button
                              key={`${s.tole.municipality}-${s.tole.ward}-${s.tole.tole}`}
                              type="button"
                              onClick={() => {
                                toleManualRef.current = true;
                                locationManualRef.current = true;
                                setForm((prev) => ({
                                  ...prev,
                                  district: s.tole.district || prev.district || SURKHET_DISTRICT,
                                  municipality: s.tole.municipality || prev.municipality || "",
                                  ward: editingCard ? prev.ward : s.tole.ward || prev.ward,
                                  tole: s.tole.tole,
                                }));
                              }}
                              className={`text-left rounded-lg border p-2.5 transition-all ${
                                isSelected
                                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                                  : "border-border bg-card hover:border-primary/50 hover:bg-accent/50"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="min-w-0">
                                  <div className="text-xs font-extrabold text-foreground flex items-center gap-1 truncate">
                                    {isSelected && <Check className="size-3.5 text-primary shrink-0" />}
                                    <span className="truncate">{s.tole.tole}</span>
                                  </div>
                                  <div className="mt-0.5 text-[10px] font-semibold text-muted-foreground">
                                    वडा {np(s.tole.ward)} • {s.tole.municipality || "—"}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    s.confidence === "high"
                                      ? "bg-success/15 text-success"
                                      : s.confidence === "medium"
                                        ? "bg-info/15 text-info"
                                        : "bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {s.distanceMeters !== null ? formatDistance(s.distanceMeters) : `वडा ${np(s.tole.ward)}`}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
                                <span>{s.reason}</span>
                                {s.tole.chairperson && (
                                  <span className="font-semibold text-foreground/80">
                                    अध्यक्ष: {s.tole.chairperson}
                                  </span>
                                )}
                                {s.tole.phone && <span>📞 {s.tole.phone}</span>}
                                {s.tole.landmark && <span>📍 {s.tole.landmark}</span>}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Auto-filled District, Municipality, Ward & Tole Fields */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        जिल्ला (District)
                      </label>
                      <input
                        aria-label="District"
                        className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                        placeholder="स्वतः (उदा: सुर्खेत)"
                        value={form.district ?? ""}
                        maxLength={80}
                        onChange={(e) => {
                          locationManualRef.current = true;
                          setForm({ ...form, district: e.target.value });
                        }}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        नगरपालिका / गाउँपालिका (Municipality)
                      </label>
                      <SearchSelect
                        className="mt-1"
                        value={normalizeMunicipalityName(form.municipality) || form.municipality || ""}
                        allowClear
                        onChange={(value) => {
                          locationManualRef.current = true;
                          const normVal = normalizeMunicipalityName(value) || value;
                          setForm((prev) => {
                            const wardCount =
                              MUNICIPALITIES.find((m) => m.name === normVal)?.wards ?? 16;
                            const keepWard =
                              normVal && Number(prev.ward || "0") <= wardCount ? prev.ward : "";
                            const prevNorm = normalizeMunicipalityName(prev.municipality);
                            const municipalityChanged =
                              normVal && prevNorm && normVal !== prevNorm;
                            const keepTole =
                              normVal && prev.tole && !municipalityChanged ? prev.tole : "";
                            return {
                              ...prev,
                              municipality: normVal,
                              district: prev.district || SURKHET_DISTRICT,
                              ward: editingCard ? prev.ward : keepWard,
                              tole: keepTole,
                            };
                          });
                        }}
                        options={[
                          ...MUNICIPALITIES.map((m) => ({ value: m.name, label: m.name })),
                          ...(form.municipality &&
                          !MUNICIPALITIES.some(
                            (m) => m.name === normalizeMunicipalityName(form.municipality),
                          )
                            ? [{ value: form.municipality, label: form.municipality }]
                            : []),
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        वडा नं. (Ward) *
                      </label>
                      <SearchSelect
                        className="mt-1"
                        value={form.ward}
                        allowClear
                        onChange={(value) => {
                          locationManualRef.current = true;
                          setForm((prev) => {
                            const toleWard =
                              value && prev.municipality
                                ? findWardForTole(prev.municipality, prev.tole)
                                : null;
                            return {
                              ...prev,
                              ward: value,
                              tole: toleWard && toleWard !== value ? "" : prev.tole,
                            };
                          });
                        }}
                        options={getWardOptions(form.municipality ?? "")}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        टोल (Tole){form.home_available !== false ? " *" : " (थाहा भएमा / Optional)"}
                      </label>
                      <SearchSelect
                        className="mt-1"
                        value={form.tole}
                        allowClear
                        onChange={(value) => {
                          toleManualRef.current = Boolean(value);
                          setForm((prev) => {
                            const next = { ...prev, tole: value };
                            if (!value) return next;
                            const prevNormMuni = normalizeMunicipalityName(prev.municipality);
                            const tmMatch =
                              toleMasterList.find(
                                (t) =>
                                  (t.tole || "").trim() === value &&
                                  (!prevNormMuni ||
                                    normalizeMunicipalityName(t.municipality) === prevNormMuni) &&
                                  (!prev.ward || (t.ward || "").trim() === prev.ward.trim()),
                              ) ?? toleMasterList.find((t) => (t.tole || "").trim() === value);
                            if (tmMatch) {
                              if (tmMatch.district) next.district = tmMatch.district;
                              if (tmMatch.municipality) {
                                next.municipality =
                                  normalizeMunicipalityName(tmMatch.municipality) ||
                                  tmMatch.municipality;
                              }
                              if (!editingCard && tmMatch.ward) next.ward = tmMatch.ward;
                              return next;
                            }
                            const municipality =
                              (prevNormMuni &&
                                findWardForTole(prevNormMuni, value) &&
                                prevNormMuni) ||
                              findMunicipalityForTole(value);
                            if (municipality) {
                              next.municipality = municipality;
                              next.district = prev.district || SURKHET_DISTRICT;
                              const ward = findWardForTole(municipality, value);
                              if (!editingCard && ward) next.ward = ward;
                            }
                            return next;
                          });
                        }}
                        options={(() => {
                          if (filteredWardMasterToles.length > 0) {
                            return Array.from(
                              new Map(
                                filteredWardMasterToles.map((t) => [
                                  (t.tole || "").trim(),
                                  {
                                    value: (t.tole || "").trim(),
                                    label: form.ward
                                      ? (t.tole || "").trim()
                                      : `${(t.tole || "").trim()} (वडा ${t.ward})`,
                                  },
                                ]),
                              ).values(),
                            );
                          }
                          const normMuni = normalizeMunicipalityName(form.municipality);
                          return [
                            ...new Map(
                              [
                                ...getToleOptions(normMuni ?? "", form.ward),
                                ...(query.data?.people ?? [])
                                  .filter(
                                    (p) =>
                                      p.tole &&
                                      p.tole !== "अज्ञात" &&
                                      (!normMuni ||
                                        normalizeMunicipalityName(p.municipality) === normMuni) &&
                                      (!form.ward || p.ward === form.ward),
                                  )
                                  .map((p) => ({ value: p.tole, label: p.tole })),
                                ...(form.tole ? [{ value: form.tole, label: form.tole }] : []),
                              ].map((o) => [o.value, o]),
                            ).values(),
                          ];
                        })()}
                      />
                    </div>
                  </div>

                  {selectedToleInfo && (
                    <div className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="font-bold text-success">✓ टोल विवरण: {selectedToleInfo.tole}</span>
                      {selectedToleInfo.chairperson && (
                        <span>अध्यक्ष: <b>{selectedToleInfo.chairperson}</b></span>
                      )}
                      {selectedToleInfo.phone && <span>फोन: <b>{selectedToleInfo.phone}</b></span>}
                      {selectedToleInfo.landmark && <span>स्थान: {selectedToleInfo.landmark}</span>}
                    </div>
                  )}

                  {/* Full Address */}
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground">
                      विस्तृत ठेगाना (Full Address){" "}
                      <span className="font-normal text-muted-foreground">(स्वतः / ऐच्छिक)</span>
                    </label>
                    <input
                      aria-label="Full Address"
                      className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                      placeholder="उदा: खोर्के लाइन, घर नं. १२"
                      maxLength={200}
                      value={form.full_address ?? ""}
                      onChange={(e) => {
                        locationManualRef.current = true;
                        setForm({ ...form, full_address: e.target.value });
                      }}
                    />
                  </div>
                </div>

                {/* ══════ SECTION 2: CUSTOMER & BUSINESS DETAILS ══════ */}
                <div className="rounded-xl border bg-card p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 border-b pb-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-black text-primary">
                      २
                    </span>
                    <h3 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                      <User className="size-4 text-primary" />
                      <span>ग्राहक तथा व्यवसाय विवरण (Customer & Business Details)</span>
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        कार्ड नं. (Card Number)
                      </label>
                      <input
                        aria-label="Card number"
                        className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                        placeholder="स्वतः (खाली छोडे स्वतः बस्नेछ)"
                        value={form.card}
                        disabled={Boolean(editingCard)}
                        onChange={(e) => setForm({ ...form, card: e.target.value })}
                      />
                      <span className="text-[11px] text-muted-foreground">
                        {editingCard
                          ? "कार्ड नं. परिवर्तन गर्न मिल्दैन।"
                          : "खाली राखे क्रमैसँग ०००१, ०००२ स्वतः बस्नेछ।"}
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        फर्म/व्यक्ति श्री (Customer Name)
                        {form.home_available !== false ? " *" : " (थाहा भएमा / Optional)"}
                      </label>
                      <input
                        aria-label="Name"
                        className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                        placeholder={
                          form.home_available === false
                            ? "थाहा भए नाम लेख्नुहोस्, नत्र खाली छोड्नुहोस्..."
                            : "उदा: राम बहादुर श्रेष्ठ वा हिमालयन ट्रेडर्स"
                        }
                        value={form.name}
                        maxLength={100}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                      />
                    </div>
                  </div>

                  {form.home_available !== false && (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-muted-foreground">
                            सम्पर्क नं. (Phone Number)
                          </label>
                          <input
                            aria-label="Phone"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                            placeholder="९८xxxxxxxx (१० अंक)"
                            inputMode="numeric"
                            maxLength={10}
                            value={form.phone}
                            onChange={(e) =>
                              setForm({ ...form, phone: e.target.value.replace(/\D/g, "") })
                            }
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted-foreground">
                            इमेल ठेगाना (Email Address){" "}
                            <span className="font-normal text-muted-foreground">
                              (वैकल्पिक / Optional)
                            </span>
                          </label>
                          <input
                            aria-label="Email"
                            type="email"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                            placeholder="उदा: user@example.com"
                            maxLength={120}
                            value={form.email ?? ""}
                            onChange={(e) => setForm({ ...form, email: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-muted-foreground">
                            व्यवसायको प्रकृति (Business Nature)
                          </label>
                          <select
                            aria-label="Business Nature"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                            value={form.nature ?? ""}
                            onChange={(e) => setForm({ ...form, nature: e.target.value })}
                          >
                            <option value="">— छान्नुहोस् (Select nature) —</option>
                            {BUSINESS_NATURES.map((n) => (
                              <option key={n.label} value={n.label}>
                                {n.emoji} {n.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted-foreground">
                            प्यान नं. (PAN Number){" "}
                            <span className="font-normal text-muted-foreground">
                              (वैकल्पिक / Optional)
                            </span>
                          </label>
                          <div className="mt-1 flex gap-1.5">
                            <input
                              aria-label="PAN Number"
                              className="w-full rounded border bg-background px-3 py-2 text-sm font-mono text-foreground"
                              placeholder="उदा: 601234567"
                              maxLength={20}
                              value={form.pan ?? ""}
                              onChange={(e) => setForm({ ...form, pan: e.target.value })}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="shrink-0 gap-1 text-xs font-bold"
                              onClick={() =>
                                openIrdPanSearch(form.pan || "", (msg) => {
                                  setPanToast(msg);
                                  setTimeout(() => setPanToast(null), 5000);
                                })
                              }
                              title="PAN कपी गरी IRD पोर्टलमा खोज्नुहोस्"
                            >
                              <ExternalLink className="size-3.5" />
                              <span>Search PAN</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* ══════ SECTION 3: HOME PHOTO & FLOOR / HOUSE DETAILS (ALREADY DEFINED) ══════ */}
                <div className="rounded-xl border bg-card p-4 space-y-4 shadow-2xs">
                  <div className="flex items-center gap-2 border-b pb-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-black text-primary">
                      ३
                    </span>
                    <div>
                      <h3 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                        <Home className="size-4 text-primary" />
                        <span>घरको फोटो र तल्ला / कोठा विवरण (Home Photo & Floor Details)</span>
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        घरको बाहिरी फोटो, तल्ला संख्या, क्षेत्रफल, कोठा विवरण र घरधनी छान्नुहोस्।
                      </p>
                    </div>
                  </div>

                  {/* Home / Locality Photo Capture */}
                  <div className="rounded-lg border bg-accent/20 p-3">
                    <div className="mb-2">
                      <label className="block text-xs font-bold text-foreground">
                        🏘️ टोल/घरको फोटो (Home / Locality Photo){" "}
                        <span className="font-normal text-muted-foreground">(वैकल्पिक)</span>
                      </label>
                      <p className="text-[11px] text-muted-foreground">
                        क्यामेराबाट फोटो क्लिक गर्नुहोस् वा ग्यालरीबाट छान्नुहोस्। ग्राहक नक्सा हेराइमा देखाइनेछ।
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        className="gap-1.5 text-xs"
                        onClick={openCamera}
                        disabled={photoBusy || camOpening}
                      >
                        <Camera className="size-3.5" /> फोटो क्लिक गर्नुहोस्
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5 text-xs"
                        onClick={() => galleryInputRef.current?.click()}
                        disabled={photoBusy}
                      >
                        <ImagePlus className="size-3.5" /> ग्यालरीबाट छान्नुहोस्
                      </Button>
                      {form.locality_photo && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="gap-1.5 text-xs text-destructive hover:text-destructive"
                          onClick={removePhoto}
                          disabled={photoBusy}
                        >
                          <Trash2 className="size-3.5" /> फोटो हटाउनुहोस्
                        </Button>
                      )}
                      {/* Native OS camera — capture attribute opens the camera directly on mobile */}
                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        aria-label="Locality photo camera capture"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void handlePhotoFile(file);
                        }}
                      />
                      {/* Gallery picker — no capture attribute so it opens the file/gallery chooser */}
                      <input
                        ref={galleryInputRef}
                        type="file"
                        accept="image/*"
                        aria-label="Locality photo gallery picker"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void handlePhotoFile(file);
                        }}
                      />
                    </div>
                    {camOpening && (
                      <p className="mt-2 text-xs text-warning" role="status">
                        क्यामेरा खुल्दैछ… (केही सेकेन्ड लाग्न सक्छ)
                      </p>
                    )}
                    {photoBusy && (
                      <p className="mt-2 text-xs text-warning" role="status">
                        फोटो प्रशोधन गरी अपलोड हुँदैछ… (ठूलो फोटोमा केही सेकेन्ड लाग्न सक्छ)
                      </p>
                    )}
                    {photoErr && (
                      <p className="mt-2 text-xs text-destructive" role="alert">
                        {photoErr}
                      </p>
                    )}
                    {form.locality_photo && (
                      <div className="mt-2">
                        <PhotoLightbox
                          src={formPhotoSrc}
                          alt="टोल/घरको फोटो"
                          className="w-full max-w-md"
                        />
                        {shownPhotoKb !== null && (
                          <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
                            फोटो साइज: {shownPhotoKb} KB (स्वतः २० KB भन्दा कम)
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* House / Floor / Room Description */}
                  <div>
                    <label
                      htmlFor="place-detail"
                      className="block text-xs font-bold text-foreground"
                    >
                      🏠 घर / तल्ला / कोठा विवरण (House / Floor / Room detail)
                    </label>
                    <input
                      id="place-detail"
                      type="text"
                      value={form.place_detail || ""}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, place_detail: e.target.value.slice(0, 200) }))
                      }
                      placeholder="जस्तै: पहिलो गेटबाट भित्री घर, दोस्रो तला, बायाँपट्टि कोठा नं. ४"
                      className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/60"
                    />
                  </div>

                  {/* Floor Count + Area + Rooms (Floors shown in both modes; extra room/ghardhani details when home is available) */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label
                        htmlFor="no-of-floors"
                        className="block text-xs font-semibold text-muted-foreground"
                      >
                        तल्ला संख्या (No. of Floors)
                      </label>
                      <input
                        id="no-of-floors"
                        type="number"
                        min={0}
                        step="1"
                        value={form.no_of_floors ?? ""}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            no_of_floors: e.target.value === "" ? null : Number(e.target.value),
                          }))
                        }
                        placeholder="उदा: 2"
                        className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                      />
                    </div>
                    {form.home_available !== false && (
                      <>
                        <div>
                          <label
                            htmlFor="home-area-sqft"
                            className="block text-xs font-semibold text-muted-foreground"
                          >
                            घर क्षेत्रफल (व.फि.) (Sq ft)
                          </label>
                          <input
                            id="home-area-sqft"
                            type="number"
                            min={0}
                            step="any"
                            value={form.home_area_sqft ?? ""}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                home_area_sqft:
                                  e.target.value === "" ? null : Number(e.target.value),
                              }))
                            }
                            placeholder="उदा: 1200"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="no-of-rooms"
                            className="block text-xs font-semibold text-muted-foreground"
                          >
                            कोठा संख्या (No. of Rooms)
                          </label>
                          <input
                            id="no-of-rooms"
                            type="number"
                            min={0}
                            step="1"
                            value={form.no_of_rooms ?? ""}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                no_of_rooms:
                                  e.target.value === "" ? null : Number(e.target.value),
                              }))
                            }
                            placeholder="उदा: 6"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="no-of-rental-rooms"
                            className="block text-xs font-semibold text-muted-foreground"
                          >
                            भाडा कोठा संख्या (Rental Rooms)
                          </label>
                          <input
                            id="no-of-rental-rooms"
                            type="number"
                            min={0}
                            step="1"
                            value={form.no_of_rental_rooms ?? ""}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                no_of_rental_rooms:
                                  e.target.value === "" ? null : Number(e.target.value),
                              }))
                            }
                            placeholder="उदा: 2"
                            className="mt-1 w-full rounded border bg-background px-3 py-2 text-sm text-foreground"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {form.home_available !== false && (
                    <div>
                      <label
                        htmlFor="ghardhani-ref"
                        className="block text-xs font-bold text-foreground"
                      >
                        🧑‍💼 घरधनीको नाम (House Owner / Ghardhani){" "}
                        <span className="font-normal text-muted-foreground">
                          (वैकल्पिक — ग्राहक मास्टरबाट छान्नुहोस् / Optional — from People Master)
                        </span>
                      </label>
                      <SearchSelect
                        id="ghardhani-ref"
                        className="mt-1"
                        value={form.ghardhani_ref || ""}
                        onChange={(ref) => {
                          if (!ref) {
                            setForm((prev) => ({ ...prev, ghardhani_ref: "", ghardhani_name: "" }));
                            return;
                          }
                          const [gWard, gCard] = ref.split(":");
                          const ghardhani = (query.data?.people ?? []).find(
                            (p) => p.ward === gWard && p.card === gCard,
                          );
                          setForm((prev) => ({
                            ...prev,
                            ghardhani_ref: ref,
                            ghardhani_name: ghardhani?.name || prev.ghardhani_name || "",
                          }));
                        }}
                        options={ghardhaniOptions}
                      />
                      {form.ghardhani_name && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          घरधनी: {form.ghardhani_name}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* ══════ SECTION 4: SERVICE PLANS & DUES ══════ */}
                {form.home_available !== false && (
                  <div className="rounded-xl border bg-card p-4 space-y-4 shadow-2xs">
                    <div className="flex items-center gap-2 border-b pb-2">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-black text-primary">
                        ४
                      </span>
                      <h3 className="text-sm font-extrabold text-foreground flex items-center gap-1.5">
                        <Layers className="size-4 text-primary" />
                        <span>सेवा योजना र बक्यौता (Service Plan & Dues Section)</span>
                      </h3>
                    </div>

                {/* Subscribed Plans and Joining Date */}
                <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <div>
                      <label className="block text-xs font-bold text-foreground">
                        सेवा योजनाहरू (Subscribed Plans) *
                      </label>
                      <span className="text-[11px] text-muted-foreground">
                        ग्राहकले आफैं योजना छान्नैपर्छ; १ वा सोभन्दा बढी योजना लिन सकिन्छ (Multiple
                        plans supported)।
                      </span>
                    </div>
                    {isAdmin && (
                      <Link
                        to="/plans"
                        target="_blank"
                        className="text-xs text-muted-foreground hover:underline flex items-center gap-1"
                        title="Plan Master पृष्ठ"
                      >
                        <Layers className="size-3.5" />
                      </Link>
                    )}
                  </div>

                  {/* Subscribed Plans List */}
                  <div className="space-y-2">
                    {(form.plans || []).map((sp, idx) => {
                      const qty = sp.quantity || 1;
                      const subtotal = (sp.chargeable_amount || 0) * qty;
                      return (
                        <div
                          key={`${sp.plan_id}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-2 text-xs shadow-xs"
                        >
                          <div className="min-w-[150px] flex-1">
                            <div className="font-bold text-foreground">{sp.name}</div>
                            <div className="text-[11px] text-muted-foreground">
                              दर: रु. {sp.chargeable_amount.toLocaleString("en-IN")} /{" "}
                              {sp.uom || "महिना"}
                              {sp.incentive > 0 && ` (छूट: रु. ${sp.incentive})`}
                            </div>
                          </div>

                          {/* Trips Counter */}
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] text-muted-foreground">ट्रिप:</span>
                            <input
                              type="number"
                              min={1}
                              value={sp.trips ?? sp.no_of_trips ?? 1}
                              onChange={(e) =>
                                updatePlanTrips(
                                  sp.plan_id,
                                  Math.max(1, Number(e.target.value) || 1),
                                )
                              }
                              className="w-12 rounded border bg-background px-1 py-0.5 text-center font-mono font-semibold"
                              title="ट्रिप संख्या (No. of Trips)"
                            />
                          </div>

                          {/* Quantity Counter */}
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-muted-foreground">इकाई/संख्या:</span>
                            <button
                              type="button"
                              disabled={qty <= 1}
                              onClick={() => updatePlanQuantity(sp.plan_id, qty - 1)}
                              className="size-6 rounded border bg-muted flex items-center justify-center hover:bg-accent disabled:opacity-40"
                            >
                              <Minus className="size-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={qty}
                              onChange={(e) =>
                                updatePlanQuantity(
                                  sp.plan_id,
                                  Math.max(1, Number(e.target.value) || 1),
                                )
                              }
                              className="w-12 rounded border bg-background px-1 py-0.5 text-center font-mono font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() => updatePlanQuantity(sp.plan_id, qty + 1)}
                              className="size-6 rounded border bg-muted flex items-center justify-center hover:bg-accent"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>

                          {/* Subtotal */}
                          <div className="text-right min-w-[90px]">
                            <span className="block text-[10px] text-muted-foreground">
                              जम्मा शुल्क
                            </span>
                            <span className="font-mono font-bold text-primary">
                              रु. {subtotal.toLocaleString("en-IN")}
                            </span>
                          </div>

                          {/* Remove Action */}
                          {(form.plans?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => removePlanFromCustomer(sp.plan_id)}
                              className="text-muted-foreground hover:text-destructive p-1"
                              title="योजना हटाउनुहोस्"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Add Another Plan Dropdown */}
                  <div className="flex items-center gap-2 pt-1">
                    <SearchSelect
                      className={
                        "flex-1 " +
                        ((form.plans?.length || 0) === 0
                          ? "[&_button]:border-warning/40 [&_button]:bg-warning/10 [&_button]:font-semibold [&_button]:text-warning"
                          : "")
                      }
                      value=""
                      placeholder={
                        (form.plans?.length || 0) === 0
                          ? "कृपया योजना छान्नुहोस् (Please Select a Plan)…"
                          : "+ अर्को योजना थप्नुहोस् (Add Another Plan from Master)..."
                      }
                      emptyLabel={
                        (form.plans?.length || 0) === 0
                          ? "कृपया योजना छान्नुहोस् (Please Select a Plan)…"
                          : "+ अर्को योजना थप्नुहोस् (Add Another Plan from Master)..."
                      }
                      onChange={(val) => {
                        if (!val) return;
                        const matched = plans.find((p) => p.id === val);
                        if (matched) addPlanToCustomer(matched);
                      }}
                      options={plans
                        .filter((p) => p.is_active !== false)
                        .map((sp) => ({
                          value: sp.id,
                          label: `+ ${sp.name} — रु. ${sp.chargeable_amount.toLocaleString("en-IN")} / ${sp.uom || "महिना"} (${sp.trips ?? sp.no_of_trips ?? 1} ट्रिप)`,
                        }))}
                    />
                  </div>

                  {/* Total Rate & Joining Date */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t">
                    <div className="rounded-md border border-primary/30 bg-primary/10 p-2.5">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-primary">
                        ग्राहकको कुल मासिक शुल्क (Total Monthly Fee)
                      </span>
                      <div className="text-base font-extrabold text-foreground">
                        रु.{" "}
                        {(form.plans || [])
                          .reduce((acc, sp) => acc + sp.chargeable_amount * (sp.quantity || 1), 0)
                          .toLocaleString("en-IN")}{" "}
                        / महिना
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        रसिद काट्दा यही कुल दर स्वतः लागू हुनेछ।
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground">
                        दर्ता मिति (Joining Date) *
                      </label>
                      <div className="mt-1">
                        <BSDatePicker
                          value={form.joining_date || todayBS()}
                          onChange={(d) => setForm({ ...form, joining_date: d })}
                        />
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        प्रणालीको नियमित मासिक गणना २०८३-०४-०१ वा सोपछिको मितिबाट सुरु हुन्छ।
                      </span>
                    </div>
                  </div>
                </div>

                {/* Opening Balance Dues — for pre-2083-04-01 customers */}
                <div className="rounded-xl border-2 border-warning/30 bg-warning/10 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/20 pb-2.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="size-4 text-warning" />
                      <div>
                        <span className="text-xs font-bold text-foreground block">
                          पुरानो/शुरुवाती बक्यौता (Opening Balance Dues)
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          प्रणाली सुरु मिति (२०८३-०४-०१) भन्दा अघिको बाँकी शुल्क यहाँ दर्ता
                          गर्नुहोस्।
                        </span>
                      </div>
                    </div>
                    {(form.opening_dues ?? []).length > 0 && (
                      <span className="rounded-md bg-warning/15 border border-warning/30 px-2.5 py-1 text-xs font-bold text-warning">
                        {(form.opening_dues ?? []).length} महिना ▸ रु.{" "}
                        {(form.opening_dues ?? [])
                          .reduce((s, d) => s + d.amount, 0)
                          .toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>

                  {/* Existing opening dues list */}
                  {(form.opening_dues ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(form.opening_dues ?? []).map((od, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-md border border-warning/30 bg-card px-3 py-1.5 text-xs"
                        >
                          <span className="font-semibold text-foreground">
                            आ.व. {fiscalLabel(od.fy)} — {MONTHS[od.month]}
                          </span>
                          <span className="font-mono font-bold text-warning">
                            रु. {od.amount.toLocaleString("en-IN")}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                opening_dues: (prev.opening_dues ?? []).filter((_, i) => i !== idx),
                              }))
                            }
                            className="ml-2 text-muted-foreground hover:text-destructive"
                            title="हटाउनुहोस्"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add opening due row */}
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[90px]">
                      <label className="block text-[10px] font-semibold text-muted-foreground mb-0.5">
                        आर्थिक वर्ष (FY)
                      </label>
                      <select
                        aria-label="Opening due fiscal year"
                        className="w-full rounded border bg-background px-2 py-1.5 text-xs text-foreground"
                        value={openingDueFY}
                        onChange={(e) => setOpeningDueFY(Number(e.target.value))}
                      >
                        {FISCAL_YEARS.filter((y) => y <= 2082).map((y) => (
                          <option key={y} value={y}>
                            {fiscalLabel(y)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 min-w-[90px]">
                      <label className="block text-[10px] font-semibold text-muted-foreground mb-0.5">
                        महिना (Month)
                      </label>
                      <select
                        aria-label="Opening due month"
                        className="w-full rounded border bg-background px-2 py-1.5 text-xs text-foreground"
                        value={openingDueMonth}
                        onChange={(e) => setOpeningDueMonth(Number(e.target.value))}
                      >
                        {[3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2].map((m) => (
                          <option key={m} value={m}>
                            {MONTHS[m]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 min-w-[80px]">
                      <label className="block text-[10px] font-semibold text-muted-foreground mb-0.5">
                        रकम (Amount रु.)
                      </label>
                      <input
                        type="number"
                        min={0}
                        aria-label="Opening due amount"
                        className="w-full rounded border bg-background px-2 py-1.5 text-xs text-foreground"
                        placeholder="500"
                        value={openingDueAmount}
                        onChange={(e) => setOpeningDueAmount(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const amt = Number(openingDueAmount);
                        if (!amt || amt <= 0) return;
                        const already = (form.opening_dues ?? []).some(
                          (d) => d.fy === openingDueFY && d.month === openingDueMonth,
                        );
                        if (already) return;
                        setForm((prev) => ({
                          ...prev,
                          opening_dues: [
                            ...(prev.opening_dues ?? []),
                            { fy: openingDueFY, month: openingDueMonth, amount: amt },
                          ],
                        }));
                        setOpeningDueAmount("");
                      }}
                      className="rounded-md bg-warning hover:bg-warning/90 text-warning-foreground px-3 py-1.5 text-xs font-semibold shrink-0"
                    >
                      + थप्नुहोस्
                    </button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    💡 प्रणाली सुरु (२०८३ साउन १) भन्दा अघिको प्रत्येक बाँकी महिनाको शुल्क
                    छुट्टाछुट्टै थप्नुहोस्।
                  </p>
                </div>

                {/* Auto-calculated dues (only for 2083-04-01 onwards) */}
                <div className="rounded-xl border-2 border-primary/25 bg-primary/5 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/10 pb-2.5">
                    <div className="flex items-center gap-2">
                      <CreditCard className="size-4 text-primary" />
                      <div>
                        <span className="text-xs font-bold text-foreground block">
                          स्वतः गणना बक्यौता (Auto-calculated Dues)
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          दर्ता मिति ({np(form.joining_date || todayBS())}) देखिको बाँकी बक्यौता
                        </span>
                      </div>
                    </div>
                    <div>
                      {formDueMonths.length > 0 ? (
                        <span className="rounded-md bg-warning/15 border border-warning/30 px-2.5 py-1 text-xs font-bold text-warning">
                          कुल बाँकी: रु. {formTotalDueAmount.toLocaleString("en-IN")} (
                          {formDueMonths.length} महिना)
                        </span>
                      ) : (
                        <span className="rounded-md bg-success/15 border border-success/30 px-2.5 py-1 text-xs font-bold text-success flex items-center gap-1">
                          <Check className="size-3.5" /> कुनै बाँकी छैन (All Paid)
                        </span>
                      )}
                    </div>
                  </div>

                  {formDueMonths.length === 0 ? (
                    <div className="flex items-center gap-2.5 rounded-lg border border-success/20 bg-success/10 p-3 text-xs text-success">
                      <Check className="size-4 shrink-0 text-success" />
                      <div>
                        <p className="font-semibold">सबै महिना चुक्ता भइसकेको छ!</p>
                        <p className="text-[11px] opacity-80">
                          दर्ता मिति ({np(form.joining_date || todayBS())}) देखि हालसम्म कुनै पनि
                          महिनाको शुल्क बाँकी छैन।
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {Array.from(formDueByFY.entries()).map(([fy, months]) => {
                        const fyDueAmount = months.reduce(
                          (s, dm) => s + (dm.amount ?? formMonthlyFee),
                          0,
                        );
                        return (
                          <div key={fy} className="rounded-lg border bg-card p-3 text-xs shadow-xs">
                            <div className="flex flex-wrap items-center justify-between gap-1 border-b pb-1.5 mb-2">
                              <span className="text-xs font-bold text-primary">
                                आर्थिक वर्ष: {fiscalLabel(fy)}
                              </span>
                              <span className="font-mono text-xs font-extrabold text-ink bg-muted/70 px-2 py-0.5 rounded">
                                बाँकी रकम: रु. {fyDueAmount.toLocaleString("en-IN")}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                                बाँकी महिना ({months.length}):
                              </span>
                              {months.map((dm) => (
                                <span
                                  key={`${dm.fy}-${dm.month}`}
                                  className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                                    dm.isOverdue
                                      ? "bg-destructive/10 text-destructive border border-destructive/30"
                                      : "bg-info/10 text-info border border-info/30"
                                  }`}
                                >
                                  {MONTHS[dm.month]}
                                  {dm.amount !== undefined
                                    ? ` (रु. ${dm.amount.toLocaleString("en-IN")})`
                                    : ""}
                                  {dm.isOverdue ? " (Overdue)" : " (चालु)"}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1.5 border-t border-primary/10">
                    <span>
                      💡 रसिद काट्दा (New Receipt मा भुक्तानी गर्दा) यो बक्यौता विवरण स्वतः अपडेट
                      हुनेछ।
                    </span>
                    {formOverdueCount > 0 && (
                      <span className="text-destructive font-semibold">
                        ⚠ {formOverdueCount} महिना Overdue बाँकी
                      </span>
                    )}
                  </div>
                </div>
                  </div>
                )}
              </div>

              {/* Sticky Footer */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-6 py-3.5 bg-muted/30">
                <div className="min-w-0 flex-1">
                  {err && <p className="text-xs font-semibold text-destructive truncate">{err}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setOpenModal(false)}
                    disabled={busy}
                  >
                    रद्द (Cancel)
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "सेभ हुँदैछ…" : "सेभ गर्नुहोस् (Save Customer)"}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Locality Photo Camera Overlay */}
      {camOpen && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-black/90 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="टोल/घरको फोटो क्लिक गर्नुहोस्"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="min-h-0 w-full flex-1 rounded-xl bg-black object-contain"
          />
          <div className="mt-3 flex items-center justify-center gap-3">
            <Button onClick={captureCamera} size="sm" className="gap-1.5">
              <Camera className="size-4" />
              क्लिक गर्नुहोस्
            </Button>
            <Button variant="outline" size="sm" onClick={stopCamera}>
              बन्द गर्नुहोस्
            </Button>
          </div>
          {camErr && (
            <p className="mt-2 text-center text-xs text-destructive" role="alert">
              {camErr}
            </p>
          )}
        </div>
      )}

      {/* Customer View Modal */}
      {viewingPerson && (() => {
        // Build complete accounting ledger for this person
        // DEBIT = Amount Due (charges/bills generated), CREDIT = Amount Collected (receipts paid)
        const personReceipts = allReceipts.filter(
          (r) => r.ward === viewingPerson.ward && r.card.toLowerCase() === viewingPerson.card.toLowerCase(),
        );
        const monthlyFee = getCustomerTotalRate(viewingPerson, plans);

        // 1. Gather all billed due months (opening dues + auto months from joining date to today)
        const allBilledMonths: DueMonth[] = mergeOpeningDues(
          viewingPerson.joining_date ? getDueMonths(viewingPerson.joining_date, new Set(), todayBS()) : [],
          viewingPerson.opening_dues,
          new Set(),
        );

        // Also ensure any months present in historical receipts are accounted for in billed debits
        const billedKeys = new Set(allBilledMonths.map((b) => `${b.fy}:${b.month}`));
        personReceipts.forEach((r) => {
          r.months.forEach((m) => {
            const fy = m.year ?? Number(r.year);
            const key = `${fy}:${m.m}`;
            if (!billedKeys.has(key)) {
              billedKeys.add(key);
              allBilledMonths.push({
                fy,
                month: m.m,
                isOverdue: false,
                amount: m.amt,
              });
            }
          });
        });

        type LedgerRow = {
          date: string; // BS date string for sorting
          description: string;
          note?: string;
          debit: number;
          credit: number;
          isOpening?: boolean;
        };
        const ledgerRows: LedgerRow[] = [];

        // Add DEBITS: all billed dues
        allBilledMonths.forEach((dm) => {
          const amt = dm.amount ?? monthlyFee;
          // Approximate calendar date in BS for chronological ordering:
          // Shrawan (3) .. Chaitra (11) is in calendar year fy; Baisakh (0) .. Asar (2) is in calendar year fy + 1
          const calYear = dm.month >= 3 ? dm.fy : dm.fy + 1;
          const dateStr = `${calYear}/${String(dm.month + 1).padStart(2, "0")}/01`;
          const monthLabel = `${MONTHS[dm.month]} (${fiscalLabel(dm.fy)})`;
          const isOpening = (viewingPerson.opening_dues || []).some(
            (od) => od.fy === dm.fy && od.month === dm.month,
          );

          ledgerRows.push({
            date: dateStr,
            description: isOpening
              ? `प्रारम्भिक बक्यौता (Opening Due) — ${monthLabel}`
              : `मासिक फोहोर व्यवस्थापन शुल्क — ${monthLabel}`,
            note: isOpening ? "Opening Due" : "Monthly Charge",
            debit: amt,
            credit: 0,
            isOpening,
          });
        });

        // Add CREDITS: all receipts collected
        personReceipts.forEach((r) => {
          const monthsLabel = r.months
            .map((m) => `${MONTHS[m.m]}${m.year && String(m.year) !== r.year ? ` (${fiscalLabel(m.year)})` : ""}`)
            .join(", ");
          ledgerRows.push({
            date: r.date || `${r.year}/01/01`,
            description: `रसिद सं. #${r.no} भुक्तानी — ${monthsLabel}`,
            note: `${r.mode || "नगद"}${r.ref ? ` (Ref: ${r.ref})` : ""}`,
            debit: 0,
            credit: r.total,
          });
        });

        // Sort chronologically by BS date
        ledgerRows.sort((a, b) => a.date.localeCompare(b.date));

        // Compute running balance
        let runningBalance = 0;
        const ledgerWithBalance = ledgerRows.map((row) => {
          runningBalance += row.debit - row.credit;
          return { ...row, balance: runningBalance };
        });

        const totalDebit = ledgerRows.reduce((s, r) => s + r.debit, 0);
        const totalCredit = ledgerRows.reduce((s, r) => s + r.credit, 0);
        const netBalance = totalDebit - totalCredit;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl border bg-card shadow-2xl">
              {/* Header */}
              <div className="flex items-center justify-between border-b px-6 pb-3 pt-5">
                <div>
                  <h3 className="flex items-center gap-2 text-lg font-bold text-foreground">
                    {natureEmoji(viewingPerson.nature) && (
                      <span>{natureEmoji(viewingPerson.nature)}</span>
                    )}
                    {viewingPerson.name}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    कार्ड सं.{" "}
                    <span className="font-semibold text-primary">{viewingPerson.card}</span> · वडा{" "}
                    {viewingPerson.ward}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingPerson(null)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-5" />
                </button>
              </div>

              {/* Tabs */}
              <div className="flex border-b bg-muted/30 px-6 pt-2">
                <button
                  type="button"
                  onClick={() => setLedgerTab("details")}
                  className={`mr-1 flex items-center gap-1.5 rounded-t-md border-b-2 px-4 py-2 text-xs font-bold transition-colors ${ledgerTab === "details" ? "border-primary text-primary bg-card" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  <Eye className="size-3.5" /> विवरण (Details)
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerTab("ledger")}
                  className={`flex items-center gap-1.5 rounded-t-md border-b-2 px-4 py-2 text-xs font-bold transition-colors ${ledgerTab === "ledger" ? "border-primary text-primary bg-card" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  <BookOpen className="size-3.5" /> लेजर (Ledger)
                </button>
              </div>

              {/* Tab content */}
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                {ledgerTab === "details" ? (
                  <>
                    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      {(
                        [
                          ["सम्पर्क (Phone)", viewingPerson.phone],
                          ["इमेल (Email)", viewingPerson.email],
                          ["जिल्ला (District)", viewingPerson.district],
                          ["न.पा./गा.पा. (Municipality)", viewingPerson.municipality],
                          ["टोल (Tole)", viewingPerson.tole],
                          ["घर/तल्ला/कोठा विवरण (House/Room)", viewingPerson.place_detail],
                          [
                            "घर क्षेत्रफल (Home Area)",
                            viewingPerson.home_area_sqft != null
                              ? `${viewingPerson.home_area_sqft} व.फि. (sq ft)`
                              : undefined,
                          ],
                          [
                            "तल्ला संख्या (Floors)",
                            viewingPerson.no_of_floors != null
                              ? String(viewingPerson.no_of_floors)
                              : undefined,
                          ],
                          [
                            "कोठा संख्या (Rooms)",
                            viewingPerson.no_of_rooms != null
                              ? String(viewingPerson.no_of_rooms)
                              : undefined,
                          ],
                          [
                            "भाडा कोठा संख्या (Rental Rooms)",
                            viewingPerson.no_of_rental_rooms != null
                              ? String(viewingPerson.no_of_rental_rooms)
                              : undefined,
                          ],
                          [
                            "घरधनी (House Owner / Ghardhani)",
                            viewingPerson.ghardhani_name
                              ? viewingPerson.ghardhani_ref
                                ? `${viewingPerson.ghardhani_name} (वडा ${viewingPerson.ghardhani_ref.split(":")[0]}, कार्ड नं. ${viewingPerson.ghardhani_ref.split(":")[1]})`
                                : viewingPerson.ghardhani_name
                              : undefined,
                          ],
                          ["विस्तृत ठेगाना (Full Address)", viewingPerson.full_address],
                          ["प्यान (PAN)", viewingPerson.pan],
                          ["व्यवसाय मुख्ति (Nature)", viewingPerson.nature],
                        ] as [string, string | undefined][]
                      ).map(([label, value]) =>
                        value ? (
                          <div key={label} className="border-b pb-2">
                            <div className="text-[10px] font-semibold text-muted-foreground">{label}</div>
                            <div className="text-sm font-semibold text-foreground">{value}</div>
                          </div>
                        ) : null,
                      )}
                      <div className="border-b pb-2">
                        <div className="text-[10px] font-semibold text-muted-foreground">दर्ता मिति (Joined)</div>
                        <div className="text-sm font-semibold text-foreground">
                          {viewingPerson.joining_date ? np(viewingPerson.joining_date) : "—"}
                        </div>
                      </div>
                      <div className="border-b pb-2">
                        <div className="text-[10px] font-semibold text-muted-foreground">योजना (Plans)</div>
                        <div className="text-sm font-semibold text-foreground">
                          {viewingPerson.home_available === false
                            ? "—"
                            : viewingPerson.plans && viewingPerson.plans.length > 0
                              ? viewingPerson.plans
                                  .map((sp) =>
                                    sp.quantity && sp.quantity > 1
                                      ? `${sp.name} (${sp.quantity}×)`
                                      : sp.name,
                                  )
                                  .join(", ")
                              : viewingPerson.plan || "—"}
                        </div>
                      </div>
                      <div className="border-b pb-2">
                        <div className="text-[10px] font-semibold text-muted-foreground">मासिक कुल (Monthly Total)</div>
                        <div className="text-sm font-semibold text-foreground">
                          {viewingPerson.home_available === false
                            ? "—"
                            : `रु. ${getCustomerTotalRate(viewingPerson, plans).toLocaleString("en-IN")}`}
                        </div>
                      </div>
                    </div>

                    {/* Photo */}
                    {viewingPerson.locality_photo && (
                      <div className="mt-4">
                        <div className="text-[10px] font-semibold text-muted-foreground">टोल/घरको फोटो</div>
                        <PhotoLightbox
                          src={viewPhotoSrc}
                          alt={`टोल/घरको फोटो`}
                          className="mt-1 max-h-44 w-full max-w-md"
                        />
                      </div>
                    )}

                    {/* GPS location summary */}
                    {viewingPerson.latitude != null && viewingPerson.longitude != null && (
                      <div className="mt-4 rounded-lg border bg-accent/20 p-3">
                        <div className="text-[10px] font-semibold text-muted-foreground">GPS लोकेसन</div>
                        <div className="text-sm font-mono font-semibold text-foreground">
                          {viewingPerson.latitude.toFixed(7)}, {viewingPerson.longitude.toFixed(7)}
                          {typeof viewingPerson.gps_accuracy === "number" && (
                            <span className="ml-2 rounded bg-info/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-info">
                              ±{viewingPerson.gps_accuracy}m
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  /* ── LEDGER TAB ── */
                  <div>
                    {/* Summary bar */}
                    <div className="mb-4 grid grid-cols-3 gap-3">
                      <div className="rounded-lg border bg-destructive/5 p-3 text-center">
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">कुल डेबिट (Due)</div>
                        <div className="mt-0.5 text-base font-black text-destructive">
                          रु. {totalDebit.toLocaleString("en-IN")}
                        </div>
                      </div>
                      <div className="rounded-lg border bg-success/5 p-3 text-center">
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">कुल क्रेडिट (Collected)</div>
                        <div className="mt-0.5 text-base font-black text-success">
                          रु. {totalCredit.toLocaleString("en-IN")}
                        </div>
                      </div>
                      <div className={`rounded-lg border p-3 text-center ${netBalance > 0 ? "bg-warning/10" : "bg-success/10"}`}>
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">बाँकी ब्यालेन्स</div>
                        <div className={`mt-0.5 text-base font-black ${netBalance > 0 ? "text-warning" : "text-success"}`}>
                          रु. {Math.abs(netBalance).toLocaleString("en-IN")}
                          {netBalance <= 0 && <span className="ml-1 text-xs">✓ चुक्ता</span>}
                        </div>
                      </div>
                    </div>

                    {/* Ledger table */}
                    {ledgerWithBalance.length === 0 ? (
                      <div className="rounded-lg border bg-muted/30 py-10 text-center text-sm text-muted-foreground">
                        कुनै लेनदेन विवरण छैन।
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-muted/60 font-bold text-muted-foreground uppercase tracking-wider">
                            <tr>
                              <th className="px-3 py-2.5">मिति / विवरण</th>
                              <th className="px-3 py-2.5 text-right text-destructive">डेबिट (बाँकी)</th>
                              <th className="px-3 py-2.5 text-right text-success">क्रेडिट (संकलन)</th>
                              <th className="px-3 py-2.5 text-right">ब्यालेन्स</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {ledgerWithBalance.map((row, i) => (
                              <tr key={i} className={`transition-colors ${row.debit > 0 ? "hover:bg-destructive/5" : "hover:bg-success/5"}`}>
                                <td className="px-3 py-2.5 max-w-[220px]">
                                  <div className={`font-semibold ${row.debit > 0 ? "text-foreground" : "text-success"}`}>
                                    {row.description}
                                  </div>
                                  <div className="text-[10px] text-muted-foreground font-mono">{np(row.date)}</div>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-semibold text-destructive">
                                  {row.debit > 0 ? `रु. ${row.debit.toLocaleString("en-IN")}` : "—"}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-semibold text-success">
                                  {row.credit > 0 ? `रु. ${row.credit.toLocaleString("en-IN")}` : "—"}
                                </td>
                                <td className={`px-3 py-2.5 text-right font-mono font-bold ${row.balance > 0 ? "text-warning" : "text-success"}`}>
                                  रु. {Math.abs(row.balance).toLocaleString("en-IN")}
                                  {row.balance <= 0 && <span className="ml-1">✓</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="border-t-2 bg-muted/50 font-bold">
                            <tr>
                              <td className="px-3 py-2.5 text-xs font-black">जम्मा (Total)</td>
                              <td className="px-3 py-2.5 text-right font-mono text-destructive">
                                रु. {totalDebit.toLocaleString("en-IN")}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-success">
                                रु. {totalCredit.toLocaleString("en-IN")}
                              </td>
                              <td className={`px-3 py-2.5 text-right font-mono font-black ${netBalance > 0 ? "text-warning" : "text-success"}`}>
                                रु. {Math.abs(netBalance).toLocaleString("en-IN")}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-6 py-3">
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs"
                    onClick={() => {
                      setViewingMapPerson(viewingPerson);
                      setViewingPerson(null);
                    }}
                  >
                    <MapPin className="size-3.5 text-success" />
                    नक्सामा हेर्नुहोस्
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs"
                    onClick={() => {
                      setViewingCardPerson(viewingPerson);
                      setViewingPerson(null);
                    }}
                  >
                    <CreditCard className="size-3.5 text-info" />
                    परिचय पत्र
                  </Button>
                </div>
                <div className="flex gap-2">
                  {ledgerTab === "ledger" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs text-primary border-primary/30 hover:bg-primary/10"
                      onClick={() => window.print()}
                      title="लेजर स्टेटमेन्ट प्रिन्ट गर्नुहोस्"
                    >
                      <Printer className="size-3.5" />
                      प्रिन्ट लेजर
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs"
                    onClick={() => {
                      handleOpenEdit(viewingPerson);
                      setViewingPerson(null);
                    }}
                  >
                    <Edit2 className="size-3.5" />
                    सम्पादन (Edit)
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setViewingPerson(null)}>
                    बन्द गर्नुहोस् (Close)
                  </Button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Map Preview Modal */}
      {viewingMapPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">{viewingMapPerson.name}</h3>
                {viewingMapPerson.locality_photo && (
                  <PhotoLightbox
                    src={viewerPhotoSrc}
                    alt={`${viewingMapPerson.name} को टोल/घरको फोटो`}
                    className="mt-2 max-h-40 w-full max-w-xs"
                  />
                )}
                <p className="text-xs text-muted-foreground">
                  कार्ड: <span className="font-semibold text-primary">{viewingMapPerson.card}</span>{" "}
                  • {viewingMapPerson.municipality ? `${viewingMapPerson.municipality}, ` : ""}वडा{" "}
                  {viewingMapPerson.ward}, {viewingMapPerson.tole}
                  {placeDetailLabel(viewingMapPerson) &&
                    ` • 🏠 ${placeDetailLabel(viewingMapPerson)}`}
                  {viewingMapPerson.full_address && ` • ${viewingMapPerson.full_address}`}
                </p>
                <div className="mt-1 flex flex-wrap gap-2 text-xs">
                  {viewingMapPerson.plan && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">
                      योजना: {viewingMapPerson.plan}
                    </span>
                  )}
                  {viewingMapPerson.joining_date && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground font-mono">
                      दर्ता: {np(viewingMapPerson.joining_date)}
                    </span>
                  )}
                  {viewingMapPerson.pan && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-foreground font-mono font-semibold">
                      PAN: {viewingMapPerson.pan}
                    </span>
                  )}
                  {viewingMapPerson.email && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground font-mono">
                      इमेल: {viewingMapPerson.email}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingMapPerson(null)}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <LocationMap
              readOnly
              latitude={viewingMapPerson.latitude}
              longitude={viewingMapPerson.longitude}
              accuracy={viewingMapPerson.gps_accuracy}
              customerName={viewingMapPerson.name}
              nature={viewingMapPerson.nature}
              addressInfo={`${viewingMapPerson.district ? viewingMapPerson.district + ", " : ""}${viewingMapPerson.municipality ? viewingMapPerson.municipality + ", " : ""}वडा ${viewingMapPerson.ward}, ${viewingMapPerson.tole} ${viewingMapPerson.full_address ? "• " + viewingMapPerson.full_address : ""}`}
              height="300px"
            />

            <div className="mt-4 flex items-center justify-between border-t pt-3">
              {viewingMapPerson.latitude && viewingMapPerson.longitude && (
                <a
                  href={`https://www.google.com/maps?q=${viewingMapPerson.latitude},${viewingMapPerson.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  <ExternalLink className="size-3.5" />
                  Google Maps मा दिशा हेर्नुहोस् (Get Directions)
                </a>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setViewingMapPerson(null)}
              >
                बन्द गर्नुहोस् (Close)
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Digital Card Modal */}
      {viewingCardPerson && (
        <DigitalCard
          person={viewingCardPerson}
          receipts={query.data?.receipts ?? []}
          onClose={() => setViewingCardPerson(null)}
        />
      )}

      {/* Tole Merge / Rename Modal */}
      {toleMergeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !mergingTole) setToleMergeOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border bg-card p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b pb-3">
              <div>
                <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                  <ArrowRightLeft className="size-4 text-primary" />
                  <span>टोल मर्ज / नाम सच्याउनुहोस् (Merge & Rename Toles)</span>
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  ग्राहक र रसिदहरूमा भएका गलत वा दोहोरिएका टोल नामहरूलाई एकै क्लिकमा सच्याउनुहोस्।
                </p>
              </div>
              <button
                type="button"
                disabled={mergingTole}
                onClick={() => setToleMergeOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            {(() => {
              const allPeopleList = query.data?.people ?? [];
              const allReceiptsList = query.data?.receipts ?? [];
              const toleMap = new Map<string, { customers: number; receipts: number }>();
              for (const p of allPeopleList) {
                const t = p.tole?.trim();
                if (!t) continue;
                const entry = toleMap.get(t) ?? { customers: 0, receipts: 0 };
                entry.customers += 1;
                toleMap.set(t, entry);
              }
              for (const r of allReceiptsList) {
                const t = r.tole?.trim();
                if (!t) continue;
                const entry = toleMap.get(t) ?? { customers: 0, receipts: 0 };
                entry.receipts += 1;
                toleMap.set(t, entry);
              }
              const distinctToles = Array.from(toleMap.entries()).sort((a, b) =>
                a[0].localeCompare(b[0]),
              );
              const selectedStats = selectedSourceToles.reduce(
                (acc, t) => {
                  const s = toleMap.get(t);
                  return {
                    customers: acc.customers + (s?.customers ?? 0),
                    receipts: acc.receipts + (s?.receipts ?? 0),
                  };
                },
                { customers: 0, receipts: 0 },
              );

              return (
                <div className="mt-4 space-y-4">
                  {/* Source Toles */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-foreground">
                        १. परिवर्तन गर्नुपर्ने टोलहरू छान्नुहोस् ({distinctToles.length} टोल भेटियो):
                      </label>
                      {selectedSourceToles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedSourceToles([])}
                          className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                        >
                          सबै हटाउनुहोस्
                        </button>
                      )}
                    </div>
                    {distinctToles.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                        कुनै टोल फेला परेन।
                      </p>
                    ) : (
                      <div className="max-h-52 overflow-y-auto divide-y rounded-lg border bg-background">
                        {distinctToles.map(([tName, counts]) => {
                          const checked = selectedSourceToles.includes(tName);
                          return (
                            <label
                              key={tName}
                              className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                                checked ? "bg-primary/10 font-bold" : "hover:bg-accent/50"
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedSourceToles((prev) =>
                                      prev.includes(tName)
                                        ? prev.filter((x) => x !== tName)
                                        : [...prev, tName],
                                    )
                                  }
                                  className="accent-primary"
                                />
                                <span className="truncate">{tName}</span>
                              </span>
                              <span className="shrink-0 text-[11px] text-muted-foreground font-mono">
                                {counts.customers} ग्राहक · {counts.receipts} रसिद
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Target Tole Name */}
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">
                      २. नयाँ / सही टोलको नाम (Target Tole Name) *
                    </label>
                    <input
                      type="text"
                      value={targetToleName}
                      onChange={(e) => setTargetToleName(e.target.value)}
                      placeholder="उदा: Santinagar वा Krishnanagar"
                      maxLength={80}
                      className="w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                    {distinctToles.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {distinctToles.slice(0, 8).map(([tName]) => (
                          <button
                            key={tName}
                            type="button"
                            onClick={() => setTargetToleName(tName)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                              targetToleName === tName
                                ? "border-primary bg-primary text-primary-foreground"
                                : "bg-muted/50 text-foreground hover:bg-accent"
                            }`}
                          >
                            {tName}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Preview */}
                  {selectedSourceToles.length > 0 && targetToleName.trim() && (
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground">
                      <span className="font-bold text-primary">
                        {selectedSourceToles.length} टोल ({selectedStats.customers} ग्राहक र{" "}
                        {selectedStats.receipts} रसिद)
                      </span>{" "}
                      → <b>"{targetToleName.trim()}"</b> मा परिवर्तन हुनेछ।
                    </div>
                  )}

                  {toleMergeMsg && (
                    <div
                      className={`rounded-lg border p-2.5 text-xs font-semibold ${
                        toleMergeMsg.type === "ok"
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-destructive/40 bg-destructive/10 text-destructive"
                      }`}
                    >
                      {toleMergeMsg.text}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={mergingTole}
                      onClick={() => setToleMergeOpen(false)}
                    >
                      बन्द गर्नुहोस्
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        mergingTole ||
                        selectedSourceToles.length === 0 ||
                        !targetToleName.trim()
                      }
                      onClick={async () => {
                        setMergingTole(true);
                        setToleMergeMsg(null);
                        try {
                          const res = await bulkRenameToleFn({
                            data: {
                              fromToles: selectedSourceToles,
                              toTole: targetToleName.trim(),
                            },
                          });
                          await queryClient.invalidateQueries();
                          setSelectedSourceToles([]);
                          setToleMergeMsg({
                            type: "ok",
                            text: `✓ सफलतापूर्वक अपडेट भयो: ${res.customersUpdated} ग्राहक र ${res.receiptsUpdated} रसिद "${targetToleName.trim()}" मा सारियो।`,
                          });
                        } catch (err) {
                          setToleMergeMsg({
                            type: "err",
                            text:
                              err instanceof Error
                                ? err.message
                                : "टोल अपडेट गर्न सकिएन। पुनः प्रयास गर्नुहोस्।",
                          });
                        } finally {
                          setMergingTole(false);
                        }
                      }}
                    >
                      {mergingTole
                        ? "अपडेट हुँदैछ…"
                        : "सबै अपडेट गर्नुहोस् (Merge / Rename)"}
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </WorkspacePage>
  );
}
