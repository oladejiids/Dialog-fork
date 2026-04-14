import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { addDays, addWeeks, format, startOfWeek, subWeeks } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  timeTrackingApi,
  type ReflectionReviewQueueItem,
  type SessionReviewStatus,
  type TeamManageRole,
  type TeamMember,
  type TeamWeeklyCompensation,
  type TeamWorkMode,
} from "@/lib/api/time-tracking";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";

const REVIEW_PAGE_SIZE = 20;

function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(0, seconds || 0);
  const h = Math.floor(safeSeconds / 3600);
  const m = Math.floor((safeSeconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function getRoleLabel(role: string): string {
  return (role || "member").replace(/_/g, " ");
}

function getWeekStart(date: Date): string {
  return format(startOfWeek(date, { weekStartsOn: 1 }), "yyyy-MM-dd");
}

export default function TeamActivityFeed() {
  const { teamId } = useParams<{ teamId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();

  const targetId = teamId || profile?.team?.id;
  const [activeTab, setActiveTab] = useState("review");

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);

  const [reviewScope, setReviewScope] = useState<"needs_review" | "all">(
    "needs_review",
  );
  const [reviewOffset, setReviewOffset] = useState(0);
  const [reviewItems, setReviewItems] = useState<ReflectionReviewQueueItem[]>(
    [],
  );
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewActioningSessionId, setReviewActioningSessionId] = useState<
    string | null
  >(null);
  const [hardBlockBySessionId, setHardBlockBySessionId] = useState<
    Record<string, boolean>
  >({});

  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [compensation, setCompensation] = useState<TeamWeeklyCompensation | null>(
    null,
  );
  const [compLoading, setCompLoading] = useState(false);

  const myRole = useMemo(() => {
    if (!profile?.id) return "";
    const me = members.find((m) => m.userId === profile.id);
    return (me?.role || "").toLowerCase();
  }, [members, profile?.id]);

  const canManage = useMemo(() => {
    if (profile?.isSuperAdmin) return true;
    return myRole === "owner" || myRole === "admin";
  }, [myRole, profile?.isSuperAdmin]);

  const canManageRoles = useMemo(() => {
    return myRole === "owner";
  }, [myRole]);

  const loadMembers = useCallback(async () => {
    if (!targetId) return;
    setMembersLoading(true);
    try {
      const data = await timeTrackingApi.getTeamMembers(targetId);
      setMembers(data || []);
    } catch (error) {
      console.error("Failed to load team members:", error);
      toast.error(
        error instanceof Error ? error.message : "Failed to load team members",
      );
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [targetId]);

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
      setHardBlockBySessionId((prev) => {
        const next = { ...prev };
        for (const item of data.items || []) {
          if (typeof next[item.sessionId] === "undefined") {
            next[item.sessionId] = Boolean(item.hardBlock);
          }
        }
        return next;
      });
    } catch (error) {
      console.error("Failed to load review queue:", error);
      toast.error(
        error instanceof Error ? error.message : "Failed to load review queue",
      );
      setReviewItems([]);
      setReviewTotal(0);
    } finally {
      setReviewLoading(false);
    }
  }, [targetId, canManage, reviewScope, reviewOffset]);

  const loadCompensation = useCallback(async () => {
    if (!targetId || !canManage) return;
    setCompLoading(true);
    try {
      const data = await timeTrackingApi.getWeeklyCompensation(targetId, weekStart);
      setCompensation(data);
    } catch (error) {
      console.error("Failed to load weekly compensation:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load weekly compensation",
      );
      setCompensation(null);
    } finally {
      setCompLoading(false);
    }
  }, [targetId, canManage, weekStart]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    if (!canManage) return;
    loadReviewQueue();
  }, [canManage, reviewScope, reviewOffset, loadReviewQueue]);

  useEffect(() => {
    if (!canManage) return;
    loadCompensation();
  }, [canManage, weekStart, loadCompensation]);

  const reviewStart = reviewTotal === 0 ? 0 : reviewOffset + 1;
  const reviewEnd = Math.min(reviewOffset + REVIEW_PAGE_SIZE, reviewTotal);

  const handleReview = async (
    sessionId: string,
    status: SessionReviewStatus,
  ) => {
    setReviewActioningSessionId(sessionId);
    try {
      await timeTrackingApi.reviewSession(sessionId, {
        status,
        hardBlock: hardBlockBySessionId[sessionId] || false,
      });
      toast.success("Review updated");
      await Promise.all([loadReviewQueue(), loadCompensation()]);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update review",
      );
    } finally {
      setReviewActioningSessionId(null);
    }
  };

  const handleWorkModeChange = async (userId: string, value: string) => {
    if (!targetId) return;
    const nextWorkMode = value ? (value as TeamWorkMode) : undefined;
    try {
      await timeTrackingApi.updateTeamMemberWorkMode(targetId, userId, nextWorkMode);
      setMembers((prev) =>
        prev.map((member) =>
          member.userId === userId
            ? { ...member, workMode: nextWorkMode }
            : member,
        ),
      );
      toast.success("Work mode updated");
      if (canManage) {
        await loadCompensation();
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update work mode",
      );
    }
  };

  const handleRoleChange = async (userId: string, value: string) => {
    if (!targetId) return;
    const nextRole = (value || "member") as TeamManageRole;
    try {
      await timeTrackingApi.updateTeamMemberRole(targetId, userId, nextRole);
      setMembers((prev) =>
        prev.map((member) =>
          member.userId === userId ? { ...member, role: nextRole } : member,
        ),
      );
      toast.success("Team role updated");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update team role",
      );
    }
  };

  const shiftWeek = (direction: "prev" | "next") => {
    const base = new Date(`${weekStart}T00:00:00`);
    const next = direction === "prev" ? subWeeks(base, 1) : addWeeks(base, 1);
    setWeekStart(getWeekStart(next));
  };

  if (!targetId) {
    return <div className="p-6">No team selected.</div>;
  }

  const noAccessState = (
    <Card>
      <CardHeader>
        <CardTitle>Access restricted</CardTitle>
        <CardDescription>
          Owner, admin, or super admin role is required to use this panel.
        </CardDescription>
      </CardHeader>
    </Card>
  );

  const loadingAccessState = (
    <Card>
      <CardHeader>
        <CardTitle>Loading permissions...</CardTitle>
        <CardDescription>
          Checking your team role and access for this management hub.
        </CardDescription>
      </CardHeader>
    </Card>
  );

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Review & Compensation</h1>
          <p className="text-sm text-muted-foreground">
            Review member reflections, set work modes, and monitor weekly payout
            ratios.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/activity">Back to Activity Overview</Link>
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid grid-cols-3">
          <TabsTrigger value="review">Review Queue</TabsTrigger>
          <TabsTrigger value="work-modes">Work Modes</TabsTrigger>
          <TabsTrigger value="compensation">Weekly Compensation</TabsTrigger>
        </TabsList>

        <TabsContent value="review" className="space-y-4">
          {membersLoading ? (
            loadingAccessState
          ) : !canManage ? (
            noAccessState
          ) : (
            <>
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Reflection Review Queue</CardTitle>
                    <CardDescription>
                      Default queue shows sessions that still need a review
                      decision.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant={reviewScope === "needs_review" ? "default" : "outline"}
                      size="sm"
                      onClick={() => {
                        setReviewOffset(0);
                        setReviewScope("needs_review");
                      }}
                    >
                      Needs Review
                    </Button>
                    <Button
                      variant={reviewScope === "all" ? "default" : "outline"}
                      size="sm"
                      onClick={() => {
                        setReviewOffset(0);
                        setReviewScope("all");
                      }}
                    >
                      All
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {reviewLoading && <div className="text-sm">Loading queue...</div>}
                  {!reviewLoading && reviewItems.length === 0 && (
                    <div className="text-sm text-muted-foreground">
                      No reflections found for this queue.
                    </div>
                  )}
                  {!reviewLoading &&
                    reviewItems.map((item) => {
                      const isActioning =
                        reviewActioningSessionId === item.sessionId;
                      return (
                        <div
                          key={item.sessionId}
                          className="rounded-lg border p-4 space-y-3"
                        >
                          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                            <div className="flex items-center gap-3">
                              <Avatar className="size-8">
                                <AvatarImage src={item.userAvatarUrl} />
                                <AvatarFallback>
                                  {(item.userName || "U").slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <div>
                                <div className="font-medium">{item.userName}</div>
                                <div className="text-xs text-muted-foreground">
                                  {item.localDate} · Session {item.sessionNumber} ·{" "}
                                  {formatDuration(item.totalDurationSeconds)}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant="secondary">
                                {item.reviewStatus.replace(/_/g, " ")}
                              </Badge>
                              {item.videoId ? (
                                <Button size="sm" variant="outline" asChild>
                                  <Link to={`/projects/reflections/${item.videoId}`}>
                                    Open Reflection
                                  </Link>
                                </Button>
                              ) : (
                                <Button size="sm" variant="outline" disabled>
                                  No Video
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  navigate(
                                    `/activity/${item.userId}?date=${item.localDate}`,
                                  )
                                }
                              >
                                Open User Day
                              </Button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-2 text-sm">
                              <Checkbox
                                checked={
                                  hardBlockBySessionId[item.sessionId] || false
                                }
                                onCheckedChange={(checked) =>
                                  setHardBlockBySessionId((prev) => ({
                                    ...prev,
                                    [item.sessionId]: Boolean(checked),
                                  }))
                                }
                              />
                              Hard block
                            </label>
                            <Button
                              size="sm"
                              onClick={() =>
                                handleReview(item.sessionId, "approved")
                              }
                              disabled={isActioning}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                handleReview(item.sessionId, "changes_requested")
                              }
                              disabled={isActioning}
                            >
                              Changes Requested
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                handleReview(item.sessionId, "discussion_required")
                              }
                              disabled={isActioning}
                            >
                              Discussion Required
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </CardContent>
              </Card>

              <div className="flex items-center justify-between text-sm">
                <div className="text-muted-foreground">
                  Showing {reviewStart}-{reviewEnd} of {reviewTotal}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reviewOffset === 0}
                    onClick={() =>
                      setReviewOffset((prev) => Math.max(0, prev - REVIEW_PAGE_SIZE))
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reviewOffset + REVIEW_PAGE_SIZE >= reviewTotal}
                    onClick={() => setReviewOffset((prev) => prev + REVIEW_PAGE_SIZE)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="work-modes">
          {membersLoading ? (
            loadingAccessState
          ) : !canManage ? (
            noAccessState
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Team Work Modes</CardTitle>
                <CardDescription>
                  Set each member as part-time, full-time, or unset.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {membersLoading ? (
                  <div className="text-sm">Loading team members...</div>
                ) : members.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    No team members found.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {members.map((member) => (
                      <div
                        key={member.userId}
                        className="rounded-lg border p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="font-medium">{member.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {member.email} · {getRoleLabel(member.role)}
                          </div>
                        </div>
                        <div className="flex flex-col gap-2 sm:items-end">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">
                              Access
                            </span>
                            {member.role.toLowerCase() === "owner" ? (
                              <Badge>owner</Badge>
                            ) : canManageRoles ? (
                              <select
                                className="h-9 rounded-md border bg-background px-3 text-sm"
                                value={
                                  member.role.toLowerCase() === "admin"
                                    ? "admin"
                                    : "member"
                                }
                                onChange={(e) =>
                                  handleRoleChange(member.userId, e.target.value)
                                }
                              >
                                <option value="member">Member</option>
                                <option value="admin">Admin</option>
                              </select>
                            ) : (
                              <Badge variant="secondary">
                                {getRoleLabel(member.role)}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">
                              Work mode
                            </span>
                            <select
                              className="h-9 rounded-md border bg-background px-3 text-sm"
                              value={member.workMode || ""}
                              onChange={(e) =>
                                handleWorkModeChange(member.userId, e.target.value)
                              }
                            >
                              <option value="">Unset</option>
                              <option value="part_time">Part-time (13h target)</option>
                              <option value="full_time">Full-time (36h target)</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="compensation" className="space-y-4">
          {membersLoading ? (
            loadingAccessState
          ) : !canManage ? (
            noAccessState
          ) : (
            <>
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Weekly Compensation</CardTitle>
                    <CardDescription>
                      Monday-based week window with payout ratios capped at 100%.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => shiftWeek("prev")}
                    >
                      Previous Week
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => shiftWeek("next")}
                    >
                      Next Week
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="text-sm text-muted-foreground">
                    Week: {weekStart} to{" "}
                    {format(addDays(new Date(`${weekStart}T00:00:00`), 6), "yyyy-MM-dd")}
                  </div>

                  {compLoading && <div className="text-sm">Loading compensation...</div>}
                  {!compLoading && !compensation && (
                    <div className="text-sm text-muted-foreground">
                      No compensation data found for this week.
                    </div>
                  )}

                  {!compLoading && compensation && (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                        <Card>
                          <CardContent className="pt-4">
                            <div className="text-xs text-muted-foreground">
                              Eligible Users
                            </div>
                            <div className="text-xl font-semibold">
                              {compensation.summary.eligibleUsers}
                            </div>
                          </CardContent>
                        </Card>
                        <Card>
                          <CardContent className="pt-4">
                            <div className="text-xs text-muted-foreground">
                              Excluded Users
                            </div>
                            <div className="text-xl font-semibold">
                              {compensation.summary.excludedUsers}
                            </div>
                          </CardContent>
                        </Card>
                        <Card>
                          <CardContent className="pt-4">
                            <div className="text-xs text-muted-foreground">
                              Total Target Hours
                            </div>
                            <div className="text-xl font-semibold">
                              {compensation.summary.totalTargetHours.toFixed(2)}
                            </div>
                          </CardContent>
                        </Card>
                        <Card>
                          <CardContent className="pt-4">
                            <div className="text-xs text-muted-foreground">
                              Total Approved Hours
                            </div>
                            <div className="text-xl font-semibold">
                              {compensation.summary.totalApprovedHours.toFixed(2)}
                            </div>
                          </CardContent>
                        </Card>
                      </div>

                      <div className="space-y-2">
                        {compensation.members.map((member) => (
                          <div
                            key={member.userId}
                            className="rounded-lg border p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div>
                              <div className="font-medium">{member.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {member.email} · {getRoleLabel(member.role)}
                              </div>
                            </div>
                            <div className="text-sm flex flex-wrap items-center gap-3">
                              {member.status === "eligible" ? (
                                <>
                                  <Badge>{member.workMode?.replace("_", " ")}</Badge>
                                  <span>
                                    Target: {(member.targetHours || 0).toFixed(2)}h
                                  </span>
                                  <span>
                                    Approved: {(member.approvedHours || 0).toFixed(2)}h
                                  </span>
                                  <span className="font-semibold">
                                    Ratio:{" "}
                                    {(((member.payoutRatio || 0) * 100) as number).toFixed(
                                      1,
                                    )}
                                    %
                                  </span>
                                </>
                              ) : (
                                <Badge variant="secondary">
                                  Excluded: work mode unset
                                </Badge>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
