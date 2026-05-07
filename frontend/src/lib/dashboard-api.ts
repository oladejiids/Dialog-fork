// Accountability Dashboard API client (Wave 1).
//
// The dashboard reuses the weekly-compensation pipeline server-side
// (buildWeeklyCompensation), so the `weekly` block of the response carries
// the same shape the existing comp UI already consumes. We only add typed
// helpers for the dashboard-specific KPIs, project leads, and trend points.

import { apiUrl } from "@/lib/api";
import { throwApiError } from "@/lib/error-handler";

export type DashboardKPIs = {
  totalPayrollUsd: number;
  averageCompliancePct: number;
  highRiskCount: number;
  averageQualityScore?: number; // populated in Wave 3
  eligibleMemberCount: number;
  assignedMemberCount: number;
  totalApprovedVideos: number;
  totalCompensatedHours: number;
};

export type DashboardProjectLead = {
  projectSlug: string;
  projectName: string;
  leadId?: string;
  leadName?: string;
};

export type DashboardTrendPoint = {
  cycleStart: string;
  cycleEnd: string;
  totalPayroll: number;
  avgCompliancePct: number;
  memberCount: number;
};

// DashboardWeeklyMember mirrors backend handlers.weeklyCompensationMember.
// Only the fields the dashboard actually reads are typed; the backend may
// add more without breaking us.
export type DashboardWeeklyMember = {
  userId: string;
  name: string;
  email: string;
  role: string;
  workMode?: string;
  serviceTier?: string;
  monthlyRate?: number;
  paySchedule?: string;
  status: string;
  targetHours?: number;
  minimumVideos: number;
  approvedSessionHours?: number;
  compensatedHours?: number;
  suggestedRatio?: number;
  fullTierAmount: number;
  suggestedProratedAmount: number;
  managerDefaultAmount: number;
  managerFinalAmount?: number;
  approvedVideoSummaries: number;
  outputTarget: number;
  outputAchieved: number;
  outputRatio: number;
  varianceAmount: number;
  invoiceGenerationEligible: boolean;
};

export type DashboardWeeklyPayload = {
  teamId: string;
  weekStart: string;
  weekEnd: string;
  cycleStart: string;
  cycleEnd: string;
  cycleId: number;
  cycleStatus: string;
  members: DashboardWeeklyMember[];
  summary: {
    eligibleUsers: number;
    excludedUsers: number;
    assignedUsers: number;
    unassignedUsers: number;
    totalSuggestedProratedAmount: number;
    totalCompensatedHours: number;
    totalApprovedVideoSummaries: number;
    currencyCode: string;
  } & Record<string, number | string>;
};

export type DashboardOverview = {
  kpis: DashboardKPIs;
  weekly: DashboardWeeklyPayload;
  projectLeads: Record<string, DashboardProjectLead[]>;
  trend: DashboardTrendPoint[];
};

export async function getDashboardOverview(
  teamId: string,
  weekStart: string,
  trendCycles = 6,
): Promise<DashboardOverview> {
  const params = new URLSearchParams({ weekStart, trendCycles: String(trendCycles) });
  const res = await fetch(apiUrl(`teams/${teamId}/dashboard?${params.toString()}`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) await throwApiError(res, "Failed to load dashboard");
  return (await res.json()) as DashboardOverview;
}

// complianceStatusForRatio mirrors handlers.dashboardComplianceStatus.
// Kept in sync manually; see backend/internal/handlers/dashboard_compliance.go.
export function complianceStatusForRatio(ratio: number | undefined | null): "compliant" | "at_risk" | "breach" {
  const pct = (ratio ?? 0) * 100;
  if (pct >= 90) return "compliant";
  if (pct >= 75) return "at_risk";
  return "breach";
}
