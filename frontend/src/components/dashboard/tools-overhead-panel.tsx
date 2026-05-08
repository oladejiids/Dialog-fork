// Tools & Overhead panel — Wave 4 frontend.
//
// Tracks every recurring subscription / tool / overhead the team pays for.
// Surfaces usage rating + recommended action so the team can identify
// idle spend. Soft-archives on delete (so the audit trail is preserved).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createToolSubscription,
  deleteToolSubscription,
  listToolSubscriptions,
  patchToolSubscription,
  type ToolRecommendedAction,
  type ToolSubscription,
  type ToolUsageRating,
} from "@/lib/dashboard-api";

const usageRatings: ToolUsageRating[] = ["daily", "weekly", "rarely", "unused"];
const actions: ToolRecommendedAction[] = ["keep", "review", "cancel"];

function fmtDate(s: string | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { month: "short", day: "2-digit", year: "numeric" });
}

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString()}`;
  }
}

export function ToolsOverheadPanel({ teamId }: { teamId: string }) {
  const [items, setItems] = useState<ToolSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listToolSubscriptions(teamId);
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

  const totalMonthly = useMemo(
    () => items.reduce((sum, t) => sum + (t.monthlyCost || 0), 0),
    [items],
  );

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const monthlyCost = parseFloat((data.get("monthlyCost") as string) || "0");
    const seats = parseInt((data.get("seats") as string) || "1", 10) || 1;
    const payload: Partial<ToolSubscription> = {
      name: ((data.get("name") as string) || "").trim(),
      category: ((data.get("category") as string) || "").trim() || undefined,
      monthlyCost: isNaN(monthlyCost) ? 0 : monthlyCost,
      currencyCode: ((data.get("currencyCode") as string) || "USD").toUpperCase(),
      seats,
      projects: ((data.get("projects") as string) || "").trim() || undefined,
      renewalDate: ((data.get("renewalDate") as string) || "").trim() || undefined,
      usageRating: ((data.get("usageRating") as string) || "weekly") as ToolUsageRating,
      recommendedAction: ((data.get("recommendedAction") as string) || "keep") as ToolRecommendedAction,
      businessJustification: ((data.get("businessJustification") as string) || "").trim() || undefined,
    };
    if (!payload.name) {
      toast.error("Name is required");
      return;
    }
    setSubmitting(true);
    try {
      await createToolSubscription(teamId, payload);
      toast.success("Tool added");
      form.reset();
      setAdding(false);
      await refresh();
    } catch {
      toast.error("Failed to add tool");
    } finally {
      setSubmitting(false);
    }
  }

  async function changeAction(id: string, action: ToolRecommendedAction) {
    try {
      await patchToolSubscription(teamId, id, { recommendedAction: action });
      await refresh();
    } catch {
      toast.error("Failed to update");
    }
  }

  async function changeUsage(id: string, usage: ToolUsageRating) {
    try {
      await patchToolSubscription(teamId, id, { usageRating: usage });
      await refresh();
    } catch {
      toast.error("Failed to update");
    }
  }

  async function archive(id: string) {
    try {
      await deleteToolSubscription(teamId, id);
      toast.success("Tool archived");
      await refresh();
    } catch {
      toast.error("Failed to archive");
    }
  }

  return (
    <div className="rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <div>
          <h3 className="text-sm font-medium">Tools &amp; Overhead</h3>
          <p className="text-xs text-muted-foreground">
            {items.length} active · {formatMoney(totalMonthly, "USD")}/mo total
          </p>
        </div>
        <Button size="sm" variant={adding ? "outline" : "default"} onClick={() => setAdding((v) => !v)}>
          <Plus className="size-4" />
          <span className="ml-1">{adding ? "Cancel" : "New tool"}</span>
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
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="tool-name">Name</Label>
            <Input id="tool-name" name="name" required placeholder="Figma, Linear, GitHub Pro…" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-category">Category</Label>
            <Input id="tool-category" name="category" placeholder="Design / Dev / PM / …" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-projects">Projects (comma-separated)</Label>
            <Input id="tool-projects" name="projects" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-monthlyCost">Monthly cost</Label>
            <Input id="tool-monthlyCost" name="monthlyCost" type="number" step="0.01" defaultValue="0" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-currencyCode">Currency</Label>
            <Input id="tool-currencyCode" name="currencyCode" defaultValue="USD" maxLength={3} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-seats">Seats</Label>
            <Input id="tool-seats" name="seats" type="number" defaultValue="1" min={1} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-renewalDate">Renewal date</Label>
            <Input id="tool-renewalDate" name="renewalDate" type="date" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-usageRating">Usage</Label>
            <select id="tool-usageRating" name="usageRating" defaultValue="weekly" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {usageRatings.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tool-recommendedAction">Recommended action</Label>
            <select id="tool-recommendedAction" name="recommendedAction" defaultValue="keep" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {actions.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="tool-businessJustification">Business justification (optional)</Label>
            <Input id="tool-businessJustification" name="businessJustification" />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>{submitting ? "Adding…" : "Add tool"}</Button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Tool</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Cost / mo</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Seats</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Renewal</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Usage</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Action</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={`toolskel-${i}`}><td colSpan={7} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td></tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No tools tracked yet.
                </td>
              </tr>
            ) : (
              items.map((t) => (
                <tr key={t.id} className="hover:bg-muted/20">
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{t.name}</div>
                    <div className="text-xs text-muted-foreground">{t.category || "—"}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(t.monthlyCost, t.currencyCode)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{t.seats}</td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground tabular-nums">{fmtDate(t.renewalDate)}</td>
                  <td className="px-3 py-2.5">
                    <select value={t.usageRating ?? "weekly"} onChange={(e) => void changeUsage(t.id, e.target.value as ToolUsageRating)} className="rounded-md border bg-background px-2 py-1 text-xs">
                      {usageRatings.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2.5">
                    <select value={t.recommendedAction ?? "keep"} onChange={(e) => void changeAction(t.id, e.target.value as ToolRecommendedAction)} className="rounded-md border bg-background px-2 py-1 text-xs">
                      {actions.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => void archive(t.id)} title="Archive">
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
