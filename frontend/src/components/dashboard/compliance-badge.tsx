// Compliance status badge — Compliant / At Risk / Breach.
//
// Thresholds match handlers.dashboardComplianceStatus on the backend
// (>=90 compliant, >=75 at_risk, < 75 breach) and the frontend helper
// complianceStatusForRatio in dashboard-api.ts.

import { Badge } from "@/components/ui/badge";
import { complianceStatusForRatio } from "@/lib/dashboard-api";

const labels = {
  compliant: "Compliant",
  at_risk: "At Risk",
  breach: "Breach",
} as const;

const variants = {
  compliant:
    "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 border-emerald-500/30 dark:text-emerald-300",
  at_risk:
    "bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 border-amber-500/30 dark:text-amber-300",
  breach:
    "bg-rose-500/15 text-rose-600 hover:bg-rose-500/20 border-rose-500/30 dark:text-rose-300",
} as const;

export function ComplianceBadge({ ratio }: { ratio: number | undefined | null }) {
  const status = complianceStatusForRatio(ratio);
  return (
    <Badge variant="outline" className={variants[status]}>
      {labels[status]}
    </Badge>
  );
}
