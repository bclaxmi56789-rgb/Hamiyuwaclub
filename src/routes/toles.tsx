import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { WorkspacePage, useWorkspace } from "@/components/workspace";
import { SearchSelect } from "@/components/search-select";
import { LocationMap } from "@/components/location-map";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  saveToleMaster,
  bulkUploadToles,
  syncUniqueWard10Toles,
  deleteToleMaster,
  previewLegacyWard10Toles,
  convertLegacyWard10Toles,
  type LegacyToleConversionResult,
} from "@/lib/workspace.functions";
import {
  buildLegacyWard10ConversionPlan,
  resolveToleDisplayMarkers,
  type ResolvedToleMarker,
} from "@/lib/geo";
import {
  MUNICIPALITIES,
  SURKHET_DISTRICT,
  getWardOptions,
} from "@/lib/locations";
import { np, type ToleMasterItem } from "@/lib/receipt-rules";
import {
  MapPin,
  Plus,
  Upload,
  Download,
  Search,
  Edit2,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Database,
  ArrowRightLeft,
  ShieldCheck,
} from "lucide-react";

export const Route = createFileRoute("/toles")({
  head: () => ({
    meta: [
      { title: "Tole Master — टोल मास्टर" },
      {
        name: "description",
        content:
          "Manage official District, Municipality, Ward, and Tole records with bulk upload per ward and automatic sync to People Master.",
      },
    ],
  }),
  component: ToleMasterPage,
});

function parseToleList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\r\n,;|\t]+/)
        .map((s) => s.replace(/^["']|["']$/g, "").trim())
        .filter((s) => s.length > 0 && s !== "अज्ञात" && s.toLowerCase() !== "tole"),
    ),
  );
}

function ToleMasterPage() {
  const { query, signedIn, isPageReadOnly } = useWorkspace();
  const readOnly = isPageReadOnly("/toles");
  const queryClient = useQueryClient();

  const saveToleFn = useServerFn(saveToleMaster);
  const bulkUploadFn = useServerFn(bulkUploadToles);
  const syncUniqueFn = useServerFn(syncUniqueWard10Toles);
  const deleteToleFn = useServerFn(deleteToleMaster);
  const previewLegacyFn = useServerFn(previewLegacyWard10Toles);
  const convertLegacyFn = useServerFn(convertLegacyWard10Toles);

  const toles: ToleMasterItem[] = useMemo(
    () => (query.data?.toles ?? []) as ToleMasterItem[],
    [query.data?.toles],
  );
  const people = useMemo(() => query.data?.people ?? [], [query.data?.people]);
  const receipts = useMemo(() => query.data?.receipts ?? [], [query.data?.receipts]);

  const liveConversionPlan = useMemo(
    () =>
      buildLegacyWard10ConversionPlan({
        people,
        receipts,
        toles,
      }),
    [people, receipts, toles],
  );

  // Customer count per (ward, tole) + live People Master accurate shape/range per Tole
  const customerCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of people) {
      const w = (p.ward || "").trim();
      const t = (p.tole || "").trim();
      if (!w || !t) continue;
      const key = `${w}|${t}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [people]);

  const resolvedToleMap = useMemo(() => {
    const resolved = resolveToleDisplayMarkers(toles, people);
    return new Map<string, ResolvedToleMarker>(resolved.map((r) => [r.tole.id, r]));
  }, [toles, people]);

  // Filters
  const [filterMunicipality, setFilterMunicipality] = useState<string>("all");
  const [filterWard, setFilterWard] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  // Add / Edit modal
  const [editOpen, setEditOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formDistrict, setFormDistrict] = useState(SURKHET_DISTRICT);
  const [formMunicipality, setFormMunicipality] = useState(
    MUNICIPALITIES[0]?.name || "वीरेन्द्रनगर नगरपालिका",
  );
  const [formWard, setFormWard] = useState("1");
  const [formTole, setFormTole] = useState("");
  const [formChairperson, setFormChairperson] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formLatitude, setFormLatitude] = useState("");
  const [formLongitude, setFormLongitude] = useState("");
  const [formLandmark, setFormLandmark] = useState("");
  const [formRemarks, setFormRemarks] = useState("");
  const [gpsStatus, setGpsStatus] = useState("");
  const [saving, setSaving] = useState(false);

  // Bulk Upload per Ward modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upDistrict, setUpDistrict] = useState(SURKHET_DISTRICT);
  const [upMunicipality, setUpMunicipality] = useState(
    MUNICIPALITIES[0]?.name || "वीरेन्द्रनगर नगरपालिका",
  );
  const [upWard, setUpWard] = useState("1");
  const [upText, setUpText] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Seed & feedback banner
  const [seeding, setSeeding] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Legacy People Master -> Birendranagar Ward 10 Conversion Modal
  const [convertOpen, setConvertOpen] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [converting, setConverting] = useState(false);
  const [conversionPreview, setConversionPreview] = useState<LegacyToleConversionResult | null>(null);
  const [conversionDoneResult, setConversionDoneResult] =
    useState<LegacyToleConversionResult | null>(null);

  const parsedLat = useMemo(() => {
    if (!formLatitude.trim()) return null;
    const n = Number(formLatitude.trim());
    return Number.isFinite(n) ? n : null;
  }, [formLatitude]);
  const parsedLng = useMemo(() => {
    if (!formLongitude.trim()) return null;
    const n = Number(formLongitude.trim());
    return Number.isFinite(n) ? n : null;
  }, [formLongitude]);

  const modalToleGeometry = useMemo<ResolvedToleMarker | null>(() => {
    const cleanTole = formTole.trim();
    if (!cleanTole) return null;
    const tempTole: ToleMasterItem = {
      id: editingId || "draft-tole",
      district: formDistrict || SURKHET_DISTRICT,
      municipality: formMunicipality || "वीरेन्द्रनगर नगरपालिका",
      ward: formWard || "10",
      tole: cleanTole,
      latitude: parsedLat,
      longitude: parsedLng,
      is_active: true,
    };
    const [res] = resolveToleDisplayMarkers([tempTole], people);
    return res ?? null;
  }, [editingId, formDistrict, formMunicipality, formWard, formTole, parsedLat, parsedLng, people]);

  const municipalityOptions = useMemo(() => {
    const set = new Set<string>(MUNICIPALITIES.map((m) => m.name));
    for (const t of toles) if (t.municipality) set.add(t.municipality);
    return Array.from(set).sort();
  }, [toles]);

  const filteredToles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return toles.filter((t) => {
      if (filterMunicipality !== "all" && t.municipality !== filterMunicipality) return false;
      if (filterWard !== "all" && t.ward !== filterWard) return false;
      if (!q) return true;
      return `${t.district} ${t.municipality} ${t.ward} ${t.tole} ${t.chairperson || ""} ${t.phone || ""} ${t.landmark || ""}`.toLowerCase().includes(q);
    });
  }, [toles, filterMunicipality, filterWard, search]);

  const distinctWardCount = useMemo(
    () => new Set(toles.map((t) => `${t.municipality}|${t.ward}`)).size,
    [toles],
  );

  function showNotice(type: "ok" | "err", text: string) {
    setBanner({ type, text });
    if (type === "ok") {
      setTimeout(() => setBanner(null), 5000);
    }
  }

  function openAdd() {
    setEditingId(null);
    setFormDistrict(SURKHET_DISTRICT);
    setFormMunicipality(
      filterMunicipality !== "all"
        ? filterMunicipality
        : MUNICIPALITIES[0]?.name || "वीरेन्द्रनगर नगरपालिका",
    );
    setFormWard(filterWard !== "all" ? filterWard : "1");
    setFormTole("");
    setFormChairperson("");
    setFormPhone("");
    setFormLatitude("");
    setFormLongitude("");
    setFormLandmark("");
    setFormRemarks("");
    setGpsStatus("");
    setEditOpen(true);
  }

  function openEdit(item: ToleMasterItem) {
    setEditingId(item.id);
    setFormDistrict(item.district || SURKHET_DISTRICT);
    setFormMunicipality(item.municipality);
    setFormWard(item.ward);
    setFormTole(item.tole);
    setFormChairperson(item.chairperson || "");
    setFormPhone(item.phone || "");
    setFormLatitude(typeof item.latitude === "number" ? String(item.latitude) : "");
    setFormLongitude(typeof item.longitude === "number" ? String(item.longitude) : "");
    setFormLandmark(item.landmark || "");
    setFormRemarks(item.remarks || "");
    setGpsStatus("");
    setEditOpen(true);
  }

  const parsedUploadToles = useMemo(() => parseToleList(upText), [upText]);

  function handleDeriveGpsFromCustomers() {
    if (modalToleGeometry && modalToleGeometry.realHomeCount > 0) {
      setFormLatitude(modalToleGeometry.trueLat.toFixed(6));
      setFormLongitude(modalToleGeometry.trueLng.toFixed(6));
      setGpsStatus(
        `${np(modalToleGeometry.realHomeCount)} ग्राहक GPS बाट केन्द्र र आकार (${modalToleGeometry.rangeLabel}) जडान भयो ✓`,
      );
      return;
    }
    setGpsStatus("यस टोलमा GPS भएका ग्राहक भेटिएनन् — नक्सामा क्लिक गरेर वा हालको GPS बाट सेट गर्नुहोस्।");
  }

  async function handleSaveSingle() {
    if (!formDistrict.trim() || !formMunicipality.trim() || !formWard.trim() || !formTole.trim()) {
      showNotice("err", "जिल्ला, नगरपालिका, वडा र टोल सबै अनिवार्य छन्।");
      return;
    }
    const latNum = formLatitude.trim() !== "" ? Number(formLatitude.trim()) : null;
    const lngNum = formLongitude.trim() !== "" ? Number(formLongitude.trim()) : null;
    if (
      (latNum !== null && !Number.isFinite(latNum)) ||
      (lngNum !== null && !Number.isFinite(lngNum))
    ) {
      showNotice("err", "अक्षांश/देशान्तर (Latitude/Longitude) संख्या मान्य छैन।");
      return;
    }
    setSaving(true);
    try {
      await saveToleFn({
        data: {
          id: editingId ?? undefined,
          district: formDistrict.trim(),
          municipality: formMunicipality.trim(),
          ward: formWard.trim(),
          tole: formTole.trim(),
          chairperson: formChairperson.trim(),
          phone: formPhone.trim(),
          latitude: latNum,
          longitude: lngNum,
          landmark: formLandmark.trim(),
          remarks: formRemarks.trim(),
          is_active: true,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setEditOpen(false);
      showNotice(
        "ok",
        editingId
          ? `टोल "${formTole.trim()}" अपडेट भयो र ग्राहक/रसिदमा समेत सिंक गरियो ✓`
          : `नयाँ टोल "${formTole.trim()}" थपियो ✓`,
      );
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "टोल सुरक्षित गर्न सकिएन।");
    } finally {
      setSaving(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setUpText((prev) => (prev.trim() ? `${prev}\n${text}` : text));
    } catch {
      showNotice("err", "फाइल पढ्न सकिएन। CSV वा TXT फाइल प्रयोग गर्नुहोस्।");
    } finally {
      e.target.value = "";
    }
  }

  function handleDownloadSampleCsv() {
    const sample = ["शान्ति टोल", "मिलन चोक", "प्रगति टोल", "एकता नगर"].join("\n");
    const blob = new Blob([`\uFEFF${sample}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ward-${upWard}-toles-sample.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkUpload() {
    if (!upDistrict.trim() || !upMunicipality.trim() || !upWard.trim()) {
      showNotice("err", "पहिले जिल्ला, नगरपालिका र वडा छान्नुहोस्।");
      return;
    }
    if (parsedUploadToles.length === 0) {
      showNotice("err", "कम्तिमा एउटा टोलको नाम लेख्नुहोस् वा फाइल अपलोड गर्नुहोस्।");
      return;
    }
    setUploading(true);
    try {
      const res = await bulkUploadFn({
        data: {
          district: upDistrict.trim(),
          municipality: upMunicipality.trim(),
          ward: upWard.trim(),
          toles: parsedUploadToles,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      setUploadOpen(false);
      setUpText("");
      showNotice(
        "ok",
        `वडा ${np(upWard)} मा ${np(res.submittedCount)} टोल प्रक्रिया भयो (${np(res.insertedCount)} नयाँ थपियो) ✓`,
      );
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "टोल अपलोड गर्न सकिएन।");
    } finally {
      setUploading(false);
    }
  }

  async function handleCleanUniqueSync() {
    setSeeding(true);
    try {
      const res = await syncUniqueFn();
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      showNotice(
        "ok",
        `सफा र अपडेट भयो: ${np(res.removedDuplicates)} डुप्लिकेट/नक्कली टोल हटाइयो, ${np(res.updatedCount)} अद्वितीय वडा १० टोल GPS सहित अपडेट ✓`,
      );
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "टोल सफा/अपडेट गर्न सकिएन।");
    } finally {
      setSeeding(false);
    }
  }

  async function openConvertModal() {
    setConvertOpen(true);
    setConversionDoneResult(null);
    setLoadingPreview(true);
    try {
      const preview = await previewLegacyFn();
      setConversionPreview(preview);
    } catch {
      setConversionPreview({
        viaRpc: false,
        migrationMissing: true,
        customersUpdated: liveConversionPlan.customerUpdates.length,
        movedToWard10: liveConversionPlan.movedCardRefs.length,
        keptCardCollisions: liveConversionPlan.customerUpdates.filter(
          (u) => u.wardAction === "keep_card_collision",
        ).length,
        keptHasReceipts: liveConversionPlan.customerUpdates.filter(
          (u) => u.wardAction === "keep_has_receipts",
        ).length,
        receiptsUpdated: liveConversionPlan.receiptUpdates.length,
        toleMasterCleaned: liveConversionPlan.toleMasterCleanupIds.length,
        attendanceUpdated: 0,
        totalPendingChanges: liveConversionPlan.totalPendingChanges,
        breakdown: liveConversionPlan.summaryRows,
      });
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleRunLegacyConversion() {
    setConverting(true);
    try {
      const res = await convertLegacyFn();
      setConversionDoneResult(res);
      setConversionPreview(res);
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      showNotice(
        res.warning ? "err" : "ok",
        res.warning ||
          `सफलतापूर्वक रूपान्तरण भयो: ${np(res.customersUpdated)} ग्राहक (${np(res.movedToWard10)} वडा १० मा सारिएको), ${np(res.receiptsUpdated)} रसिद, ${np(res.toleMasterCleaned)} टोल सफाइ ✓`,
      );
    } catch (err) {
      showNotice(
        "err",
        err instanceof Error ? err.message : "पुराना टोलहरू रूपान्तरण गर्न सकिएन।",
      );
    } finally {
      setConverting(false);
    }
  }

  async function handleDelete(item: ToleMasterItem) {
    if (!window.confirm(`टोल "${item.tole}" (वडा ${item.ward}) हटाउने हो?`)) return;
    try {
      await deleteToleFn({ data: { id: item.id } });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      showNotice("ok", `टोल "${item.tole}" हटाइयो ✓`);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "टोल हटाउन सकिएन।");
    }
  }

  return (
    <WorkspacePage
      title="टोल मास्टर (Tole Master)"
      actionButton={
        !readOnly && signedIn ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void openConvertModal()}
              className="gap-1.5 font-bold border-amber-500/50 bg-amber-50/70 text-amber-900 hover:bg-amber-100/80 dark:bg-amber-950/30 dark:text-amber-200"
              title="People Master का पुराना अंग्रेजी/अधूरा टोलहरू वीरेन्द्रनगर-१० का ३२ आधिकारिक टोलमा रूपान्तरण गर्नुहोस्"
            >
              <ArrowRightLeft className="size-4" />
              <span>पुराना टोल → वडा १०</span>
              {liveConversionPlan.totalPendingChanges > 0 && (
                <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] font-bold">
                  {np(liveConversionPlan.totalPendingChanges)}
                </Badge>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={seeding}
              onClick={() => void handleCleanUniqueSync()}
              className="gap-1.5 font-bold"
              title="डुप्लिकेट तथा पुराना नक्कली टोलहरू हटाई अद्वितीय वडा १० टोल र GPS अपडेट गर्नुहोस्"
            >
              <Database className="size-4 text-primary" />
              <span>{seeding ? "सफा हुँदैछ..." : "अद्वितीय सफा र GPS अपडेट"}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setUpMunicipality(
                  filterMunicipality !== "all"
                    ? filterMunicipality
                    : MUNICIPALITIES[0]?.name || "वीरेन्द्रनगर नगरपालिका",
                );
                setUpWard(filterWard !== "all" ? filterWard : "1");
                setUpText("");
                setUploadOpen(true);
              }}
              className="gap-1.5 font-bold border-primary/40 text-primary"
            >
              <Upload className="size-4" />
              <span>वडा टोल अपलोड (Bulk Upload)</span>
            </Button>
            <Button type="button" size="sm" onClick={openAdd} className="gap-1.5 font-bold">
              <Plus className="size-4" />
              <span>नयाँ टोल थप्नुहोस्</span>
            </Button>
          </div>
        ) : undefined
      }
    >
      {banner && (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 ${
            banner.type === "ok"
              ? "border-success/40 bg-success/10 text-success"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === "ok" ? (
              <CheckCircle2 className="size-4 shrink-0" />
            ) : (
              <AlertTriangle className="size-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="underline text-[11px]">
            बन्द
          </button>
        </div>
      )}

      {!readOnly && signedIn && liveConversionPlan.totalPendingChanges > 0 && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-950 dark:text-amber-100 space-y-0.5">
            <div className="font-extrabold flex items-center gap-1.5">
              <ArrowRightLeft className="size-4 text-amber-700 dark:text-amber-400" />
              <span>
                पुराना टोलहरू (Budbudi, Ekatanagar, Khajura, आदि) वीरेन्द्रनगर वडा १० का ३२ आधिकारिक टोलमा रूपान्तरण गर्न तयार छन्
              </span>
            </div>
            <div className="text-[11px] opacity-85">
              बाँकी रेकर्ड: {np(liveConversionPlan.customerUpdates.length)} ग्राहक ·{" "}
              {np(liveConversionPlan.receiptUpdates.length)} रसिद ·{" "}
              {np(liveConversionPlan.toleMasterCleanupIds.length)} टोल मास्टर रेकर्ड
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void openConvertModal()}
            className="gap-1.5 font-bold bg-amber-600 hover:bg-amber-700 text-white shrink-0"
          >
            <ArrowRightLeft className="size-3.5" />
            <span>पूर्वावलोकन र रूपान्तरण</span>
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
          <div className="text-xs font-medium text-muted-foreground">जम्मा दर्ता टोल</div>
          <div className="mt-1 text-2xl font-black text-primary">{np(toles.length)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
          <div className="text-xs font-medium text-muted-foreground">कभर भएका वडा</div>
          <div className="mt-1 text-2xl font-black text-foreground">{np(distinctWardCount)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs col-span-2 sm:col-span-1">
          <div className="text-xs font-medium text-muted-foreground">ग्राहक (People Master)</div>
          <div className="mt-1 text-2xl font-black text-foreground">{np(people.length)}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <SearchSelect
              value={filterMunicipality}
              onChange={(v) => {
                setFilterMunicipality(v || "all");
                setFilterWard("all");
              }}
              options={[
                { value: "all", label: "सबै नगरपालिका / गाउँपालिका" },
                ...municipalityOptions.map((m) => ({ value: m, label: m })),
              ]}
            />
          </div>
          <div className="w-36">
            <SearchSelect
              value={filterWard}
              onChange={(v) => setFilterWard(v || "all")}
              options={[
                { value: "all", label: "सबै वडा" },
                ...getWardOptions(filterMunicipality === "all" ? "" : filterMunicipality),
              ]}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void query.refetch()}
            title="ताजा गर्नुहोस्"
          >
            <RefreshCw className={`size-4 ${query.isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="जिल्ला, नगरपालिका, वडा वा टोल खोज्नुहोस्..."
            className="pl-9"
          />
        </div>
      </div>

      {/* Tole Master Table */}
      <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/50 text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">जिल्ला / पालिका</th>
              <th className="px-3 py-3">वडा</th>
              <th className="px-3 py-3">टोल बिकास संस्था (Tole)</th>
              <th className="px-3 py-3">अध्यक्ष (Chairperson)</th>
              <th className="px-3 py-3">फोन (Phone)</th>
              <th className="px-3 py-3 text-center">ग्राहक</th>
              {!readOnly && <th className="px-4 py-3 text-right">कार्य</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredToles.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-muted-foreground space-y-2">
                  <div>कुनै टोल दर्ता छैन।</div>
                  {!readOnly && signedIn && toles.length === 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCleanUniqueSync()}
                      >
                        <Database className="size-4 mr-1.5" />
                        वडा १० अद्वितीय टोल र GPS लोड गर्नुहोस्
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setUploadOpen(true)}
                      >
                        <Upload className="size-4 mr-1.5" />
                        वडा अनुसार टोल अपलोड गर्नुहोस्
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              filteredToles.map((item) => {
                const count = customerCountMap.get(`${item.ward}|${item.tole}`) ?? 0;
                return (
                  <tr key={item.id} className="hover:bg-accent/40">
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-foreground">{item.municipality}</div>
                      <div className="text-[11px] text-muted-foreground">{item.district}</div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant="outline" className="font-bold whitespace-nowrap">
                        वडा {np(item.ward)}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 font-bold text-foreground">
                      <div className="flex items-center gap-1.5">
                        <MapPin className="size-3.5 text-primary shrink-0" />
                        <span>{item.tole}</span>
                      </div>
                      {item.landmark && (
                        <div className="text-[11px] font-normal text-muted-foreground mt-0.5">
                          {item.landmark}
                        </div>
                      )}
                      {(() => {
                        const geoPin = resolvedToleMap.get(item.id);
                        return (
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                            {typeof item.latitude === "number" && typeof item.longitude === "number" && (
                              <span className="font-mono font-semibold text-success">
                                📍 {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                              </span>
                            )}
                            {geoPin && geoPin.realHomeCount > 0 && (
                              <span className="rounded bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.2 font-semibold text-indigo-700 dark:text-indigo-300">
                                📡 {geoPin.rangeLabel} · GPS घर: {np(geoPin.realHomeCount)}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                      {item.remarks && (
                        <div className="text-[10px] font-normal text-muted-foreground/80 mt-0.5">
                          {item.remarks}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs font-medium">
                      {item.chairperson || <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-3 text-xs font-mono">
                      {item.phone ? (
                        <a
                          href={`tel:${item.phone.split(/[;,]/)[0]?.trim()}`}
                          className="text-primary hover:underline font-semibold"
                        >
                          {item.phone}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <Badge
                        variant={count > 0 ? "default" : "outline"}
                        className="font-mono text-xs"
                      >
                        {np(count)}
                      </Badge>
                    </td>
                    {!readOnly && (
                      <td className="px-4 py-3 text-right space-x-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          title="सम्पादन / नाम परिवर्तन (ग्राहक र रसिदमा सिंक हुन्छ)"
                          onClick={() => openEdit(item)}
                        >
                          <Edit2 className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive hover:bg-destructive/10"
                          title="हटाउनुहोस्"
                          onClick={() => void handleDelete(item)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Single Tole Dialog with Interactive GPS Map */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="size-5 text-primary" />
              <span>{editingId ? "टोल सम्पादन र GPS नक्सा (Edit Tole)" : "नयाँ टोल र GPS नक्सा (Add Tole)"}</span>
            </DialogTitle>
            <DialogDescription>
              {editingId
                ? "नक्सामा क्लिक/तानेर वा ग्राहक पिनबाट टोलको सही GPS जडान गर्नुहोस्। नाम बदल्दा ग्राहक र रसिदमा सिंक हुन्छ।"
                : "District, Municipality, Ward, Tole र नक्साबाट टोल GPS प्रविष्ट गर्नुहोस्।"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">जिल्ला (District) *</label>
                <Input
                  value={formDistrict}
                  onChange={(e) => setFormDistrict(e.target.value)}
                  placeholder="उदा: सुर्खेत"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">नगरपालिका / गाउँपालिका *</label>
                <SearchSelect
                  value={formMunicipality}
                  onChange={(v) => setFormMunicipality(v)}
                  options={municipalityOptions.map((m) => ({ value: m, label: m }))}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-bold mb-1">वडा नं. (Ward) *</label>
                <SearchSelect
                  value={formWard}
                  onChange={(v) => setFormWard(v)}
                  options={getWardOptions(formMunicipality)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">टोलको नाम (Tole) *</label>
                <Input
                  value={formTole}
                  onChange={(e) => setFormTole(e.target.value)}
                  placeholder="उदा: एकता नगर टोल बिकास संस्था"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">अध्यक्ष (Chairperson)</label>
                <Input
                  value={formChairperson}
                  onChange={(e) => setFormChairperson(e.target.value)}
                  placeholder="नाम लेख्नुहोस्..."
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">फोन नं. (Phone)</label>
                <Input
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="98xxxxxxxx"
                />
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-bold block">
                    🗺️ नक्सामा टोल GPS जडान (Interactive Map & Shape)
                  </label>
                  {modalToleGeometry && modalToleGeometry.realHomeCount > 0 && (
                    <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      People Master बाट: {np(modalToleGeometry.realHomeCount)} घर · वास्तविक दायरा:{" "}
                      {modalToleGeometry.rangeLabel}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {formTole.trim() && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleDeriveGpsFromCustomers}
                      className="h-7 px-2.5 text-[11px] font-bold border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10"
                    >
                      🏠 ग्राहक पिन औसतबाट सेट
                    </Button>
                  )}
                </div>
              </div>

              <LocationMap
                latitude={parsedLat}
                longitude={parsedLng}
                previewShape={modalToleGeometry?.shape ?? null}
                customerName={formTole.trim() || "टोल स्थान"}
                addressInfo={formLandmark.trim() || `वडा ${formWard}, ${formMunicipality}`}
                height="240px"
                onChange={({ latitude: nextLat, longitude: nextLng, address }) => {
                  setFormLatitude(nextLat.toFixed(6));
                  setFormLongitude(nextLng.toFixed(6));
                  if (!editingId && address) {
                    if (address.district) setFormDistrict(address.district);
                    if (address.municipality) setFormMunicipality(address.municipality);
                    if (address.ward) setFormWard(address.ward);
                    if (address.tole && !formLandmark.trim()) setFormLandmark(address.tole);
                  }
                  setGpsStatus("नक्सा/GPS बाट स्थान सेट भयो ✓");
                }}
              />

              <div className="grid gap-2 grid-cols-2">
                <Input
                  type="number"
                  step="any"
                  value={formLatitude}
                  onChange={(e) => setFormLatitude(e.target.value)}
                  placeholder="Latitude (28.585...)"
                  className="font-mono text-xs"
                />
                <Input
                  type="number"
                  step="any"
                  value={formLongitude}
                  onChange={(e) => setFormLongitude(e.target.value)}
                  placeholder="Longitude (81.642...)"
                  className="font-mono text-xs"
                />
              </div>
              {gpsStatus && (
                <div className="text-[11px] font-semibold text-primary">{gpsStatus}</div>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">स्थान / Landmark</label>
                <Input
                  value={formLandmark}
                  onChange={(e) => setFormLandmark(e.target.value)}
                  placeholder="नजिकको चोक / विद्यालय..."
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">कैफियत (Remarks)</label>
                <Input
                  value={formRemarks}
                  onChange={(e) => setFormRemarks(e.target.value)}
                  placeholder="ऐच्छिक..."
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
              रद्द
            </Button>
            <Button type="button" onClick={() => void handleSaveSingle()} disabled={saving} className="font-bold">
              {saving ? "सुरक्षित हुँदैछ..." : "सुरक्षित गर्नुहोस्"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Upload Toles for a Particular Ward Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="size-5 text-primary" />
              <span>वडा अनुसार टोल अपलोड (Bulk Upload Toles by Ward)</span>
            </DialogTitle>
            <DialogDescription>
              कुनै विशेष वडाका सबै टोलहरू एकैपटक CSV/TXT फाइलबाट अपलोड गर्नुहोस् वा तल लाइन-लाइन लेखेर Paste गर्नुहोस्।
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-bold mb-1">जिल्ला *</label>
                <Input
                  value={upDistrict}
                  onChange={(e) => setUpDistrict(e.target.value)}
                  placeholder="सुर्खेत"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">नगरपालिका / गा.पा. *</label>
                <SearchSelect
                  value={upMunicipality}
                  onChange={(v) => setUpMunicipality(v)}
                  options={municipalityOptions.map((m) => ({ value: m, label: m }))}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">वडा नं. *</label>
                <SearchSelect
                  value={upWard}
                  onChange={(v) => setUpWard(v)}
                  options={getWardOptions(upMunicipality)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt"
                onChange={(e) => void handleFileSelect(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="gap-1.5 font-bold"
              >
                <Upload className="size-4" />
                <span>CSV / TXT फाइल छान्नुहोस्</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDownloadSampleCsv}
                className="gap-1.5 text-xs"
              >
                <Download className="size-3.5" />
                <span>नमुना CSV</span>
              </Button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                टोलहरूको सूची (प्रत्येक लाइनमा एउटा वा `,` ले छुट्याएर)
              </label>
              <textarea
                rows={6}
                value={upText}
                onChange={(e) => setUpText(e.target.value)}
                placeholder={"शान्ति टोल\nमिलन चोक\nप्रगति टोल\nएकता नगर"}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            {parsedUploadToles.length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="text-xs font-bold text-primary">
                  वडा {np(upWard)} को लागि तयार ({np(parsedUploadToles.length)} अद्वितीय टोलहरू):
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {parsedUploadToles.map((t) => (
                    <Badge key={t} variant="secondary" className="text-xs">
                      {t}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setUploadOpen(false)}
              disabled={uploading}
            >
              रद्द
            </Button>
            <Button
              type="button"
              onClick={() => void handleBulkUpload()}
              disabled={uploading || parsedUploadToles.length === 0}
              className="gap-1.5 font-bold"
            >
              <Upload className="size-4" />
              <span>
                {uploading
                  ? "अपलोड हुँदैछ..."
                  : `${np(parsedUploadToles.length)} टोल अपलोड गर्नुहोस्`}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Legacy Toles -> Birendranagar Ward 10 Conversion Dialog */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="size-5 text-primary" />
              <span>पुराना टोलहरू → वीरेन्द्रनगर वडा १० (३२ टोल) रूपान्तरण</span>
            </DialogTitle>
            <DialogDescription>
              तपाईंको २३ पुराना टोल म्यापिङ अनुसार ग्राहक, टोल मास्टर, रसिद र हाजिरी रेकर्डहरू आधिकारिक{" "}
              <b>वीरेन्द्रनगर नगरपालिका, वडा १० (सुर्खेत)</b> का नाममा सुरक्षित रूपले परिणत गरिन्छ। पहिले नै रसिद काटिएका वा कार्ड नम्बर दोहोरिने ग्राहकको वडा सुरक्षित राखिन्छ।
            </DialogDescription>
          </DialogHeader>

          {loadingPreview ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              डाटाबेस जाँच हुँदैछ (Loading conversion preview)...
            </div>
          ) : conversionPreview ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <div className="text-[11px] text-muted-foreground">ग्राहक अपडेट</div>
                  <div className="text-lg font-black text-primary">
                    {np(conversionPreview.customersUpdated)}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <div className="text-[11px] text-muted-foreground">वडा १० मा सर्ने</div>
                  <div className="text-lg font-black text-success">
                    {np(conversionPreview.movedToWard10)}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <div className="text-[11px] text-muted-foreground">रसिद पेलोड अपडेट</div>
                  <div className="text-lg font-black text-foreground">
                    {np(conversionPreview.receiptsUpdated)}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <div className="text-[11px] text-muted-foreground">वडा सुरक्षित (रसिद/कार्ड)</div>
                  <div className="text-lg font-black text-amber-600">
                    {np(
                      conversionPreview.keptHasReceipts +
                        conversionPreview.keptCardCollisions,
                    )}
                  </div>
                </div>
              </div>

              {(conversionPreview.keptHasReceipts > 0 ||
                conversionPreview.keptCardCollisions > 0) && (
                <div className="rounded-lg border border-blue-500/30 bg-blue-50/60 dark:bg-blue-950/20 px-3 py-2 text-xs text-blue-950 dark:text-blue-100 flex items-start gap-2">
                  <ShieldCheck className="size-4 shrink-0 mt-0.5 text-blue-600" />
                  <span>
                    <b>सुरक्षा नोट:</b> {np(conversionPreview.keptHasReceipts)} ग्राहकको पहिलेको वडामा रसिद इतिहास रहेको र{" "}
                    {np(conversionPreview.keptCardCollisions)} ग्राहकको कार्ड नं. वडा १० मा दोहोरिने भएकाले तिनको{" "}
                    <b>टोल र नगरपालिका (वीरेन्द्रनगर नगरपालिका) मात्र</b> सच्याइन्छ, वडा र रसिद नम्बर सुरक्षित रहनेछ।
                  </span>
                </div>
              )}

              {conversionDoneResult ? (
                <div
                  className={`rounded-lg border px-3.5 py-2.5 text-xs font-bold ${
                    conversionDoneResult.warning
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-success/40 bg-success/10 text-success"
                  }`}
                >
                  {conversionDoneResult.warning
                    ? conversionDoneResult.warning
                    : `✓ रूपान्तरण सम्पन्न: ${np(conversionDoneResult.customersUpdated)} ग्राहक, ${np(conversionDoneResult.receiptsUpdated)} रसिद, ${np(conversionDoneResult.toleMasterCleaned)} टोल मास्टर, ${np(conversionDoneResult.attendanceUpdated)} हाजिरी अपडेट भयो।`}
                </div>
              ) : null}

              {liveConversionPlan.summaryRows.length === 0 &&
              conversionPreview.totalPendingChanges === 0 ? (
                <div className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                  ✓ सबै टोलहरू पहिले नै वीरेन्द्रनगर वडा १० का ३२ आधिकारिक टोलमा रूपान्तरण भइसकेका छन्।
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/60 border-b font-bold text-muted-foreground sticky top-0">
                      <tr>
                        <th className="px-3 py-2">पुरानो टोल</th>
                        <th className="px-3 py-2">नयाँ वडा १० टोल (संस्था)</th>
                        <th className="px-2 py-2 text-right">ग्राहक</th>
                        <th className="px-2 py-2 text-right">वडा १० सर्ने</th>
                        <th className="px-2 py-2 text-right">रसिद</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(liveConversionPlan.summaryRows.length > 0
                        ? liveConversionPlan.summaryRows
                        : conversionPreview.breakdown
                      ).map((row) => (
                        <tr key={`${row.fromTole}=>${row.toTole}`} className="hover:bg-accent/40">
                          <td className="px-3 py-1.5 font-medium text-muted-foreground">
                            {row.fromTole}
                          </td>
                          <td className="px-3 py-1.5 font-bold text-foreground">
                            {row.toTole}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono">
                            {np(row.customerCount)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-success">
                            {np(row.moveToWard10Count ?? 0)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono">
                            {np(row.receiptCount ?? 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {conversionPreview.migrationMissing && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <b>टिप:</b> रसिद (<code>ward_receipts</code>) र ग्राहक वडा परिवर्तन पूर्ण atomic SQL मार्फत गर्न Supabase SQL Editor मा{" "}
                  <code>drizzle/migrations/0055_convert_legacy_toles_to_ward10.sql</code> पनि चलाउन सक्नुहुन्छ।
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConvertOpen(false)}
              disabled={converting}
            >
              बन्द गर्नुहोस्
            </Button>
            {!conversionDoneResult && (
              <Button
                type="button"
                onClick={() => void handleRunLegacyConversion()}
                disabled={
                  loadingPreview ||
                  converting ||
                  !conversionPreview ||
                  conversionPreview.totalPendingChanges === 0
                }
                className="gap-1.5 font-bold"
              >
                <ArrowRightLeft className="size-4" />
                <span>
                  {converting ? "रूपान्तरण हुँदैछ..." : "रूपान्तरण लागू गर्नुहोस् (Convert All)"}
                </span>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </WorkspacePage>
  );
}
