import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { addDays, addWeeks, format, startOfWeek, subWeeks } from "date-fns";
import { ChevronDown, ChevronRight, ExternalLink, FilterX, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  timeTrackingApi,
  type ReflectionReviewQueueItem,
  type SessionReviewStatus,
  type TeamCompensationSettings,
  type TeamManageRole,
  type TeamMember,
  type TeamWeeklyCompensation,
  type TeamWeeklyReportHistoryItem,
  type TeamWeeklyReportResponse,
  type TeamWorkMode,
} from "@/lib/api/time-tracking";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const REVIEW_PAGE_SIZE = 20;

const getWeekStart = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
const hours = (v?: number) => `${(v || 0).toFixed(2)}h`;
const money = (c: string, v?: number) => `${c} ${(v || 0).toFixed(2)}`;
const roleLabel = (r: string) => (r || "member").replace(/_/g, " ");

function formatDurationHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600).toString().padStart(2, "0");
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(safe % 60).toString().padStart(2, "0");
  return `${h}:${m}:${s}`;
}

export default function TeamActivityFeed() {
  const { teamId } = useParams<{ teamId: string }>();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const targetId = teamId || profile?.team?.id;
  const [tab, setTab] = useState("review");

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});
  const [overrideSaving, setOverrideSaving] = useState<string | null>(null);

  const [reviewScope, setReviewScope] = useState<"needs_review" | "all">("needs_review");
  const [reviewOffset, setReviewOffset] = useState(0);
  const [reviewItems, setReviewItems] = useState<ReflectionReviewQueueItem[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewActioning, setReviewActioning] = useState<string | null>(null);
  const [hardBlock, setHardBlock] = useState<Record<string, boolean>>({});

  const [weekStart, setWeekStart] = useState(getWeekStart(new Date()));
  const [comp, setComp] = useState<TeamWeeklyCompensation | null>(null);
  const [compLoading, setCompLoading] = useState(false);

  const [settings, setSettings] = useState<TeamCompensationSettings | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({
    partTimeTargetHours: "26",
    fullTimeTargetHours: "72",
    partTimeBasePayout: "1500",
    fullTimeBasePayout: "3000",
    currencyCode: "USD",
    videoBonusCapSeconds: "3600",
  });
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const [reportWeek, setReportWeek] = useState(getWeekStart(new Date()));
  const [report, setReport] = useState<TeamWeeklyReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [history, setHistory] = useState<TeamWeeklyReportHistoryItem[]>([]);
  const [memberOpen, setMemberOpen] = useState<Record<string, boolean>>({});
  const [workSearch, setWorkSearch] = useState("");
  const [workModeFilter, setWorkModeFilter] = useState<"all" | TeamWorkMode | "unset">("all");
  const [reportSearch, setReportSearch] = useState("");
  const [reportProjectFilter, setReportProjectFilter] = useState("all");
  const [reportStatusFilter, setReportStatusFilter] = useState<"all" | "eligible" | "excluded_work_mode_unset">("all");
  const [reportMeetingFilter, setReportMeetingFilter] = useState<"all" | "with_internal" | "with_external" | "with_any">("all");
  const [reportHoursFilter, setReportHoursFilter] = useState<"with_hours" | "all" | "without_hours">("with_hours");

  const myRole = useMemo(() => {
    const me = members.find((m) => m.userId === profile?.id);
    return (me?.role || "").toLowerCase();
  }, [members, profile?.id]);
  const canManage = useMemo(() => profile?.isSuperAdmin || myRole === "owner" || myRole === "admin", [profile?.isSuperAdmin, myRole]);
  const canManageRoles = myRole === "owner";

  const loadMembers = useCallback(async () => {
    if (!targetId) return;
    setMembersLoading(true);
    try {
      const data = await timeTrackingApi.getTeamMembers(targetId);
      setMembers(data || []);
      const drafts: Record<string, string> = {};
      (data || []).forEach((m) => (drafts[m.userId] = typeof m.basePayoutOverride === "number" ? String(m.basePayoutOverride) : ""));
      setOverrideDrafts(drafts);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load members");
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [targetId]);

  const loadReviewQueue = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReviewLoading(true);
    try {
      const data = await timeTrackingApi.getReflectionReviewQueue(targetId, { scope: reviewScope, limit: REVIEW_PAGE_SIZE, offset: reviewOffset });
      setReviewItems(data.items || []);
      setReviewTotal(data.total || 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load review queue");
      setReviewItems([]);
      setReviewTotal(0);
    } finally {
      setReviewLoading(false);
    }
  }, [targetId, canManage, reviewScope, reviewOffset]);

  const loadComp = useCallback(async () => {
    if (!targetId || !canManage) return;
    setCompLoading(true);
    try {
      setComp(await timeTrackingApi.getWeeklyCompensation(targetId, weekStart));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load compensation");
      setComp(null);
    } finally {
      setCompLoading(false);
    }
  }, [targetId, canManage, weekStart]);

  const loadSettings = useCallback(async () => {
    if (!targetId || !canManage) return;
    setSettingsLoading(true);
    try {
      const s = await timeTrackingApi.getCompensationSettings(targetId);
      setSettings(s);
      setSettingsDraft({
        partTimeTargetHours: String(s.partTimeTargetHours),
        fullTimeTargetHours: String(s.fullTimeTargetHours),
        partTimeBasePayout: String(s.partTimeBasePayout),
        fullTimeBasePayout: String(s.fullTimeBasePayout),
        currencyCode: s.currencyCode,
        videoBonusCapSeconds: String(s.videoBonusCapSeconds),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setSettingsLoading(false);
    }
  }, [targetId, canManage]);

  const loadReport = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReportLoading(true);
    try {
      const data = await timeTrackingApi.getWeeklyReport(targetId, reportWeek);
      setReport(data);
      setMemberOpen((prev) => {
        const next = { ...prev };
        (data.members || []).forEach((member) => {
          if (typeof next[member.userId] !== "boolean") next[member.userId] = false;
        });
        return next;
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load weekly report");
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  }, [targetId, canManage, reportWeek]);

  const loadHistory = useCallback(async () => {
    if (!targetId || !canManage) return;
    try {
      const data = await timeTrackingApi.getWeeklyReportHistory(targetId, 104);
      setHistory(data.items || []);
    } catch {
      setHistory([]);
    }
  }, [targetId, canManage]);

  useEffect(() => { loadMembers(); }, [loadMembers]);
  useEffect(() => { loadReviewQueue(); }, [loadReviewQueue]);
  useEffect(() => { loadComp(); }, [loadComp]);
  useEffect(() => { loadSettings(); loadHistory(); }, [loadSettings, loadHistory]);
  useEffect(() => { loadReport(); }, [loadReport]);

  const noAccess = !membersLoading && !canManage;
  const reviewStart = reviewTotal === 0 ? 0 : reviewOffset + 1;
  const reviewEnd = Math.min(reviewOffset + REVIEW_PAGE_SIZE, reviewTotal);
  const workSearchTerm = workSearch.trim().toLowerCase();
  const reportSearchTerm = reportSearch.trim().toLowerCase();

  const filteredWorkMembers = useMemo(() => {
    return members.filter((m) => {
      if (workModeFilter === "unset" && m.workMode) return false;
      if (workModeFilter !== "all" && workModeFilter !== "unset" && m.workMode !== workModeFilter) return false;
      if (!workSearchTerm) return true;
      const haystack = `${m.name} ${m.email} ${m.role}`.toLowerCase();
      return haystack.includes(workSearchTerm);
    });
  }, [members, workModeFilter, workSearchTerm]);

  const reportWeekOptions = useMemo(() => {
    const set = new Set<string>([reportWeek]);
    history.forEach((h) => set.add(h.weekStart));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [history, reportWeek]);

  const availableReportProjects = useMemo(() => {
    if (!report) return [];
    const set = new Set<string>();
    report.members.forEach((member) => {
      member.projectsInvolved.forEach((slug) => {
        const clean = slug.trim();
        if (clean) set.add(clean);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [report]);

  const filteredReportMembers = useMemo(() => {
    if (!report) return [];
    return report.members.filter((member) => {
      if (reportHoursFilter === "with_hours" && member.totalSessionSeconds <= 0) return false;
      if (reportHoursFilter === "without_hours" && member.totalSessionSeconds > 0) return false;
      if (reportStatusFilter !== "all" && member.status !== reportStatusFilter) return false;
      if (reportProjectFilter !== "all" && !member.projectsInvolved.includes(reportProjectFilter)) return false;
      if (reportMeetingFilter === "with_internal" && member.meetings.internalCount === 0) return false;
      if (reportMeetingFilter === "with_external" && member.meetings.externalCount === 0) return false;
      if (reportMeetingFilter === "with_any" && member.meetings.totalCount === 0) return false;
      if (!reportSearchTerm) return true;

      const searchable = [
        member.name,
        member.email,
        member.role,
        ...(member.projectsInvolved || []),
        ...(member.tasksWorkedOn || []).map((task) => `${task.projectSlug || ""} ${task.taskNumber || ""} ${task.taskTitle || ""}`),
        ...(member.tasksCompleted || []).map((task) => `${task.projectSlug || ""} ${task.taskNumber || ""} ${task.taskTitle || ""}`),
        ...(member.meetings.externalMeetingLinks || []),
      ]
        .join(" ")
        .toLowerCase();
      return searchable.includes(reportSearchTerm);
    });
  }, [
    report,
    reportHoursFilter,
    reportStatusFilter,
    reportProjectFilter,
    reportMeetingFilter,
    reportSearchTerm,
  ]);

  const handleReview = async (sessionId: string, status: SessionReviewStatus) => {
    setReviewActioning(sessionId);
    try {
      await timeTrackingApi.reviewSession(sessionId, { status, hardBlock: hardBlock[sessionId] || false });
      toast.success("Review updated");
      await Promise.all([loadReviewQueue(), loadComp(), loadReport()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update review");
    } finally {
      setReviewActioning(null);
    }
  };

  const saveSettings = async () => {
    if (!targetId || !settings) return;
    setSettingsSaving(true);
    try {
      const updated = await timeTrackingApi.updateCompensationSettings(targetId, {
        partTimeTargetHours: Number(settingsDraft.partTimeTargetHours),
        fullTimeTargetHours: Number(settingsDraft.fullTimeTargetHours),
        partTimeBasePayout: Number(settingsDraft.partTimeBasePayout),
        fullTimeBasePayout: Number(settingsDraft.fullTimeBasePayout),
        currencyCode: settingsDraft.currencyCode.trim().toUpperCase(),
        videoBonusCapSeconds: Math.max(0, Math.floor(Number(settingsDraft.videoBonusCapSeconds))),
      });
      setSettings(updated);
      toast.success("Settings updated");
      await Promise.all([loadComp(), loadReport()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update settings");
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveOverride = async (userId: string) => {
    if (!targetId) return;
    const raw = (overrideDrafts[userId] || "").trim();
    const value = raw === "" ? null : Number(raw);
    if (raw !== "" && (!Number.isFinite(value) || (value as number) < 0)) return toast.error("Base payout override must be non-negative");
    setOverrideSaving(userId);
    try {
      const updated = await timeTrackingApi.updateTeamMemberCompensation(targetId, userId, value);
      setMembers((prev) => prev.map((m) => (m.userId === userId ? { ...m, basePayoutOverride: updated.basePayoutOverride } : m)));
      toast.success("Base payout override updated");
      await Promise.all([loadComp(), loadReport()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update base payout override");
    } finally {
      setOverrideSaving(null);
    }
  };

  const shiftWeek = (dir: "prev" | "next", kind: "comp" | "report") => {
    const value = kind === "comp" ? weekStart : reportWeek;
    const base = new Date(`${value}T00:00:00`);
    const next = dir === "prev" ? subWeeks(base, 1) : addWeeks(base, 1);
    (kind === "comp" ? setWeekStart : setReportWeek)(getWeekStart(next));
  };

  const setAllReportCards = (open: boolean) => {
    if (!report) return;
    setMemberOpen((prev) => {
      const next = { ...prev };
      report.members.forEach((member) => {
        next[member.userId] = open;
      });
      return next;
    });
  };

  const clearReportFilters = () => {
    setReportSearch("");
    setReportProjectFilter("all");
    setReportStatusFilter("all");
    setReportMeetingFilter("all");
    setReportHoursFilter("with_hours");
  };

  if (!targetId) return <div className="p-6">No team selected.</div>;

  return (
    <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 space-y-4 print:max-w-none print:p-0 print:text-black">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-semibold">Review & Compensation</h1>
          <p className="text-sm text-muted-foreground">Weekly review, payout, meeting attendance, and export-ready reporting.</p>
        </div>
        <Button variant="outline" asChild><Link to="/activity">Back to Activity Overview</Link></Button>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-2 rounded-lg p-1 sm:grid-cols-4 print:hidden">
          <TabsTrigger value="review" className="h-10">Review Queue</TabsTrigger>
          <TabsTrigger value="work" className="h-10">Work Modes</TabsTrigger>
          <TabsTrigger value="comp" className="h-10">Compensation</TabsTrigger>
          <TabsTrigger value="reports" className="h-10">Weekly Reports</TabsTrigger>
        </TabsList>

        <TabsContent value="review" className="mt-0 min-h-[620px] space-y-4">
          {membersLoading ? <Card><CardHeader><CardTitle>Loading...</CardTitle></CardHeader></Card> : noAccess ? <Card><CardHeader><CardTitle>Access restricted</CardTitle><CardDescription>Owner/admin/super-admin required.</CardDescription></CardHeader></Card> : (
            <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Reflection Review Queue</CardTitle><div className="flex gap-2"><Button size="sm" variant={reviewScope === "needs_review" ? "default" : "outline"} onClick={() => { setReviewOffset(0); setReviewScope("needs_review"); }}>Needs Review</Button><Button size="sm" variant={reviewScope === "all" ? "default" : "outline"} onClick={() => { setReviewOffset(0); setReviewScope("all"); }}>All</Button></div></CardHeader><CardContent className="space-y-2">{reviewLoading ? <div>Loading queue...</div> : reviewItems.map((item) => <div key={item.sessionId} className="border rounded p-3 space-y-2"><div className="flex flex-wrap items-center gap-2 justify-between"><div className="text-sm font-medium">{item.userName} · {item.localDate} · Session {item.sessionNumber}</div><div className="flex items-center gap-2"><Badge variant="secondary">{item.reviewStatus.replace(/_/g, " ")}</Badge><Button size="sm" variant="outline" onClick={() => navigate(`/activity/${item.userId}?date=${item.localDate}`)}>Open Day</Button></div></div><div className="text-xs text-muted-foreground">{formatDurationHMS(item.totalDurationSeconds)} tracked</div><div className="flex flex-wrap items-center gap-2"><label className="text-sm flex items-center gap-2"><Checkbox checked={hardBlock[item.sessionId] || false} onCheckedChange={(v) => setHardBlock((p) => ({ ...p, [item.sessionId]: Boolean(v) }))} />Hard block</label><Button size="sm" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "approved")}>Approve</Button><Button size="sm" variant="outline" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "changes_requested")}>Changes Requested</Button><Button size="sm" variant="outline" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "discussion_required")}>Discussion Required</Button></div></div>)}</CardContent></Card>
          )}
          {!noAccess && <div className="flex items-center justify-between text-sm"><div className="text-muted-foreground">Showing {reviewStart}-{reviewEnd} of {reviewTotal}</div><div className="flex gap-2"><Button size="sm" variant="outline" disabled={reviewOffset === 0} onClick={() => setReviewOffset((v) => Math.max(0, v - REVIEW_PAGE_SIZE))}>Previous</Button><Button size="sm" variant="outline" disabled={reviewOffset + REVIEW_PAGE_SIZE >= reviewTotal} onClick={() => setReviewOffset((v) => v + REVIEW_PAGE_SIZE)}>Next</Button></div></div>}
        </TabsContent>

        <TabsContent value="work" className="mt-0 min-h-[620px] space-y-4">
          {noAccess ? (
            <Card>
              <CardHeader>
                <CardTitle>Access restricted</CardTitle>
              </CardHeader>
            </Card>
          ) : (
            <Card>
              <CardHeader className="space-y-4">
                <div>
                  <CardTitle>Work Modes & Base Payout Overrides</CardTitle>
                  <CardDescription>
                    Clean member controls for role, required-hours mode, and optional per-user weekly payout override.
                  </CardDescription>
                </div>
                <div className="grid gap-3 md:grid-cols-[1fr_220px]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Search member by name, email, or role"
                      value={workSearch}
                      onChange={(e) => setWorkSearch(e.target.value)}
                    />
                  </div>
                  <Select value={workModeFilter} onValueChange={(value) => setWorkModeFilter(value as typeof workModeFilter)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by work mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Work Modes</SelectItem>
                      <SelectItem value="part_time">Part-time (26h)</SelectItem>
                      <SelectItem value="full_time">Full-time (72h)</SelectItem>
                      <SelectItem value="unset">Unset</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-xs text-muted-foreground">
                  Showing {filteredWorkMembers.length} of {members.length} members.
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredWorkMembers.length === 0 ? (
                  <div className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">
                    No members match the current search/filter.
                  </div>
                ) : (
                  filteredWorkMembers.map((m) => (
                    <div key={m.userId} className="rounded-lg border bg-card/30 p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-muted-foreground">{m.email}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{roleLabel(m.role)}</Badge>
                          <Badge variant="secondary">{m.workMode ? m.workMode.replace("_", " ") : "unset"}</Badge>
                        </div>
                      </div>
                      <div className="grid gap-3 md:grid-cols-4">
                        <div className="space-y-1">
                          <Label>Role</Label>
                          {m.role.toLowerCase() === "owner" ? (
                            <div className="h-10 rounded-md border px-3 py-2 text-sm">Owner</div>
                          ) : canManageRoles ? (
                            <Select
                              value={m.role.toLowerCase() === "admin" ? "admin" : "member"}
                              onValueChange={(value) => {
                                void timeTrackingApi
                                  .updateTeamMemberRole(targetId, m.userId, value as TeamManageRole)
                                  .then(() => loadMembers());
                              }}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="member">Member</SelectItem>
                                <SelectItem value="admin">Admin</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <div className="h-10 rounded-md border px-3 py-2 text-sm">{roleLabel(m.role)}</div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label>Work Mode</Label>
                          <Select
                            value={m.workMode || "unset"}
                            onValueChange={(value) => {
                              void timeTrackingApi
                                .updateTeamMemberWorkMode(
                                  targetId,
                                  m.userId,
                                  value === "unset" ? undefined : (value as TeamWorkMode),
                                )
                                .then(() => Promise.all([loadMembers(), loadComp(), loadReport()]));
                            }}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="unset">Unset</SelectItem>
                              <SelectItem value="part_time">Part-time (26h)</SelectItem>
                              <SelectItem value="full_time">Full-time (72h)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label title="Per-user weekly base payout override. Leave blank to use team defaults.">
                            Base Payout Override
                          </Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={overrideDrafts[m.userId] ?? ""}
                            onChange={(e) => setOverrideDrafts((p) => ({ ...p, [m.userId]: e.target.value }))}
                            placeholder="Use team default"
                          />
                        </div>
                        <div className="flex items-end">
                          <Button
                            className="w-full"
                            size="sm"
                            variant="outline"
                            disabled={overrideSaving === m.userId}
                            onClick={() => saveOverride(m.userId)}
                          >
                            {overrideSaving === m.userId ? "Saving..." : "Save Override"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="comp" className="mt-0 min-h-[620px] space-y-4">
          {noAccess ? <Card><CardHeader><CardTitle>Access restricted</CardTitle></CardHeader></Card> : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Compensation Settings</CardTitle>
                  <CardDescription>
                    Configure targets, base payouts, currency, and video bonus cap.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {settingsLoading ? (
                    <div>Loading settings...</div>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-3">
                        <Label>Part-time Target Hours</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.25"
                          value={settingsDraft.partTimeTargetHours}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, partTimeTargetHours: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">Required weekly hours for part-time members.</p>
                        <Label>Full-time Target Hours</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.25"
                          value={settingsDraft.fullTimeTargetHours}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, fullTimeTargetHours: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">Required weekly hours for full-time members.</p>
                        <Label>Part-time Base Payout</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={settingsDraft.partTimeBasePayout}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, partTimeBasePayout: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">Default weekly base payout for part-time members.</p>
                        <Label>Full-time Base Payout</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={settingsDraft.fullTimeBasePayout}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, fullTimeBasePayout: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">Default weekly base payout for full-time members.</p>
                      </div>
                      <div className="space-y-3">
                        <Label>Currency Code</Label>
                        <Input
                          value={settingsDraft.currencyCode}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, currencyCode: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">
                          Use 3-letter ISO codes, for example USD, EUR, KES.
                        </p>
                        <Label>Video Bonus Cap (seconds per approved session)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={settingsDraft.videoBonusCapSeconds}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, videoBonusCapSeconds: e.target.value }))
                          }
                        />
                        <p className="text-xs text-muted-foreground">
                          Maximum video duration counted as compensation bonus for a single session.
                        </p>
                        <div className="pt-2">
                          <Button onClick={saveSettings} disabled={settingsSaving}>
                            {settingsSaving ? "Saving..." : "Save Settings"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Weekly Compensation</CardTitle><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => shiftWeek("prev", "comp")}>Previous</Button><Button size="sm" variant="outline" onClick={() => shiftWeek("next", "comp")}>Next</Button></div></CardHeader><CardContent className="space-y-2"><div className="text-sm text-muted-foreground">Week {weekStart} to {format(addDays(new Date(`${weekStart}T00:00:00`), 6), "yyyy-MM-dd")}</div>{compLoading ? <div>Loading...</div> : !comp ? <div>No data.</div> : <><div className="grid gap-2 md:grid-cols-4"><Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Eligible</div><div className="text-xl font-semibold">{comp.summary.eligibleUsers}</div></CardContent></Card><Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Compensated</div><div className="text-xl font-semibold">{comp.summary.totalCompensatedHours.toFixed(2)}h</div></CardContent></Card><Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Video Bonus</div><div className="text-xl font-semibold">{comp.summary.totalApprovedVideoBonusHours.toFixed(2)}h</div></CardContent></Card><Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Probable Payout</div><div className="text-xl font-semibold">{money(comp.summary.currencyCode, comp.summary.totalProbablePayout)}</div></CardContent></Card></div><div className="space-y-2">{comp.members.map((m) => <div key={m.userId} className="border rounded p-3 flex flex-wrap items-center gap-3 justify-between"><div><div className="font-medium">{m.name}</div><div className="text-xs text-muted-foreground">{m.email} · {roleLabel(m.role)}</div></div>{m.status === "eligible" ? <div className="text-sm flex flex-wrap items-center gap-2"><Badge>{m.workMode?.replace("_", " ")}</Badge><span>Target {hours(m.targetHours)}</span><span>Session {hours(m.approvedSessionHours)}</span><span>Video {hours(m.approvedVideoBonusHours)}</span><span>Compensated {hours(m.compensatedHours)}</span><span>Payout {money(m.currencyCode, m.probablePayout)}</span></div> : <Badge variant="secondary">Excluded</Badge>}</div>)}</div></>}</CardContent></Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="reports" className="mt-0 min-h-[620px] space-y-4">
          {noAccess ? <Card><CardHeader><CardTitle>Access restricted</CardTitle></CardHeader></Card> : <>
            <Card className="print:hidden">
              <CardHeader className="space-y-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <CardTitle>Weekly Reports</CardTitle>
                    <CardDescription>Users are collapsed by default. Filter first, then expand what you need.</CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => shiftWeek("prev", "report")}>Previous</Button>
                    <Button size="sm" variant="outline" onClick={() => shiftWeek("next", "report")}>Next</Button>
                    <Button size="sm" variant="outline" onClick={() => setAllReportCards(true)}>Expand All</Button>
                    <Button size="sm" variant="outline" onClick={() => setAllReportCards(false)}>Collapse All</Button>
                    <Button size="sm" variant="outline" onClick={() => window.open(timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "pdf"), "_blank")}>Export PDF</Button>
                    <Button size="sm" variant="outline" onClick={() => window.open(timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "csv"), "_blank")}>Export CSV</Button>
                    <Button size="sm" onClick={() => window.print()}>Print</Button>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                  <div className="space-y-1">
                    <Label>Week</Label>
                    <Select value={reportWeek} onValueChange={setReportWeek}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {reportWeekOptions.map((week) => <SelectItem key={week} value={week}>{week}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1 xl:col-span-2">
                    <Label>Search</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        className="pl-9"
                        placeholder="Name, email, project, task title, or meeting link"
                        value={reportSearch}
                        onChange={(e) => setReportSearch(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Project</Label>
                    <Select value={reportProjectFilter} onValueChange={setReportProjectFilter}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Projects</SelectItem>
                        {availableReportProjects.map((slug) => <SelectItem key={slug} value={slug}>{slug}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Status / Meetings / Hours</Label>
                    <div className="grid gap-2">
                      <Select value={reportHoursFilter} onValueChange={(value) => setReportHoursFilter(value as typeof reportHoursFilter)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="with_hours">With Worked Hours (Default)</SelectItem>
                          <SelectItem value="all">All Hours States</SelectItem>
                          <SelectItem value="without_hours">Without Worked Hours</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select value={reportStatusFilter} onValueChange={(value) => setReportStatusFilter(value as typeof reportStatusFilter)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Statuses</SelectItem>
                          <SelectItem value="eligible">Eligible</SelectItem>
                          <SelectItem value="excluded_work_mode_unset">Excluded</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select value={reportMeetingFilter} onValueChange={(value) => setReportMeetingFilter(value as typeof reportMeetingFilter)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Meetings</SelectItem>
                          <SelectItem value="with_internal">With Internal</SelectItem>
                          <SelectItem value="with_external">With External</SelectItem>
                          <SelectItem value="with_any">With Any Meeting</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Showing {filteredReportMembers.length} of {report?.members.length || 0} members.</span>
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={clearReportFilters}>
                    <FilterX className="mr-1 h-3.5 w-3.5" />
                    Clear filters
                  </Button>
                </div>
              </CardHeader>
            </Card>
            {reportLoading ? <div>Loading weekly report...</div> : !report ? <Card><CardHeader><CardTitle>No report data</CardTitle></CardHeader></Card> : <>
              <Card>
                <CardHeader>
                  <CardTitle>{report.weekStart} - {report.weekEnd}</CardTitle>
                  <CardDescription>{report.timezone} · Generated {format(new Date(report.generatedAt), "yyyy-MM-dd HH:mm")}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Members</div>
                    <div className="text-lg font-semibold">{report.summary.memberCount}</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Compensated Hours</div>
                    <div className="text-lg font-semibold">{report.summary.totalCompensatedHours.toFixed(2)}h</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Probable Payout</div>
                    <div className="text-lg font-semibold">{money(report.summary.currencyCode, report.summary.totalProbablePayout)}</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">External Meetings</div>
                    <div className="text-lg font-semibold">{report.summary.externalMeetings}</div>
                  </div>
                </CardContent>
              </Card>
              <div className="space-y-2">
                {filteredReportMembers.map((m) => (
                  <Card key={m.userId} className="print:break-before-page print:border-black">
                    <CardHeader>
                      <CardTitle className="text-lg">{m.name}</CardTitle>
                      <CardDescription>{m.email} · {roleLabel(m.role)}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <Collapsible
                        open={memberOpen[m.userId] ?? false}
                        onOpenChange={(open) => setMemberOpen((prev) => ({ ...prev, [m.userId]: open }))}
                      >
                        <div className="print:hidden mb-2">
                          <CollapsibleTrigger asChild>
                            <Button size="sm" variant="outline" className="gap-1">
                              {(memberOpen[m.userId] ?? false) ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                              {(memberOpen[m.userId] ?? false) ? "Hide details" : "Show details"}
                            </Button>
                          </CollapsibleTrigger>
                        </div>
                        <CollapsibleContent className="space-y-3">
                      <div className="text-sm flex flex-wrap gap-2 items-center">
                        <Badge variant={m.status === "eligible" ? "default" : "secondary"}>{m.status.replace(/_/g, " ")}</Badge>
                        <span>Sessions {m.sessionsTotal}</span>
                        <span>Approved {m.sessionsApproved}</span>
                        <span>Not Approved {m.sessionsNotApproved}</span>
                        <span>Session Hours {m.totalSessionHours.toFixed(2)}</span>
                        <span>Video Bonus {m.approvedVideoBonusHours.toFixed(2)}h</span>
                        <span>Compensated {m.compensatedHours.toFixed(2)}h</span>
                        <span>Payout {money(m.currencyCode, m.probablePayout)}</span>
                      </div>

                      <div className="grid gap-2 md:grid-cols-2">
                        <div className="text-sm border rounded p-2">
                          <div className="font-medium mb-1">Projects Involved</div>
                          <div className="flex flex-wrap gap-2">
                            {m.projectsInvolved.length === 0 ? (
                              <span className="text-muted-foreground">None</span>
                            ) : (
                              m.projectsInvolved.map((slug) => (
                                <a
                                  key={slug}
                                  href={`/projects/${encodeURIComponent(slug)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Open project ${slug}`}
                                  className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs hover:bg-muted"
                                >
                                  {slug}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ))
                            )}
                          </div>
                        </div>
                        <div className="text-sm border rounded p-2 space-y-1">
                          <div className="font-medium">Meetings Attended</div>
                          <div>
                            Internal: {m.meetings.internalCount} ({hours(m.meetings.internalDurationSeconds / 3600)})
                          </div>
                          <div>External: {m.meetings.externalCount}</div>
                          <div className="max-h-28 overflow-auto text-xs space-y-1">
                            {(m.meetings.internalItems || []).map((item) => (
                              <div key={item.callId} className="border rounded p-1">
                                {item.meetingCode ? (
                                  <a
                                    href={`/calls/${encodeURIComponent(item.meetingCode)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Open internal meeting ${item.meetingCode}`}
                                    className="inline-flex items-center gap-1 hover:underline"
                                  >
                                    {item.meetingCode}
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="text-muted-foreground">No meeting code</span>
                                )}
                                <div className="text-muted-foreground">{item.title || "Untitled call"}</div>
                              </div>
                            ))}
                            {m.meetings.externalMeetingLinks.map((link) => (
                              <a
                                key={link}
                                href={link}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Open external meeting link ${link}`}
                                className="inline-flex items-center gap-1 break-all hover:underline"
                              >
                                {link}
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-2 md:grid-cols-2">
                        <div className="border rounded p-2">
                          <div className="text-sm font-medium mb-1">Tasks Worked On ({m.tasksWorkedOn.length})</div>
                          <div className="max-h-40 overflow-auto space-y-1 text-xs">
                            {m.tasksWorkedOn.length === 0 ? (
                              <div className="text-muted-foreground">No tasks linked.</div>
                            ) : (
                              m.tasksWorkedOn.map((task, idx) => (
                                <div key={`${task.taskId}-${idx}`} className="border rounded p-1">
                                  <a
                                    href={`/tasks/${encodeURIComponent(task.projectSlug || "project")}/${task.taskNumber || 0}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Open task ${task.projectSlug || "project"} #${task.taskNumber || 0}`}
                                    className="inline-flex items-center gap-1 hover:underline"
                                  >
                                    {task.projectSlug || "project"} #{task.taskNumber || 0}
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                  <div>{task.taskTitle || "Untitled"}</div>
                                  <div className="text-muted-foreground">{task.state || "unknown"} · {task.progress}%</div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="border rounded p-2">
                          <div className="text-sm font-medium mb-1">Tasks Completed ({m.tasksCompleted.length})</div>
                          <div className="max-h-40 overflow-auto space-y-1 text-xs">
                            {m.tasksCompleted.length === 0 ? (
                              <div className="text-muted-foreground">No completed tasks this week.</div>
                            ) : (
                              m.tasksCompleted.map((task, idx) => (
                                <div key={`${task.taskId}-done-${idx}`} className="border rounded p-1">
                                  <a
                                    href={`/tasks/${encodeURIComponent(task.projectSlug || "project")}/${task.taskNumber || 0}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Open task ${task.projectSlug || "project"} #${task.taskNumber || 0}`}
                                    className="inline-flex items-center gap-1 hover:underline"
                                  >
                                    {task.projectSlug || "project"} #{task.taskNumber || 0}
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                  <div>{task.taskTitle || "Untitled"}</div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="border rounded p-2">
                        <div className="text-sm font-medium mb-2">Session Timeline ({m.sessionDetails.length})</div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="text-left border-b">
                                <th className="py-1 pr-2">Date</th>
                                <th className="py-1 pr-2">Session</th>
                                <th className="py-1 pr-2">Status</th>
                                <th className="py-1 pr-2">Tracked</th>
                                <th className="py-1 pr-2">Approved Cap</th>
                                <th className="py-1 pr-2">Video Bonus</th>
                                <th className="py-1 pr-2">Links</th>
                              </tr>
                            </thead>
                            <tbody>
                              {m.sessionDetails.map((s) => (
                                <tr key={s.sessionId} className="border-b align-top">
                                  <td className="py-1 pr-2">
                                    <a
                                      href={`/activity/${m.userId}?date=${s.localDate}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`Open ${m.name}'s activity for ${s.localDate}`}
                                      className="inline-flex items-center gap-1 hover:underline"
                                    >
                                      {s.localDate}
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </td>
                                  <td className="py-1 pr-2">{s.sessionNumber}</td>
                                  <td className="py-1 pr-2">{s.reviewStatus}</td>
                                  <td className="py-1 pr-2">{formatDurationHMS(s.durationSeconds)}</td>
                                  <td className="py-1 pr-2">{formatDurationHMS(s.approvedCappedSeconds)}</td>
                                  <td className="py-1 pr-2">{formatDurationHMS(s.videoBonusSeconds)}</td>
                                  <td className="py-1 pr-2 break-all space-y-1">
                                    {s.videoId && s.videoProjectSlug ? (
                                      <a
                                        href={`/projects/${encodeURIComponent(s.videoProjectSlug)}/${encodeURIComponent(s.videoId)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={`Open video ${s.videoId}`}
                                        className="inline-flex items-center gap-1 hover:underline"
                                      >
                                        Video
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    ) : (
                                      <div className="text-muted-foreground">No video</div>
                                    )}
                                    {s.meetingLink && (
                                      <div>
                                        <a
                                          href={s.meetingLink}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title={`Open meeting link ${s.meetingLink}`}
                                          className="inline-flex items-center gap-1 hover:underline"
                                        >
                                          Meeting
                                          <ExternalLink className="h-3 w-3" />
                                        </a>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </CardContent>
                  </Card>
                ))}
                {filteredReportMembers.length === 0 && (
                  <Card>
                    <CardContent className="p-6 text-sm text-muted-foreground">
                      No members match the selected report filters.
                    </CardContent>
                  </Card>
                )}
              </div>
            </>}
          </>}
        </TabsContent>
      </Tabs>
    </div>
  );
}


