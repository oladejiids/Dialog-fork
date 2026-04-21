import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { addDays, addWeeks, format, startOfWeek, subWeeks } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  timeTrackingApi,
  type ReflectionReviewQueueItem,
  type SessionReviewStatus,
  type TeamCompensationSettings,
  type TeamInvoiceItem,
  type TeamMember,
  type TeamProjectDeliverable,
  type TeamServiceTier,
  type TeamWeeklyCompensation,
  type TeamWeeklyReportResponse,
} from "@/lib/api/time-tracking";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const REVIEW_PAGE_SIZE = 20;
const getWeekStart = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
const tierValues: TeamServiceTier[] = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "PROJECT"];
const normalizeSearch = (value: string) => value.trim().toLowerCase();

type DecisionDraft = { amount: string; reason: string };

export default function TeamActivityFeed() {
  const { teamId } = useParams<{ teamId: string }>();
  const { profile } = useAuth();
  const targetId = teamId || profile?.team?.id;

  const [tab, setTab] = useState("review");
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [engagementSearch, setEngagementSearch] = useState("");
  const [memberDrafts, setMemberDrafts] = useState<Record<string, { tier: string; rate: string; paySchedule: string }>>({});
  const [memberSaving, setMemberSaving] = useState<string | null>(null);

  const [reviewScope, setReviewScope] = useState<"needs_review" | "all">("needs_review");
  const [reviewOffset, setReviewOffset] = useState(0);
  const [reviewItems, setReviewItems] = useState<ReflectionReviewQueueItem[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewActioning, setReviewActioning] = useState<string | null>(null);

  const [cycleStart, setCycleStart] = useState(getWeekStart(new Date()));
  const [cycleSearch, setCycleSearch] = useState("");
  const [comp, setComp] = useState<TeamWeeklyCompensation | null>(null);
  const [compLoading, setCompLoading] = useState(false);
  const [decisionDrafts, setDecisionDrafts] = useState<Record<string, DecisionDraft>>({});
  const [decisionSaving, setDecisionSaving] = useState<string | null>(null);
  const [approvingCycle, setApprovingCycle] = useState(false);

  const [settings, setSettings] = useState<TeamCompensationSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({});

  const [invoices, setInvoices] = useState<TeamInvoiceItem[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [acceptingInvoiceId, setAcceptingInvoiceId] = useState<string | null>(null);

  const [deliverables, setDeliverables] = useState<TeamProjectDeliverable[]>([]);
  const [deliverablesLoading, setDeliverablesLoading] = useState(false);
  const [deliverableSaving, setDeliverableSaving] = useState(false);
  const [newDeliverable, setNewDeliverable] = useState({ userId: "", title: "", fixedFee: "", status: "pending" });

  const [reportWeek, setReportWeek] = useState(getWeekStart(new Date()));
  const [report, setReport] = useState<TeamWeeklyReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  const myRole = useMemo(() => {
    const me = members.find((m) => m.userId === profile?.id);
    return (me?.role || "").toLowerCase();
  }, [members, profile?.id]);
  const canManage = useMemo(
    () => Boolean(profile?.isSuperAdmin || myRole === "owner" || myRole === "admin"),
    [profile?.isSuperAdmin, myRole],
  );

  const loadMembers = useCallback(async () => {
    if (!targetId) return;
    setMembersLoading(true);
    try {
      const data = await timeTrackingApi.getTeamMembers(targetId, engagementSearch);
      setMembers(data || []);
      const drafts: Record<string, { tier: string; rate: string; paySchedule: string }> = {};
      (data || []).forEach((m) => {
        drafts[m.userId] = {
          tier: m.serviceTier || "",
          rate: typeof m.monthlyRate === "number" ? String(m.monthlyRate) : "",
          paySchedule: m.paySchedule || "biweekly",
        };
      });
      setMemberDrafts(drafts);
      if (!newDeliverable.userId && data?.[0]?.userId) {
        setNewDeliverable((prev) => ({ ...prev, userId: data[0].userId }));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load members");
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [targetId, newDeliverable.userId, engagementSearch]);

  const loadReviewQueue = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReviewLoading(true);
    try {
      const data = await timeTrackingApi.getReflectionReviewQueue(targetId, {
        scope: reviewScope,
        limit: REVIEW_PAGE_SIZE,
        offset: reviewOffset,
      });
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
      const data = await timeTrackingApi.getWeeklyCompensation(targetId, cycleStart, cycleSearch);
      setComp(data);
      const drafts: Record<string, DecisionDraft> = {};
      (data.members || []).forEach((m) => {
        drafts[m.userId] = {
          amount: typeof m.managerFinalAmount === "number" ? String(m.managerFinalAmount) : String(m.managerDefaultAmount),
          reason: m.decisionReason || "",
        };
      });
      setDecisionDrafts(drafts);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load cycle compensation");
      setComp(null);
    } finally {
      setCompLoading(false);
    }
  }, [targetId, cycleStart, canManage, cycleSearch]);

  const loadSettings = useCallback(async () => {
    if (!targetId || !canManage) return;
    setSettingsLoading(true);
    try {
      const data = await timeTrackingApi.getCompensationSettings(targetId);
      setSettings(data);
      setSettingsDraft({
        teamTimezone: data.teamTimezone,
        cycleAmountMode: data.cycleAmountMode,
        cycleAnchorDate: data.cycleAnchorDate,
        currencyCode: data.currencyCode,
        videoBonusCapSeconds: String(data.videoBonusCapSeconds),
        partTimeTargetHours: String(data.partTimeTargetHours),
        fullTimeTargetHours: String(data.fullTimeTargetHours),
        partTimeMinApprovedVideos: String(data.partTimeMinApprovedVideos),
        fullTimeMinApprovedVideos: String(data.fullTimeMinApprovedVideos),
        t1MonthlyRate: String(data.t1MonthlyRate),
        t2MonthlyRate: String(data.t2MonthlyRate),
        t3MonthlyRate: String(data.t3MonthlyRate),
        t4MonthlyRate: String(data.t4MonthlyRate),
        t5MonthlyRate: String(data.t5MonthlyRate),
        t6MonthlyRate: String(data.t6MonthlyRate),
        t7MonthlyRate: String(data.t7MonthlyRate),
        t8MonthlyRate: String(data.t8MonthlyRate),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setSettingsLoading(false);
    }
  }, [targetId, canManage]);

  const loadInvoices = useCallback(async () => {
    if (!targetId) return;
    setInvoicesLoading(true);
    try {
      const data = await timeTrackingApi.listCompensationInvoices(targetId, cycleStart, cycleSearch);
      setInvoices(data.items || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load invoices");
      setInvoices([]);
    } finally {
      setInvoicesLoading(false);
    }
  }, [targetId, cycleStart, cycleSearch]);

  const loadDeliverables = useCallback(async () => {
    if (!targetId || !canManage) return;
    setDeliverablesLoading(true);
    try {
      const data = await timeTrackingApi.listProjectTierDeliverables(targetId, cycleStart);
      setDeliverables(data.items || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load project deliverables");
      setDeliverables([]);
    } finally {
      setDeliverablesLoading(false);
    }
  }, [targetId, canManage, cycleStart]);

  const loadReport = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReportLoading(true);
    try {
      setReport(await timeTrackingApi.getWeeklyReport(targetId, reportWeek));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load report");
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  }, [targetId, canManage, reportWeek]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);
  useEffect(() => {
    void loadReviewQueue();
  }, [loadReviewQueue]);
  useEffect(() => {
    void loadComp();
    void loadInvoices();
    void loadDeliverables();
  }, [loadComp, loadInvoices, loadDeliverables]);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);
  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const memberLookup = useMemo(() => {
    const map = new Map<string, TeamMember>();
    members.forEach((member) => map.set(member.userId, member));
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const query = normalizeSearch(engagementSearch);
    if (!query) return members;
    return members.filter((member) => {
      return [member.name, member.email, member.userId].some((value) =>
        normalizeSearch(value || "").includes(query),
      );
    });
  }, [members, engagementSearch]);

  const filteredCompMembers = useMemo(() => {
    if (!comp) return [];
    const query = normalizeSearch(cycleSearch);
    if (!query) return comp.members || [];
    return (comp.members || []).filter((member) =>
      [member.name, member.email, member.userId].some((value) =>
        normalizeSearch(value || "").includes(query),
      ),
    );
  }, [comp, cycleSearch]);

  const filteredInvoices = useMemo(() => {
    const query = normalizeSearch(cycleSearch);
    if (!query) return invoices;
    return invoices.filter((item) => {
      const invoice = item.invoice;
      const member = memberLookup.get(invoice.userId);
      return [invoice.id, invoice.userId, member?.name || "", member?.email || ""]
        .map((value) => normalizeSearch(value))
        .some((value) => value.includes(query));
    });
  }, [invoices, cycleSearch, memberLookup]);

  const handleReview = async (sessionId: string, status: SessionReviewStatus) => {
    setReviewActioning(sessionId);
    try {
      await timeTrackingApi.reviewSession(sessionId, { status });
      toast.success("Review updated");
      await Promise.all([loadReviewQueue(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update review");
    } finally {
      setReviewActioning(null);
    }
  };

  const saveMember = async (m: TeamMember) => {
    if (!targetId) return;
    const draft = memberDrafts[m.userId];
    const monthlyRate = draft?.rate.trim() === "" ? null : Number(draft.rate);
    if (monthlyRate !== null && (!Number.isFinite(monthlyRate) || monthlyRate < 0)) {
      toast.error("Monthly rate must be a non-negative number");
      return;
    }
    setMemberSaving(m.userId);
    try {
      await timeTrackingApi.updateTeamMemberCompensation(targetId, m.userId, {
        serviceTier: draft?.tier ? (draft.tier as TeamServiceTier) : null,
        monthlyRate,
        paySchedule: (draft?.paySchedule || "biweekly") as "biweekly" | "monthly",
        rescopeReason: "Manager update from engagement controls",
        basePayoutOverride: m.basePayoutOverride ?? null,
      });
      toast.success("Member engagement updated");
      await Promise.all([loadMembers(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update member");
    } finally {
      setMemberSaving(null);
    }
  };

  const saveSettings = async () => {
    if (!targetId || !canManage || !settings) return;
    const parseMoney = (key: string) => Number(settingsDraft[key] || "0");
    const parsePositive = (key: string, fallback: number) => {
      const v = Number(settingsDraft[key]);
      return Number.isFinite(v) && v > 0 ? v : fallback;
    };
    const parseNonNegative = (key: string, fallback: number) => {
      const v = Number(settingsDraft[key]);
      return Number.isFinite(v) && v >= 0 ? v : fallback;
    };
    setSettingsSaving(true);
    try {
      await timeTrackingApi.updateCompensationSettings(targetId, {
        teamTimezone: settingsDraft.teamTimezone || settings.teamTimezone,
        cycleAmountMode:
          (settingsDraft.cycleAmountMode as TeamCompensationSettings["cycleAmountMode"]) ||
          settings.cycleAmountMode,
        cycleAnchorDate: settingsDraft.cycleAnchorDate || settings.cycleAnchorDate,
        currencyCode: (settingsDraft.currencyCode || settings.currencyCode).toUpperCase(),
        videoBonusCapSeconds: parseNonNegative("videoBonusCapSeconds", settings.videoBonusCapSeconds),
        partTimeTargetHours: parsePositive("partTimeTargetHours", settings.partTimeTargetHours),
        fullTimeTargetHours: parsePositive("fullTimeTargetHours", settings.fullTimeTargetHours),
        partTimeMinApprovedVideos: parsePositive("partTimeMinApprovedVideos", settings.partTimeMinApprovedVideos),
        fullTimeMinApprovedVideos: parsePositive("fullTimeMinApprovedVideos", settings.fullTimeMinApprovedVideos),
        t1MonthlyRate: parseMoney("t1MonthlyRate"),
        t2MonthlyRate: parseMoney("t2MonthlyRate"),
        t3MonthlyRate: parseMoney("t3MonthlyRate"),
        t4MonthlyRate: parseMoney("t4MonthlyRate"),
        t5MonthlyRate: parseMoney("t5MonthlyRate"),
        t6MonthlyRate: parseMoney("t6MonthlyRate"),
        t7MonthlyRate: parseMoney("t7MonthlyRate"),
        t8MonthlyRate: parseMoney("t8MonthlyRate"),
      });
      toast.success("Compensation settings updated");
      await Promise.all([loadSettings(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveDecision = async (userId: string) => {
    if (!targetId || !canManage) return;
    const draft = decisionDrafts[userId];
    if (!draft) return;
    const amount = draft.amount.trim() === "" ? null : Number(draft.amount);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      toast.error("Final amount must be non-negative");
      return;
    }
    setDecisionSaving(userId);
    try {
      await timeTrackingApi.patchCompensationCycleDecision(targetId, {
        cycleStart,
        userId,
        managerFinalAmount: amount,
        decisionReason: draft.reason || "",
      });
      toast.success("Decision saved");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save decision");
    } finally {
      setDecisionSaving(null);
    }
  };

  const approveCycle = async () => {
    if (!targetId || !canManage) return;
    setApprovingCycle(true);
    try {
      await timeTrackingApi.approveCompensationCycle(targetId, cycleStart);
      toast.success("Cycle approved and invoice drafts generated");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to approve cycle");
    } finally {
      setApprovingCycle(false);
    }
  };

  const acceptInvoice = async (invoiceId: string) => {
    if (!targetId) return;
    setAcceptingInvoiceId(invoiceId);
    try {
      await timeTrackingApi.acceptCompensationInvoice(targetId, invoiceId);
      toast.success("Invoice accepted");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to accept invoice");
    } finally {
      setAcceptingInvoiceId(null);
    }
  };

  const addDeliverable = async () => {
    if (!targetId || !canManage) return;
    const fee = Number(newDeliverable.fixedFee);
    if (!newDeliverable.userId || !newDeliverable.title || !Number.isFinite(fee) || fee < 0) {
      toast.error("User, title, and non-negative fee are required");
      return;
    }
    setDeliverableSaving(true);
    try {
      await timeTrackingApi.upsertProjectTierDeliverable(targetId, {
        userId: newDeliverable.userId,
        cycleStart,
        title: newDeliverable.title,
        fixedFee: fee,
        status: newDeliverable.status as "pending" | "accepted" | "rejected",
      });
      setNewDeliverable((prev) => ({ ...prev, title: "", fixedFee: "" }));
      toast.success("Project deliverable saved");
      await Promise.all([loadDeliverables(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save deliverable");
    } finally {
      setDeliverableSaving(false);
    }
  };

  if (!targetId) return <div className="p-6">No team selected.</div>;

  const reviewStart = reviewTotal === 0 ? 0 : reviewOffset + 1;
  const reviewEnd = Math.min(reviewOffset + REVIEW_PAGE_SIZE, reviewTotal);

  return (
    <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Review & Compensation</h1>
          <p className="text-sm text-muted-foreground">Tiered cycles, manager decisions, invoice acceptance.</p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/activity">Back to Activity Overview</Link>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="review">Review Queue</TabsTrigger>
          <TabsTrigger value="engagements">Engagements</TabsTrigger>
          <TabsTrigger value="cycle">Cycle & Invoices</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>

        <TabsContent value="review" className="space-y-4">
          {!canManage ? (
            <Card><CardHeader><CardTitle>Access restricted</CardTitle></CardHeader></Card>
          ) : (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Reflection Review Queue</CardTitle>
                <div className="flex gap-2">
                  <Button size="sm" variant={reviewScope === "needs_review" ? "default" : "outline"} onClick={() => { setReviewOffset(0); setReviewScope("needs_review"); }}>Needs Review</Button>
                  <Button size="sm" variant={reviewScope === "all" ? "default" : "outline"} onClick={() => { setReviewOffset(0); setReviewScope("all"); }}>All</Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {reviewLoading && <div>Loading queue...</div>}
                {!reviewLoading && reviewItems.length === 0 && <div className="text-sm text-muted-foreground">No review items.</div>}
                {reviewItems.map((item) => (
                  <div key={item.sessionId} className="border rounded p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-sm">{item.userName} · {item.localDate} · Session {item.sessionNumber}</div>
                      <Badge variant="secondary">{item.reviewStatus.replace(/_/g, " ")}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">{Math.round(item.totalDurationSeconds / 60)} minutes tracked</div>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "approved")}>Approve</Button>
                      <Button size="sm" variant="outline" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "changes_requested")}>Changes</Button>
                      <Button size="sm" variant="outline" disabled={reviewActioning === item.sessionId} onClick={() => handleReview(item.sessionId, "discussion_required")}>Discussion</Button>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Showing {reviewStart}-{reviewEnd} of {reviewTotal}</span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={reviewOffset === 0} onClick={() => setReviewOffset((v) => Math.max(0, v - REVIEW_PAGE_SIZE))}>Previous</Button>
                    <Button size="sm" variant="outline" disabled={reviewOffset + REVIEW_PAGE_SIZE >= reviewTotal} onClick={() => setReviewOffset((v) => v + REVIEW_PAGE_SIZE)}>Next</Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="engagements" className="space-y-4">
          {!canManage ? (
            <Card><CardHeader><CardTitle>Access restricted</CardTitle></CardHeader></Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Compensation Settings</CardTitle>
                  <CardDescription>Tier rates, timezone, and cycle amount mode.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {settingsLoading && <div>Loading settings...</div>}
                  {!settingsLoading && (
                    <>
                      <div className="grid gap-2 md:grid-cols-3">
                        <div className="space-y-1">
                          <Label>Timezone</Label>
                          <Input value={settingsDraft.teamTimezone || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, teamTimezone: e.target.value }))} />
                        </div>
                        <div className="space-y-1">
                          <Label>Cycle Amount Mode</Label>
                          <Select value={settingsDraft.cycleAmountMode || "monthly_div_2"} onValueChange={(value) => setSettingsDraft((prev) => ({ ...prev, cycleAmountMode: value }))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="monthly_div_2">monthly_div_2</SelectItem>
                              <SelectItem value="day_prorata">day_prorata</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label>Currency</Label>
                          <Input value={settingsDraft.currencyCode || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, currencyCode: e.target.value.toUpperCase() }))} />
                        </div>
                      </div>
                      <div className="grid gap-2 md:grid-cols-3">
                        <div className="space-y-1">
                          <Label>Cycle Anchor Date</Label>
                          <Input value={settingsDraft.cycleAnchorDate || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, cycleAnchorDate: e.target.value }))} placeholder="YYYY-MM-DD" />
                        </div>
                        <div className="space-y-1">
                          <Label>Part-Time Target Hours</Label>
                          <Input type="number" value={settingsDraft.partTimeTargetHours || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, partTimeTargetHours: e.target.value }))} />
                        </div>
                        <div className="space-y-1">
                          <Label>Full-Time Target Hours</Label>
                          <Input type="number" value={settingsDraft.fullTimeTargetHours || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, fullTimeTargetHours: e.target.value }))} />
                        </div>
                      </div>
                      <div className="grid gap-2 md:grid-cols-3">
                        <div className="space-y-1">
                          <Label>Part-Time Min Videos</Label>
                          <Input type="number" value={settingsDraft.partTimeMinApprovedVideos || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, partTimeMinApprovedVideos: e.target.value }))} />
                        </div>
                        <div className="space-y-1">
                          <Label>Full-Time Min Videos</Label>
                          <Input type="number" value={settingsDraft.fullTimeMinApprovedVideos || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, fullTimeMinApprovedVideos: e.target.value }))} />
                        </div>
                        <div className="space-y-1">
                          <Label>Video Bonus Cap (sec)</Label>
                          <Input type="number" value={settingsDraft.videoBonusCapSeconds || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, videoBonusCapSeconds: e.target.value }))} />
                        </div>
                      </div>
                      <div className="grid gap-2 md:grid-cols-4">
                        {tierValues.filter((tier) => tier !== "PROJECT").map((tier) => {
                          const key = `${tier.toLowerCase()}MonthlyRate`;
                          return (
                            <div className="space-y-1" key={tier}>
                              <Label>{tier} monthly rate</Label>
                              <Input type="number" value={settingsDraft[key] || ""} onChange={(e) => setSettingsDraft((prev) => ({ ...prev, [key]: e.target.value }))} />
                            </div>
                          );
                        })}
                      </div>
                      <Button onClick={saveSettings} disabled={settingsSaving}>{settingsSaving ? "Saving..." : "Save Settings"}</Button>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Team Engagement Tiers</CardTitle>
                  <CardDescription>Assign service tier, pay schedule, and monthly rate per member.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="grid gap-2 md:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Search Members</Label>
                      <Input
                        value={engagementSearch}
                        onChange={(e) => setEngagementSearch(e.target.value)}
                        placeholder="Search by name, email, or user ID"
                      />
                    </div>
                  </div>
                  {membersLoading && <div>Loading members...</div>}
                  {!membersLoading && filteredMembers.map((m) => {
                    const draft = memberDrafts[m.userId] || { tier: "", rate: "", paySchedule: "biweekly" };
                    return (
                      <div key={m.userId} className="border rounded p-3 space-y-2">
                        <div className="font-medium">{m.name} <span className="text-xs text-muted-foreground">({m.email})</span></div>
                        <div className="grid gap-2 md:grid-cols-4">
                          <div className="space-y-1">
                            <Label>Tier</Label>
                            <Select value={draft.tier || "unset"} onValueChange={(value) => setMemberDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, tier: value === "unset" ? "" : value } }))}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="unset">unset</SelectItem>
                                {tierValues.map((tier) => <SelectItem key={tier} value={tier}>{tier}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label>Monthly rate</Label>
                            <Input type="number" value={draft.rate} onChange={(e) => setMemberDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, rate: e.target.value } }))} />
                          </div>
                          <div className="space-y-1">
                            <Label>Pay schedule</Label>
                            <Select value={draft.paySchedule || "biweekly"} onValueChange={(value) => setMemberDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, paySchedule: value } }))}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="biweekly">biweekly</SelectItem>
                                <SelectItem value="monthly">monthly (2 cycles)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="flex items-end">
                            <Button onClick={() => saveMember(m)} disabled={memberSaving === m.userId}>{memberSaving === m.userId ? "Saving..." : "Save"}</Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {!membersLoading && filteredMembers.length === 0 && (
                    <div className="text-sm text-muted-foreground">No matching members.</div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="cycle" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Cycle Compensation</CardTitle>
                <CardDescription>Managers can override suggested proration and approve invoices.</CardDescription>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setCycleStart(getWeekStart(subWeeks(new Date(`${cycleStart}T00:00:00`), 1)))}>Previous</Button>
                <Button size="sm" variant="outline" onClick={() => setCycleStart(getWeekStart(addWeeks(new Date(`${cycleStart}T00:00:00`), 1)))}>Next</Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-sm text-muted-foreground">Cycle {cycleStart} to {format(addDays(new Date(`${cycleStart}T00:00:00`), 13), "yyyy-MM-dd")}</div>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="max-w-sm"
                  value={cycleSearch}
                  onChange={(e) => setCycleSearch(e.target.value)}
                  placeholder="Search members or invoices by name, email, or user ID"
                />
                <Button size="sm" variant="outline" asChild>
                  <a href={timeTrackingApi.cycleFinancialReportExportUrl(targetId, cycleStart, "pdf", cycleSearch)} target="_blank" rel="noreferrer">Cycle PDF</a>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={timeTrackingApi.cycleFinancialReportExportUrl(targetId, cycleStart, "csv", cycleSearch)} target="_blank" rel="noreferrer">Cycle CSV</a>
                </Button>
              </div>
              {compLoading && <div>Loading cycle...</div>}
              {!canManage && <div className="text-sm text-muted-foreground">Manager cycle controls are hidden for member view. Use Cycle PDF/CSV for your own cycle section.</div>}
              {!compLoading && canManage && !comp && <div>No cycle data.</div>}
              {comp && (
                <>
                  <div className="grid gap-2 md:grid-cols-4">
                    <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Assigned</div><div className="text-xl font-semibold">{comp.summary.assignedUsers}</div></CardContent></Card>
                    <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Full Total</div><div className="text-xl font-semibold">{comp.summary.currencyCode} {comp.summary.totalFullTierAmount.toFixed(2)}</div></CardContent></Card>
                    <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Suggested Total</div><div className="text-xl font-semibold">{comp.summary.currencyCode} {comp.summary.totalSuggestedProratedAmount.toFixed(2)}</div></CardContent></Card>
                    <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Variance</div><div className="text-xl font-semibold">{comp.summary.currencyCode} {comp.summary.totalVarianceAmount.toFixed(2)}</div></CardContent></Card>
                  </div>
                  <div className="space-y-2">
                    {filteredCompMembers.map((m) => {
                      const draft = decisionDrafts[m.userId] || { amount: "", reason: "" };
                      const finalAmount = typeof m.managerFinalAmount === "number" ? m.managerFinalAmount : m.managerDefaultAmount;
                      return (
                        <div key={m.userId} className="border rounded p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="font-medium">{m.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {m.email} · tier {m.serviceTier || "unset"} · schedule {m.paySchedule || "biweekly"} · output {m.outputAchieved}/{m.outputTarget || 0}
                              </div>
                            </div>
                            <div className="text-sm flex flex-wrap gap-2">
                              <span>Full {m.currencyCode} {m.fullTierAmount.toFixed(2)}</span>
                              <span title="Suggested only; manager makes final decision.">Suggested {m.currencyCode} {m.suggestedProratedAmount.toFixed(2)}</span>
                              <span>Default {m.currencyCode} {m.managerDefaultAmount.toFixed(2)}</span>
                              <span>Final {m.currencyCode} {finalAmount.toFixed(2)}</span>
                            </div>
                          </div>
                          <div className="grid gap-2 md:grid-cols-2 text-xs text-muted-foreground">
                            <div>
                              Hours: {(m.approvedSessionSeconds / 3600).toFixed(2)}h session + {(m.approvedVideoBonusSeconds / 3600).toFixed(2)}h video = {(m.compensatedHours || 0).toFixed(2)}h
                              {typeof m.targetHours === "number" ? ` / target ${m.targetHours.toFixed(2)}h` : ""} (ratio {(m.hoursRatio || 0).toFixed(2)})
                            </div>
                            <div>
                              Videos: {m.approvedVideoSummaries}/{m.minimumVideos || 0} (ratio {(m.videoRatio || 0).toFixed(2)}) → suggested ratio {(m.suggestedRatio || 0).toFixed(2)}
                            </div>
                          </div>
                          {m.paySchedule === "monthly" && !m.invoiceGenerationEligible && (
                            <div className="text-xs text-amber-600">Monthly schedule accrual cycle: invoice will be generated on the second cycle of the pair.</div>
                          )}
                          {canManage && (
                            <div className="grid gap-2 md:grid-cols-3">
                              <div className="space-y-1">
                                <Label>Manager Final Amount</Label>
                                <Input type="number" value={draft.amount} onChange={(e) => setDecisionDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, amount: e.target.value } }))} />
                              </div>
                              <div className="space-y-1 md:col-span-2">
                                <Label>Decision Reason</Label>
                                <Textarea value={draft.reason} onChange={(e) => setDecisionDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, reason: e.target.value } }))} />
                              </div>
                              <div className="md:col-span-3">
                                <Button size="sm" onClick={() => saveDecision(m.userId)} disabled={decisionSaving === m.userId}>{decisionSaving === m.userId ? "Saving..." : "Save Decision"}</Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {filteredCompMembers.length === 0 && <div className="text-sm text-muted-foreground">No matching cycle members.</div>}
                  {canManage && <div className="flex justify-end"><Button onClick={approveCycle} disabled={approvingCycle}>{approvingCycle ? "Approving..." : "Approve Cycle & Generate Invoices"}</Button></div>}
                </>
              )}
            </CardContent>
          </Card>

          {canManage && (
            <Card>
              <CardHeader><CardTitle>Project Tier Deliverables</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-2 md:grid-cols-4">
                  <div className="space-y-1">
                    <Label>User</Label>
                    <Select value={newDeliverable.userId} onValueChange={(value) => setNewDeliverable((prev) => ({ ...prev, userId: value }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{members.map((m) => <SelectItem key={m.userId} value={m.userId}>{m.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1"><Label>Title</Label><Input value={newDeliverable.title} onChange={(e) => setNewDeliverable((prev) => ({ ...prev, title: e.target.value }))} /></div>
                  <div className="space-y-1"><Label>Fixed Fee</Label><Input type="number" value={newDeliverable.fixedFee} onChange={(e) => setNewDeliverable((prev) => ({ ...prev, fixedFee: e.target.value }))} /></div>
                  <div className="space-y-1">
                    <Label>Status</Label>
                    <Select value={newDeliverable.status} onValueChange={(value) => setNewDeliverable((prev) => ({ ...prev, status: value }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pending">pending</SelectItem>
                        <SelectItem value="accepted">accepted</SelectItem>
                        <SelectItem value="rejected">rejected</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button onClick={addDeliverable} disabled={deliverableSaving}>{deliverableSaving ? "Saving..." : "Add Deliverable"}</Button>
                <div className="space-y-1">
                  {deliverablesLoading && <div>Loading deliverables...</div>}
                  {!deliverablesLoading && deliverables.length === 0 && <div className="text-sm text-muted-foreground">No deliverables for this cycle.</div>}
                  {deliverables.map((d) => <div key={d.id} className="text-sm border rounded p-2">{d.title} · {d.userId} · {d.currencyCode} {d.fixedFee.toFixed(2)} · {d.status}</div>)}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Invoice Drafts</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {invoicesLoading && <div>Loading invoices...</div>}
              {!invoicesLoading && filteredInvoices.length === 0 && <div className="text-sm text-muted-foreground">No invoices for this cycle yet.</div>}
              {filteredInvoices.map((item) => {
                const inv = item.invoice;
                const canAccept = inv.userId === profile?.id && inv.status === "manager_approved";
                const canExport = canManage || inv.userId === profile?.id;
                const member = memberLookup.get(inv.userId);
                return (
                  <div key={inv.id} className="border rounded p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{member?.name || inv.userId} · {inv.currencyCode} {inv.totalAmount.toFixed(2)}</div>
                        <div className="text-xs text-muted-foreground">{inv.cycleStart} → {inv.cycleEnd} · {inv.status} · {inv.paySchedule}</div>
                      </div>
                      <div className="flex gap-2">
                        {canExport && (
                          <>
                            <Button size="sm" variant="outline" asChild>
                              <a href={timeTrackingApi.compensationInvoiceExportUrl(targetId, inv.id, "pdf")} target="_blank" rel="noreferrer">PDF</a>
                            </Button>
                            <Button size="sm" variant="outline" asChild>
                              <a href={timeTrackingApi.compensationInvoiceExportUrl(targetId, inv.id, "csv")} target="_blank" rel="noreferrer">CSV</a>
                            </Button>
                          </>
                        )}
                        {canAccept && <Button size="sm" onClick={() => acceptInvoice(inv.id)} disabled={acceptingInvoiceId === inv.id}>{acceptingInvoiceId === inv.id ? "Accepting..." : "Accept Invoice"}</Button>}
                      </div>
                    </div>
                    <div className="text-xs space-y-1">
                      {item.lines.map((line) => (
                        <div key={line.id}>
                          {line.description} · tier {line.serviceTier || "-"} · hours {line.compensatedHours.toFixed(2)} / target {line.targetHours.toFixed(2)} · videos {line.minimumVideos} · total {inv.currencyCode} {line.totalAmount.toFixed(2)}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reports" className="space-y-4">
          {!canManage ? (
            <Card><CardHeader><CardTitle>Access restricted</CardTitle></CardHeader></Card>
          ) : (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Weekly Reports</CardTitle>
                  <CardDescription>Existing export endpoints remain available.</CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setReportWeek(getWeekStart(subWeeks(new Date(`${reportWeek}T00:00:00`), 1)))}>Previous</Button>
                  <Button size="sm" variant="outline" onClick={() => setReportWeek(getWeekStart(addWeeks(new Date(`${reportWeek}T00:00:00`), 1)))}>Next</Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="text-sm text-muted-foreground">Week {reportWeek}</div>
                {reportLoading && <div>Loading report...</div>}
                {!reportLoading && !report && <div>No report data.</div>}
                {report && (
                  <>
                    <div className="grid gap-2 md:grid-cols-4">
                      <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Members</div><div className="text-xl font-semibold">{report.summary.memberCount}</div></CardContent></Card>
                      <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Compensated Hours</div><div className="text-xl font-semibold">{report.summary.totalCompensatedHours.toFixed(2)}h</div></CardContent></Card>
                      <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Suggested Total</div><div className="text-xl font-semibold">{report.summary.currencyCode} {report.summary.totalProbablePayout.toFixed(2)}</div></CardContent></Card>
                      <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">External Meetings</div><div className="text-xl font-semibold">{report.summary.externalMeetings}</div></CardContent></Card>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" asChild><a href={timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "csv")} target="_blank" rel="noreferrer">Export CSV</a></Button>
                      <Button size="sm" variant="outline" asChild><a href={timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "pdf")} target="_blank" rel="noreferrer">Export PDF</a></Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
