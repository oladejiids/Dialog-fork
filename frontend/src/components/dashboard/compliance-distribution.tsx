// Compliance distribution histogram — buckets of the current cycle's
// per-member compliance % so a manager can see at a glance how many people
// are in Breach vs At Risk vs Compliant rather than only the average.

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardWeeklyMember } from "@/lib/dashboard-api";

const BUCKETS = [
  { label: "0-25%", min: 0, max: 25, color: "rgb(244 63 94)" },
  { label: "25-50%", min: 25, max: 50, color: "rgb(244 63 94)" },
  { label: "50-75%", min: 50, max: 75, color: "rgb(245 158 11)" },
  { label: "75-90%", min: 75, max: 90, color: "rgb(245 158 11)" },
  { label: "90-100%", min: 90, max: 101, color: "rgb(16 185 129)" },
];

export function ComplianceDistribution({ members }: { members: DashboardWeeklyMember[] }) {
  const data = BUCKETS.map((b) => ({
    label: b.label,
    color: b.color,
    count: 0,
  }));
  for (const m of members) {
    if (!m.serviceTier) continue; // unassigned tiers are not in scope
    const pct = Math.round((m.suggestedRatio ?? 0) * 100);
    const idx = data.findIndex((_, i) => pct >= BUCKETS[i].min && pct < BUCKETS[i].max);
    if (idx >= 0) data[idx].count += 1;
  }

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
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "rgb(100 116 139)" }}
            tickLine={false}
            axisLine={false}
            width={32}
          />
          <Tooltip
            cursor={{ fill: "rgb(148 163 184 / 0.08)" }}
            contentStyle={{
              background: "var(--popover, white)",
              border: "1px solid rgb(148 163 184 / 0.3)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => {
              const n = typeof value === "number" ? value : Number(value ?? 0);
              return [`${n} member${n === 1 ? "" : "s"}`, "Count"];
            }}
          />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
