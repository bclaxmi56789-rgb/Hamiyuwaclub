import { BarChart3, Building2, PieChart as PieChartIcon } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "@/components/workspace";
import { np } from "@/lib/receipt-rules";

const PIE_COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

export interface MonthlyCashflowPoint {
  monthName: string;
  income: number;
  expense: number;
  net: number;
}

export interface PaymentModePoint {
  name: string;
  value: number;
}

export interface TopTolePoint {
  key: string;
  count: number;
  amount: number;
}

/** Monthly income vs expense trajectory chart (lazy-loaded on Expenses view). */
export function MonthlyCashflowChart({
  data,
  year,
}: {
  data: MonthlyCashflowPoint[];
  year: number;
}) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
            <BarChart3 className="size-4 text-success" />
            मासिक आम्दानी तथा खर्च विश्लेषण (Monthly Cashflow)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            १२ महिनाको आम्दानी (रसिद संकलन) र खर्चको तुलनात्मक ग्राफ
          </p>
        </div>
        <span className="rounded-md bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">
          वि.सं. {np(year)}
        </span>
      </div>

      <div className="h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-success)" stopOpacity={0.4} />
                <stop offset="95%" stopColor="var(--color-success)" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-destructive)" stopOpacity={0.4} />
                <stop offset="95%" stopColor="var(--color-destructive)" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
            <XAxis dataKey="monthName" tick={{ fontSize: 10 }} />
            <YAxis
              tick={{ fontSize: 10 }}
              tickFormatter={(val) =>
                `रु. ${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`
              }
            />
            <Tooltip
              formatter={(value: unknown, name: unknown) => [
                `रु. ${Number(value || 0).toLocaleString("en-IN")}`,
                name === "income" ? "आम्दानी" : "खर्च",
              ]}
              contentStyle={{
                backgroundColor: "var(--background)",
                borderColor: "var(--border)",
                borderRadius: "8px",
                fontSize: "11px",
                fontWeight: "bold",
              }}
            />
            <Area
              type="monotone"
              dataKey="income"
              stroke="var(--color-success)"
              strokeWidth={2.5}
              fillOpacity={1}
              fill="url(#incomeGrad)"
              name="income"
            />
            <Area
              type="monotone"
              dataKey="expense"
              stroke="var(--color-destructive)"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#expenseGrad)"
              name="expense"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex items-center justify-center gap-6 text-xs font-bold text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-success" />
          <span>आम्दानी (Income)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-destructive" />
          <span>खर्च (Expense)</span>
        </div>
      </div>
    </div>
  );
}

/** Payment-mode breakdown donut chart (lazy-loaded on Payments view). */
export function PaymentModeDonutChart({ data }: { data: PaymentModePoint[] }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
            <PieChartIcon className="size-4 text-primary" />
            भुक्तानी माध्यम हिस्सा (Payment Modes)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">नगद, eSewa, खल्ती, बैंक</p>
        </div>
      </div>

      <div className="h-[210px] w-full">
        {data.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={80}
                paddingAngle={3}
                dataKey="value"
              >
                {data.map((entry, index) => (
                  <Cell key={`cell-${entry.name}-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(val: unknown) => [
                  `रु. ${Number(val || 0).toLocaleString("en-IN")}`,
                  "रकम",
                ]}
                contentStyle={{
                  backgroundColor: "var(--background)",
                  borderColor: "var(--border)",
                  borderRadius: "8px",
                  fontSize: "11px",
                  fontWeight: "bold",
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            कुनै डेटा उपलब्ध छैन
          </div>
        )}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
        {data.map((item, idx) => (
          <div key={item.name} className="flex items-center justify-between border-b py-1">
            <div className="flex items-center gap-1.5 truncate">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
              />
              <span className="truncate text-[11px] text-muted-foreground">{item.name}</span>
            </div>
            <span className="text-[11px] font-bold">{money(item.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Top 5 Tole revenue horizontal bar chart (lazy-loaded on Revenue view). */
export function TopTolesBarChart({ data }: { data: TopTolePoint[] }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
            <Building2 className="size-4 text-success" />
            शीर्ष संकलन हुने टोलहरू (Top 5 Toles)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            धेरै संकलन भएका शीर्ष ५ टोलहरू
          </p>
        </div>
      </div>

      <div className="h-[210px] w-full">
        {data.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 5, right: 20, left: 40, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis
                type="number"
                tick={{ fontSize: 10 }}
                tickFormatter={(val) => `रु. ${val >= 1000 ? `${val / 1000}k` : val}`}
              />
              <YAxis
                type="category"
                dataKey="key"
                tick={{ fontSize: 11, fontWeight: "bold" }}
                width={80}
              />
              <Tooltip
                formatter={(val: unknown) => [
                  `रु. ${Number(val || 0).toLocaleString("en-IN")}`,
                  "कुल संकलन",
                ]}
                contentStyle={{
                  backgroundColor: "var(--background)",
                  borderColor: "var(--border)",
                  borderRadius: "8px",
                  fontSize: "11px",
                  fontWeight: "bold",
                }}
              />
              <Bar dataKey="amount" fill="var(--color-success)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            टोलको डेटा उपलब्ध छैन
          </div>
        )}
      </div>
    </div>
  );
}
