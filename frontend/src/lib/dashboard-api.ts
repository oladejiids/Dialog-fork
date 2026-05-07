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

export type PaymentTrackerStatus =
  | "pending_review"
  | "approved"
  | "accepted"
  | "not_eligible";

export type PaymentTrackerRow = {
  userId: string;
  name: string;
  email: string;
  serviceTier?: string;
  contractActive: boolean;
  complianceMet: boolean;
  compliancePct: number;
  deliverablesComplete: boolean;
  qualityReviewed: boolean;
  blockersResolved: boolean;
  leadApproved: boolean;
  paymentStatus: PaymentTrackerStatus;
  suggestedAmount: number;
  managerFinalAmount?: number;
  invoiceId?: string;
  invoiceNumber?: string;
  invoiceStatus?: string;
};

export type PaymentTrackerResponse = {
  teamId: string;
  cycleStart: string;
  cycleEnd: string;
  items: PaymentTrackerRow[];
};

export async function getDashboardPayments(
  teamId: string,
  weekStart: string,
): Promise<PaymentTrackerResponse> {
  const params = new URLSearchParams({ weekStart });
  const res = await fetch(apiUrl(`teams/${teamId}/dashboard/payments?${params.toString()}`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) await throwApiError(res, "Failed to load payment tracker");
  return (await res.json()) as PaymentTrackerResponse;
}

export type UserBillingProfile = {
  phone?: string;
  billingAddress?: string;
  billingIdentifier?: string;
  billingSocial?: string;
  signatureUrl?: string;
  paymentMethod?: string;
  walletAsset?: string;
  walletNetwork?: string;
  walletAddress?: string;
};

export async function getMyBillingProfile(): Promise<UserBillingProfile> {
  const res = await fetch(apiUrl("me/billing-profile"), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load billing profile");
  return (await res.json()) as UserBillingProfile;
}

export async function patchMyBillingProfile(payload: UserBillingProfile): Promise<UserBillingProfile> {
  const res = await fetch(apiUrl("me/billing-profile"), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to save billing profile");
  if (res.status === 204) return {} as UserBillingProfile;
  return (await res.json()) as UserBillingProfile;
}

export type TeamBillingProfile = {
  name: string;
  billingAddress?: string;
  licenseNumber?: string;
};

export async function getTeamBillingProfile(teamId: string): Promise<TeamBillingProfile> {
  const res = await fetch(apiUrl(`teams/${teamId}/billing-profile`), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load team billing profile");
  return (await res.json()) as TeamBillingProfile;
}

export async function patchTeamBillingProfile(
  teamId: string,
  payload: { billingAddress?: string; licenseNumber?: string },
): Promise<TeamBillingProfile> {
  const res = await fetch(apiUrl(`teams/${teamId}/billing-profile`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to save team billing profile");
  if (res.status === 204) return { name: "" };
  return (await res.json()) as TeamBillingProfile;
}

export async function patchProjectLead(slug: string, leadId: string | null): Promise<unknown> {
  const res = await fetch(apiUrl(`projects/${encodeURIComponent(slug)}/lead`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ leadId }),
  });
  if (!res.ok) await throwApiError(res, "Failed to update project lead");
  return res.json();
}

// ─── Wave 3: Leave + Scorecards ───────────────────────────────────────

export type LeaveType = "sick" | "vacation" | "personal" | "other";
export type LeaveStatus = "requested" | "approved" | "denied" | "cancelled";

export type UserLeave = {
  id: string;
  teamId: string;
  userId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  status: LeaveStatus;
  reason?: string;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export async function listMyLeave(teamId?: string): Promise<UserLeave[]> {
  const url = teamId ? `me/leave?teamId=${encodeURIComponent(teamId)}` : "me/leave";
  const res = await fetch(apiUrl(url), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load leave");
  const data = (await res.json()) as { items?: UserLeave[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function listTeamLeave(teamId: string): Promise<UserLeave[]> {
  const res = await fetch(apiUrl(`teams/${teamId}/leave`), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load team leave");
  const data = (await res.json()) as { items?: UserLeave[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function createMyLeave(payload: {
  teamId?: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<UserLeave> {
  const res = await fetch(apiUrl("me/leave"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to create leave request");
  return (await res.json()) as UserLeave;
}

export async function cancelMyLeave(id: string): Promise<UserLeave> {
  const res = await fetch(apiUrl(`me/leave/${encodeURIComponent(id)}`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "cancelled" }),
  });
  if (!res.ok) await throwApiError(res, "Failed to cancel leave");
  return (await res.json()) as UserLeave;
}

export async function decideLeave(
  teamId: string,
  id: string,
  status: "approved" | "denied",
): Promise<UserLeave> {
  const res = await fetch(apiUrl(`teams/${teamId}/leave/${encodeURIComponent(id)}/decision`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) await throwApiError(res, "Failed to update leave decision");
  return (await res.json()) as UserLeave;
}

export type ScorecardRow = {
  userId: string;
  name: string;
  email: string;
  serviceTier?: string;
  dialogPct: number;
  taskPct: number;
  qualityScore: number;
  impactScore: number;
  commScore: number;
  finalScore: number;
  interpretation: string;
  recommendedAction: string;
  scoredTaskCount: number;
};

export async function patchScorecardComm(
  teamId: string,
  userId: string,
  weekStart: string,
  score: number,
): Promise<{ score: number }> {
  const res = await fetch(apiUrl(`teams/${teamId}/dashboard/scorecards/${encodeURIComponent(userId)}/comm`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ weekStart, score }),
  });
  if (!res.ok) await throwApiError(res, "Failed to update comm score");
  return (await res.json()) as { score: number };
}

export async function getDashboardScorecards(
  teamId: string,
  weekStart: string,
): Promise<ScorecardRow[]> {
  const params = new URLSearchParams({ weekStart });
  const res = await fetch(apiUrl(`teams/${teamId}/dashboard/scorecards?${params.toString()}`), {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) await throwApiError(res, "Failed to load scorecards");
  const data = (await res.json()) as { items?: ScorecardRow[] };
  return Array.isArray(data.items) ? data.items : [];
}

// ─── Wave 4: Risk + Tools + Contracts ─────────────────────────────────

export type RiskCategory =
  | "performance"
  | "budget"
  | "compliance"
  | "contract"
  | "legal"
  | "other";

export type RiskSeverity = "low" | "medium" | "high" | "critical";
export type RiskStatus = "open" | "monitoring" | "resolved" | "escalated";

export type RiskLog = {
  id: string;
  teamId: string;
  entityType: string;
  entityId: string;
  entityLabel?: string;
  category: RiskCategory;
  severity: RiskSeverity;
  issue: string;
  evidence?: string;
  actionRequired?: string;
  ownerUserId?: string;
  dueDate?: string;
  status: RiskStatus;
  resolutionNotes?: string;
  raisedById: string;
  createdAt: string;
  updatedAt: string;
};

export async function listRiskLogs(teamId: string): Promise<RiskLog[]> {
  const res = await fetch(apiUrl(`teams/${teamId}/risks`), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load risks");
  const data = (await res.json()) as { items?: RiskLog[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function createRiskLog(teamId: string, payload: Partial<RiskLog>): Promise<RiskLog> {
  const res = await fetch(apiUrl(`teams/${teamId}/risks`), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to create risk");
  return (await res.json()) as RiskLog;
}

export async function patchRiskLog(teamId: string, id: string, payload: Partial<RiskLog>): Promise<RiskLog> {
  const res = await fetch(apiUrl(`teams/${teamId}/risks/${id}`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to update risk");
  if (res.status === 204) return {} as RiskLog;
  return (await res.json()) as RiskLog;
}

export async function deleteRiskLog(teamId: string, id: string): Promise<void> {
  const res = await fetch(apiUrl(`teams/${teamId}/risks/${id}`), {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) await throwApiError(res, "Failed to delete risk");
}

export type ToolUsageRating = "daily" | "weekly" | "rarely" | "unused";
export type ToolRecommendedAction = "keep" | "review" | "cancel";

export type ToolSubscription = {
  id: string;
  teamId: string;
  name: string;
  category?: string;
  monthlyCost: number;
  currencyCode: string;
  seats: number;
  projects?: string;
  businessJustification?: string;
  renewalDate?: string;
  usageRating?: ToolUsageRating;
  recommendedAction?: ToolRecommendedAction;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
};

export async function listToolSubscriptions(teamId: string): Promise<ToolSubscription[]> {
  const res = await fetch(apiUrl(`teams/${teamId}/tools`), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load tools");
  const data = (await res.json()) as { items?: ToolSubscription[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function createToolSubscription(
  teamId: string,
  payload: Partial<ToolSubscription>,
): Promise<ToolSubscription> {
  const res = await fetch(apiUrl(`teams/${teamId}/tools`), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to create tool entry");
  return (await res.json()) as ToolSubscription;
}

export async function patchToolSubscription(
  teamId: string,
  id: string,
  payload: Partial<ToolSubscription>,
): Promise<ToolSubscription> {
  const res = await fetch(apiUrl(`teams/${teamId}/tools/${id}`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to update tool");
  if (res.status === 204) return {} as ToolSubscription;
  return (await res.json()) as ToolSubscription;
}

export async function deleteToolSubscription(teamId: string, id: string): Promise<void> {
  const res = await fetch(apiUrl(`teams/${teamId}/tools/${id}`), {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) await throwApiError(res, "Failed to archive tool");
}

export type ContractRecord = {
  id: string;
  teamId: string;
  userId: string;
  contractType: string;
  startDate: string;
  endDate?: string;
  noticePeriodDays: number;
  scopeOfWork?: string;
  paymentTerms?: string;
  dialogRequirement?: string;
  complianceNotes?: string;
  status: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export async function listContracts(teamId: string): Promise<ContractRecord[]> {
  const res = await fetch(apiUrl(`teams/${teamId}/contracts`), { credentials: "include", cache: "no-store" });
  if (!res.ok) await throwApiError(res, "Failed to load contracts");
  const data = (await res.json()) as { items?: ContractRecord[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function createContract(teamId: string, payload: Partial<ContractRecord>): Promise<ContractRecord> {
  const res = await fetch(apiUrl(`teams/${teamId}/contracts`), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to create contract");
  return (await res.json()) as ContractRecord;
}

export async function patchContract(
  teamId: string,
  id: string,
  payload: Partial<ContractRecord>,
): Promise<ContractRecord> {
  const res = await fetch(apiUrl(`teams/${teamId}/contracts/${id}`), {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await throwApiError(res, "Failed to update contract");
  if (res.status === 204) return {} as ContractRecord;
  return (await res.json()) as ContractRecord;
}

export async function deleteContract(teamId: string, id: string): Promise<void> {
  const res = await fetch(apiUrl(`teams/${teamId}/contracts/${id}`), {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) await throwApiError(res, "Failed to delete contract");
}

// complianceStatusForRatio mirrors handlers.dashboardComplianceStatus.
// Kept in sync manually; see backend/internal/handlers/dashboard_compliance.go.
export function complianceStatusForRatio(ratio: number | undefined | null): "compliant" | "at_risk" | "breach" {
  const pct = (ratio ?? 0) * 100;
  if (pct >= 90) return "compliant";
  if (pct >= 75) return "at_risk";
  return "breach";
}
