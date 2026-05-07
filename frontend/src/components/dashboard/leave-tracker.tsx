// Leave Tracker — Wave 3.
//
// Two-pane card: a request form (any team member can submit) plus a list of
// the user's own + (when they're a manager) team-wide entries with approve
// / deny actions.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  cancelMyLeave,
  createMyLeave,
  decideLeave,
  listMyLeave,
  listTeamLeave,
  type LeaveStatus,
  type LeaveType,
  type UserLeave,
} from "@/lib/dashboard-api";

const typeLabels: Record<LeaveType, string> = {
  sick: "Sick",
  vacation: "Vacation",
  personal: "Personal",
  other: "Other",
};

const statusVariants: Record<LeaveStatus, string> = {
  requested:
    "bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 border-amber-500/30 dark:text-amber-300",
  approved:
    "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 border-emerald-500/30 dark:text-emerald-300",
  denied:
    "bg-rose-500/15 text-rose-600 hover:bg-rose-500/20 border-rose-500/30 dark:text-rose-300",
  cancelled: "bg-muted text-muted-foreground border-muted",
};

function fmt(date: string): string {
  if (!date) return "—";
  return new Date(date + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

export function LeaveTracker({
  teamId,
  myUserId,
  isManager,
}: {
  teamId: string;
  myUserId: string;
  isManager: boolean;
}) {
  const [items, setItems] = useState<UserLeave[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = isManager ? await listTeamLeave(teamId) : await listMyLeave(teamId);
      setItems(data);
    } catch {
      setItems([]);
      toast.error("Failed to load leave entries");
    } finally {
      setLoading(false);
    }
  }, [teamId, isManager]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const payload = {
      teamId,
      type: data.get("type") as LeaveType,
      startDate: data.get("startDate") as string,
      endDate: data.get("endDate") as string,
      reason: ((data.get("reason") as string) || "").trim() || undefined,
    };
    if (!payload.startDate || !payload.endDate) {
      toast.error("Pick a start and end date");
      return;
    }
    setSubmitting(true);
    try {
      await createMyLeave(payload);
      toast.success("Leave request submitted");
      form.reset();
      await refresh();
    } catch {
      toast.error("Failed to submit leave request");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel(id: string) {
    try {
      await cancelMyLeave(id);
      toast.success("Leave cancelled");
      await refresh();
    } catch {
      toast.error("Failed to cancel leave");
    }
  }

  async function decide(id: string, status: "approved" | "denied") {
    try {
      await decideLeave(teamId, id, status);
      toast.success(`Leave ${status}`);
      await refresh();
    } catch {
      toast.error("Failed to update leave");
    }
  }

  const upcomingRange = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return items.filter((it) => it.endDate >= today && it.status !== "cancelled" && it.status !== "denied");
  }, [items]);

  return (
    <div className="rounded-lg border">
      <div className="border-b p-3">
        <h3 className="text-sm font-medium">Leave Tracker</h3>
        <p className="text-xs text-muted-foreground">
          Approved leave days are excluded from compliance + hours expectations for the cycle they fall in.
        </p>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-[minmax(260px,1fr)_2fr]">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div className="text-sm font-medium">Request leave</div>
          <div className="space-y-1">
            <Label htmlFor="type">Type</Label>
            <select id="type" name="type" defaultValue="vacation" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              <option value="vacation">Vacation</option>
              <option value="sick">Sick</option>
              <option value="personal">Personal</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="startDate">Start</Label>
              <Input id="startDate" name="startDate" type="date" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="endDate">End</Label>
              <Input id="endDate" name="endDate" type="date" required />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="reason">Note (optional)</Label>
            <Textarea id="reason" name="reason" rows={2} />
          </div>
          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? "Submitting…" : "Submit request"}
          </Button>
        </form>

        <div className="min-w-0">
          <div className="mb-2 text-sm font-medium">
            {isManager ? "Team leave entries" : "Your leave entries"}
            {!loading && upcomingRange.length > 0 && (
              <span className="ml-2 text-xs text-muted-foreground">
                {upcomingRange.length} upcoming
              </span>
            )}
          </div>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/30">
                <tr>
                  {isManager && <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">User</th>}
                  <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Type</th>
                  <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Dates</th>
                  <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
                  <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={`lvskel-${i}`}>
                      <td colSpan={isManager ? 5 : 4} className="px-2 py-2"><Skeleton className="h-5 w-full" /></td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={isManager ? 5 : 4} className="px-2 py-4 text-center text-sm text-muted-foreground">
                      No leave entries yet.
                    </td>
                  </tr>
                ) : (
                  items.map((it) => {
                    const isMine = it.userId === myUserId;
                    return (
                      <tr key={it.id}>
                        {isManager && <td className="px-2 py-1.5 text-xs text-muted-foreground tabular-nums">{it.userId.slice(0, 8)}…</td>}
                        <td className="px-2 py-1.5">{typeLabels[it.type] ?? it.type}</td>
                        <td className="px-2 py-1.5 tabular-nums text-xs">
                          {fmt(it.startDate)} → {fmt(it.endDate)}
                        </td>
                        <td className="px-2 py-1.5">
                          <Badge variant="outline" className={statusVariants[it.status] ?? ""}>{it.status}</Badge>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isManager && it.status === "requested" && (
                              <>
                                <Button size="sm" variant="outline" onClick={() => void decide(it.id, "approved")}>Approve</Button>
                                <Button size="sm" variant="outline" onClick={() => void decide(it.id, "denied")}>Deny</Button>
                              </>
                            )}
                            {isMine && it.status === "requested" && (
                              <Button size="sm" variant="outline" onClick={() => void cancel(it.id)}>Cancel</Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
