// Risk & Escalation log panel — Wave 4 frontend.
//
// Manager-only manual flag log. Lists open + monitoring entries first,
// resolved/escalated below; each row exposes a status switcher so managers
// can mark monitoring/resolved/escalated inline. New entries get added via
// a small inline form.

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createRiskLog,
  deleteRiskLog,
  listRiskLogs,
  patchRiskLog,
  type RiskCategory,
  type RiskLog,
  type RiskSeverity,
  type RiskStatus,
} from "@/lib/dashboard-api";

const severityVariants: Record<RiskSeverity, string> = {
  low: "bg-sky-500/15 text-sky-600 border-sky-500/30 dark:text-sky-300",
  medium: "bg-amber-500/15 text-amber-600 border-amber-500/30 dark:text-amber-300",
  high: "bg-orange-500/15 text-orange-600 border-orange-500/30 dark:text-orange-300",
  critical: "bg-rose-500/15 text-rose-600 border-rose-500/30 dark:text-rose-300",
};

const statusVariants: Record<RiskStatus, string> = {
  open: "bg-rose-500/15 text-rose-600 border-rose-500/30 dark:text-rose-300",
  monitoring: "bg-amber-500/15 text-amber-600 border-amber-500/30 dark:text-amber-300",
  resolved: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30 dark:text-emerald-300",
  escalated: "bg-purple-500/15 text-purple-600 border-purple-500/30 dark:text-purple-300",
};

const categories: { value: RiskCategory; label: string }[] = [
  { value: "performance", label: "Performance" },
  { value: "budget", label: "Budget" },
  { value: "compliance", label: "Compliance" },
  { value: "contract", label: "Contract" },
  { value: "legal", label: "Legal" },
  { value: "other", label: "Other" },
];

const severities: RiskSeverity[] = ["low", "medium", "high", "critical"];
const statuses: RiskStatus[] = ["open", "monitoring", "resolved", "escalated"];

function fmtDate(s: string): string {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { month: "short", day: "2-digit", year: "numeric" });
}

export function RiskLogPanel({ teamId }: { teamId: string }) {
  const [items, setItems] = useState<RiskLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listRiskLogs(teamId);
      setItems(data);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const payload: Partial<RiskLog> = {
      entityType: ((data.get("entityType") as string) || "user").trim(),
      entityId: ((data.get("entityId") as string) || "").trim(),
      entityLabel: ((data.get("entityLabel") as string) || "").trim() || undefined,
      category: data.get("category") as RiskCategory,
      severity: data.get("severity") as RiskSeverity,
      issue: ((data.get("issue") as string) || "").trim(),
      actionRequired: ((data.get("actionRequired") as string) || "").trim() || undefined,
      dueDate: ((data.get("dueDate") as string) || "").trim() || undefined,
    };
    if (!payload.entityId || !payload.issue) {
      toast.error("Entity ID and issue are required");
      return;
    }
    setSubmitting(true);
    try {
      await createRiskLog(teamId, payload);
      toast.success("Risk logged");
      form.reset();
      setAdding(false);
      await refresh();
    } catch {
      toast.error("Failed to create risk");
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus(id: string, status: RiskStatus) {
    try {
      await patchRiskLog(teamId, id, { status });
      await refresh();
    } catch {
      toast.error("Failed to update status");
    }
  }

  async function remove(id: string) {
    try {
      await deleteRiskLog(teamId, id);
      toast.success("Risk removed");
      await refresh();
    } catch {
      toast.error("Failed to delete risk");
    }
  }

  // Open + monitoring + escalated first; resolved drops to the bottom.
  const sorted = [...items].sort((a, b) => {
    const order: Record<RiskStatus, number> = { escalated: 0, open: 1, monitoring: 2, resolved: 3 };
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return b.createdAt.localeCompare(a.createdAt);
  });

  return (
    <div className="rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <div>
          <h3 className="text-sm font-medium">Risk &amp; Escalation</h3>
          <p className="text-xs text-muted-foreground">
            Single log for all flags across people, projects, and contracts.
          </p>
        </div>
        <Button size="sm" variant={adding ? "outline" : "default"} onClick={() => setAdding((v) => !v)}>
          <Plus className="size-4" />
          <span className="ml-1">{adding ? "Cancel" : "New flag"}</span>
        </Button>
      </div>

      {adding && (
        <form
          className="grid gap-3 border-b p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="risk-entityType">Entity type</Label>
            <select id="risk-entityType" name="entityType" defaultValue="user" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              <option value="user">User</option>
              <option value="project">Project</option>
              <option value="contract">Contract</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="risk-entityId">Entity ID</Label>
            <Input id="risk-entityId" name="entityId" placeholder="user.id / project.slug / contract.id" required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="risk-entityLabel">Display name (optional)</Label>
            <Input id="risk-entityLabel" name="entityLabel" placeholder="e.g. Amira" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="risk-dueDate">Due date (optional)</Label>
            <Input id="risk-dueDate" name="dueDate" type="date" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="risk-category">Category</Label>
            <select id="risk-category" name="category" defaultValue="performance" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="risk-severity">Severity</Label>
            <select id="risk-severity" name="severity" defaultValue="medium" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {severities.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="risk-issue">Issue</Label>
            <Textarea id="risk-issue" name="issue" rows={2} required />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="risk-actionRequired">Action required (optional)</Label>
            <Textarea id="risk-actionRequired" name="actionRequired" rows={2} />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "Logging…" : "Log risk"}
            </Button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[840px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Entity</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Category</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Severity</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Issue</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Due</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={`riskskel-${i}`}><td colSpan={7} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td></tr>
              ))
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No risks logged yet.
                </td>
              </tr>
            ) : (
              sorted.map((r) => (
                <tr key={r.id} className="hover:bg-muted/20">
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{r.entityLabel || r.entityId}</div>
                    <div className="text-xs text-muted-foreground">{r.entityType}</div>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground capitalize">{r.category}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="outline" className={severityVariants[r.severity]}>{r.severity}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <div>{r.issue}</div>
                    {r.actionRequired && (
                      <div className="text-xs text-muted-foreground mt-0.5">→ {r.actionRequired}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-xs text-muted-foreground">{fmtDate(r.dueDate ?? "")}</td>
                  <td className="px-3 py-2.5">
                    <select
                      value={r.status}
                      onChange={(e) => void changeStatus(r.id, e.target.value as RiskStatus)}
                      className={`rounded-md border bg-background px-2 py-1 text-xs ${statusVariants[r.status]}`}
                    >
                      {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => void remove(r.id)} title="Delete">
                      <Trash2 className="size-4" />
                    </Button>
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
