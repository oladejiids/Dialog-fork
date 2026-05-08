// Staff Scorecards.
//
// Composite per-member score for the active cycle: Dialog 20% + Task 20% +
// Quality 25% + Impact 25% + Comm 10%. The backend (handlers/dashboard_
// scorecards.go) returns the breakdown; this UI also lets a manager set
// the Comm component inline (PATCH /…/scorecards/:userId/comm) and
// recomputes the final score locally so the change is visible without a
// full page refresh.

import { useEffect, useMemo, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { getDashboardScorecards, patchScorecardComm, type ScorecardRow } from "@/lib/dashboard-api";

function initials(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.substring(0, 2).toUpperCase();
}

function actionVariant(action: string): string {
  if (action.toLowerCase().startsWith("retain")) {
    return "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 border-emerald-500/30 dark:text-emerald-300";
  }
  if (action.toLowerCase().startsWith("monitor")) {
    return "bg-sky-500/15 text-sky-600 hover:bg-sky-500/20 border-sky-500/30 dark:text-sky-300";
  }
  if (action.toLowerCase().includes("pip")) {
    return "bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 border-amber-500/30 dark:text-amber-300";
  }
  return "bg-rose-500/15 text-rose-600 hover:bg-rose-500/20 border-rose-500/30 dark:text-rose-300";
}

// recomputeFinal mirrors the weighted formula on the server so an inline
// comm edit can refresh the Final column without a full reload.
function recomputeFinal(r: ScorecardRow, commScore: number): number {
  return (
    r.dialogPct * 0.20 +
    r.taskPct * 0.20 +
    (r.qualityScore / 5) * 100 * 0.25 +
    (r.impactScore / 5) * 100 * 0.25 +
    commScore * 0.10
  );
}

function actionFromFinal(final: number): string {
  if (final >= 85) return "Retain";
  if (final >= 70) return "Monitor";
  if (final >= 55) return "PIP discussion";
  return "Contract review";
}

function CommScoreCell({
  value,
  saving,
  onSave,
}: {
  value: number;
  saving: boolean;
  onSave: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string>(String(Math.round(value)));
  const persisted = useMemo(() => Math.round(value), [value]);
  const dirty = parseInt(draft, 10) !== persisted;

  function commit() {
    const parsed = parseInt(draft, 10);
    if (isNaN(parsed)) {
      setDraft(String(persisted));
      return;
    }
    const clamped = Math.max(0, Math.min(100, parsed));
    if (clamped === persisted) {
      setDraft(String(clamped));
      return;
    }
    setDraft(String(clamped));
    onSave(clamped);
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Input
        type="number"
        min={0}
        max={100}
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(String(persisted));
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="h-7 w-14 text-right text-xs tabular-nums"
        aria-label="Comm score"
      />
      {dirty && !saving && <span className="text-[10px] text-muted-foreground">•</span>}
    </div>
  );
}

export function ScorecardsTable({ teamId, weekStart }: { teamId: string; weekStart: string }) {
  const [rows, setRows] = useState<ScorecardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingCommFor, setSavingCommFor] = useState<string | null>(null);

  async function saveComm(userId: string, score: number) {
    setSavingCommFor(userId);
    try {
      await patchScorecardComm(teamId, userId, weekStart, score);
      // Optimistic local recompute so Final + Action update immediately
      // without a full refetch.
      setRows((prev) =>
        prev.map((r) => {
          if (r.userId !== userId) return r;
          const final = recomputeFinal(r, score);
          return {
            ...r,
            commScore: score,
            finalScore: final,
            recommendedAction: actionFromFinal(final),
          };
        }),
      );
    } catch {
      toast.error("Failed to save comm score");
    } finally {
      setSavingCommFor(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getDashboardScorecards(teamId, weekStart)
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          toast.error("Failed to load scorecards");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId, weekStart]);

  return (
    <div className="rounded-lg border">
      <div className="border-b p-3">
        <h3 className="text-sm font-medium">Staff Scorecards</h3>
        <p className="text-xs text-muted-foreground">
          Composite cycle score: Dialog 20% + Tasks 20% + Quality 25% + Impact 25% + Comm 10%.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Member</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Dialog</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Tasks</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Quality</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Impact</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Comm</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Final</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={`scskel-${i}`}>
                  <td colSpan={8} className="px-3 py-3"><Skeleton className="h-6 w-full" /></td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No scored members yet for this cycle.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.userId} className="hover:bg-muted/20">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Avatar className="h-7 w-7">
                        <AvatarFallback className="text-xs">{initials(r.name, r.email)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="truncate font-medium">{r.name || r.email}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {r.serviceTier ?? "no tier"} · {r.scoredTaskCount} task{r.scoredTaskCount === 1 ? "" : "s"} scored
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Math.round(r.dialogPct)}%</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Math.round(r.taskPct)}%</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.qualityScore.toFixed(1)} / 5</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.impactScore.toFixed(1)} / 5</td>
                  <td className="px-3 py-2.5">
                    <CommScoreCell
                      value={r.commScore}
                      saving={savingCommFor === r.userId}
                      onSave={(v) => void saveComm(r.userId, v)}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-medium">{Math.round(r.finalScore)}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="outline" className={actionVariant(r.recommendedAction)}>
                      {r.recommendedAction}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
