import { createFileRoute, Link } from "@tanstack/react-router";
import { useWorkspace, WorkspacePage, money, EmptyRows } from "@/components/workspace";
import { SectionErrorBoundary } from "@/components/section-error-boundary";
import { Button } from "@/components/ui/button";
import {
  np,
  MODES,
  MONTHS,
  monthYear,
  collectionBy,
  collectionByMonth,
  inBSRange,
  todayBS,
  fiscalLabel,
  remainingDuesForPerson,
  indexPaidReceiptsByCustomer,
  getCustomerTotalRate,
  type ExpenseRecord,
  type RPTransaction,
  type RPAccount,
  type ClubEvent,
  type EventMinutes,
  type PurchaseRequisition,
  type PurchaseRequisitionStatus,
  PURCHASE_REQUISITION_STATUS_LABELS,
} from "@/lib/receipt-rules";
import { BSDatePicker } from "@/components/bs-date-picker";
import { SearchSelect } from "@/components/search-select";
import { lazy, Suspense, useState, useMemo, useEffect, useCallback } from "react";
import {
  Plus,
  Users,
  ReceiptText,
  Wallet,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  BarChart3,
  ArrowUpRight,
  Sparkles,
  Banknote,
  Building2,
  Calendar,
  Clock,
  Landmark,
  RotateCw,
  ClipboardList,
  XCircle,
  PauseCircle,
  ShoppingCart,
  MapPin,
  LayoutGrid,
  ArrowRight,
  CreditCard,
  Bot,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SummaryTable } from "@/components/summary-table";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  getExpensesData,
  getRpData,
  getEventsData,
  getMinutesData,
  getPurchaseRequisitions,
  reviewPurchaseRequisition,
} from "@/lib/workspace.functions";

const LazyDashboardLiveMap = lazy(() =>
  import("@/components/dashboard-live-map").then((m) => ({
    default: m.DashboardLiveMap,
  })),
);

const LazyDashboardAIChatbot = lazy(() =>
  import("@/components/dashboard-ai-chatbot").then((m) => ({
    default: m.DashboardAIChatbot,
  })),
);

const LazyMonthlyCashflowChart = lazy(() =>
  import("@/components/dashboard-charts").then((m) => ({
    default: m.MonthlyCashflowChart,
  })),
);

const LazyPaymentModeDonutChart = lazy(() =>
  import("@/components/dashboard-charts").then((m) => ({
    default: m.PaymentModeDonutChart,
  })),
);

const LazyTopTolesBarChart = lazy(() =>
  import("@/components/dashboard-charts").then((m) => ({
    default: m.TopTolesBarChart,
  })),
);

export type DashboardSection =
  | "overview"
  | "map"
  | "revenue"
  | "payments"
  | "expenses"
  | "operations";

const DASHBOARD_SECTIONS: Array<{
  id: DashboardSection;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof LayoutGrid;
  accentClass: string;
}> = [
  {
    id: "overview",
    label: "सारांश (Overview)",
    shortLabel: "सारांश",
    description: "प्रमुख वित्तीय सूचक र मोड्युल प्रवेश",
    icon: LayoutGrid,
    accentClass: "text-primary bg-primary/10 border-primary/30",
  },
  {
    id: "map",
    label: "लाइभ नक्सा (Map)",
    shortLabel: "नक्सा (Map)",
    description: "टोल आकार, ग्राहक GPS पिन र लाइभ चालक/संकलक",
    icon: MapPin,
    accentClass: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/30",
  },
  {
    id: "revenue",
    label: "आम्दानी (Revenue)",
    shortLabel: "आम्दानी (Revenue)",
    description: "संकलन, वडा/टोल सारांश, शीर्ष टोल र रसिद सूची",
    icon: Wallet,
    accentClass: "text-success bg-success/10 border-success/30",
  },
  {
    id: "payments",
    label: "भुक्तानी (Payments)",
    shortLabel: "भुक्तानी (Payments)",
    description: "नगद/बैंक रसिद, भुक्तानी माध्यम र कारोबार सारांश",
    icon: CreditCard,
    accentClass: "text-info bg-info/10 border-info/30",
  },
  {
    id: "expenses",
    label: "खर्च र माग (Expenses)",
    shortLabel: "खर्च (Expenses)",
    description: "सञ्चालन खर्च, मासिक आम्दानी–खर्च र खरिद माग",
    icon: TrendingDown,
    accentClass: "text-destructive bg-destructive/10 border-destructive/30",
  },
  {
    id: "operations",
    label: "कार्यक्रम र AI (Events)",
    shortLabel: "कार्यक्रम र AI",
    description: "हालका कार्यक्रम, बैठक मिनिट्स र AI सहायक",
    icon: Bot,
    accentClass: "text-warning bg-warning/10 border-warning/30",
  },
];

const PIE_COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

export const Route = createFileRoute("/dashboard")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Dashboard — Sangstha" },
      {
        name: "description",
        content: "Interactive executive dashboard, analytics, and infographics for Sangstha.",
      },
      { property: "og:title", content: "Sangstha Executive Dashboard" },
      {
        property: "og:description",
        content: "Financial KPIs, collection trends, and dues monitoring.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function SectionLoadingCard({ label }: { label: string }) {
  return (
    <div className="rounded-xl border bg-card p-6 text-center text-xs text-muted-foreground">
      {label}
    </div>
  );
}

function Dashboard() {
  const { query, ward, year, setYear, userId, signedIn, isAdmin, activeEmployeeId, userEmail } =
    useWorkspace();
  const [activeSection, setActiveSection] = useState<DashboardSection>("overview");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tole, setTole] = useState("");
  const [modeFilter, setModeFilter] = useState("");

  // Fetch expenses only for sections that display expense metrics (overview & expenses)
  const fetchExpensesFn = useServerFn(getExpensesData);
  const expensesQuery = useQuery({
    queryKey: ["expenses", userId],
    queryFn: () => fetchExpensesFn({ data: {} }),
    enabled: Boolean(signedIn && userId && (activeSection === "overview" || activeSection === "expenses")),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // Receipts & Payments — loaded strictly when Payments module is selected
  const fetchRpDataFn = useServerFn(getRpData);
  const rpQuery = useQuery({
    queryKey: ["rp_data", userId],
    queryFn: () => fetchRpDataFn(),
    enabled: Boolean(signedIn && userId && activeSection === "payments"),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
  const rpTransactions: RPTransaction[] = useMemo(
    () => (rpQuery.data as { transactions?: RPTransaction[] } | undefined)?.transactions ?? [],
    [rpQuery.data],
  );
  const rpAccounts: RPAccount[] = useMemo(
    () => (rpQuery.data as { accounts?: RPAccount[] } | undefined)?.accounts ?? [],
    [rpQuery.data],
  );

  // Recent programmes & meeting minutes — loaded strictly when Operations module is selected
  const fetchEventsFn = useServerFn(getEventsData);
  const eventsQuery = useQuery({
    queryKey: ["events_data", userId],
    queryFn: () => fetchEventsFn(),
    enabled: Boolean(signedIn && userId && activeSection === "operations"),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
  const fetchMinutesFn = useServerFn(getMinutesData);
  const minutesQuery = useQuery({
    queryKey: ["minutes_data", userId],
    queryFn: () => fetchMinutesFn(),
    enabled: Boolean(signedIn && userId && activeSection === "operations"),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  // Purchase requisitions — loaded strictly when Expenses & Requisitions module is selected
  const fetchRequisitionsFn = useServerFn(getPurchaseRequisitions);
  const reviewRequisitionFn = useServerFn(reviewPurchaseRequisition);
  const requisitionsQuery = useQuery({
    queryKey: ["purchase_requisitions", userId],
    queryFn: () => fetchRequisitionsFn(),
    enabled: Boolean(signedIn && userId && activeSection === "expenses"),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
  const [reviewReq, setReviewReq] = useState<PurchaseRequisition | null>(null);
  const [reviewReqStatus, setReviewReqStatus] = useState<PurchaseRequisitionStatus>("approved");
  const [reviewReqRemarks, setReviewReqRemarks] = useState("");
  const [reviewReqBusy, setReviewReqBusy] = useState(false);

  const clubEvents: ClubEvent[] = useMemo(() => eventsQuery.data?.events ?? [], [eventsQuery.data]);
  const minutesList: EventMinutes[] = useMemo(
    () => minutesQuery.data?.minutes ?? [],
    [minutesQuery.data],
  );
  const recentMinutes = useMemo(
    () => [...minutesList].sort((a, b) => (b.meeting_date > a.meeting_date ? 1 : -1)).slice(0, 3),
    [minutesList],
  );
  const recentEvents = useMemo(
    () =>
      [...clubEvents]
        .sort((a, b) => ((b.commencing_date || "") > (a.commencing_date || "") ? 1 : -1))
        .slice(0, 3),
    [clubEvents],
  );
  const eventTitleOf = (eventId: string) =>
    clubEvents.find((e) => e.id === eventId)?.title || "कार्यक्रम";

  const statusBadge = (status: ClubEvent["status"]) => {
    const map: Record<ClubEvent["status"], string> = {
      planned: "bg-warning/15 text-warning",
      ongoing: "bg-info/15 text-info",
      completed: "bg-success/15 text-success",
      postponed: "bg-destructive/15 text-destructive",
    };
    const label: Record<ClubEvent["status"], string> = {
      planned: "योजना",
      ongoing: "चालु",
      completed: "सम्पन्न",
      postponed: "स्थगित",
    };
    return (
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${map[status] ?? ""}`}>
        {label[status] ?? status}
      </span>
    );
  };

  const allRequisitions: PurchaseRequisition[] = useMemo(
    () => requisitionsQuery.data ?? [],
    [requisitionsQuery.data],
  );
  const visibleRequisitions = useMemo(() => {
    if (activeSection !== "expenses") return [];
    const scoped = activeEmployeeId
      ? allRequisitions.filter((r) => r.requester_employee_id === activeEmployeeId)
      : allRequisitions;
    return [...scoped].sort((a, b) => {
      const pa = a.status === "pending" ? 0 : 1;
      const pb = b.status === "pending" ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
    });
  }, [activeSection, allRequisitions, activeEmployeeId]);

  const requisitionCounts = useMemo(() => {
    const counts: Record<PurchaseRequisitionStatus, number> = {
      pending: 0,
      approved: 0,
      rejected: 0,
      on_hold: 0,
    };
    visibleRequisitions.forEach((r) => {
      if (counts[r.status] !== undefined) counts[r.status] += 1;
    });
    return counts;
  }, [visibleRequisitions]);

  function openRequisitionReview(r: PurchaseRequisition, status: PurchaseRequisitionStatus) {
    setReviewReq(r);
    setReviewReqStatus(status);
    setReviewReqRemarks(r.admin_remarks ?? "");
  }

  async function submitRequisitionReview() {
    if (!reviewReq?.id) return;
    setReviewReqBusy(true);
    try {
      await reviewRequisitionFn({
        data: {
          id: reviewReq.id,
          status: reviewReqStatus,
          admin_remarks: reviewReqRemarks.trim(),
          reviewed_by: userEmail || "Admin",
        },
      });
      setReviewReq(null);
      void requisitionsQuery.refetch();
    } catch (e) {
      alert((e as Error)?.message || "समीक्षा सुरक्षित गर्न सकिएन।");
    } finally {
      setReviewReqBusy(false);
    }
  }

  const yearReceipts = useMemo(
    () =>
      query.data?.receipts.filter((r) => (!ward || r.ward === ward) && Number(r.year) === year) ??
      [],
    [query.data?.receipts, ward, year],
  );

  // Fiscal years that actually contain receipts (current ward scope), newest first
  const availableYears = useMemo(() => {
    const set = new Set<number>();
    (query.data?.receipts ?? [])
      .filter((r) => !ward || r.ward === ward)
      .forEach((r) => {
        const y = Number(r.year);
        if (Number.isFinite(y) && y > 2000) set.add(y);
      });
    return Array.from(set).sort((a, b) => b - a);
  }, [query.data?.receipts, ward]);

  const yearMismatch =
    yearReceipts.length === 0 && availableYears.length > 0 && !availableYears.includes(year);

  useEffect(() => {
    const firstYear = availableYears[0];
    if (
      firstYear !== undefined &&
      (!year || !availableYears.includes(year) || yearReceipts.length === 0)
    ) {
      setYear(firstYear);
    }
  }, [availableYears, year, yearReceipts.length, setYear]);

  // Only refresh the workspace + currently active section queries
  const handleRefresh = useCallback(() => {
    void query.refetch();
    if (activeSection === "overview" || activeSection === "expenses") void expensesQuery.refetch();
    if (activeSection === "payments") void rpQuery.refetch();
    if (activeSection === "expenses") void requisitionsQuery.refetch();
    if (activeSection === "operations") {
      void eventsQuery.refetch();
      void minutesQuery.refetch();
    }
  }, [
    activeSection,
    query,
    expensesQuery,
    rpQuery,
    requisitionsQuery,
    eventsQuery,
    minutesQuery,
  ]);

  const toles = useMemo(
    () => [...new Set(yearReceipts.map((r) => r.tole).filter(Boolean))].sort(),
    [yearReceipts],
  );

  const receipts = useMemo(
    () =>
      yearReceipts.filter(
        (r) =>
          inBSRange(r.date, from, to) &&
          (!tole || r.tole === tole) &&
          (!modeFilter || r.mode === modeFilter),
      ),
    [yearReceipts, from, to, tole, modeFilter],
  );

  const needRevenueBreakdowns = activeSection === "revenue" || activeSection === "operations";
  const byWard = useMemo(
    () =>
      needRevenueBreakdowns
        ? collectionBy(receipts, (r) => r.ward).sort((a, b) => Number(a.key) - Number(b.key))
        : [],
    [needRevenueBreakdowns, receipts],
  );

  const byTole = useMemo(
    () => (needRevenueBreakdowns ? collectionBy(receipts, (r) => r.tole) : []),
    [needRevenueBreakdowns, receipts],
  );
  const byMonth = useMemo(
    () =>
      activeSection === "revenue" || activeSection === "expenses"
        ? collectionByMonth(receipts)
        : [],
    [activeSection, receipts],
  );
  const people = useMemo(
    () => query.data?.people.filter((p) => !ward || p.ward === ward) ?? [],
    [query.data?.people, ward],
  );
  const plans = useMemo(() => query.data?.plans ?? [], [query.data?.plans]);
  const toleMasterCount = query.data?.toles?.length ?? 0;

  // Total collected revenue
  const total = useMemo(() => receipts.reduce((a, r) => a + r.total, 0), [receipts]);

  // Expenses filtered by date range
  const allExpenses: ExpenseRecord[] = useMemo(() => expensesQuery.data ?? [], [expensesQuery.data]);
  const filteredExpenses = useMemo(
    () => allExpenses.filter((e) => inBSRange(e.date_bs, from, to)),
    [allExpenses, from, to],
  );
  const totalExpense = useMemo(
    () => filteredExpenses.reduce((a, e) => a + (Number(e.final_amount) || 0), 0),
    [filteredExpenses],
  );
  const netSurplus = total - totalExpense;

  // Receipts & Payments summary (computed strictly on Payments view)
  const rpSummary = useMemo(() => {
    if (activeSection !== "payments") {
      return {
        opening: 0,
        receiptsAmt: 0,
        paymentsAmt: 0,
        closing: 0,
        transfers: 0,
        latest: [] as RPTransaction[],
        cash: 0,
        bank: 0,
      };
    }
    const opening = rpAccounts.reduce((a, acc) => a + (Number(acc.opening_balance) || 0), 0);
    const txns = rpTransactions.filter((t) => inBSRange(t.txn_date, from, to));
    let receiptsAmt = 0;
    let paymentsAmt = 0;
    let transfers = 0;
    for (const t of txns) {
      if (t.txn_type === "receipt") receiptsAmt += Number(t.amount) || 0;
      else if (t.txn_type === "payment") paymentsAmt += Number(t.amount) || 0;
      else if (t.txn_type === "transfer") transfers += 1;
    }
    return {
      opening,
      receiptsAmt,
      paymentsAmt,
      closing: opening + receiptsAmt - paymentsAmt,
      transfers,
      latest: [...txns]
        .sort((a, b) => String(b.txn_date ?? "").localeCompare(String(a.txn_date ?? "")))
        .slice(0, 8),
      cash: rpAccounts.filter((a) => a.account_type === "cash").length,
      bank: rpAccounts.filter((a) => a.account_type === "bank").length,
    };
  }, [activeSection, rpAccounts, rpTransactions, from, to]);

  // Dues summary (computed strictly on Overview view)
  const { totalOutstandingDues, overdueCustomerCount, totalExpectedMonthly } = useMemo(() => {
    if (activeSection !== "overview") {
      return { totalOutstandingDues: 0, overdueCustomerCount: 0, totalExpectedMonthly: 0 };
    }
    const today = todayBS();
    const allR = query.data?.receipts ?? [];
    const paidIndex = indexPaidReceiptsByCustomer(allR);
    let duesSum = 0;
    let overdueCount = 0;
    let monthlyExpected = 0;

    people.forEach((p) => {
      const rate = getCustomerTotalRate(p, plans);
      monthlyExpected += rate;
      const res = remainingDuesForPerson(
        p.joining_date,
        p.opening_dues,
        allR,
        p.ward,
        p.card,
        rate,
        today,
        paidIndex,
      );
      if (res.total > 0) {
        duesSum += res.total;
        overdueCount++;
      }
    });

    return {
      totalOutstandingDues: duesSum,
      overdueCustomerCount: overdueCount,
      totalExpectedMonthly: monthlyExpected,
    };
  }, [activeSection, people, query.data?.receipts, plans]);

  // 12-Month Financial Trajectory (computed strictly on Expenses view)
  const monthlyFinancialTrend = useMemo(() => {
    if (activeSection !== "expenses") return [];
    const expMap = new Map<number, number>();
    filteredExpenses.forEach((e) => {
      const parts = e.date_bs.split("/");
      const m = Number(parts[1] ?? 0) - 1;
      if (m >= 0 && m < 12) {
        expMap.set(m, (expMap.get(m) || 0) + (Number(e.final_amount) || 0));
      }
    });

    return byMonth.map((x) => ({
      monthName: MONTHS[x.m] || `महिना ${x.m + 1}`,
      income: x.amount,
      expense: expMap.get(x.m) || 0,
      net: x.amount - (expMap.get(x.m) || 0),
    }));
  }, [activeSection, byMonth, filteredExpenses]);

  // Payment Mode Distribution (computed strictly on Revenue & Payments views)
  const paymentModeData = useMemo(() => {
    if (activeSection !== "revenue" && activeSection !== "payments") return [];
    const totals = new Map<string, number>();
    for (const r of receipts) {
      totals.set(r.mode, (totals.get(r.mode) ?? 0) + r.total);
    }
    return MODES.map((mode) => ({ name: mode, value: totals.get(mode) ?? 0 })).filter(
      (item) => item.value > 0,
    );
  }, [activeSection, receipts]);

  // Top 5 Highest Performing Toles
  const topToles = useMemo(
    () => (activeSection === "revenue" ? [...byTole].sort((a, b) => b.amount - a.amount).slice(0, 5) : []),
    [activeSection, byTole],
  );

  // Customer Plan Breakdown
  const customerPlanBreakdown = useMemo(() => {
    if (activeSection !== "revenue") return [];
    const map = new Map<string, number>();
    people.forEach((p) => {
      const planName = p.plan || p.plans?.[0]?.name || "अन्य / अनिर्धारित";
      map.set(planName, (map.get(planName) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [activeSection, people]);

  const showDateFilterBar =
    activeSection === "revenue" || activeSection === "payments" || activeSection === "expenses";

  const isAnyFetching =
    query.isFetching ||
    expensesQuery.isFetching ||
    rpQuery.isFetching ||
    eventsQuery.isFetching ||
    minutesQuery.isFetching ||
    requisitionsQuery.isFetching;

  return (
    <WorkspacePage title="Dashboard">
      {/* Top Banner & Quick Action */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-gradient-to-r from-success/10 via-info/5 to-transparent p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-success text-success-foreground shadow-xs">
              <Sparkles className="size-4" />
            </span>
            <h1 className="text-lg font-black tracking-tight text-foreground sm:text-2xl">
              संस्था समग्र वित्तीय तथा कार्यसम्पादन ड्यासबोर्ड
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            आर्थिक वर्ष {year ? fiscalLabel(year) : "—"} · वडा {ward ? np(ward) : "सबै"} · भाग छानेर
            सम्बन्धित विवरण मात्र हेर्नुहोस्
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isAnyFetching}
            className="font-semibold"
            title="छानिएको भाग ताजा गर्नुहोस् (Refresh)"
          >
            <RotateCw className={`size-4 ${isAnyFetching ? "animate-spin" : ""}`} /> ताजा गर्नुहोस्
          </Button>
          <Button
            asChild
            size="sm"
            className="bg-success font-bold hover:bg-success/90 text-success-foreground shadow-xs"
          >
            <Link to="/">
              <Plus className="size-4" /> नयाँ रसिद काट्नुहोस्
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="font-semibold">
            <Link to="/reports">
              <BarChart3 className="size-4 text-primary" /> विस्तृत प्रतिवेदन
            </Link>
          </Button>
        </div>
      </div>

      {/* ─── BIFURCATED MODULE SELECTOR TABS ─── */}
      <div
        role="tablist"
        aria-label="Dashboard modules"
        className="mb-5 flex items-center gap-1.5 overflow-x-auto rounded-xl border bg-card p-1.5 shadow-2xs"
      >
        {DASHBOARD_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(sec.id)}
              title={sec.description}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-extrabold transition-all cursor-pointer ${
                active
                  ? `${sec.accentClass} shadow-xs`
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {yearMismatch && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/5 p-4">
          <AlertTriangle className="size-5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-foreground">
              आ.व. {fiscalLabel(year)} मा कुनै रसिद भेटिएन
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              तपाईंका रसिदहरू अर्को आर्थिक वर्षमा दर्ता भएका छन्। तलको वर्ष छानेर हेर्नुहोस्:
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableYears.map((y) => (
              <Button
                key={y}
                size="sm"
                variant={y === year ? "default" : "outline"}
                className="font-bold"
                onClick={() => setYear(y)}
              >
                {fiscalLabel(y)}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Shared Date & Tole Filter Bar (shown only inside Revenue, Payments, Expenses modules) */}
      {showDateFilterBar && (
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4 shadow-2xs">
          <div className="text-xs font-semibold">
            <span className="mb-1 block text-muted-foreground">मिति देखि (From BS)</span>
            <BSDatePicker value={from} onChange={setFrom} />
          </div>
          <div className="text-xs font-semibold">
            <span className="mb-1 block text-muted-foreground">मिति सम्म (To BS)</span>
            <BSDatePicker value={to} onChange={setTo} />
          </div>
          {activeSection === "revenue" && (
            <label className="text-xs font-semibold text-muted-foreground">
              <span className="mb-1 block">टोल छनोट</span>
              <SearchSelect
                className="block min-w-[140px] text-xs font-bold text-foreground"
                value={tole}
                onChange={(v) => setTole(v)}
                placeholder="सबै टोलहरू"
                options={toles.map((t) => ({ value: t, label: t }))}
              />
            </label>
          )}
          {(from || to || tole || modeFilter) && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setFrom("");
                setTo("");
                setTole("");
                setModeFilter("");
              }}
            >
              फिल्टर हटाउनुहोस् (Clear)
            </Button>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 1: OVERVIEW (FAST SUMMARY + LAUNCHER CARDS ONLY)             */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "overview" && (
        <div className="space-y-6">
          {/* Primary KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setActiveSection("revenue")}
              className="group relative block overflow-hidden rounded-xl border bg-card p-5 text-left shadow-xs transition-all hover:border-success/50 hover:shadow-md cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted-foreground">कुल संकलन आम्दानी</span>
                <div className="flex size-9 items-center justify-center rounded-lg bg-success/15 text-success">
                  <Wallet className="size-5" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-black text-foreground">{money(total)}</div>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-success">
                <ArrowUpRight className="size-3.5" />
                <span>कुल {receipts.length} वटा रसिद · आम्दानी भाग खोल्नुहोस्</span>
              </div>
              <div className="pointer-events-none absolute -bottom-6 -right-6 size-24 rounded-full bg-success/5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveSection("expenses")}
              className="group relative block overflow-hidden rounded-xl border bg-card p-5 text-left shadow-xs transition-all hover:border-destructive/50 hover:shadow-md cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted-foreground">कुल भुक्तानी खर्च</span>
                <div className="flex size-9 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
                  <TrendingDown className="size-5" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-black text-foreground">{money(totalExpense)}</div>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-destructive">
                <ArrowRight className="size-3.5" />
                <span>खर्च तथा खरिद माग भाग खोल्नुहोस्</span>
              </div>
              <div className="pointer-events-none absolute -bottom-6 -right-6 size-24 rounded-full bg-destructive/5" />
            </button>

            <div className="relative overflow-hidden rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted-foreground">खुद बचत / घाटा (Net)</span>
                <div
                  className={`flex size-9 items-center justify-center rounded-lg ${
                    netSurplus >= 0 ? "bg-info/15 text-info" : "bg-warning/15 text-warning"
                  }`}
                >
                  <TrendingUp className="size-5" />
                </div>
              </div>
              <div
                className={`mt-2 text-2xl font-black ${
                  netSurplus >= 0 ? "text-success" : "text-warning"
                }`}
              >
                {money(netSurplus)}
              </div>
              <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                {netSurplus >= 0 ? "सकारात्मक कोष स्थिति (Surplus)" : "नकारात्मक अवस्था (Deficit)"}
              </div>
              <div className="pointer-events-none absolute -bottom-6 -right-6 size-24 rounded-full bg-info/5" />
            </div>

            <Link
              to="/members"
              className="group relative block overflow-hidden rounded-xl border bg-card p-5 shadow-xs transition-all hover:border-warning/50 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted-foreground">ग्राहक बाँकी बक्यौता</span>
                <div className="flex size-9 items-center justify-center rounded-lg bg-warning/15 text-warning">
                  <AlertTriangle className="size-5" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-black text-warning">
                {money(totalOutstandingDues)}
              </div>
              <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-warning">
                <span>{overdueCustomerCount} जना ग्राहकको शुल्क बाँकी · विवरण हेर्नुहोस्</span>
              </div>
              <div className="pointer-events-none absolute -bottom-6 -right-6 size-24 rounded-full bg-warning/5" />
            </Link>
          </div>

          {/* Secondary Metric Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Link
              to="/masters"
              className="flex items-center gap-3 rounded-lg border bg-card/60 p-3 transition-all hover:border-primary/40 hover:bg-card"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Users className="size-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-muted-foreground">दर्ता भएका ग्राहक</div>
                <div className="text-base font-extrabold text-foreground">{people.length} जना</div>
              </div>
            </Link>

            <Link
              to="/toles"
              className="flex items-center gap-3 rounded-lg border bg-card/60 p-3 transition-all hover:border-primary/50 hover:bg-card"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Building2 className="size-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-muted-foreground">
                  सक्रिय टोल क्षेत्र
                </div>
                <div className="text-base font-extrabold text-foreground">
                  {toleMasterCount} वटा टोल
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-3 rounded-lg border bg-card/60 p-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-success/10 text-success">
                <CheckCircle2 className="size-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-muted-foreground">
                  अपेक्षित मासिक शुल्क
                </div>
                <div className="text-base font-extrabold text-foreground">
                  {money(totalExpectedMonthly)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg border bg-card/60 p-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-info/10 text-info">
                <Banknote className="size-4" />
              </div>
              <div>
                <div className="text-[11px] font-semibold text-muted-foreground">औसत रसिद रकम</div>
                <div className="text-base font-extrabold text-foreground">
                  {receipts.length > 0 ? money(Math.round(total / receipts.length)) : "रु. ०"}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Module Chooser */}
          <div>
            <h2 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              ड्यासबोर्ड भाग छान्नुहोस् (Select a Section to Open)
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {DASHBOARD_SECTIONS.filter((s) => s.id !== "overview").map((sec) => {
                const Icon = sec.icon;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveSection(sec.id)}
                    className="group flex items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-2xs transition-all hover:border-primary/40 hover:shadow-md cursor-pointer"
                  >
                    <div
                      className={`flex size-10 shrink-0 items-center justify-center rounded-lg border ${sec.accentClass}`}
                    >
                      <Icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-foreground">{sec.label}</span>
                        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{sec.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 2: LIVE MAP (LOADED STRICTLY WHEN SELECTED)                  */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "map" && signedIn && userId && (
        <div>
          <SectionErrorBoundary sectionName="लाइभ नक्सा (Live Map)" onReset={() => query.refetch()}>
            <Suspense fallback={<SectionLoadingCard label="लाइभ नक्सा लोड हुँदैछ..." />}>
              <LazyDashboardLiveMap
                userId={userId}
                userName={
                  (userEmail && userEmail.split("@")[0]) || `व्यवस्थापक-${userId.slice(0, 6)}`
                }
                people={query.data?.people ?? []}
                toles={query.data?.toles ?? []}
                trips={query.data?.trips ?? []}
                receipts={query.data?.receipts ?? []}
                plans={plans}
                {...(ward ? { selectedWard: ward } : {})}
                currentYear={year}
                currentMonth={Number(todayBS().split("/")[1] || 1) - 1}
                onRefresh={() => query.refetch()}
              />
            </Suspense>
          </SectionErrorBoundary>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 3: REVENUE & COLLECTION                                      */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "revenue" && (
        <div className="space-y-6">
          {/* Mode-wise collection filter */}
          <div className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <Wallet className="size-4 text-success" />
                  कुन संकलन? — माध्यम अनुसार वर्गीकरण
                </h3>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  कुल संकलन रु. {np(total.toLocaleString("en-IN"))} ({receipts.length} रसिद)
                </p>
              </div>
              <label className="text-xs font-semibold text-muted-foreground">
                <span className="mb-1 block">कुन संकलन छनोट</span>
                <select
                  aria-label="Collection mode filter"
                  className="block h-9 min-w-[160px] rounded-md border bg-background px-3 text-xs font-bold text-foreground"
                  value={modeFilter}
                  onChange={(e) => setModeFilter(e.target.value)}
                >
                  <option value="">सबै संकलन (All)</option>
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {MODES.map((m, idx) => {
                const amt = receipts.filter((r) => r.mode === m).reduce((a, r) => a + r.total, 0);
                const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
                const active = modeFilter === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModeFilter(active ? "" : m)}
                    className={`rounded-lg border px-3 py-2 text-left transition-all ${
                      active ? "border-success/40 bg-success/10" : "bg-card/60 hover:bg-card"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      <span className="truncate text-[10px] font-bold text-muted-foreground">
                        {m}
                      </span>
                    </div>
                    <div className="mt-0.5 text-sm font-black text-foreground">{money(amt)}</div>
                    <div className="text-[10px] font-bold text-muted-foreground">{pct}% हिस्सा</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Top Performing Toles BarChart & Plan Distribution */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Suspense fallback={<SectionLoadingCard label="टोल चार्ट लोड हुँदैछ..." />}>
              <LazyTopTolesBarChart data={topToles} />
            </Suspense>

            <div className="rounded-xl border bg-card p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between border-b pb-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                    <Users className="size-4 text-primary" />
                    ग्राहक सेवा योजना वर्गीकरण (Customer Plans)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    घरायसी, व्यापारिक, होटल, संस्थागत
                  </p>
                </div>
                <span className="text-xs font-bold text-muted-foreground">कुल: {people.length}</span>
              </div>

              <div className="space-y-3">
                {customerPlanBreakdown.map((item, idx) => {
                  const pct =
                    people.length > 0 ? Math.round((item.count / people.length) * 100) : 0;
                  const color = PIE_COLORS[idx % PIE_COLORS.length];
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground">{item.name}</span>
                        <span className="font-mono font-bold text-muted-foreground">
                          {item.count} जना ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Ward & Tole Summaries Tables */}
          <div className="grid gap-6 lg:grid-cols-2">
            <SummaryTable
              title="वडागत संकलन स्थिति (Ward-wise collection)"
              rows={byWard.map((r) => ({
                label: `वडा नं. ${np(r.key)}`,
                count: r.count,
                amount: r.amount,
              }))}
            />
            <SummaryTable
              title="टोलगत संकलन विवरण (Tole-wise collection)"
              rows={byTole.map((r) => ({
                label: r.key,
                count: r.count,
                amount: r.amount,
              }))}
            />
          </div>

          {/* Month-wise Breakdown */}
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-foreground">
              <Calendar className="size-4 text-success" />
              मासिक संकलन विवरण (Month-wise Breakdown)
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {byMonth.map((x) => (
                <div
                  key={x.m}
                  className="rounded-lg border bg-card/60 px-3 py-2.5 transition-all hover:bg-card"
                >
                  <p className="text-[11px] font-semibold text-muted-foreground">
                    {MONTHS[x.m]} {np(monthYear(year, x.m))}
                  </p>
                  <p className="mt-0.5 text-sm font-black text-foreground">{money(x.amount)}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Receipts Table */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                <ReceiptText className="size-4 text-success" />
                पछिल्ला रसिदहरू (Recent Receipts)
              </h2>
              <Button variant="link" size="sm" asChild className="text-xs font-bold text-primary">
                <Link to="/receipts">सबै हेर्नुहोस् &rarr;</Link>
              </Button>
            </div>
            <div className="overflow-x-auto rounded-xl border bg-card shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 font-bold text-foreground">
                  <tr>
                    {["रसिद नं.", "वडा", "मिति (BS)", "ग्राहकको नाम", "टोल", "माध्यम", "रकम (रु.)"].map(
                      (t) => (
                        <th key={t} className="px-4 py-3">
                          {t}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {receipts.slice(0, 8).map((r) => (
                    <tr key={r.id} className="transition-colors hover:bg-accent/40">
                      <td className="px-4 py-2.5 font-mono font-bold text-primary">{r.no}</td>
                      <td className="px-4 py-2.5">{np(r.ward)}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono">{np(r.date)}</td>
                      <td className="px-4 py-2.5 font-bold text-foreground">{r.name}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{r.tole || "-"}</td>
                      <td className="px-4 py-2.5">
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">
                          {r.mode}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-black text-success">
                        {money(r.total)}
                      </td>
                    </tr>
                  ))}
                  {!receipts.length && (
                    <EmptyRows columns={7} text="यो वडा र आर्थिक वर्षको लागि कुनै रसिद भेटिएन।" />
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 4: PAYMENTS & CASH/BANK BOOK                                 */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "payments" && (
        <div className="space-y-6">
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <Landmark className="size-4 text-info" />
                  रसिद तथा भुक्तानी सारांश (Receipts &amp; Payments — नगद/बैंक)
                </h3>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  नगद ({np(rpSummary.cash)} खाता) · बैंक ({np(rpSummary.bank)} खाता) · आन्तरिक ट्रान्सफर ({np(rpSummary.transfers)})
                </p>
              </div>
              <Button variant="outline" size="sm" asChild className="text-xs font-semibold">
                <Link to="/receipts-payments">नगद/बैंक बही हेर्नुहोस् &rarr;</Link>
              </Button>
            </div>

            {rpQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                नगद तथा बैंक विवरण लोड हुँदैछ...
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-card/60 p-3">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    प्रारम्भिक मौज्दात (Opening)
                  </div>
                  <div className="text-lg font-black text-foreground">
                    {money(rpSummary.opening)}
                  </div>
                </div>
                <div className="rounded-lg border bg-success/5 p-3">
                  <div className="text-[11px] font-semibold text-success">
                    कुल रसिद प्राप्ति (Receipts)
                  </div>
                  <div className="text-lg font-black text-success">
                    {money(rpSummary.receiptsAmt)}
                  </div>
                </div>
                <div className="rounded-lg border bg-destructive/5 p-3">
                  <div className="text-[11px] font-semibold text-destructive">
                    कुल भुक्तानी (Payments)
                  </div>
                  <div className="text-lg font-black text-destructive">
                    {money(rpSummary.paymentsAmt)}
                  </div>
                </div>
                <div className="rounded-lg border bg-info/5 p-3">
                  <div className="text-[11px] font-semibold text-info">
                    अन्तिम मौज्दात (Closing)
                  </div>
                  <div className="text-lg font-black text-info">{money(rpSummary.closing)}</div>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Suspense fallback={<SectionLoadingCard label="भुक्तानी चार्ट लोड हुँदैछ..." />}>
              <LazyPaymentModeDonutChart data={paymentModeData} />
            </Suspense>

            <div className="rounded-xl border bg-card p-5 shadow-xs lg:col-span-2">
              <div className="mb-3 flex items-center justify-between border-b pb-3">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <CreditCard className="size-4 text-info" />
                  पछिल्ला नगद/बैंक कारोबार (Recent Cash &amp; Bank Transactions)
                </h3>
                <Button variant="link" size="sm" asChild className="text-xs font-bold text-primary">
                  <Link to="/receipts-payments">सबै कारोबार &rarr;</Link>
                </Button>
              </div>
              {rpQuery.isLoading ? (
                <p className="py-6 text-center text-xs text-muted-foreground">लोड हुँदैछ...</p>
              ) : rpSummary.latest.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  कुनै नगद/बैंक कारोबार फेला परेन।
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 font-bold text-foreground">
                      <tr>
                        <th className="px-3 py-2">मिति</th>
                        <th className="px-3 py-2">प्रकार</th>
                        <th className="px-3 py-2">विवरण / पक्ष</th>
                        <th className="px-3 py-2 text-right">रकम</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {rpSummary.latest.map((tx) => (
                        <tr key={tx.id} className="hover:bg-accent/40">
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{np(tx.txn_date)}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                tx.txn_type === "receipt"
                                  ? "bg-success/15 text-success"
                                  : tx.txn_type === "payment"
                                    ? "bg-destructive/15 text-destructive"
                                    : "bg-info/15 text-info"
                              }`}
                            >
                              {tx.txn_type === "receipt"
                                ? "प्राप्ति"
                                : tx.txn_type === "payment"
                                  ? "भुक्तानी"
                                  : "ट्रान्सफर"}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-foreground">
                            {tx.party_name || tx.remarks || tx.ref_no || "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold">
                            {money(Number(tx.amount) || 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 5: EXPENSES, CASHFLOW TREND & PURCHASE REQUISITIONS          */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "expenses" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="text-[11px] font-bold text-muted-foreground">कुल भुक्तानी खर्च</div>
              <div className="mt-1 text-2xl font-black text-destructive">{money(totalExpense)}</div>
            </div>
            <div className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="text-[11px] font-bold text-muted-foreground">खर्च भौचर संख्या</div>
              <div className="mt-1 text-2xl font-black text-foreground">
                {np(filteredExpenses.length)} वटा
              </div>
            </div>
            <div className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="text-[11px] font-bold text-muted-foreground">खुद बचत / घाटा (Net)</div>
              <div
                className={`mt-1 text-2xl font-black ${
                  netSurplus >= 0 ? "text-success" : "text-warning"
                }`}
              >
                {money(netSurplus)}
              </div>
            </div>
          </div>

          <SectionErrorBoundary sectionName="आम्दानी–खर्च ग्राफ">
            <Suspense fallback={<SectionLoadingCard label="आम्दानी–खर्च ग्राफ लोड हुँदैछ..." />}>
              <LazyMonthlyCashflowChart data={monthlyFinancialTrend} year={year} />
            </Suspense>
          </SectionErrorBoundary>

          {/* Recent Expenses List */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                <TrendingDown className="size-4 text-destructive" />
                पछिल्ला खर्च विवरण (Recent Expenses)
              </h3>
              <Button variant="outline" size="sm" asChild className="text-xs font-semibold">
                <Link to="/expenses">खर्च पृष्ठमा जानुहोस् &rarr;</Link>
              </Button>
            </div>
            {expensesQuery.isLoading ? (
              <p className="py-4 text-center text-xs text-muted-foreground">लोड हुँदैछ…</p>
            ) : filteredExpenses.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                यस अवधिमा कुनै खर्च रेकर्ड छैन।
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/40 font-bold text-foreground">
                    <tr>
                      <th className="px-3 py-2">मिति (BS)</th>
                      <th className="px-3 py-2">प्रकार</th>
                      <th className="px-3 py-2">बिक्रेता / विवरण</th>
                      <th className="px-3 py-2 text-right">रकम</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredExpenses.slice(0, 8).map((exp, idx) => (
                      <tr key={exp.id ?? `${exp.date_bs}-${idx}`} className="hover:bg-accent/40">
                        <td className="whitespace-nowrap px-3 py-2 font-mono">
                          {np(exp.date_bs)}
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">
                            {exp.expense_type === "fixed_asset"
                              ? "स्थिर सम्पत्ति"
                              : exp.expense_type === "item"
                                ? "जिन्सी सामान"
                                : "खर्च"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-foreground">
                          {exp.vendor_name || exp.remarks || exp.bill_number || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-destructive">
                          {money(Number(exp.final_amount) || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Purchase Requisitions */}
          {signedIn && userId && (
            <div className="rounded-xl border bg-card p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                    <ClipboardList className="size-4 text-primary" />
                    खरिद माग (Purchase Requisitions)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isAdmin
                      ? "कर्मचारीले पेश गरेका खरिद माग — स्वीकृत, अस्वीकृत वा होल्ड गर्नुहोस्।"
                      : "तपाईंले पेश गर्नुभएका खरिद माग र प्रशासकीय निर्णय।"}
                  </p>
                </div>
                <Button variant="outline" size="sm" asChild className="text-xs font-semibold">
                  <Link to="/purchase-requisition">नयाँ माग / सबै हेर्नुहोस् &rarr;</Link>
                </Button>
              </div>

              <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border bg-warning/5 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-warning">
                    <Clock className="size-3" /> समीक्षा बाँकी
                  </div>
                  <div className="text-lg font-black text-foreground">
                    {np(requisitionCounts.pending)}
                  </div>
                </div>
                <div className="rounded-lg border bg-success/5 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-success">
                    <ShoppingCart className="size-3" /> स्वीकृत
                  </div>
                  <div className="text-lg font-black text-success">
                    {np(requisitionCounts.approved)}
                  </div>
                </div>
                <div className="rounded-lg border bg-info/5 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-info">
                    <PauseCircle className="size-3" /> होल्डमा
                  </div>
                  <div className="text-lg font-black text-info">{np(requisitionCounts.on_hold)}</div>
                </div>
                <div className="rounded-lg border bg-destructive/5 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-destructive">
                    <XCircle className="size-3" /> अस्वीकृत
                  </div>
                  <div className="text-lg font-black text-destructive">
                    {np(requisitionCounts.rejected)}
                  </div>
                </div>
              </div>

              {requisitionsQuery.isLoading ? (
                <p className="py-4 text-center text-xs text-muted-foreground">लोड हुँदैछ…</p>
              ) : visibleRequisitions.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  कुनै खरिद माग दर्ता छैन।
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 font-bold text-foreground">
                      <tr>
                        {[
                          "मिति",
                          "खरिद मागको नाम",
                          "परिमाण",
                          "माग कर्ता",
                          "स्थिति",
                          "प्रशासकीय कैफियत",
                        ].map((t) => (
                          <th key={t} className="whitespace-nowrap px-3 py-2">
                            {t}
                          </th>
                        ))}
                        {isAdmin && <th className="px-3 py-2 text-center">कार्य</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {visibleRequisitions.slice(0, 8).map((r) => (
                        <tr key={r.id} className="align-top hover:bg-accent/40">
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{np(r.date_bs)}</td>
                          <td className="px-3 py-2 font-bold text-foreground">{r.title}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">
                            {np(r.quantity ?? 0)} {r.uom}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {r.requester_name || "—"}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                r.status === "approved"
                                  ? "bg-success/15 text-success"
                                  : r.status === "rejected"
                                    ? "bg-destructive/15 text-destructive"
                                    : r.status === "on_hold"
                                      ? "bg-info/15 text-info"
                                      : "bg-warning/15 text-warning"
                              }`}
                            >
                              {PURCHASE_REQUISITION_STATUS_LABELS[r.status]?.np ?? r.status}
                            </span>
                          </td>
                          <td className="max-w-[220px] whitespace-pre-wrap px-3 py-2 text-muted-foreground">
                            {r.admin_remarks || "—"}
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-2">
                              <div className="flex items-center justify-center gap-1">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="text-success hover:text-success"
                                  title="खरिदको लागि स्वीकृत"
                                  onClick={() => openRequisitionReview(r, "approved")}
                                >
                                  <CheckCircle2 className="size-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="text-info hover:text-info"
                                  title="होल्डमा राख्नु"
                                  onClick={() => openRequisitionReview(r, "on_hold")}
                                >
                                  <PauseCircle className="size-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  title="अस्वीकृत"
                                  onClick={() => openRequisitionReview(r, "rejected")}
                                >
                                  <XCircle className="size-4" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* MODULE 6: PROGRAMMES, MEETINGS & AI COPILOT                         */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {activeSection === "operations" && (
        <div className="space-y-6">
          {signedIn && userId && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border bg-card p-5 shadow-xs">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                      <Calendar className="size-4 text-warning" />
                      हालका कार्यक्रमहरू (Recent Programmes)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      पछिल्ला ३ कार्यक्रम/कार्यपत्र
                    </p>
                  </div>
                  <Button variant="outline" size="sm" asChild className="text-xs font-semibold">
                    <Link to="/events">सबै हेर्नुहोस् &rarr;</Link>
                  </Button>
                </div>
                {eventsQuery.isLoading ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">लोड हुँदैछ…</p>
                ) : recentEvents.length ? (
                  <div className="space-y-2">
                    {recentEvents.map((ev) => (
                      <div
                        key={ev.id ?? ev.title}
                        className="rounded-lg border bg-card/60 p-3 transition-colors hover:bg-accent/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground">{ev.title}</span>
                          {statusBadge(ev.status)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                          <span>📅 मिति: {ev.commencing_date ? np(ev.commencing_date) : "—"}</span>
                          {ev.locality && <span>📍 {ev.locality}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    कुनै कार्यक्रम दर्ता छैन।
                  </p>
                )}
              </div>

              <div className="rounded-xl border bg-card p-5 shadow-xs">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                      <Users className="size-4 text-info" />
                      हालका बैठक र एजेन्डा (Recent Meetings)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      पछिल्ला ३ बैठकका छलफल/निर्णय बुँदा
                    </p>
                  </div>
                  <Button variant="outline" size="sm" asChild className="text-xs font-semibold">
                    <Link to="/minutes" search={{ event_id: undefined, new: undefined }}>
                      सबै हेर्नुहोस् &rarr;
                    </Link>
                  </Button>
                </div>
                {minutesQuery.isLoading ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">लोड हुँदैछ…</p>
                ) : recentMinutes.length ? (
                  <div className="space-y-2">
                    {recentMinutes.map((m) => (
                      <div key={m.id ?? m.meeting_date} className="rounded-lg border bg-card/60 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground">
                            {eventTitleOf(m.event_id)}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            बैठक मिति: {np(m.meeting_date)}
                          </span>
                        </div>
                        {m.agenda?.length ? (
                          <ul className="mt-1.5 space-y-1">
                            {m.agenda.slice(0, 4).map((a) => (
                              <li
                                key={a.id}
                                className="flex items-start gap-1.5 text-[11px] text-muted-foreground"
                              >
                                <span
                                  className={`mt-0.5 shrink-0 rounded px-1 text-[9px] font-bold ${
                                    a.done ? "bg-success/15 text-success" : "bg-warning/15 text-warning"
                                  }`}
                                >
                                  {a.done ? "✓" : "बाँकी"}
                                </span>
                                <span className={a.done ? "line-through opacity-70" : ""}>
                                  {a.text}
                                  {a.decision ? ` — निर्णय: ${a.decision}` : ""}
                                </span>
                              </li>
                            ))}
                            {m.agenda.length > 4 && (
                              <li className="text-[10px] text-muted-foreground">
                                …थप {m.agenda.length - 4} बुँदा
                              </li>
                            )}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            एजेन्डा दर्ता छैन।
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    कुनै बैठक मिनिट्स दर्ता छैन।
                  </p>
                )}
              </div>
            </div>
          )}

          <Suspense fallback={<SectionLoadingCard label="AI सहायक लोड हुँदैछ..." />}>
            <LazyDashboardAIChatbot
              totalCollection={total}
              receiptCount={receipts.length}
              customerCount={people.length}
              ward={ward}
              year={year}
              byWard={byWard}
              byTole={byTole}
              recentReceipts={receipts.slice(0, 10).map((r) => ({
                no: String(r.no),
                name: r.name,
                total: r.total,
                ward: r.ward,
                date: r.date,
              }))}
            />
          </Suspense>
        </div>
      )}

      {/* Purchase requisition review dialog */}
      <Dialog open={Boolean(reviewReq)} onOpenChange={(open) => !open && setReviewReq(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>खरिद माग समीक्षा</DialogTitle>
            <DialogDescription>
              {reviewReq?.title} — {reviewReq?.requester_name || "—"}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-1.5">
              <Label>निर्णय</Label>
              <Select
                value={reviewReqStatus}
                onValueChange={(v) => setReviewReqStatus(v as PurchaseRequisitionStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="approved">खरिदको लागि स्वीकृत (Approve)</SelectItem>
                  <SelectItem value="on_hold">होल्डमा राख्नु (Keep on hold)</SelectItem>
                  <SelectItem value="rejected">अस्वीकृत (Reject)</SelectItem>
                  <SelectItem value="pending">समीक्षा बाँकी</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>प्रशासकीय कैफियत (Remarks)</Label>
              <Textarea
                value={reviewReqRemarks}
                onChange={(e) => setReviewReqRemarks(e.target.value)}
                placeholder="निर्णयको कारण / निर्देशन"
                rows={3}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setReviewReq(null)} disabled={reviewReqBusy}>
                रद्द
              </Button>
              <Button onClick={submitRequisitionReview} disabled={reviewReqBusy} className="gap-2">
                {reviewReqBusy ? (
                  <RotateCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                निर्णय सुरक्षित गर्नुहोस्
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </WorkspacePage>
  );
}
