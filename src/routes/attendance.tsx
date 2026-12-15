import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { WorkspacePage, useWorkspace } from "@/components/workspace";
import { useAppState } from "@/components/app-shell";
const LazyCameraBarcodeScanner = lazy(() =>
  import("@/components/camera-barcode-scanner").then((m) => ({
    default: m.CameraBarcodeScanner,
  })),
);
import { BSDatePicker } from "@/components/bs-date-picker";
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
  getAttendanceLogs,
  recordAttendanceScan,
  completeFieldVisit,
  deleteAttendanceLog,
  getVisitorLogs,
  recordVisitorEntry,
  markVisitorOut,
  deleteVisitorLog,
  getMembersData,
  getEmployeesData,
  type AttendanceLog,
  type VisitorLog,
} from "@/lib/workspace.functions";
import { useAppConfig } from "@/lib/app-config";
import { todayBS, np, type Member, type Employee } from "@/lib/receipt-rules";
import {
  QrCode,
  Camera,
  LogIn,
  LogOut,
  Clock,
  MapPin,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Search,
  UserCheck,
  Users,
  X,
  Briefcase,
  Truck,
  ClipboardCheck,
  Printer,
  UserPlus,
  Car,
} from "lucide-react";

type AttendanceSearchParams = {
  gate?: string | undefined;
  tab?: string | undefined;
};

export const Route = createFileRoute("/attendance")({
  validateSearch: (search: Record<string, unknown>): AttendanceSearchParams => ({
    gate:
      typeof search["gate"] === "string" || typeof search["gate"] === "number"
        ? String(search["gate"])
        : undefined,
    tab: typeof search["tab"] === "string" ? search["tab"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "QR Attendance & Gate — Sangstha" },
      {
        name: "description",
        content:
          "Gate QR attendance for employees & individual app, Field/Real Out tracking, Driver/Collector field visit completion, and Gate Visitor log.",
      },
    ],
  }),
  component: AttendancePage,
});

const ATTENDANCE_PLACES = [
  { value: "Office", label: "Office (कार्यालय)" },
  { value: "Club", label: "Club (क्लब)" },
  { value: "Farm", label: "Farm (फार्म)" },
] as const;

const VISITOR_PURPOSES = [
  "भेटघाट (Meeting)",
  "सोधपुछ (Inquiry)",
  "सामान डेलिभरी (Delivery)",
  "आधिकारिक काम (Official)",
] as const;

const VEHICLE_TYPES = [
  "बाइक / स्कुटर",
  "कार / जीप",
  "भ्यान / पिकअप",
  "ट्र्याक्टर / ट्रक",
  "साइकल",
  "अन्य",
] as const;

const WEEKDAYS_NP = [
  "आइतबार (Sunday)",
  "सोमबार (Monday)",
  "मंगलबार (Tuesday)",
  "बुधबार (Wednesday)",
  "बिहीबार (Thursday)",
  "शुक्रबार (Friday)",
  "शनिबार (Saturday)",
];

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
  } catch {
    return "—";
  }
}

function formatDurationMs(ms: number): string {
  if (ms <= 0) return "0m";
  const totalMins = Math.floor(ms / 60_000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

function isGateQrPayload(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/gate=1|\/visitor-gate/i.test(trimmed) || trimmed.toUpperCase() === "GATE_QR") return true;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === "object" && String(obj["type"] || "").toUpperCase() === "GATE_QR") {
      return true;
    }
  } catch {
    // not JSON
  }
  return false;
}

function parseAttendanceQr(
  raw: string,
  employees: Employee[],
  members: Member[],
): {
  person_type: "employee" | "member";
  person_id: string;
  person_name: string;
  designation: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === "object") {
      const qrType = String(obj["type"] || "");
      const id = String(obj["id"] || "").trim();
      const name = String(obj["name"] || "").trim();
      const designation = String(obj["designation"] || "").trim();

      if (qrType === "STAFF_EMPLOYEE" && id) {
        const matched = employees.find((e) => e.id === id);
        return {
          person_type: "employee",
          person_id: matched?.id || id,
          person_name: matched?.name || name || id,
          designation: matched?.designation || designation || "Employee",
        };
      }
      if (qrType === "CLUB_MEMBER" && id) {
        const matched = members.find((m) => m.id === id);
        return {
          person_type: "member",
          person_id: matched?.id || id,
          person_name: matched?.name || name || id,
          designation: matched?.designation || designation || "Member",
        };
      }
    }
  } catch {
    // Not JSON — fall through to ID/name matching
  }

  const lower = trimmed.toLowerCase();
  const empById = employees.find((e) => (e.id || "").toLowerCase() === lower);
  if (empById && empById.id) {
    return {
      person_type: "employee",
      person_id: empById.id,
      person_name: empById.name,
      designation: empById.designation || "Employee",
    };
  }
  const memById = members.find((m) => (m.id || "").toLowerCase() === lower);
  if (memById && memById.id) {
    return {
      person_type: "member",
      person_id: memById.id,
      person_name: memById.name,
      designation: memById.designation || "Member",
    };
  }

  const empByName = employees.find((e) => e.name.toLowerCase() === lower);
  if (empByName && empByName.id) {
    return {
      person_type: "employee",
      person_id: empByName.id,
      person_name: empByName.name,
      designation: empByName.designation || "Employee",
    };
  }
  const memByName = members.find((m) => m.name.toLowerCase() === lower);
  if (memByName && memByName.id) {
    return {
      person_type: "member",
      person_id: memByName.id,
      person_name: memByName.name,
      designation: memByName.designation || "Member",
    };
  }

  return null;
}

type DailySummaryEntry = {
  person_id: string;
  person_type: "employee" | "member";
  person_name: string;
  designation: string;
  scans: AttendanceLog[];
  latestLog: AttendanceLog | undefined;
  currentStatus: "in" | "out";
  isOnField: boolean;
  isFieldDone: boolean;
  isRealOut: boolean;
  openFieldLog: AttendanceLog | null;
  firstIn: string | null;
  lastOut: string | null;
  totalDuration: string;
  lastPlace: string;
  lastRemarks: string;
  scanCount: number;
};

function buildDailySummary(logs: AttendanceLog[]): DailySummaryEntry[] {
  const map = new Map<
    string,
    {
      person_id: string;
      person_type: "employee" | "member";
      person_name: string;
      designation: string;
      scans: AttendanceLog[];
    }
  >();

  const sortedAsc = [...logs].sort(
    (a, b) => new Date(a.scanned_at).getTime() - new Date(b.scanned_at).getTime(),
  );

  for (const log of sortedAsc) {
    const existing = map.get(log.person_id) ?? {
      person_id: log.person_id,
      person_type: log.person_type,
      person_name: log.person_name,
      designation: log.designation,
      scans: [],
    };
    existing.scans.push(log);
    map.set(log.person_id, existing);
  }

  return Array.from(map.values()).map((entry) => {
    const firstIn = entry.scans.find((s) => s.action === "in");
    const lastOut = [...entry.scans].reverse().find((s) => s.action === "out");
    const latest = entry.scans[entry.scans.length - 1];

    let totalMs = 0;
    let openIn: number | null = null;
    for (const s of entry.scans) {
      const ts = new Date(s.scanned_at).getTime();
      if (s.action === "in") {
        if (openIn === null) openIn = ts;
      } else if (s.action === "out" && openIn !== null) {
        totalMs += Math.max(0, ts - openIn);
        openIn = null;
      }
    }

    const isOnField = Boolean(
      latest && latest.action === "out" && latest.out_type === "field" && !latest.field_visit_done,
    );
    const isFieldDone = Boolean(
      latest && latest.action === "out" && latest.out_type === "field" && latest.field_visit_done,
    );
    const isRealOut = Boolean(
      latest && latest.action === "out" && latest.out_type !== "field",
    );

    return {
      ...entry,
      latestLog: latest,
      currentStatus: latest?.action ?? "out",
      isOnField,
      isFieldDone,
      isRealOut,
      openFieldLog: isOnField && latest ? latest : null,
      firstIn: firstIn?.scanned_at ?? null,
      lastOut: lastOut?.scanned_at ?? null,
      totalDuration: formatDurationMs(totalMs),
      lastPlace: latest?.place ?? "",
      lastRemarks: latest?.remarks ?? "",
      scanCount: entry.scans.length,
    };
  });
}

function inferFieldRole(designation: string): "driver" | "collector" {
  if (/driver|चालक/i.test(designation)) return "driver";
  return "collector";
}

function AttendancePage() {
  const { signedIn, userId, isPageReadOnly } = useWorkspace();
  const { activeEmployeeId, employees: shellEmployees } = useAppState();
  const appConfig = useAppConfig();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const readOnly = isPageReadOnly("/attendance");
  const isIndividualEmployee = Boolean(activeEmployeeId);

  const queryClient = useQueryClient();

  const getLogsFn = useServerFn(getAttendanceLogs);
  const recordScanFn = useServerFn(recordAttendanceScan);
  const completeFieldFn = useServerFn(completeFieldVisit);
  const deleteLogFn = useServerFn(deleteAttendanceLog);
  const getVisitorLogsFn = useServerFn(getVisitorLogs);
  const recordVisitorFn = useServerFn(recordVisitorEntry);
  const markVisitorOutFn = useServerFn(markVisitorOut);
  const deleteVisitorFn = useServerFn(deleteVisitorLog);
  const getMembersFn = useServerFn(getMembersData);
  const getEmployeesFn = useServerFn(getEmployeesData);

  const today = todayBS();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [nowTime, setNowTime] = useState<Date>(() => new Date());
  const [mainTab, setMainTab] = useState<"attendance" | "visitors">(
    searchParams.tab === "visitors" ? "visitors" : "attendance",
  );

  // Attendance place & remarks
  const [place, setPlace] = useState<string>("Office");
  const [customPlace, setCustomPlace] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");

  // Scanner & dialogs state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [gatePosterOpen, setGatePosterOpen] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanBanner, setScanBanner] = useState<{
    type: "in" | "out" | "field" | "err";
    title: string;
    detail: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<"summary" | "timeline">("summary");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "employee" | "member">("all");

  // Pending Gate QR scan confirmation (shows Name, Date, Time + IN or OUT(Field / Real Out))
  const [pendingGatePerson, setPendingGatePerson] = useState<{
    person_type: "employee" | "member";
    person_id: string;
    person_name: string;
    designation: string;
    scanSource: "gate_qr" | "card_qr" | "kiosk" | "individual";
  } | null>(null);

  // Field Visit Done modal
  const [fieldDoneTarget, setFieldDoneTarget] = useState<AttendanceLog | null>(null);

  const lastScanRef = useRef<{ id: string; at: number } | null>(null);
  const gateAutoTriggeredRef = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setNowTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const logsQuery = useQuery({
    queryKey: ["attendance-logs", userId, selectedDate],
    queryFn: () => getLogsFn({ data: { date_bs: selectedDate } }),
    enabled: signedIn && Boolean(userId),
  });

  const visitorsQuery = useQuery({
    queryKey: ["visitor-logs", userId, selectedDate],
    queryFn: () => getVisitorLogsFn({ data: { date_bs: selectedDate } }),
    enabled: signedIn && Boolean(userId) && !isIndividualEmployee,
  });

  const peopleQuery = useQuery({
    queryKey: ["attendance-people", userId],
    queryFn: async () => {
      const [membersData, employeesList] = await Promise.all([
        getMembersFn().catch(() => ({ members: [] as Member[], employees: [] as Employee[] })),
        getEmployeesFn().catch(() => [] as Employee[]),
      ]);
      const memArr = Array.isArray(membersData)
        ? membersData
        : Array.isArray((membersData as { members?: Member[] })?.members)
          ? (membersData as { members: Member[] }).members
          : [];
      const empFromMembers =
        !Array.isArray(membersData) && Array.isArray((membersData as { employees?: Employee[] })?.employees)
          ? (membersData as { employees: Employee[] }).employees
          : [];
      const empArr =
        Array.isArray(employeesList) && employeesList.length > 0 ? employeesList : empFromMembers;
      return { members: memArr, employees: empArr };
    },
    enabled: signedIn && Boolean(userId),
  });

  const employees = Array.isArray(peopleQuery.data?.employees)
    ? peopleQuery.data.employees
    : Array.isArray(shellEmployees)
      ? shellEmployees
      : [];
  const members = Array.isArray(peopleQuery.data?.members) ? peopleQuery.data.members : [];
  const logs: AttendanceLog[] = Array.isArray(logsQuery.data) ? logsQuery.data : [];
  const visitors: VisitorLog[] = Array.isArray(visitorsQuery.data) ? visitorsQuery.data : [];

  const selfEmployee = useMemo(
    () => (activeEmployeeId ? employees.find((e) => e.id === activeEmployeeId) ?? null : null),
    [activeEmployeeId, employees],
  );

  const activePlace = (place === "__custom__" ? customPlace.trim() : place) || "Office";
  const recordedBy = selfEmployee?.name || "Admin";
  const dayLabel = WEEKDAYS_NP[nowTime.getDay()] || "";

  const dailySummary = useMemo(() => buildDailySummary(logs), [logs]);

  // Trigger Gate QR modal automatically if opened via ?gate=1
  useEffect(() => {
    if (searchParams.gate === "1" && !gateAutoTriggeredRef.current && selfEmployee?.id) {
      gateAutoTriggeredRef.current = true;
      setSelectedDate(today);
      setPendingGatePerson({
        person_type: "employee",
        person_id: selfEmployee.id,
        person_name: selfEmployee.name,
        designation: selfEmployee.designation || "Employee",
        scanSource: "gate_qr",
      });
      void navigate({ to: "/attendance", search: {}, replace: true });
    }
  }, [searchParams.gate, selfEmployee, today, navigate]);

  async function submitAttendanceAction(
    person: {
      person_type: "employee" | "member";
      person_id: string;
      person_name: string;
      designation: string;
    },
    opts: {
      action: "in" | "out";
      out_type?: "field" | "real_out" | "";
      place?: string;
      scan_source?: "gate_qr" | "card_qr" | "kiosk" | "individual";
    },
  ) {
    if (readOnly && !isIndividualEmployee) {
      setScanBanner({
        type: "err",
        title: "अनुमति छैन (Read-only)",
        detail: "तपाईंलाई हाजिरी दर्ता गर्ने अनुमति छैन।",
      });
      return;
    }

    setBusy(true);
    try {
      const saved = await recordScanFn({
        data: {
          date_bs: selectedDate,
          person_type: person.person_type,
          person_id: person.person_id,
          person_name: person.person_name,
          designation: person.designation,
          place: opts.place || activePlace,
          remarks: remarks.trim(),
          recorded_by: recordedBy,
          action: opts.action,
          out_type: opts.out_type ?? "",
          scan_source: opts.scan_source ?? "kiosk",
        },
      });
      await queryClient.invalidateQueries({
        queryKey: ["attendance-logs", userId, selectedDate],
      });

      const statusText =
        saved.action === "in"
          ? "IN (प्रवेश)"
          : saved.out_type === "field"
            ? "OUT — फिल्ड (Field)"
            : "OUT — पूर्ण बिदा (Real Out)";

      setScanBanner({
        type: saved.out_type === "field" ? "field" : saved.action,
        title: `${saved.person_name} — ${statusText}`,
        detail: `मिति: ${np(saved.date_bs)} · समय: ${formatTime(saved.scanned_at)} · स्थान: ${saved.place}${
          saved.remarks ? ` · कैफियत: ${saved.remarks}` : ""
        }`,
      });
      setManualInput("");
      setPendingGatePerson(null);
    } catch (err) {
      setScanBanner({
        type: "err",
        title: "हाजिरी सुरक्षित हुन सकेन",
        detail: err instanceof Error ? err.message : "पुनः प्रयास गर्नुहोस्।",
      });
    } finally {
      setBusy(false);
    }
  }

  function handlePersonTrigger(
    person: {
      person_type: "employee" | "member";
      person_id: string;
      person_name: string;
      designation: string;
    },
    scanSource: "gate_qr" | "card_qr" | "kiosk" | "individual",
  ) {
    const nowMs = Date.now();
    if (
      lastScanRef.current &&
      lastScanRef.current.id === person.person_id &&
      nowMs - lastScanRef.current.at < 2000
    ) {
      return;
    }
    lastScanRef.current = { id: person.person_id, at: nowMs };

    const personSummary = dailySummary.find((s) => s.person_id === person.person_id);
    if (personSummary?.isOnField && personSummary.openFieldLog) {
      setScannerOpen(false);
      setFieldDoneTarget(personSummary.openFieldLog);
      return;
    }

    setScannerOpen(false);
    setPendingGatePerson({ ...person, scanSource });
  }

  function handleQrScan(raw: string) {
    if (isGateQrPayload(raw)) {
      if (selfEmployee?.id) {
        handlePersonTrigger(
          {
            person_type: "employee",
            person_id: selfEmployee.id,
            person_name: selfEmployee.name,
            designation: selfEmployee.designation || "Employee",
          },
          "gate_qr",
        );
        return;
      }
      setScannerOpen(false);
      setScanBanner({
        type: "in",
        title: "गेट QR पहिचान भयो",
        detail: "तलको सूचीबाट कर्मचारी छान्नुहोस् वा कर्मचारीको व्यक्तिगत एपबाट स्क्यान गर्नुहोस्।",
      });
      return;
    }

    const parsed = parseAttendanceQr(raw, employees, members);
    if (!parsed) {
      setScanBanner({
        type: "err",
        title: "QR / ID पहिचान भएन",
        detail: `"${raw.slice(0, 60)}" कुनै कर्मचारी वा सदस्यसँग मिलेन।`,
      });
      return;
    }
    handlePersonTrigger(parsed, "card_qr");
  }

  // Filter summary & logs: individual employee only sees their own attendance!
  const visibleSummary = useMemo(() => {
    if (isIndividualEmployee && activeEmployeeId) {
      return dailySummary.filter((r) => r.person_id === activeEmployeeId);
    }
    const q = search.trim().toLowerCase();
    return dailySummary.filter((row) => {
      if (typeFilter !== "all" && row.person_type !== typeFilter) return false;
      if (!q) return true;
      return (
        row.person_name.toLowerCase().includes(q) ||
        row.designation.toLowerCase().includes(q) ||
        row.lastPlace.toLowerCase().includes(q) ||
        row.lastRemarks.toLowerCase().includes(q)
      );
    });
  }, [dailySummary, isIndividualEmployee, activeEmployeeId, search, typeFilter]);

  const visibleLogs = useMemo(() => {
    if (isIndividualEmployee && activeEmployeeId) {
      return logs.filter((r) => r.person_id === activeEmployeeId);
    }
    const q = search.trim().toLowerCase();
    return logs.filter((row) => {
      if (typeFilter !== "all" && row.person_type !== typeFilter) return false;
      if (!q) return true;
      return (
        row.person_name.toLowerCase().includes(q) ||
        row.designation.toLowerCase().includes(q) ||
        row.place.toLowerCase().includes(q) ||
        (row.remarks || "").toLowerCase().includes(q)
      );
    });
  }, [logs, isIndividualEmployee, activeEmployeeId, search, typeFilter]);

  const mySummary = useMemo(
    () => (activeEmployeeId ? dailySummary.find((r) => r.person_id === activeEmployeeId) ?? null : null),
    [dailySummary, activeEmployeeId],
  );

  const pendingPersonSummary = useMemo(
    () =>
      pendingGatePerson
        ? dailySummary.find((r) => r.person_id === pendingGatePerson.person_id) ?? null
        : null,
    [dailySummary, pendingGatePerson],
  );

  const currentlyInCount = dailySummary.filter((r) => r.currentStatus === "in").length;
  const onFieldCount = dailySummary.filter((r) => r.isOnField).length;
  const checkedOutCount = dailySummary.filter((r) => r.isRealOut || r.isFieldDone).length;

  const quickPeople = useMemo(() => {
    const list: Array<{
      person_type: "employee" | "member";
      person_id: string;
      person_name: string;
      designation: string;
    }> = [];
    for (const e of employees) {
      if (e.id) {
        list.push({
          person_type: "employee",
          person_id: e.id,
          person_name: e.name,
          designation: e.designation || "Employee",
        });
      }
    }
    for (const m of members) {
      if (m.id) {
        list.push({
          person_type: "member",
          person_id: m.id,
          person_name: m.name,
          designation: m.designation || "Member",
        });
      }
    }
    const q = manualInput.trim().toLowerCase();
    if (!q) return list.slice(0, 8);
    return list.filter(
      (p) =>
        p.person_name.toLowerCase().includes(q) ||
        p.person_id.toLowerCase().includes(q) ||
        p.designation.toLowerCase().includes(q),
    );
  }, [employees, members, manualInput]);

  return (
    <WorkspacePage
      title={isIndividualEmployee ? "मेरो हाजिरी (My Attendance)" : "गेट QR हाजिरी तथा आगन्तुक (Attendance & Gate)"}
      actionButton={
        <div className="flex flex-wrap items-center gap-2">
          {!isIndividualEmployee && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setGatePosterOpen(true)}
              className="gap-1.5 font-bold"
            >
              <QrCode className="size-4 text-primary" />
              <span>गेट QR पोस्टर</span>
            </Button>
          )}
          {(mainTab === "attendance" || isIndividualEmployee) && (
            <Button
              type="button"
              onClick={() => setScannerOpen((v) => !v)}
              disabled={readOnly && !isIndividualEmployee}
              className="gap-2 font-bold"
            >
              {scannerOpen ? <X className="size-4" /> : <Camera className="size-4" />}
              <span>
                {scannerOpen
                  ? "क्यामेरा बन्द"
                  : isIndividualEmployee
                    ? "गेट QR स्क्यान"
                    : "QR स्क्यानर खोल्नुहोस्"}
              </span>
            </Button>
          )}
        </div>
      }
    >
      {/* ── Auto Date, Day & Live Clock Bar ── */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-primary">
            <CalendarDays className="size-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold opacity-80">आजको मिति र बार (Auto Date)</div>
              <div className="text-sm font-black">
                {np(selectedDate)} · {selectedDate === today ? dayLabel : "चयनित मिति"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
            <Clock className="size-4 text-primary shrink-0" />
            <div>
              <div className="text-[11px] font-semibold text-muted-foreground">हालको समय (Live Time)</div>
              <div className="font-mono text-sm font-extrabold text-foreground">
                {nowTime.toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hour12: true,
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <BSDatePicker
              value={selectedDate}
              onChange={(v) => {
                if (v) setSelectedDate(v);
              }}
            />
          </div>
          {selectedDate !== today && (
            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedDate(today)}>
              आज ({np(today)})
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              void logsQuery.refetch();
              if (!isIndividualEmployee) void visitorsQuery.refetch();
            }}
            title="ताजा गर्नुहोस्"
          >
            <RefreshCw className={`size-4 ${logsQuery.isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* ── Admin Top Mode Switcher: Employees vs Visitors ── */}
      {!isIndividualEmployee && (
        <div className="mb-5 flex flex-wrap gap-2">
          <Button
            type="button"
            variant={mainTab === "attendance" ? "default" : "outline"}
            onClick={() => setMainTab("attendance")}
            className="gap-2 font-bold"
          >
            <UserCheck className="size-4" />
            <span>कर्मचारी / सदस्य हाजिरी ({dailySummary.length})</span>
          </Button>
          <Button
            type="button"
            variant={mainTab === "visitors" ? "default" : "outline"}
            onClick={() => setMainTab("visitors")}
            className="gap-2 font-bold"
          >
            <UserPlus className="size-4" />
            <span>आगन्तुक दर्ता (Visitors · {visitors.length})</span>
          </Button>
        </div>
      )}

      {/* ── VISITORS SECTION (Admin / Gate) ── */}
      {!isIndividualEmployee && mainTab === "visitors" ? (
        <VisitorsSection
          selectedDate={selectedDate}
          today={today}
          nowTime={nowTime}
          visitors={visitors}
          recordedBy={recordedBy}
          readOnly={readOnly}
          onSave={async (payload) => {
            await recordVisitorFn({ data: payload });
            await queryClient.invalidateQueries({
              queryKey: ["visitor-logs", userId, selectedDate],
            });
          }}
          onMarkOut={async (id) => {
            await markVisitorOutFn({ data: { id } });
            await queryClient.invalidateQueries({
              queryKey: ["visitor-logs", userId, selectedDate],
            });
          }}
          onDelete={async (id) => {
            await deleteVisitorFn({ data: { id } });
            await queryClient.invalidateQueries({
              queryKey: ["visitor-logs", userId, selectedDate],
            });
          }}
        />
      ) : (
        <>
          {/* ── INDIVIDUAL EMPLOYEE SELF-ATTENDANCE PANEL ── */}
          {isIndividualEmployee && selfEmployee && (
            <div className="mb-6 rounded-xl border bg-card p-5 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    व्यक्तिगत हाजिरी स्थिति (Individual App)
                  </div>
                  <h2 className="text-xl font-black text-foreground mt-0.5">
                    {selfEmployee.name}
                    {selfEmployee.designation ? (
                      <span className="ml-2 text-sm font-semibold text-muted-foreground">
                        ({selfEmployee.designation})
                      </span>
                    ) : null}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {mySummary?.isOnField ? (
                    <Badge className="bg-info text-info-foreground px-3 py-1 text-xs font-extrabold">
                      <Briefcase className="size-3.5 mr-1" /> फिल्डमा (On Field)
                    </Badge>
                  ) : mySummary?.currentStatus === "in" ? (
                    <Badge className="bg-success text-success-foreground px-3 py-1 text-xs font-extrabold">
                      <LogIn className="size-3.5 mr-1" /> भित्र (IN)
                    </Badge>
                  ) : mySummary?.isFieldDone ? (
                    <Badge className="bg-primary text-primary-foreground px-3 py-1 text-xs font-extrabold">
                      <ClipboardCheck className="size-3.5 mr-1" /> फिल्ड सम्पन्न (Field Done)
                    </Badge>
                  ) : mySummary?.isRealOut ? (
                    <Badge className="bg-warning text-warning-foreground px-3 py-1 text-xs font-extrabold">
                      <LogOut className="size-3.5 mr-1" /> बिदा (Real Out)
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="px-3 py-1 text-xs font-bold">
                      आज स्क्यान भएको छैन
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="lg"
                  disabled={busy}
                  onClick={() => setScannerOpen((v) => !v)}
                  className="gap-2 font-extrabold"
                >
                  <QrCode className="size-5" />
                  <span>{scannerOpen ? "क्यामेरा बन्द गर्नुहोस्" : "गेट QR स्क्यान गर्नुहोस् (Scan Gate QR)"}</span>
                </Button>

                {selectedDate === today && (
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      handlePersonTrigger(
                        {
                          person_type: "employee",
                          person_id: selfEmployee.id!,
                          person_name: selfEmployee.name,
                          designation: selfEmployee.designation || "Employee",
                        },
                        "individual",
                      )
                    }
                    className="gap-2 font-bold"
                  >
                    {mySummary?.currentStatus === "in" ? (
                      <>
                        <LogOut className="size-4 text-warning" />
                        <span>OUT गर्नुहोस् (Field / Real Out)</span>
                      </>
                    ) : (
                      <>
                        <LogIn className="size-4 text-success" />
                        <span>IN (प्रवेश) दर्ता गर्नुहोस्</span>
                      </>
                    )}
                  </Button>
                )}

                {mySummary?.isOnField && mySummary.openFieldLog && (
                  <Button
                    type="button"
                    size="lg"
                    className="gap-2 font-extrabold bg-info text-info-foreground hover:bg-info/90"
                    onClick={() => setFieldDoneTarget(mySummary.openFieldLog)}
                  >
                    <ClipboardCheck className="size-5" />
                    <span>Field Visit Done (फिल्ड भिजिट सम्पन्न)</span>
                  </Button>
                )}
              </div>

              {scannerOpen && (
                <div className="rounded-xl border bg-muted/20 p-3 space-y-2 max-w-md">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-1.5">
                      <Camera className="size-4 text-primary" /> गेटमा रहेको QR स्क्यान गर्नुहोस्
                    </span>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setScannerOpen(false)}>
                      बन्द
                    </Button>
                  </div>
                  <Suspense
                    fallback={
                      <div className="py-8 text-center text-xs text-muted-foreground">
                        स्क्यानर खुल्दैछ...
                      </div>
                    }
                  >
                    <LazyCameraBarcodeScanner
                      onScan={(code) => handleQrScan(code)}
                      onClose={() => setScannerOpen(false)}
                    />
                  </Suspense>
                </div>
              )}

              {scanBanner && (
                <ScanBannerCard banner={scanBanner} />
              )}
            </div>
          )}

          {/* ── ADMIN GATE KIOSK & SCANNER CONTROLS ── */}
          {!isIndividualEmployee && (
            <div className="mb-6 grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7 rounded-xl border bg-card p-4 shadow-2xs space-y-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-foreground mb-2">
                    <MapPin className="size-3.5 text-primary" />
                    हाजिरी स्थान (Attendance Place) *
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {ATTENDANCE_PLACES.map((p) => (
                      <Button
                        key={p.value}
                        type="button"
                        size="sm"
                        variant={place === p.value ? "default" : "outline"}
                        onClick={() => setPlace(p.value)}
                        className="font-bold"
                      >
                        {p.label}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant={place === "__custom__" ? "default" : "outline"}
                      onClick={() => setPlace("__custom__")}
                      className="font-bold"
                    >
                      अन्य (Other)
                    </Button>
                  </div>
                  {place === "__custom__" && (
                    <Input
                      className="mt-2 max-w-xs"
                      value={customPlace}
                      onChange={(e) => setCustomPlace(e.target.value)}
                      placeholder="स्थानको नाम लेख्नुहोस्..."
                      maxLength={80}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">
                    कैफियत (Remarks)
                  </label>
                  <Input
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="उदा: Morning shift, Field visit, Late arrival..."
                    maxLength={250}
                  />
                </div>

                <div className="border-t pt-3">
                  <label className="block text-xs font-bold text-foreground mb-1.5">
                    QR / ID स्क्यान वा नामबाट छिटो हाजिरी (USB Scanner / Quick Tap)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && manualInput.trim()) {
                          e.preventDefault();
                          handleQrScan(manualInput);
                        }
                      }}
                      placeholder="QR स्क्यान गर्नुहोस् वा कर्मचारी/सदस्यको नाम/ID लेख्नुहोस्..."
                      disabled={busy || readOnly}
                    />
                    <Button
                      type="button"
                      disabled={busy || readOnly || !manualInput.trim()}
                      onClick={() => handleQrScan(manualInput)}
                      className="gap-1.5 shrink-0"
                    >
                      <QrCode className="size-4" />
                      <span>स्क्यान / दर्ता</span>
                    </Button>
                  </div>

                  {quickPeople.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {quickPeople.slice(0, 8).map((person) => {
                        const summary = dailySummary.find((s) => s.person_id === person.person_id);
                        const nextIsOut = summary?.currentStatus === "in";
                        const onField = summary?.isOnField;
                        return (
                          <button
                            key={`${person.person_type}-${person.person_id}`}
                            type="button"
                            disabled={busy || readOnly}
                            onClick={() => handlePersonTrigger(person, "kiosk")}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                              onField
                                ? "border-info/40 bg-info/10 text-info hover:bg-info/20"
                                : nextIsOut
                                  ? "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20"
                                  : "border-success/40 bg-success/10 text-success hover:bg-success/20"
                            }`}
                          >
                            {onField ? (
                              <Briefcase className="size-3" />
                            ) : nextIsOut ? (
                              <LogOut className="size-3" />
                            ) : (
                              <LogIn className="size-3" />
                            )}
                            <span>{person.person_name}</span>
                            <span className="text-[10px] opacity-75">
                              ({onField ? "Field Done?" : nextIsOut ? "OUT" : "IN"})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 rounded-xl border bg-card p-4 shadow-2xs flex flex-col justify-between gap-3">
                {scannerOpen ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Camera className="size-4 text-primary" />
                        लाइभ QR क्यामेरा (Auto IN / OUT)
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => setScannerOpen(false)}
                      >
                        बन्द
                      </Button>
                    </div>
                    <Suspense
                      fallback={
                        <div className="py-8 text-center text-xs text-muted-foreground">
                          स्क्यानर खुल्दैछ...
                        </div>
                      }
                    >
                      <LazyCameraBarcodeScanner
                        onScan={(code) => handleQrScan(code)}
                        onClose={() => setScannerOpen(false)}
                      />
                    </Suspense>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 py-8 px-4 text-center">
                    <QrCode className="size-10 text-primary mb-2" />
                    <p className="text-sm font-bold text-foreground">
                      गेट QR वा डिजिटल कार्ड QR स्क्यान गर्नुहोस्
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      पहिलो स्क्यान = <b>IN (प्रवेश)</b> · दोस्रो स्क्यान = <b>OUT (Field वा Real Out)</b>
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setScannerOpen(true)}
                      disabled={readOnly}
                      className="mt-4 gap-1.5 font-bold"
                    >
                      <Camera className="size-4" />
                      <span>क्यामेरा QR स्क्यान सुरु गर्नुहोस्</span>
                    </Button>
                  </div>
                )}

                {scanBanner && <ScanBannerCard banner={scanBanner} />}
              </div>
            </div>
          )}

          {/* ── KPI Summary Strip ── */}
          {!isIndividualEmployee && (
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                <div className="text-xs font-medium text-muted-foreground">आजको कुल स्क्यान</div>
                <div className="mt-1 text-2xl font-black text-foreground">{np(logs.length)}</div>
              </div>
              <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                <div className="text-xs font-medium text-success flex items-center gap-1">
                  <LogIn className="size-3.5" /> हाल भित्र (IN)
                </div>
                <div className="mt-1 text-2xl font-black text-success">{np(currentlyInCount)}</div>
              </div>
              <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                <div className="text-xs font-medium text-info flex items-center gap-1">
                  <Briefcase className="size-3.5" /> फिल्डमा (Field)
                </div>
                <div className="mt-1 text-2xl font-black text-info">{np(onFieldCount)}</div>
              </div>
              <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
                <div className="text-xs font-medium text-warning flex items-center gap-1">
                  <LogOut className="size-3.5" /> बाहिरिएको (OUT)
                </div>
                <div className="mt-1 text-2xl font-black text-warning">{np(checkedOutCount)}</div>
              </div>
            </div>
          )}

          {/* ── Filter & View Switcher ── */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border bg-muted p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode("summary")}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    viewMode === "summary"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  दैनिक सारांश ({visibleSummary.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("timeline")}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    viewMode === "timeline"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  सबै स्क्यान समय ({visibleLogs.length})
                </button>
              </div>

              {!isIndividualEmployee && (
                <div className="flex rounded-lg border bg-muted p-0.5 text-xs font-bold">
                  {(
                    [
                      { id: "all", label: "सबै" },
                      { id: "employee", label: "कर्मचारी" },
                      { id: "member", label: "सदस्य" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTypeFilter(t.id)}
                      className={`rounded-md px-2.5 py-1.5 transition-colors ${
                        typeFilter === t.id
                          ? "bg-background text-primary shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!isIndividualEmployee && (
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="नाम, स्थान वा कैफियत खोज्नुहोस्..."
                  className="pl-9"
                />
              </div>
            )}
          </div>

          {/* ── Attendance Tables ── */}
          {viewMode === "summary" ? (
            <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">नाम (Name)</th>
                    <th className="px-3 py-3">प्रकार</th>
                    <th className="px-3 py-3">हालको अवस्था</th>
                    <th className="px-3 py-3">पहिलो IN</th>
                    <th className="px-3 py-3">अन्तिम OUT</th>
                    <th className="px-3 py-3">कुल समय</th>
                    <th className="px-3 py-3">फिल्ड विवरण (Field Info)</th>
                    <th className="px-3 py-3 text-right">कार्य</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visibleSummary.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                        यस मिति ({np(selectedDate)}) मा कुनै हाजिरी रेकर्ड छैन।
                      </td>
                    </tr>
                  ) : (
                    visibleSummary.map((row) => {
                      const fieldLog = row.scans.find((s) => s.out_type === "field" && s.field_visit_done) ?? row.latestLog;
                      return (
                        <tr key={row.person_id} className="hover:bg-accent/40">
                          <td className="px-4 py-3">
                            <div className="font-bold text-foreground">{row.person_name}</div>
                            {row.designation && (
                              <div className="text-xs text-muted-foreground">{row.designation}</div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <Badge variant="outline" className="text-xs gap-1">
                              {row.person_type === "employee" ? (
                                <UserCheck className="size-3 text-primary" />
                              ) : (
                                <Users className="size-3 text-info" />
                              )}
                              {row.person_type === "employee" ? "कर्मचारी" : "सदस्य"}
                            </Badge>
                          </td>
                          <td className="px-3 py-3">
                            {row.isOnField ? (
                              <Badge className="bg-info text-info-foreground">
                                फिल्डमा (Field) · {row.scanCount}×
                              </Badge>
                            ) : row.isFieldDone ? (
                              <Badge className="bg-primary text-primary-foreground">
                                फिल्ड सम्पन्न · {row.scanCount}×
                              </Badge>
                            ) : row.currentStatus === "in" ? (
                              <Badge className="bg-success text-success-foreground">
                                IN (भित्र) · {row.scanCount}×
                              </Badge>
                            ) : (
                              <Badge className="bg-warning text-warning-foreground">
                                OUT (बिदा) · {row.scanCount}×
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs">
                            {row.firstIn ? formatTime(row.firstIn) : "—"}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs">
                            {row.lastOut ? formatTime(row.lastOut) : "—"}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs font-bold text-primary">
                            {row.totalDuration}
                          </td>
                          <td className="px-3 py-3 text-xs">
                            {fieldLog?.field_visit_done ? (
                              fieldLog.field_role === "driver" ? (
                                <div className="space-y-0.5">
                                  <div className="font-bold text-foreground flex items-center gap-1">
                                    <Truck className="size-3 text-primary" /> Driver: {fieldLog.vehicle_number}
                                  </div>
                                  <div className="text-muted-foreground">
                                    दूरी: {fieldLog.distance_km ?? 0} km
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-0.5">
                                  <div className="font-bold text-foreground">
                                    Collector: {fieldLog.tole_visited}
                                  </div>
                                  <div className="text-muted-foreground">
                                    अन्तिम थेली नं.: {fieldLog.last_theli_no}
                                  </div>
                                </div>
                              )
                            ) : row.isOnField ? (
                              <span className="text-info font-semibold">फिल्डमा (बाँकी)</span>
                            ) : (
                              <span className="text-muted-foreground">{row.lastPlace || "—"}</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {row.isOnField && row.openFieldLog ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs font-bold border-info/50 text-info hover:bg-info/10"
                                onClick={() => setFieldDoneTarget(row.openFieldLog)}
                              >
                                Field Visit Done
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">समय (Time)</th>
                    <th className="px-3 py-3">नाम (Name)</th>
                    <th className="px-3 py-3">IN / OUT</th>
                    <th className="px-3 py-3">प्रकार / स्थान</th>
                    <th className="px-3 py-3">फिल्ड / कैफियत</th>
                    {!readOnly && !isIndividualEmployee && <th className="px-3 py-3 text-right">कार्य</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visibleLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                        यस मिति ({np(selectedDate)}) मा कुनै स्क्यान फेला परेन।
                      </td>
                    </tr>
                  ) : (
                    visibleLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-accent/40">
                        <td className="px-4 py-3 font-mono text-xs font-semibold">
                          {formatTime(log.scanned_at)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-foreground">{log.person_name}</div>
                          {log.designation && (
                            <div className="text-xs text-muted-foreground">{log.designation}</div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          {log.action === "in" ? (
                            <Badge className="bg-success text-success-foreground">IN</Badge>
                          ) : log.out_type === "field" ? (
                            <Badge className="bg-info text-info-foreground">
                              OUT (Field{log.field_visit_done ? " ✓" : ""})
                            </Badge>
                          ) : (
                            <Badge className="bg-warning text-warning-foreground">OUT (Real)</Badge>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs font-semibold">{log.place}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {log.field_visit_done ? (
                            log.field_role === "driver" ? (
                              <span className="text-foreground font-semibold">
                                Driver · सवारी: {log.vehicle_number} · दूरी: {log.distance_km ?? 0} km
                              </span>
                            ) : (
                              <span className="text-foreground font-semibold">
                                Collector · टोल: {log.tole_visited} · थेली नं.: {log.last_theli_no}
                              </span>
                            )
                          ) : (
                            log.remarks || "—"
                          )}
                        </td>
                        {!readOnly && !isIndividualEmployee && (
                          <td className="px-3 py-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8 text-destructive hover:bg-destructive/10"
                              title="हटाउनुहोस्"
                              onClick={async () => {
                                if (!window.confirm("यो हाजिरी रेकर्ड हटाउने हो?")) return;
                                await deleteLogFn({ data: { id: log.id } });
                                await queryClient.invalidateQueries({
                                  queryKey: ["attendance-logs", userId, selectedDate],
                                });
                              }}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ── GATE QR SCAN CONFIRMATION DIALOG (Auto Name, Date, Time + Field / Real Out) ── */}
      <GateScanConfirmDialog
        person={pendingGatePerson}
        summary={pendingPersonSummary}
        selectedDate={selectedDate}
        nowTime={nowTime}
        place={activePlace}
        busy={busy}
        onClose={() => setPendingGatePerson(null)}
        onConfirmIn={(chosenPlace) => {
          if (!pendingGatePerson) return;
          void submitAttendanceAction(pendingGatePerson, {
            action: "in",
            place: chosenPlace,
            scan_source: pendingGatePerson.scanSource,
          });
        }}
        onConfirmOut={(outType, chosenPlace) => {
          if (!pendingGatePerson) return;
          void submitAttendanceAction(pendingGatePerson, {
            action: "out",
            out_type: outType,
            place: chosenPlace,
            scan_source: pendingGatePerson.scanSource,
          });
        }}
      />

      {/* ── FIELD VISIT DONE DIALOG (Driver vs Collector) ── */}
      <FieldVisitDoneDialog
        log={fieldDoneTarget}
        onClose={() => setFieldDoneTarget(null)}
        onSubmit={async (payload) => {
          await completeFieldFn({ data: payload });
          await queryClient.invalidateQueries({
            queryKey: ["attendance-logs", userId, selectedDate],
          });
          setScanBanner({
            type: "in",
            title: `${fieldDoneTarget?.person_name || ""} — फिल्ड भिजिट सम्पन्न (Done)`,
            detail:
              payload.field_role === "driver"
                ? `Driver · सवारी नं.: ${payload.vehicle_number} · दूरी: ${payload.distance_km} km`
                : `Collector · टोल: ${payload.tole_visited} · अन्तिम थेली नं.: ${payload.last_theli_no}`,
          });
          setFieldDoneTarget(null);
        }}
      />

      {/* ── PRINTABLE GATE QR POSTER DIALOG ── */}
      <GateQrPosterDialog
        open={gatePosterOpen}
        ownerId={userId || ""}
        orgName={appConfig.entity_name || "Sangstha"}
        onClose={() => setGatePosterOpen(false)}
      />
    </WorkspacePage>
  );
}

function ScanBannerCard({
  banner,
}: {
  banner: { type: "in" | "out" | "field" | "err"; title: string; detail: string };
}) {
  return (
    <div
      className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
        banner.type === "in"
          ? "border-success/40 bg-success/10 text-success"
          : banner.type === "field"
            ? "border-info/40 bg-info/10 text-info"
            : banner.type === "out"
              ? "border-warning/40 bg-warning/10 text-warning"
              : "border-destructive/40 bg-destructive/10 text-destructive"
      }`}
    >
      {banner.type === "err" ? (
        <AlertTriangle className="size-4 shrink-0 mt-0.5" />
      ) : (
        <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0 flex-1">
        <div className="font-extrabold text-sm">{banner.title}</div>
        <div className="mt-0.5 opacity-90">{banner.detail}</div>
      </div>
    </div>
  );
}

function GateScanConfirmDialog({
  person,
  summary,
  selectedDate,
  nowTime,
  place,
  busy,
  onClose,
  onConfirmIn,
  onConfirmOut,
}: {
  person: {
    person_type: "employee" | "member";
    person_id: string;
    person_name: string;
    designation: string;
  } | null;
  summary: DailySummaryEntry | null;
  selectedDate: string;
  nowTime: Date;
  place: string;
  busy: boolean;
  onClose: () => void;
  onConfirmIn: (place: string) => void;
  onConfirmOut: (outType: "field" | "real_out", place: string) => void;
}) {
  const [selectedPlace, setSelectedPlace] = useState<string>(place || "Office");
  const [customPlace, setCustomPlace] = useState<string>("");
  const [placeError, setPlaceError] = useState<string>("");

  useEffect(() => {
    if (person) {
      const isPreset = ATTENDANCE_PLACES.some((p) => p.value === place);
      setSelectedPlace(isPreset ? place : place ? "__custom__" : "Office");
      setCustomPlace(isPreset ? "" : place || "");
      setPlaceError("");
    }
  }, [person, place]);

  function resolveChosenPlace(): string | null {
    if (selectedPlace === "__custom__") {
      if (!customPlace.trim()) {
        setPlaceError("कृपया स्थानको नाम (Place) लेख्नुहोस्।");
        return null;
      }
      return customPlace.trim();
    }
    return selectedPlace || "Office";
  }

  const isCurrentlyIn = summary?.currentStatus === "in";
  const timeStr = nowTime.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  return (
    <Dialog open={Boolean(person)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-5 text-primary" />
            <span>{isCurrentlyIn ? "OUT हाजिरी (बाहिर प्रस्थान)" : "IN हाजिरी (प्रवेश)"}</span>
          </DialogTitle>
          <DialogDescription>
            स्क्यान गर्दा नाम, मिति र समय स्वतः देखाइएको छ।
          </DialogDescription>
        </DialogHeader>

        {person && (
          <div className="space-y-4">
            <div className="rounded-xl border bg-muted/40 p-3.5 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">नाम (Name):</span>
                <span className="font-black text-foreground">{person.person_name}</span>
              </div>
              {person.designation && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">पद (Designation):</span>
                  <span className="font-semibold">{person.designation}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">मिति (Date):</span>
                <span className="font-bold">{np(selectedDate)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">समय (Time):</span>
                <span className="font-mono font-extrabold text-primary">{timeStr}</span>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-foreground mb-1.5">
                <MapPin className="size-3.5 text-primary" />
                स्थान (Place) *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ATTENDANCE_PLACES.map((p) => (
                  <Button
                    key={p.value}
                    type="button"
                    size="sm"
                    variant={selectedPlace === p.value ? "default" : "outline"}
                    onClick={() => {
                      setSelectedPlace(p.value);
                      setPlaceError("");
                    }}
                    className="h-8 text-xs font-bold"
                  >
                    {p.label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant={selectedPlace === "__custom__" ? "default" : "outline"}
                  onClick={() => {
                    setSelectedPlace("__custom__");
                    setPlaceError("");
                  }}
                  className="h-8 text-xs font-bold"
                >
                  अन्य (Other)
                </Button>
              </div>
              {selectedPlace === "__custom__" && (
                <Input
                  className="mt-2"
                  value={customPlace}
                  onChange={(e) => {
                    setCustomPlace(e.target.value);
                    setPlaceError("");
                  }}
                  placeholder="स्थानको नाम लेख्नुहोस्..."
                  maxLength={80}
                />
              )}
              {placeError && (
                <p className="mt-1 text-xs font-semibold text-destructive">{placeError}</p>
              )}
            </div>

            {isCurrentlyIn ? (
              <div className="space-y-2">
                <div className="text-xs font-bold text-foreground">
                  बाहिर निस्कनुको कारण छान्नुहोस् (Field वा Real Out):
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const chosen = resolveChosenPlace();
                      if (chosen) onConfirmOut("field", chosen);
                    }}
                    className="h-auto flex-col gap-1 py-3 bg-info text-info-foreground hover:bg-info/90 font-extrabold"
                  >
                    <Briefcase className="size-5" />
                    <span>फिल्ड (Field)</span>
                    <span className="text-[10px] font-normal opacity-90">
                      फिल्ड कामको लागि बाहिर
                    </span>
                  </Button>
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const chosen = resolveChosenPlace();
                      if (chosen) onConfirmOut("real_out", chosen);
                    }}
                    className="h-auto flex-col gap-1 py-3 bg-warning text-warning-foreground hover:bg-warning/90 font-extrabold"
                  >
                    <LogOut className="size-5" />
                    <span>Real Out (बिदा)</span>
                    <span className="text-[10px] font-normal opacity-90">
                      आजको काम समाप्त
                    </span>
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                disabled={busy}
                onClick={() => {
                  const chosen = resolveChosenPlace();
                  if (chosen) onConfirmIn(chosen);
                }}
                className="w-full h-11 gap-2 bg-success text-success-foreground hover:bg-success/90 font-extrabold"
              >
                <LogIn className="size-5" />
                <span>IN (प्रवेश) पुष्टि गर्नुहोस्</span>
              </Button>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            रद्द गर्नुहोस्
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldVisitDoneDialog({
  log,
  onClose,
  onSubmit,
}: {
  log: AttendanceLog | null;
  onClose: () => void;
  onSubmit: (payload: {
    log_id: string;
    field_role: "driver" | "collector";
    vehicle_number: string;
    distance_km?: number;
    tole_visited: string;
    last_theli_no: string;
    remarks: string;
  }) => Promise<void>;
}) {
  const { query } = useWorkspace();
  const toleSuggestions = useMemo(() => {
    const tm = (query.data?.toles ?? []) as Array<{ tole?: string; is_active?: boolean }>;
    const set = new Set<string>();
    for (const t of tm) {
      if (t.is_active !== false && t.tole?.trim()) set.add(t.tole.trim());
    }
    return Array.from(set).sort();
  }, [query.data?.toles]);
  const [role, setRole] = useState<"driver" | "collector">("collector");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [distanceKm, setDistanceKm] = useState("");
  const [toleVisited, setToleVisited] = useState("");
  const [lastTheliNo, setLastTheliNo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (log) {
      setRole(inferFieldRole(log.designation || ""));
      setVehicleNumber("");
      setDistanceKm("");
      setToleVisited("");
      setLastTheliNo("");
      setRemarks("");
      setError("");
    }
  }, [log]);

  async function handleSave() {
    if (!log) return;
    setError("");
    if (role === "driver") {
      if (!vehicleNumber.trim()) {
        setError("सवारी नं. (Vehicle Number) लेख्नुहोस्।");
        return;
      }
      const dist = Number(distanceKm);
      if (distanceKm.trim() === "" || Number.isNaN(dist) || dist < 0) {
        setError("दूरी (Distance in km) सही लेख्नुहोस्।");
        return;
      }
      setSubmitting(true);
      try {
        await onSubmit({
          log_id: log.id,
          field_role: "driver",
          vehicle_number: vehicleNumber.trim(),
          distance_km: dist,
          tole_visited: "",
          last_theli_no: "",
          remarks: remarks.trim(),
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : "सुरक्षित गर्न सकिएन।");
      } finally {
        setSubmitting(false);
      }
    } else {
      if (!toleVisited.trim()) {
        setError("टोल भ्रमण (Tole Visit) लेख्नुहोस्।");
        return;
      }
      if (!lastTheliNo.trim()) {
        setError("अन्तिम थेली नं. (Last Theli Number) लेख्नुहोस्।");
        return;
      }
      setSubmitting(true);
      try {
        await onSubmit({
          log_id: log.id,
          field_role: "collector",
          vehicle_number: "",
          tole_visited: toleVisited.trim(),
          last_theli_no: lastTheliNo.trim(),
          remarks: remarks.trim(),
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : "सुरक्षित गर्न सकिएन।");
      } finally {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={Boolean(log)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardCheck className="size-5 text-info" />
            <span>फिल्ड भिजिट सम्पन्न (Field Visit Done)</span>
          </DialogTitle>
          <DialogDescription>
            {log ? `${log.person_name} — चालक वा संकलक छानी विवरण भर्नुहोस्।` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold mb-2">भूमिका छान्नुहोस् (Driver / Collector) *</label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={role === "driver" ? "default" : "outline"}
                onClick={() => setRole("driver")}
                className="gap-1.5 font-bold"
              >
                <Truck className="size-4" />
                <span>चालक (Driver)</span>
              </Button>
              <Button
                type="button"
                variant={role === "collector" ? "default" : "outline"}
                onClick={() => setRole("collector")}
                className="gap-1.5 font-bold"
              >
                <UserCheck className="size-4" />
                <span>संकलक (Collector)</span>
              </Button>
            </div>
          </div>

          {role === "driver" ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">सवारी नं. (Vehicle Number) *</label>
                <Input
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="उदा: को १ त १२३४"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">दूरी (Distance - km) *</label>
                <Input
                  type="number"
                  min={0}
                  step="0.1"
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                  placeholder="उदा: 24.5"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">टोल भ्रमण (Tole Visit) *</label>
                <Input
                  list="tole-master-suggestions"
                  value={toleVisited}
                  onChange={(e) => setToleVisited(e.target.value)}
                  placeholder="उदा: शान्ति टोल, मिलन चोक"
                />
                {toleSuggestions.length > 0 && (
                  <datalist id="tole-master-suggestions">
                    {toleSuggestions.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">अन्तिम थेली नं. (Last Theli Number) *</label>
                <Input
                  value={lastTheliNo}
                  onChange={(e) => setLastTheliNo(e.target.value)}
                  placeholder="उदा: 145"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold mb-1">कैफियत (Remarks)</label>
            <Input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="ऐच्छिक..."
            />
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            रद्द
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={submitting} className="font-bold">
            {submitting ? "सुरक्षित हुँदैछ..." : "फिल्ड सम्पन्न सुरक्षित गर्नुहोस्"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GateQrPosterDialog({
  open,
  ownerId,
  orgName,
  onClose,
}: {
  open: boolean;
  ownerId: string;
  orgName: string;
  onClose: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState("");
  const gatePath = `/visitor-gate?org=${encodeURIComponent(ownerId)}&name=${encodeURIComponent(orgName)}`;
  const gateUrl =
    typeof window !== "undefined" ? `${window.location.origin}${gatePath}` : gatePath;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const QRCode = await import("qrcode");
        const url = await QRCode.toDataURL(gateUrl, {
          width: 320,
          margin: 2,
          errorCorrectionLevel: "M",
        });
        if (!cancelled) setQrDataUrl(url);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, gateUrl]);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-5 text-primary" />
            <span>गेट हाजिरी तथा आगन्तुक QR पोस्टर</span>
          </DialogTitle>
          <DialogDescription>
            आगन्तुकले फोनबाट स्क्यान गर्दा लग-इन नगरी सिधै आगन्तुक दर्ता खुल्छ। कर्मचारीले एप भित्रबाट स्क्यान गर्दा IN / OUT हाजिरी हुन्छ।
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center justify-center rounded-xl border bg-white p-6 text-center text-black">
          <div className="text-base font-black">{orgName}</div>
          <div className="text-xs font-bold text-neutral-600 mb-3">
            GATE QR (आगन्तुक तथा कर्मचारी हाजिरी)
          </div>
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="Gate Attendance & Visitor QR" className="size-56 rounded-lg border" />
          ) : (
            <div className="size-56 flex items-center justify-center border rounded-lg text-xs text-neutral-500">
              QR तयार हुँदैछ...
            </div>
          )}
          <div className="mt-3 text-xs font-semibold text-neutral-700">
            आगन्तुक: फोन क्यामेराबाट स्क्यान गर्नुहोस् · कर्मचारी: एप भित्रबाट स्क्यान गर्नुहोस्
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            बन्द
          </Button>
          <Button
            type="button"
            onClick={() => window.print()}
            className="gap-1.5 font-bold"
          >
            <Printer className="size-4" />
            <span>प्रिन्ट गर्नुहोस्</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VisitorsSection({
  selectedDate,
  today,
  nowTime,
  visitors,
  recordedBy,
  readOnly,
  onSave,
  onMarkOut,
  onDelete,
}: {
  selectedDate: string;
  today: string;
  nowTime: Date;
  visitors: VisitorLog[];
  recordedBy: string;
  readOnly: boolean;
  onSave: (payload: {
    date_bs: string;
    visitor_name: string;
    purpose: string;
    num_people: number;
    has_vehicle: boolean;
    vehicle_type: string;
    vehicle_number: string;
    place: string;
    recorded_by: string;
  }) => Promise<void>;
  onMarkOut: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [visitorName, setVisitorName] = useState("");
  const [place, setPlace] = useState("Office");
  const [customPlace, setCustomPlace] = useState("");
  const [purpose, setPurpose] = useState("");
  const [numPeople, setNumPeople] = useState("1");
  const [hasVehicle, setHasVehicle] = useState(false);
  const [vehicleType, setVehicleType] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const filteredVisitors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return visitors;
    return visitors.filter(
      (v) =>
        v.visitor_name.toLowerCase().includes(q) ||
        v.purpose.toLowerCase().includes(q) ||
        (v.place || "").toLowerCase().includes(q) ||
        (v.vehicle_number || "").toLowerCase().includes(q) ||
        (v.vehicle_type || "").toLowerCase().includes(q),
    );
  }, [visitors, search]);

  async function handleAddVisitor(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    if (!visitorName.trim()) {
      setError("आगन्तुकको नाम (Name) अनिवार्य छ।");
      return;
    }
    if (!purpose.trim()) {
      setError("आउनुको उद्देश्य (Purpose) अनिवार्य छ।");
      return;
    }
    const count = Math.max(1, parseInt(numPeople, 10) || 1);
    if (hasVehicle) {
      if (!vehicleType.trim()) {
        setError("सवारीको प्रकार (Vehicle Type) छान्नुहोस् वा लेख्नुहोस्।");
        return;
      }
      if (!vehicleNumber.trim()) {
        setError("सवारी नं. (Vehicle Number) लेख्नुहोस्।");
        return;
      }
    }

    const activePlace = (place === "__custom__" ? customPlace.trim() : place) || "Office";
    if (place === "__custom__" && !customPlace.trim()) {
      setError("स्थानको नाम (Place) लेख्नुहोस्।");
      return;
    }

    setSaving(true);
    try {
      await onSave({
        date_bs: selectedDate || today,
        visitor_name: visitorName.trim(),
        purpose: purpose.trim(),
        num_people: count,
        has_vehicle: hasVehicle,
        vehicle_type: hasVehicle ? vehicleType.trim() : "",
        vehicle_number: hasVehicle ? vehicleNumber.trim() : "",
        place: activePlace,
        recorded_by: recordedBy,
      });
      setSuccessMsg(`${visitorName.trim()}को आगन्तुक दर्ता सुरक्षित भयो ✓`);
      setVisitorName("");
      setPlace("Office");
      setCustomPlace("");
      setPurpose("");
      setNumPeople("1");
      setHasVehicle(false);
      setVehicleType("");
      setVehicleNumber("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "आगन्तुक दर्ता सुरक्षित हुन सकेन।");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={(e) => void handleAddVisitor(e)} className="rounded-xl border bg-card p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="flex items-center gap-2">
            <UserPlus className="size-5 text-primary" />
            <h2 className="text-base font-black">नयाँ आगन्तुक दर्ता (Gate Visitor Entry)</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline" className="font-bold">
              मिति (Auto): {np(selectedDate)}
            </Badge>
            <Badge variant="outline" className="font-mono font-bold text-primary">
              समय (Auto):{" "}
              {nowTime.toLocaleTimeString("en-US", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hour12: true,
              })}
            </Badge>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-bold mb-1.5">आगन्तुकको नाम (Visitor Name) *</label>
            <Input
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
              placeholder="पूरा नाम लेख्नुहोस्..."
              disabled={readOnly || saving}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1.5">मानिसको संख्या (No. of People) *</label>
            <Input
              type="number"
              min={1}
              max={500}
              value={numPeople}
              onChange={(e) => setNumPeople(e.target.value)}
              disabled={readOnly || saving}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1.5">सवारी साधन छ? (Vehicle?)</label>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={!hasVehicle ? "default" : "outline"}
                onClick={() => setHasVehicle(false)}
                className="flex-1 font-bold"
              >
                छैन (No)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={hasVehicle ? "default" : "outline"}
                onClick={() => setHasVehicle(true)}
                className="flex-1 gap-1.5 font-bold"
              >
                <Car className="size-4" />
                <span>छ (Yes)</span>
              </Button>
            </div>
          </div>
        </div>

        <div>
          <label className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
            <MapPin className="size-3.5 text-primary" />
            भेट्ने स्थान (Place) *
          </label>
          <div className="flex flex-wrap gap-2">
            {ATTENDANCE_PLACES.map((p) => (
              <Button
                key={p.value}
                type="button"
                size="sm"
                variant={place === p.value ? "default" : "outline"}
                onClick={() => setPlace(p.value)}
                className="font-bold"
              >
                {p.label}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant={place === "__custom__" ? "default" : "outline"}
              onClick={() => setPlace("__custom__")}
              className="font-bold"
            >
              अन्य (Other)
            </Button>
          </div>
          {place === "__custom__" && (
            <Input
              className="mt-2 max-w-xs"
              value={customPlace}
              onChange={(e) => setCustomPlace(e.target.value)}
              placeholder="स्थानको नाम लेख्नुहोस्..."
              disabled={readOnly || saving}
              maxLength={80}
            />
          )}
        </div>

        <div>
          <label className="block text-xs font-bold mb-1.5">आउनुको उद्देश्य (Purpose) *</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {VISITOR_PURPOSES.map((p) => (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={purpose === p ? "default" : "outline"}
                onClick={() => setPurpose(p)}
                className="h-7 text-xs font-semibold"
              >
                {p}
              </Button>
            ))}
          </div>
          <Input
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="उद्देश्य / भेट्नुपर्ने व्यक्ति वा काम..."
            disabled={readOnly || saving}
          />
        </div>

        {hasVehicle && (
          <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
            <div className="text-xs font-bold text-primary flex items-center gap-1.5">
              <Car className="size-4" /> सवारी साधनको विवरण (Vehicle Details)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VEHICLE_TYPES.map((vt) => (
                <Button
                  key={vt}
                  type="button"
                  size="sm"
                  variant={vehicleType === vt ? "default" : "outline"}
                  onClick={() => setVehicleType(vt)}
                  className="h-7 text-xs font-semibold"
                >
                  {vt}
                </Button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1">सवारीको प्रकार (Vehicle Type) *</label>
                <Input
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value)}
                  placeholder="उदा: बाइक, कार, पिकअप..."
                  disabled={readOnly || saving}
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">सवारी नं. (Vehicle Number) *</label>
                <Input
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="उदा: प्र १-०२-०४५ प १२३४"
                  disabled={readOnly || saving}
                />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-xs font-semibold text-success">
            {successMsg}
          </div>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={readOnly || saving} className="gap-2 font-extrabold">
            <UserPlus className="size-4" />
            <span>{saving ? "दर्ता हुँदैछ..." : "आगन्तुक दर्ता गर्नुहोस्"}</span>
          </Button>
        </div>
      </form>

      {/* ── Visitor Log Table ── */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black">
            आजका आगन्तुकहरू ({filteredVisitors.length})
          </h3>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="नाम, उद्देश्य वा सवारी नं. खोज्नुहोस्..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs font-bold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">समय (IN / OUT)</th>
                <th className="px-3 py-3">नाम (Visitor)</th>
                <th className="px-3 py-3">स्थान (Place)</th>
                <th className="px-3 py-3">उद्देश्य (Purpose)</th>
                <th className="px-3 py-3">संख्या</th>
                <th className="px-3 py-3">सवारी विवरण (Vehicle)</th>
                {!readOnly && <th className="px-3 py-3 text-right">कार्य</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredVisitors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    यस मिति ({np(selectedDate)}) मा कुनै आगन्तुक दर्ता छैन।
                  </td>
                </tr>
              ) : (
                filteredVisitors.map((v) => (
                  <tr key={v.id} className="hover:bg-accent/40">
                    <td className="px-4 py-3 font-mono text-xs">
                      <div className="font-bold text-success">IN: {formatTime(v.visited_at)}</div>
                      {v.out_at && (
                        <div className="text-warning">OUT: {formatTime(v.out_at)}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-bold text-foreground">{v.visitor_name}</td>
                    <td className="px-3 py-3 text-xs font-semibold">{v.place || "Office"}</td>
                    <td className="px-3 py-3 text-xs">{v.purpose}</td>
                    <td className="px-3 py-3 font-mono text-xs font-bold">{np(v.num_people)} जना</td>
                    <td className="px-3 py-3 text-xs">
                      {v.has_vehicle ? (
                        <div>
                          <span className="font-bold text-foreground">{v.vehicle_type}</span>
                          <div className="text-muted-foreground font-mono">{v.vehicle_number}</div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">छैन</span>
                      )}
                    </td>
                    {!readOnly && (
                      <td className="px-3 py-3 text-right space-x-1">
                        {!v.out_at && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs font-bold"
                            onClick={() => void onMarkOut(v.id)}
                          >
                            OUT
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            if (window.confirm("यो आगन्तुक रेकर्ड हटाउने हो?")) {
                              void onDelete(v.id);
                            }
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
