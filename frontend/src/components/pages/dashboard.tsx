// Accountability Dashboard — Wave 1.
//
// Replaces team-activity-feed as the manager-facing surface for tracking
// payroll, dialog compliance, and per-member performance. Wave 1 wires the
// Executive Summary, People Cost Ledger, and Dialog Compliance views.
// Subsequent waves add Payment Tracker, Quality & Impact, Staff Scorecards,
// Leave, and exports.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { addDays, format, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Download, RefreshCw } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { useAuth, isTeamManager } from "@/context/AuthContext";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  getDashboardOverview,
  type DashboardOverview,
} from "@/lib/dashboard-api";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PayrollTrendChart } from "@/components/dashboard/payroll-trend-chart";
import { ComplianceDistribution } from "@/components/dashboard/compliance-distribution";
import { PeopleTable } from "@/components/dashboard/people-table";
import { ComplianceTable } from "@/components/dashboard/compliance-table";
import { PaymentTrackerTable } from "@/components/dashboard/payment-tracker-table";
import { LeaveTracker } from "@/components/dashboard/leave-tracker";
import { ScorecardsTable } from "@/components/dashboard/scorecards-table";
import { RiskLogPanel } from "@/components/dashboard/risk-log-panel";
import { ToolsOverheadPanel } from "@/components/dashboard/tools-overhead-panel";
import { ContractTrackerPanel } from "@/components/dashboard/contract-tracker-panel";

const cycleStart = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");

// Bi-weekly cadence: pay cycles are 14 days, anchored on Monday. Navigation
// jumps in 14-day steps so the dashboard always lands on a valid cycle.
const CYCLE_DAYS = 14;

function formatCycleRange(weekStart: string): string {
  if (!weekStart) return "—";
  const start = new Date(weekStart);
  if (isNaN(start.getTime())) return weekStart;
  const end = addDays(start, CYCLE_DAYS - 1);
  return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
}

function formatUSD(v: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
}

export default function DashboardPage() {
  useRequireAuth();
  const { teamId } = useParams<{ teamId: string }>();
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const targetTeamId = teamId || profile?.team?.id || "";

  const initialWeek = searchParams.get("weekStart") || cycleStart(new Date());
  const [weekStart, setWeekStart] = useState(initialWeek);
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);

  // Sections live behind tabs so the page fits on one screen instead of an
  // 8-deep scroll. Active tab is persisted in the URL alongside ?weekStart=
  // so refresh + back-button land the user where they were.
  const validTabs = ["people", "payments", "scorecards", "leave", "registers"] as const;
  type DashboardTab = (typeof validTabs)[number];
  const initialTab = (validTabs as readonly string[]).includes(searchParams.get("tab") || "")
    ? (searchParams.get("tab") as DashboardTab)
    : "people";
  const [tab, setTab] = useState<DashboardTab>(initialTab);

  useEffect(() => {
    document.title = "Accountability Dashboard – Dialog";
  }, []);

  // Keep ?weekStart= and ?tab= in sync with state so the page is bookmarkable.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (weekStart && next.get("weekStart") !== weekStart) {
      next.set("weekStart", weekStart);
      changed = true;
    }
    if (next.get("tab") !== tab) {
      next.set("tab", tab);
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
  }, [weekStart, tab, searchParams, setSearchParams]);

  const refresh = useCallback(async () => {
    if (!targetTeamId) return;
    setLoading(true);
    try {
      const res = await getDashboardOverview(targetTeamId, weekStart, 6);
      setData(res);
    } catch {
      toast.error("Failed to load dashboard data");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [targetTeamId, weekStart]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function shiftCycle(direction: -1 | 1) {
    const start = new Date(weekStart);
    if (isNaN(start.getTime())) return;
    setWeekStart(format(addDays(start, direction * CYCLE_DAYS), "yyyy-MM-dd"));
  }

  async function downloadXLSX() {
    if (!targetTeamId) return;
    try {
      const params = new URLSearchParams({ weekStart });
      const res = await fetch(
        apiUrl(`teams/${targetTeamId}/dashboard/export.xlsx?${params.toString()}`),
        { credentials: "include" },
      );
      if (!res.ok) {
        toast.error("Failed to export dashboard");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dashboard_${weekStart}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export dashboard");
    }
  }

  const kpis = data?.kpis;
  const members = data?.weekly?.members ?? [];
  const trend = data?.trend ?? [];
  const projectLeads = data?.projectLeads ?? {};

  const trendSpark = useMemo(() => trend.map((t) => t.totalPayroll), [trend]);
  const complianceSpark = useMemo(() => trend.map((t) => t.avgCompliancePct), [trend]);

  if (!targetTeamId) {
    return (
      <div className="mx-auto w-full max-w-7xl p-6">
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">
          You need to be on a team to view the Accountability Dashboard.
        </div>
      </div>
    );
  }

  // Manager-only surface. Backend endpoints already 403 for non-managers; the
  // empty state is shown for URL-hackers so they don't see a broken page full
  // of "Failed to load…" toasts. Sidebar already hides the link.
  if (!isTeamManager(profile)) {
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <div className="rounded-lg border p-8 text-center">
          <h1 className="mb-2 text-lg font-semibold">Manager-only page</h1>
          <p className="text-sm text-muted-foreground">
            The Accountability Dashboard is available to team owners and admins.
            Ask your team owner if you need access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Accountability Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Payroll, dialog compliance, and per-member performance for the active pay cycle.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => shiftCycle(-1)} aria-label="Previous cycle">
            <ChevronLeft className="size-4" />
          </Button>
          <div className="rounded-md border bg-muted/30 px-3 py-1.5 text-sm">
            {formatCycleRange(weekStart)}
          </div>
          <Button variant="outline" size="icon" onClick={() => shiftCycle(1)} aria-label="Next cycle">
            <ChevronRight className="size-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={() => void refresh()} aria-label="Refresh">
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => void downloadXLSX()}>
            <Download className="size-4" />
            <span className="ml-1">Excel</span>
          </Button>
        </div>
      </header>

      {/* Executive Summary — KPI grid */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Total Payroll"
          value={kpis ? formatUSD(kpis.totalPayrollUsd) : "—"}
          hint={kpis ? `${kpis.eligibleMemberCount} eligible / ${kpis.assignedMemberCount} assigned` : undefined}
          loading={loading}
          spark={trendSpark}
        />
        <KpiCard
          label="Avg Compliance"
          value={kpis ? `${kpis.averageCompliancePct.toFixed(0)}%` : "—"}
          hint="Across assigned tiers"
          tone={kpis && kpis.averageCompliancePct < 75 ? "warning" : "positive"}
          loading={loading}
          spark={complianceSpark}
        />
        <KpiCard
          label="High Risk"
          value={kpis ? String(kpis.highRiskCount) : "—"}
          hint="Members ≤ 70% compliance"
          tone={kpis && kpis.highRiskCount > 0 ? "danger" : "default"}
          loading={loading}
        />
        <KpiCard
          label="Approved Videos"
          value={kpis ? String(kpis.totalApprovedVideos) : "—"}
          hint={kpis ? `${kpis.totalCompensatedHours.toFixed(0)}h compensated` : undefined}
          loading={loading}
        />
      </section>

      {/* Charts row */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">Payroll Trend</h2>
            <span className="text-xs text-muted-foreground">Last 6 cycles</span>
          </div>
          {loading ? (
            <Skeleton className="h-56 w-full" />
          ) : trend.length === 0 ? (
            <div className="grid h-56 place-items-center text-sm text-muted-foreground">
              No prior cycles to chart yet.
            </div>
          ) : (
            <PayrollTrendChart points={trend} />
          )}
        </div>
        <div className="rounded-lg border p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">Compliance Distribution</h2>
            <span className="text-xs text-muted-foreground">This cycle</span>
          </div>
          {loading ? <Skeleton className="h-56 w-full" /> : <ComplianceDistribution members={members} />}
        </div>
      </section>

      {/* Tabbed sections — keeps the page on one screen instead of stacking
          8 tables vertically. Order matches the typical manager workflow:
          People → Payments → Scorecards → Leave → Registers. */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as DashboardTab)}>
        <TabsList className="grid w-full grid-cols-2 gap-1 sm:grid-cols-5">
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="scorecards">Scorecards</TabsTrigger>
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="registers">Registers</TabsTrigger>
        </TabsList>

        <TabsContent value="people" className="space-y-4">
          <ComplianceTable members={members} loading={loading} />
          <PeopleTable members={members} projectLeads={projectLeads} loading={loading} />
        </TabsContent>

        <TabsContent value="payments">
          <PaymentTrackerTable teamId={targetTeamId} weekStart={weekStart} />
        </TabsContent>

        <TabsContent value="scorecards">
          <ScorecardsTable teamId={targetTeamId} weekStart={weekStart} />
        </TabsContent>

        <TabsContent value="leave">
          <LeaveTracker teamId={targetTeamId} myUserId={profile?.id ?? ""} />
        </TabsContent>

        <TabsContent value="registers" className="space-y-4">
          <RiskLogPanel teamId={targetTeamId} />
          <ToolsOverheadPanel teamId={targetTeamId} />
          <ContractTrackerPanel teamId={targetTeamId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
