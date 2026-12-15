import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useWorkspace, WorkspacePage } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BSDatePicker } from "@/components/bs-date-picker";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Plus,
  ClipboardList,
  CheckCircle2,
  XCircle,
  PauseCircle,
  Clock,
  Pencil,
  Trash2,
  RefreshCw,
  ShoppingCart,
} from "lucide-react";
import {
  COMMON_UOM_OPTIONS,
  PURCHASE_REQUISITION_STATUS_LABELS,
  todayBS,
  np,
  type PurchaseRequisition,
  type PurchaseRequisitionStatus,
} from "@/lib/receipt-rules";
import {
  getPurchaseRequisitions,
  savePurchaseRequisition,
  reviewPurchaseRequisition,
  deletePurchaseRequisition,
} from "@/lib/workspace.functions";

export const Route = createFileRoute("/purchase-requisition")({
  component: PurchaseRequisitionPage,
});

const STATUS_STYLES: Record<PurchaseRequisitionStatus, string> = {
  pending: "bg-warning/15 text-warning border-warning/30",
  approved: "bg-success/15 text-success border-success/30",
  rejected: "bg-destructive/15 text-destructive border-destructive/30",
  on_hold: "bg-info/15 text-info border-info/30",
};

type FormState = {
  id?: string;
  date_bs: string;
  title: string;
  quantity: string;
  uom: string;
  reason: string;
  place: string;
  remarks: string;
  approving_authority: string;
};

function emptyForm(): FormState {
  return {
    date_bs: todayBS(),
    title: "",
    quantity: "1",
    uom: "nos",
    reason: "",
    place: "",
    remarks: "",
    approving_authority: "",
  };
}

function StatusBadge({ status }: { status: PurchaseRequisitionStatus }) {
  const label =
    PURCHASE_REQUISITION_STATUS_LABELS[status] ?? PURCHASE_REQUISITION_STATUS_LABELS.pending;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLES[status]}`}
    >
      {label.np}
    </span>
  );
}

function PurchaseRequisitionPage() {
  const { signedIn, userId, activeEmployeeId, isAdmin, userEmail, employees } = useWorkspace();
  const queryClient = useQueryClient();

  const fetchRequisitionsFn = useServerFn(getPurchaseRequisitions);
  const saveFn = useServerFn(savePurchaseRequisition);
  const reviewFn = useServerFn(reviewPurchaseRequisition);
  const deleteFn = useServerFn(deletePurchaseRequisition);

  const requisitionsQuery = useQuery({
    queryKey: ["purchase_requisitions", userId],
    queryFn: () => fetchRequisitionsFn(),
    enabled: Boolean(signedIn && userId),
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  const all = useMemo<PurchaseRequisition[]>(
    () => requisitionsQuery.data ?? [],
    [requisitionsQuery.data],
  );

  const selfEmployee = activeEmployeeId ? employees.find((e) => e.id === activeEmployeeId) : null;
  const requesterName =
    selfEmployee?.name || (userEmail ? userEmail.split("@")[0] : "") || "प्रयोगकर्ता";

  const visible = useMemo(() => {
    if (!activeEmployeeId) return all; // Admin / account owner sees everything
    return all.filter((r) => r.requester_employee_id === activeEmployeeId);
  }, [all, activeEmployeeId]);

  const counts = useMemo(() => {
    const base: Record<PurchaseRequisitionStatus, number> = {
      pending: 0,
      approved: 0,
      rejected: 0,
      on_hold: 0,
    };
    visible.forEach((r) => {
      if (base[r.status] !== undefined) base[r.status] += 1;
    });
    return base;
  }, [visible]);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reviewTarget, setReviewTarget] = useState<PurchaseRequisition | null>(null);
  const [reviewStatus, setReviewStatus] = useState<PurchaseRequisitionStatus>("approved");
  const [reviewRemarks, setReviewRemarks] = useState("");
  const [reviewing, setReviewing] = useState(false);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["purchase_requisitions"] });
    void requisitionsQuery.refetch();
  }

  function openNew() {
    setForm(emptyForm());
    setError(null);
    setNotice(null);
    setShowForm(true);
  }

  function openEdit(r: PurchaseRequisition) {
    setForm({
      ...(r.id ? { id: r.id } : {}),
      date_bs: r.date_bs,
      title: r.title,
      quantity: String(r.quantity ?? 1),
      uom: r.uom || "nos",
      reason: r.reason,
      place: r.place,
      remarks: r.remarks ?? "",
      approving_authority: r.approving_authority,
    });
    setError(null);
    setNotice(null);
    setShowForm(true);
  }

  async function handleSave() {
    setError(null);
    if (!form.date_bs.trim()) return setError("कृपया मिति भर्नुहोस्।");
    if (!form.title.trim()) return setError("कृपया खरिद मागको नाम भर्नुहोस्।");
    if (!(Number(form.quantity) > 0)) return setError("कृपया मान्य परिमाण भर्नुहोस्।");
    if (!form.reason.trim()) return setError("कृपया मागको कारण भर्नुहोस्।");
    if (!form.place.trim()) return setError("कृपया मागको स्थान भर्नुहोस्।");
    if (!form.approving_authority.trim()) return setError("कृपया स्वीकृत गर्ने अधिकारी भर्नुहोस्।");

    setSaving(true);
    try {
      await saveFn({
        data: {
          ...(form.id ? { id: form.id } : {}),
          requester_employee_id: activeEmployeeId ?? "",
          requester_name: requesterName,
          date_bs: form.date_bs.trim(),
          title: form.title.trim(),
          quantity: Number(form.quantity) || 0,
          uom: form.uom,
          reason: form.reason.trim(),
          place: form.place.trim(),
          remarks: form.remarks.trim(),
          approving_authority: form.approving_authority.trim(),
        },
      });
      setShowForm(false);
      setNotice(
        form.id
          ? "खरिद माग अद्यावधिक भयो र पुनः समीक्षाको लागि पेश भयो।"
          : "खरिद माग सफलतापूर्वक पेश भयो। प्रशासकले समीक्षा गर्नुहुनेछ।",
      );
      refresh();
    } catch (e) {
      setError((e as Error)?.message || "खरिद माग सुरक्षित गर्न सकिएन।");
    } finally {
      setSaving(false);
    }
  }

  function openReview(r: PurchaseRequisition, status: PurchaseRequisitionStatus) {
    setReviewTarget(r);
    setReviewStatus(status);
    setReviewRemarks(r.admin_remarks ?? "");
  }

  async function handleReview() {
    if (!reviewTarget?.id) return;
    setReviewing(true);
    setError(null);
    try {
      await reviewFn({
        data: {
          id: reviewTarget.id,
          status: reviewStatus,
          admin_remarks: reviewRemarks.trim(),
          reviewed_by: requesterName,
        },
      });
      setNotice(
        `खरिद माग "${reviewTarget.title}" — ${
          PURCHASE_REQUISITION_STATUS_LABELS[reviewStatus].np
        } गरियो।`,
      );
      setReviewTarget(null);
      refresh();
    } catch (e) {
      setError((e as Error)?.message || "समीक्षा सुरक्षित गर्न सकिएन।");
    } finally {
      setReviewing(false);
    }
  }

  async function handleDelete(r: PurchaseRequisition) {
    if (!r.id) return;
    if (!window.confirm(`"${r.title}" खरिद माग हटाउने हो?`)) return;
    try {
      await deleteFn({ data: { id: r.id } });
      setNotice("खरिद माग हटाइयो।");
      refresh();
    } catch (e) {
      setError((e as Error)?.message || "खरिद माग हटाउन सकिएन।");
    }
  }

  const canDelete = (r: PurchaseRequisition) =>
    isAdmin ||
    (activeEmployeeId && r.requester_employee_id === activeEmployeeId && r.status === "pending");

  return (
    <WorkspacePage
      title="खरिद माग (Purchase Requisition)"
      actionButton={
        <Button onClick={openNew} className="gap-2">
          <Plus className="h-4 w-4" /> नयाँ खरिद माग
        </Button>
      }
    >
      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 p-3 text-xs font-semibold text-success">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && !showForm && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs font-semibold text-destructive">
          <XCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <Clock className="size-3.5 text-warning" /> समीक्षा बाँकी
          </div>
          <div className="mt-1 text-xl font-black text-foreground">{np(counts.pending)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <ShoppingCart className="size-3.5 text-success" /> स्वीकृत
          </div>
          <div className="mt-1 text-xl font-black text-success">{np(counts.approved)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <PauseCircle className="size-3.5 text-info" /> होल्डमा
          </div>
          <div className="mt-1 text-xl font-black text-info">{np(counts.on_hold)}</div>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <XCircle className="size-3.5 text-destructive" /> अस्वीकृत
          </div>
          <div className="mt-1 text-xl font-black text-destructive">{np(counts.rejected)}</div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
          <ClipboardList className="size-4 text-primary" />
          {activeEmployeeId ? "मेरा खरिद मागहरू" : "सबै खरिद मागहरू (समीक्षाको लागि)"}
        </h2>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={requisitionsQuery.isFetching}
        >
          <RefreshCw className={`size-3.5 ${requisitionsQuery.isFetching ? "animate-spin" : ""}`} />
          ताजा गर्नुहोस्
        </Button>
      </div>

      <div className="rounded-xl border bg-card shadow-xs overflow-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="min-w-[90px]">मिति</TableHead>
              <TableHead className="min-w-[160px]">खरिद मागको नाम</TableHead>
              <TableHead className="text-right">परिमाण</TableHead>
              <TableHead>UOM</TableHead>
              <TableHead className="min-w-[160px]">मागको कारण</TableHead>
              <TableHead className="min-w-[120px]">स्थान</TableHead>
              {!activeEmployeeId && <TableHead className="min-w-[120px]">माग कर्ता</TableHead>}
              <TableHead className="min-w-[120px]">स्वीकृत अधिकारी</TableHead>
              <TableHead className="min-w-[140px]">कैफियत</TableHead>
              <TableHead className="min-w-[120px]">स्थिति</TableHead>
              <TableHead className="min-w-[140px]">प्रशासकीय कैफियत</TableHead>
              <TableHead className="text-center">कार्य</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {requisitionsQuery.isPending ? (
              <TableRow>
                <TableCell colSpan={12} className="py-10 text-center text-muted-foreground">
                  लोड हुँदैछ…
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={12} className="py-12 text-center text-muted-foreground">
                  कुनै खरिद माग भेटिएन। माथिको “नयाँ खरिद माग” बाट थप्नुहोस्।
                </TableCell>
              </TableRow>
            ) : (
              visible.map((r) => (
                <TableRow key={r.id} className="hover:bg-muted/30 text-xs align-top">
                  <TableCell className="font-mono">{np(r.date_bs)}</TableCell>
                  <TableCell className="font-semibold text-foreground">{r.title}</TableCell>
                  <TableCell className="text-right font-mono">{np(r.quantity ?? 0)}</TableCell>
                  <TableCell>{r.uom}</TableCell>
                  <TableCell className="max-w-[240px] whitespace-pre-wrap">{r.reason}</TableCell>
                  <TableCell>{r.place}</TableCell>
                  {!activeEmployeeId && <TableCell>{r.requester_name || "—"}</TableCell>}
                  <TableCell>{r.approving_authority}</TableCell>
                  <TableCell className="max-w-[200px] whitespace-pre-wrap text-muted-foreground">
                    {r.remarks || "—"}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="max-w-[200px] whitespace-pre-wrap text-muted-foreground">
                    {r.admin_remarks || "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {isAdmin && (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-success hover:text-success"
                            title="खरिदको लागि स्वीकृत"
                            onClick={() => openReview(r, "approved")}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-info hover:text-info"
                            title="होल्डमा राख्नु"
                            onClick={() => openReview(r, "on_hold")}
                          >
                            <PauseCircle className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            title="अस्वीकृत"
                            onClick={() => openReview(r, "rejected")}
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      {!isAdmin &&
                        activeEmployeeId &&
                        r.requester_employee_id === activeEmployeeId &&
                        r.status === "pending" && (
                          <Button
                            size="icon"
                            variant="ghost"
                            title="सम्पादन"
                            onClick={() => openEdit(r)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                      {canDelete(r) && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          title="हटाउनु"
                          onClick={() => handleDelete(r)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create / edit requisition */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? "खरिद माग सम्पादन" : "नयाँ खरिद माग"}</DialogTitle>
            <DialogDescription>
              आवश्यक सामानको विवरण भर्नुहोस्। पेश गरेपछि प्रशासकले स्वीकृत, अस्वीकृत वा होल्ड
              गर्नुहुनेछ र स्थिति यहीँ देखिनेछ।
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>मिति (BS) *</Label>
                <BSDatePicker
                  value={form.date_bs}
                  onChange={(v) => setForm((f) => ({ ...f, date_bs: v }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>स्वीकृत गर्ने अधिकारी *</Label>
                <Input
                  value={form.approving_authority}
                  onChange={(e) => setForm((f) => ({ ...f, approving_authority: e.target.value }))}
                  placeholder="जस्तै: अध्यक्ष / कोषाध्यक्ष"
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label>खरिद मागको नाम *</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="जस्तै: सफाई झाडु (Brooms)"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>परिमाण (Quantity) *</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>इकाई (UOM) *</Label>
                <Select value={form.uom} onValueChange={(v) => setForm((f) => ({ ...f, uom: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_UOM_OPTIONS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label>मागको कारण *</Label>
              <Textarea
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="किन आवश्यक छ?"
                rows={2}
              />
            </div>

            <div className="grid gap-1.5">
              <Label>आवश्यकता स्थान (Place of requirement) *</Label>
              <Input
                value={form.place}
                onChange={(e) => setForm((f) => ({ ...f, place: e.target.value }))}
                placeholder="जस्तै: कार्यालय / वडा नं. ५"
              />
            </div>

            <div className="grid gap-1.5">
              <Label>कैफियत (Remarks)</Label>
              <Textarea
                value={form.remarks}
                onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))}
                placeholder="थप जानकारी (वैकल्पिक)"
                rows={2}
              />
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-xs font-semibold text-destructive">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setShowForm(false)} disabled={saving}>
                रद्द
              </Button>
              <Button onClick={handleSave} disabled={saving} className="gap-2">
                {saving ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <ClipboardList className="h-4 w-4" />
                )}
                {form.id ? "अद्यावधिक गर्नुहोस्" : "पेश गर्नुहोस्"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Admin review dialog */}
      <Dialog open={Boolean(reviewTarget)} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>खरिद माग समीक्षा</DialogTitle>
            <DialogDescription>
              {reviewTarget?.title} — {reviewTarget?.requester_name || "—"}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-1.5">
              <Label>निर्णय</Label>
              <Select
                value={reviewStatus}
                onValueChange={(v) => setReviewStatus(v as PurchaseRequisitionStatus)}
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
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
                placeholder="निर्णयको कारण / निर्देशन"
                rows={3}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setReviewTarget(null)} disabled={reviewing}>
                रद्द
              </Button>
              <Button onClick={handleReview} disabled={reviewing} className="gap-2">
                {reviewing ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                सुरक्षित गर्नुहोस्
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </WorkspacePage>
  );
}
