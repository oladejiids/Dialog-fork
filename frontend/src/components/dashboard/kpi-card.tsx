// KPI card for the Accountability Dashboard executive summary.
//
// Renders a single big-number metric with an optional sub-label and tiny
// sparkline. Trend points are rendered as a flat-shaded mini area chart so
// the card stays scannable even at small widths.

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

type KpiTone = "default" | "positive" | "warning" | "danger";

const toneAccent: Record<KpiTone, string> = {
  default: "text-foreground",
  positive: "text-emerald-500",
  warning: "text-amber-500",
  danger: "text-rose-500",
};

const toneFill: Record<KpiTone, string> = {
  default: "currentColor",
  positive: "rgb(16 185 129)",
  warning: "rgb(245 158 11)",
  danger: "rgb(244 63 94)",
};

export type KpiCardProps = {
  label: string;
  value: string;
  hint?: string;
  tone?: KpiTone;
  loading?: boolean;
  spark?: number[];
};

export function KpiCard({ label, value, hint, tone = "default", loading = false, spark }: KpiCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4 sm:p-5">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </div>
        {loading ? (
          <Skeleton className="mt-2 h-7 w-24" />
        ) : (
          <div className={cn("mt-1 text-2xl font-semibold leading-tight tabular-nums", toneAccent[tone])}>
            {value}
          </div>
        )}
        {hint && !loading && (
          <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
        )}
        {spark && spark.length > 1 && !loading && (
          <div className="mt-3 h-10">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={spark.map((v, i) => ({ i, v }))} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={`spark-${tone}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={toneFill[tone]} stopOpacity={0.4} />
                    <stop offset="100%" stopColor={toneFill[tone]} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Area
                  type="monotone"
                  dataKey="v"
                  stroke={toneFill[tone]}
                  strokeWidth={1.5}
                  fill={`url(#spark-${tone})`}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
