import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { WorkspacePage, useWorkspace } from "@/components/workspace";
import { useAppState } from "@/components/app-shell";
import { CameraBarcodeScanner } from "@/components/camera-barcode-scanner";
import { BSDatePicker } from "@/components/bs-date-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  getAttendanceLogs,
  recordAttendanceScan,
  deleteAttendanceLog,
  getMembersData,
  getEmployeesData,
  type AttendanceLog,
} from "@/lib/workspace.functions";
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
} from "lucide-react";

export const Route = createFileRoute("/attendance")({
  head: () => ({
    meta: [
      { title: "QR Attendance — Sangstha" },
      {
        name: "description",
        content:
          "Daily QR attendance for employees and members with automatic IN/OUT tracking, place (Office, Club, Farm), and remarks.",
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

  // 1. Try JSON QR payload from Member/Employee Digital Card
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj && typeof obj === "object") {
      const qrType = String(obj.type || "");
      const id = String(obj.id || "").trim();
      const name = String(obj.name || "").trim();
      const designation = String(obj.designation || "").trim();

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

  // 2. Match exact ID or name against Employees and Members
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

function AttendancePage() {
  const { signedIn, userId, isPageReadOnly } = useWorkspace();
  const { activeEmployeeId, employees: shellEmployees } = useAppState();
  const readOnly = isPageReadOnly("/attendance");
  const queryClient = useQueryClient();

  const getLogsFn = useServerFn(getAttendanceLogs);
  const recordScanFn = useServerFn(recordAttendanceScan);
  const deleteLogFn = useServerFn(deleteAttendanceLog);
  const getMembersFn = useServerFn(getMembersData);
  const getEmployeesFn = useServerFn(getEmployeesData);

  const today = todayBS();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [nowTime, setNowTime] = useState<Date>(() => new Date());

  // Attendance place & remarks
  const [place, setPlace] = useState<string>("Office");
  const [customPlace, setCustomPlace] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");

  // Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanBanner, setScanBanner] = useState<{
    type: "in" | "out" | "err";
    title: string;
    detail: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<"summary" | "timeline">("summary");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "employee" | "member">("all");

  // Cooldown map to prevent accidental double-scans within 2.5s
  const lastScanRef = useRef<{ id: string; at: number } | null>(null);

  // Live clock tick
  useEffect(() => {
    const timer = setInterval(() => setNowTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const logsQuery = useQuery({
    queryKey: ["attendance-logs", userId, selectedDate],
    queryFn: () => getLogsFn({ data: { date_bs: selectedDate } }),
    enabled: signedIn && Boolean(userId),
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
      const empFromMembers = !Array.isArray(membersData) && Array.isArray((membersData as { employees?: Employee[] })?.employees)
        ? (membersData as { employees: Employee[] }).employees
        : [];
      const empArr = Array.isArray(employeesList) && employeesList.length > 0
        ? employeesList
        : empFromMembers;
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

  const activePlace = (place === "__custom__" ? customPlace.trim() : place) || "Office";
  const recordedBy =
    employees.find((e) => e.id === activeEmployeeId)?.name || "Admin";
  const dayLabel = WEEKDAYS_NP[nowTime.getDay()] || "";

  async function processPersonAttendance(person: {
    person_type: "employee" | "member";
    person_id: string;
    person_name: string;
    designation: string;
  }) {
    if (readOnly) {
      setScanBanner({
        type: "err",
        title: "अनुमति छैन (Read-only)",
        detail: "तपाईंलाई हाजिरी दर्ता गर्ने अनुमति छैन।",
      });
      return;
    }

    const nowMs = Date.now();
    if (
      lastScanRef.current &&
      lastScanRef.current.id === person.person_id &&
      nowMs - lastScanRef.current.at < 2500
    ) {
      return;
    }
    lastScanRef.current = { id: person.person_id, at: nowMs };

    setBusy(true);
    try {
      const saved = await recordScanFn({
        data: {
          date_bs: selectedDate,
          person_type: person.person_type,
          person_id: person.person_id,
          person_name: person.person_name,
          designation: person.designation,
          place: activePlace,
          remarks: remarks.trim(),
          recorded_by: recordedBy,
        },
      });
      await queryClient.invalidateQueries({
        queryKey: ["attendance-logs", userId, selectedDate],
      });
      setScanBanner({
        type: saved.action,
        title: `${saved.person_name} — ${saved.action === "in" ? "IN (प्रवेश)" : "OUT (बाहिर)"}`,
        detail: `समय: ${formatTime(saved.scanned_at)} · स्थान: ${saved.place}${
          saved.remarks ? ` · कैफियत: ${saved.remarks}` : ""
        }`,
      });
      setManualInput("");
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

  function handleQrScan(raw: string) {
    const parsed = parseAttendanceQr(raw, employees, members);
    if (!parsed) {
      setScanBanner({
        type: "err",
        title: "QR / ID पहिचान भएन",
        detail: `"${raw.slice(0, 60)}" कुनै कर्मचारी वा सदस्यसँग मिलेन।`,
      });
      return;
    }
    void processPersonAttendance(parsed);
  }

  // Group daily logs per person for the Summary view
  const dailySummary = useMemo(() => {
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

    // logs are DESC; sort ASC per person for pairing IN -> OUT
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

      // Compute total duration across completed IN->OUT pairs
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

      return {
        ...entry,
        currentStatus: latest?.action ?? "out",
        firstIn: firstIn?.scanned_at ?? null,
        lastOut: lastOut?.scanned_at ?? null,
        totalDuration: formatDurationMs(totalMs),
        lastPlace: latest?.place ?? "",
        lastRemarks: latest?.remarks ?? "",
        scanCount: entry.scans.length,
      };
    });
  }, [logs]);

  const filteredSummary = useMemo(() => {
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
  }, [dailySummary, search, typeFilter]);

  const filteredLogs = useMemo(() => {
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
  }, [logs, search, typeFilter]);

  const currentlyInCount = dailySummary.filter((r) => r.currentStatus === "in").length;
  const checkedOutCount = dailySummary.filter((r) => r.currentStatus === "out").length;

  // Quick-tap directory combining employees + members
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
      title="दैनिक हाजिरी (QR Attendance)"
      actionButton={
        <Button
          type="button"
          onClick={() => setScannerOpen((v) => !v)}
          disabled={readOnly}
          className="gap-2 font-bold"
        >
          {scannerOpen ? <X className="size-4" /> : <Camera className="size-4" />}
          <span>{scannerOpen ? "क्यामेरा बन्द गर्नुहोस्" : "QR स्क्यानर खोल्नुहोस्"}</span>
        </Button>
      }
    >
      {/* ── Auto Date, Day & Live Clock Bar ── */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-primary">
            <CalendarDays className="size-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold opacity-80">आजको मिति र बार (Auto Day)</div>
              <div className="text-sm font-black">
                {np(selectedDate)} · {selectedDate === today ? dayLabel : "चयनित मिति"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
            <Clock className="size-4 text-primary shrink-0" />
            <div>
              <div className="text-[11px] font-semibold text-muted-foreground">हालको समय (Live)</div>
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedDate(today)}
            >
              आज ({np(today)})
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void logsQuery.refetch()}
            title="ताजा गर्नुहोस्"
          >
            <RefreshCw className={`size-4 ${logsQuery.isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* ── Place & Remarks + Scanner Controls ── */}
      <div className="mb-6 grid gap-4 lg:grid-cols-12">
        {/* Left: Place, Remarks & Manual/USB input */}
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
                  const status = dailySummary.find((s) => s.person_id === person.person_id)?.currentStatus;
                  const nextIsOut = status === "in";
                  return (
                    <button
                      key={`${person.person_type}-${person.person_id}`}
                      type="button"
                      disabled={busy || readOnly}
                      onClick={() => void processPersonAttendance(person)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        nextIsOut
                          ? "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20"
                          : "border-success/40 bg-success/10 text-success hover:bg-success/20"
                      }`}
                      title={`Click to mark ${nextIsOut ? "OUT" : "IN"}`}
                    >
                      {nextIsOut ? <LogOut className="size-3" /> : <LogIn className="size-3" />}
                      <span>{person.person_name}</span>
                      <span className="text-[10px] opacity-75">
                        ({nextIsOut ? "OUT" : "IN"})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Camera QR Scanner & Latest Scan Feedback */}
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
              <CameraBarcodeScanner
                onScan={(code) => handleQrScan(code)}
                onClose={() => setScannerOpen(false)}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 py-8 px-4 text-center">
              <QrCode className="size-10 text-primary mb-2" />
              <p className="text-sm font-bold text-foreground">
                कर्मचारी र सदस्यको डिजिटल कार्ड QR स्क्यान गर्नुहोस्
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                पहिलो स्क्यान = <b>IN (प्रवेश)</b> · दोस्रो स्क्यान = <b>OUT (बाहिर)</b> · हरेक दिन स्वतः सुरु हुन्छ।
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

          {scanBanner && (
            <div
              className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
                scanBanner.type === "in"
                  ? "border-success/40 bg-success/10 text-success"
                  : scanBanner.type === "out"
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-destructive/40 bg-destructive/10 text-destructive"
              }`}
            >
              {scanBanner.type === "err" ? (
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-extrabold text-sm">{scanBanner.title}</div>
                <div className="mt-0.5 opacity-90">{scanBanner.detail}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── KPI Summary Strip ── */}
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
          <div className="text-xs font-medium text-warning flex items-center gap-1">
            <LogOut className="size-3.5" /> बाहिरिएको (OUT)
          </div>
          <div className="mt-1 text-2xl font-black text-warning">{np(checkedOutCount)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs">
          <div className="text-xs font-medium text-muted-foreground flex items-center gap-1">
            <Users className="size-3.5" /> जम्मा व्यक्ति
          </div>
          <div className="mt-1 text-2xl font-black text-primary">{np(dailySummary.length)}</div>
        </div>
      </div>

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
              दैनिक सारांश ({filteredSummary.length})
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
              सबै स्क्यान समय ({filteredLogs.length})
            </button>
          </div>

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
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="नाम, स्थान वा कैफियत खोज्नुहोस्..."
            className="pl-9"
          />
        </div>
      </div>

      {/* ── Tables ── */}
      {viewMode === "summary" ? (
        <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs font-bold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">नाम (Name)</th>
                <th className="px-3 py-3">प्रकार (Type)</th>
                <th className="px-3 py-3">हालको अवस्था</th>
                <th className="px-3 py-3">पहिलो IN</th>
                <th className="px-3 py-3">अन्तिम OUT</th>
                <th className="px-3 py-3">कुल समय</th>
                <th className="px-3 py-3">स्थान (Place)</th>
                <th className="px-3 py-3">कैफियत (Remarks)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredSummary.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                    यस मिति ({np(selectedDate)}) मा कुनै हाजिरी रेकर्ड छैन।
                  </td>
                </tr>
              ) : (
                filteredSummary.map((row) => (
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
                      <Badge
                        className={
                          row.currentStatus === "in"
                            ? "bg-success text-success-foreground"
                            : "bg-warning text-warning-foreground"
                        }
                      >
                        {row.currentStatus === "in" ? "IN (भित्र)" : "OUT (बाहिर)"} · {row.scanCount}×
                      </Badge>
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
                    <td className="px-3 py-3 text-xs font-semibold">{row.lastPlace || "—"}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {row.lastRemarks || "—"}
                    </td>
                  </tr>
                ))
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
                <th className="px-3 py-3">प्रकार</th>
                <th className="px-3 py-3">IN / OUT</th>
                <th className="px-3 py-3">स्थान (Place)</th>
                <th className="px-3 py-3">कैफियत (Remarks)</th>
                {!readOnly && <th className="px-3 py-3 text-right">कार्य</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    यस मिति ({np(selectedDate)}) मा कुनै स्क्यान फेला परेन।
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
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
                    <td className="px-3 py-3 text-xs">
                      {log.person_type === "employee" ? "कर्मचारी" : "सदस्य"}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        className={
                          log.action === "in"
                            ? "bg-success text-success-foreground"
                            : "bg-warning text-warning-foreground"
                        }
                      >
                        {log.action === "in" ? "IN" : "OUT"}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 text-xs font-semibold">{log.place}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {log.remarks || "—"}
                    </td>
                    {!readOnly && (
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
    </WorkspacePage>
  );
}
