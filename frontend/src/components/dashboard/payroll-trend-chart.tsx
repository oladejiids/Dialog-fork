// Payroll trend chart — last N completed cycles, total payout per cycle.
//
// Shown on the Executive Summary as a monthly burn signal: it's the same
// totalSuggestedProratedAmount the People Cost Ledger sums to, rolled per
// cycle so Leo + Carl can see whether spend is climbing or flattening.

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardTrendPoint } from "@/lib/dashboard-api";

function formatCycleLabel(start: string): string {
  const d = new Date(start);
  if (isNaN(d.getTime())) return start;
  return d.toLocaleDateString(undefined, { month: "short", day: "2-digit" });
}

function formatUSD(v: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
}

export function PayrollTrendChart({ points }: { points: DashboardTrendPoint[] }) {
  const data = points.map((p) => ({
    label: formatCycleLabel(p.cycleStart),
    payroll: Math.round(p.totalPayroll),
    members: p.memberCount,
    cycleStart: p.cycleStart,
  }));

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgb(148 163 184 / 0.18)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "rgb(100 116 139)" }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tickFormatter={(v) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`)}
            tick={{ fontSize: 11, fill: "rgb(100 116 139)" }}
            tickLine={false}
            axisLine={false}
            width={50}
          />
          <Tooltip
            cursor={{ fill: "rgb(148 163 184 / 0.08)" }}
            contentStyle={{
              background: "var(--popover, white)",
              border: "1px solid rgb(148 163 184 / 0.3)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value, name) => {
              const n = typeof value === "number" ? value : Number(value ?? 0);
              if (name === "payroll") return [formatUSD(n), "Payroll"];
              return [String(value ?? ""), String(name ?? "")];
            }}
          />
          <Bar dataKey="payroll" fill="rgb(99 102 241)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
