// People Cost Ledger table.
//
// Each row is one team member for the active cycle. Columns the dashboard
// surfaces here come from the existing weeklyCompensation pipeline plus
// the projectLeads enrichment from /teams/:teamId/dashboard.
//
// Wave 1 keeps this read-only. Wave 2 adds payment-tracker actions
// (approve / hold / decline) and the project-lead picker.

import { useMemo, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import type { DashboardProjectLead, DashboardWeeklyMember } from "@/lib/dashboard-api";
import { ComplianceBadge } from "./compliance-badge";

function initials(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.substring(0, 2).toUpperCase();
}

function formatUSD(v: number | undefined | null): string {
  if (v == null) return "—";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
}

function formatHours(v: number | undefined | null): string {
  if (v == null) return "—";
  return `${v.toFixed(1)}h`;
}

function tierLabel(t: string | undefined): string {
  if (!t) return "—";
  if (t === "PROJECT") return "Project";
  return t.toUpperCase();
}

function workModeLabel(m: string | undefined): string {
  if (!m) return "—";
  if (m === "full_time") return "Full-time";
  if (m === "part_time") return "Part-time";
  return m;
}

type SortKey = "name" | "tier" | "monthly" | "hours" | "compliance" | "payout";

export function PeopleTable({
  members,
  projectLeads,
  loading,
}: {
  members: DashboardWeeklyMember[];
  projectLeads: Record<string, DashboardProjectLead[]>;
  loading: boolean;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [search, setSearch] = useState("");

  const sorted = useMemo(() => {
    const filtered = members.filter((m) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.role || "").toLowerCase().includes(q)
      );
    });
    const arr = [...filtered];
    arr.sort((a, b) => {
      const dir = sort.dir === "asc" ? 1 : -1;
      switch (sort.key) {
        case "name":
          return a.name.localeCompare(b.name) * dir;
        case "tier":
          return (a.serviceTier ?? "").localeCompare(b.serviceTier ?? "") * dir;
        case "monthly":
          return ((a.monthlyRate ?? 0) - (b.monthlyRate ?? 0)) * dir;
        case "hours":
          return ((a.compensatedHours ?? 0) - (b.compensatedHours ?? 0)) * dir;
        case "compliance":
          return ((a.suggestedRatio ?? 0) - (b.suggestedRatio ?? 0)) * dir;
        case "payout":
          return (a.suggestedProratedAmount - b.suggestedProratedAmount) * dir;
      }
    });
    return arr;
  }, [members, sort, search]);

  function toggleSort(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
  }

  const SortHeader = ({ k, label, align = "left" }: { k: SortKey; label: string; align?: "left" | "right" }) => (
    <th
      className={`cursor-pointer select-none px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground ${align === "right" ? "text-right" : "text-left"}`}
      onClick={() => toggleSort(k)}
    >
      {label}
      {sort.key === k && <span className="ml-1">{sort.dir === "asc" ? "↑" : "↓"}</span>}
    </th>
  );

  return (
    <div className="rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <h3 className="text-sm font-medium">People Cost Ledger</h3>
        <Input
          placeholder="Filter by name, email, or role…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-8 max-w-xs"
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <SortHeader k="name" label="Member" />
              <SortHeader k="tier" label="Tier" />
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Type</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Projects</th>
              <SortHeader k="monthly" label="Monthly" align="right" />
              <SortHeader k="hours" label="Hours" align="right" />
              <SortHeader k="compliance" label="Compliance" align="right" />
              <SortHeader k="payout" label="Suggested Payout" align="right" />
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`skel-${i}`}>
                  <td colSpan={9} className="px-3 py-3"><Skeleton className="h-6 w-full" /></td>
                </tr>
              ))
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No members match the current filter.
                </td>
              </tr>
            ) : (
              sorted.map((m) => {
                const leads = projectLeads[m.userId] ?? [];
                const projectNames = leads.map((l) => l.projectName).slice(0, 3).join(", ");
                const moreProjects = leads.length > 3 ? ` +${leads.length - 3}` : "";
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
                    <td className="px-3 py-2.5"><Badge variant="outline">{tierLabel(m.serviceTier)}</Badge></td>
                    <td className="px-3 py-2.5 text-muted-foreground">{workModeLabel(m.workMode)}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {projectNames || <span className="text-xs italic">—</span>}{moreProjects}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatUSD(m.monthlyRate)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatHours(m.compensatedHours)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {m.serviceTier ? `${compliancePct}%` : <span className="text-xs italic text-muted-foreground">no tier</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium">{formatUSD(m.suggestedProratedAmount)}</td>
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
