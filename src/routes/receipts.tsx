import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useWorkspace, WorkspacePage, EmptyRows, money } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { np, MONTHS, fiscalLabel } from "@/lib/receipt-rules";
import { ReceiptVoucher } from "@/components/receipt-voucher";
import type { Receipt } from "@/lib/receipt-rules";
import { Eye } from "lucide-react";
export const Route = createFileRoute("/receipts")({
  head: () => ({
    meta: [
      { title: "Receipt History — Sangstha" },
      { name: "description", content: "Search and reprint saved ward receipts by fiscal year." },
      { property: "og:title", content: "Sangstha history" },
      { property: "og:description", content: "Saved payments and printable receipts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: History,
});
function History() {
  const { query, ward, year } = useWorkspace();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Receipt | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  useEffect(() => {
    setPage(1);
  }, [search, ward, year]);

  const receipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (
      query.data?.receipts.filter(
        (r) =>
          (!ward || r.ward === ward) &&
          Number(r.year) === year &&
          (!q || `${r.name} ${r.card} ${r.no}`.toLowerCase().includes(q)),
      ) ?? []
    );
  }, [query.data?.receipts, ward, year, search]);

  const totalPages = Math.max(1, Math.ceil(receipts.length / pageSize));
  const paginatedReceipts = useMemo(
    () => receipts.slice((page - 1) * pageSize, page * pageSize),
    [receipts, page],
  );
  return (
    <WorkspacePage title="Receipt history">
      <div className="no-print">
        <div className="mb-3 text-xs text-muted-foreground">
          नगद/बैंक रसिद, भुक्तानी र सारसम्पर्क बुक गर्न{" "}
          <Link
            to="/receipts-payments"
            className="font-bold text-primary underline-offset-2 hover:underline"
          >
            रसिद तथा भुक्तानी (Receipts &amp; Payments) पृष्ठमा
          </Link>{" "}
          जानुहोस्।
        </div>
        <input
          aria-label="Search receipts"
          className="mb-5 w-full max-w-md rounded-md border bg-card px-3 py-2"
          placeholder="Search receipt, customer or card"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-accent">
              <tr>
                {["Receipt", "Date", "Ward", "Customer", "Months", "Payment", "काट्ने (User)", "Amount", ""].map(
                  (t, i) => (
                    <th className="px-3 py-3" key={i}>
                      {t}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {paginatedReceipts.map((r) => (
                <tr className="border-b" key={r.id}>
                  <td className="p-3">{r.no}</td>
                  <td className="p-3 whitespace-nowrap">{np(r.date)}</td>
                  <td className="p-3">{r.ward}</td>
                  <td className="p-3">
                    {r.name}
                    <div className="text-xs text-muted-foreground">{r.card}</div>
                  </td>
                  <td className="p-3">
                    {r.months
                      .map(
                        (m) =>
                          `${MONTHS[m.m]}${m.year && String(m.year) !== r.year ? ` (${fiscalLabel(m.year)})` : ""}`,
                      )
                      .join(", ")}
                  </td>
                  <td className="p-3">{r.mode}</td>
                  <td className="p-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-muted/70 px-2 py-0.5 rounded text-foreground">
                      👤 {r.booked_by_name || r.user_name || "Admin"}
                    </span>
                  </td>
                  <td className="p-3 whitespace-nowrap">{money(r.total)}</td>
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="icon"
                      title="View receipt"
                      aria-label={`View receipt ${r.no}`}
                      onClick={() => setSelected(r)}
                    >
                      <Eye />
                    </Button>
                  </td>
                </tr>
              ))}
              {!receipts.length && <EmptyRows columns={9} text="No matching receipts." />}
            </tbody>
          </table>
        </div>
        {receipts.length > pageSize && (
          <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {np((page - 1) * pageSize + 1)}–{np(Math.min(page * pageSize, receipts.length))} / जम्मा {np(receipts.length)} रसिद
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                अघिल्लो
              </Button>
              <span>
                पृष्ठ {np(page)} / {np(totalPages)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                अर्को
              </Button>
            </div>
          </div>
        )}
      </div>
      {selected && <ReceiptVoucher r={selected} onClose={() => setSelected(null)} />}
    </WorkspacePage>
  );
}
