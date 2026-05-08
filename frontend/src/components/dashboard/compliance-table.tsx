// Dialog Compliance drill-down table.
//
// One row per member: expected videos for their tier (13 PT / 36 FT, or
// scaled by Project deliverables), submitted videos in the cycle (counted
// from approved SessionReflection rows), missing count, and the
// At-Risk/Compliant/Breach badge.

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { DashboardWeeklyMember } from "@/lib/dashboard-api";
import { ComplianceBadge } from "./compliance-badge";

function initials(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.substring(0, 2).toUpperCase();
}

export function ComplianceTable({ members, loading }: { members: DashboardWeeklyMember[]; loading: boolean }) {
  // Sort: breach first (most urgent), then at-risk, then compliant — and
  // members without a tier sink to the bottom since the comparison isn't
  // meaningful for them.
  const sorted = [...members].sort((a, b) => {
    if (!a.serviceTier && b.serviceTier) return 1;
    if (a.serviceTier && !b.serviceTier) return -1;
    return (a.suggestedRatio ?? 0) - (b.suggestedRatio ?? 0);
  });

  return (
    <div className="rounded-lg border">
      <div className="border-b p-3">
        <h3 className="text-sm font-medium">Dialog Compliance</h3>
        <p className="text-xs text-muted-foreground">
          Approved video summaries against the tier minimum (T1–T3: 13/wk, T4–T8: 36/wk).
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Member</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Tier</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Expected</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Submitted</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Missing</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">%</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`cskel-${i}`}>
                  <td colSpan={7} className="px-3 py-3"><Skeleton className="h-6 w-full" /></td>
                </tr>
              ))
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No members in this cycle.
                </td>
              </tr>
            ) : (
              sorted.map((m) => {
                const expected = m.minimumVideos;
                const submitted = m.approvedVideoSummaries;
                const missing = Math.max(expected - submitted, 0);
                const ratio = m.suggestedRatio ?? 0;
                const compliancePct = Math.round(ratio * 100);
                return (
                  <tr key={m.userId} className="hover:bg-muted/20">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-7 w-7">
                          <AvatarFallback className="text-xs">{initials(m.name, m.email)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="truncate font-medium">{m.name || m.email}</div>
                          <div className="truncate text-xs text-muted-foreground">{m.role || "—"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {m.serviceTier ? (
                        <Badge variant="outline">{m.serviceTier}</Badge>
                      ) : (
                        <span className="text-xs italic text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{expected || "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{submitted}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {expected ? (missing > 0 ? <span className="text-rose-500">{missing}</span> : "0") : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {m.serviceTier ? `${compliancePct}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      {m.serviceTier ? <ComplianceBadge ratio={ratio} /> : <Badge variant="outline">Unassigned</Badge>}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
