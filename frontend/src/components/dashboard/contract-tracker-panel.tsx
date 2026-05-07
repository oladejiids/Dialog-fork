// Contract Tracker panel — Wave 4 frontend.
//
// Per-team-member contract metadata that doesn't fit on TeamMember itself.
// Days-to-renewal and notice-period flags are computed on the fly so the
// panel always reflects the current calendar without a server-side
// refresh.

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
  type ContractRecord,
  createContract,
  deleteContract,
  listContracts,
  patchContract,
} from "@/lib/dashboard-api";

const contractTypes = ["FTE", "Contractor", "Vendor"];
const statuses = ["active", "expired", "under_review", "terminated"];

function fmtDate(s: string | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { month: "short", day: "2-digit", year: "numeric" });
}

function daysUntil(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  return Math.ceil((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function renewalBadge(c: ContractRecord) {
  const days = daysUntil(c.endDate);
  if (days === null) {
    return <Badge variant="outline">Indefinite</Badge>;
  }
  if (days < 0) {
    return <Badge variant="outline" className="bg-rose-500/15 text-rose-600 border-rose-500/30">Expired</Badge>;
  }
  if (days < 30) {
    return <Badge variant="outline" className="bg-rose-500/15 text-rose-600 border-rose-500/30">{days}d to renewal</Badge>;
  }
  if (days < 60) {
    return <Badge variant="outline" className="bg-amber-500/15 text-amber-600 border-amber-500/30">{days}d to renewal</Badge>;
  }
  return <Badge variant="outline">{days}d to renewal</Badge>;
}

export function ContractTrackerPanel({ teamId }: { teamId: string }) {
  const [items, setItems] = useState<ContractRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listContracts(teamId);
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
    const noticeDays = parseInt((data.get("noticePeriodDays") as string) || "14", 10) || 14;
    const payload: Partial<ContractRecord> = {
      userId: ((data.get("userId") as string) || "").trim(),
      contractType: ((data.get("contractType") as string) || "Contractor").trim(),
      startDate: ((data.get("startDate") as string) || "").trim(),
      endDate: ((data.get("endDate") as string) || "").trim() || undefined,
      noticePeriodDays: noticeDays,
      scopeOfWork: ((data.get("scopeOfWork") as string) || "").trim() || undefined,
      paymentTerms: ((data.get("paymentTerms") as string) || "").trim() || undefined,
      dialogRequirement: ((data.get("dialogRequirement") as string) || "").trim() || undefined,
      complianceNotes: ((data.get("complianceNotes") as string) || "").trim() || undefined,
      status: ((data.get("status") as string) || "active").trim(),
    };
    if (!payload.userId || !payload.startDate) {
      toast.error("User ID and start date are required");
      return;
    }
    setSubmitting(true);
    try {
      await createContract(teamId, payload);
      toast.success("Contract recorded");
      form.reset();
      setAdding(false);
      await refresh();
    } catch {
      toast.error("Failed to add contract");
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus(id: string, status: string) {
    try {
      await patchContract(teamId, id, { status });
      await refresh();
    } catch {
      toast.error("Failed to update status");
    }
  }

  async function remove(id: string) {
    try {
      await deleteContract(teamId, id);
      toast.success("Contract removed");
      await refresh();
    } catch {
      toast.error("Failed to delete");
    }
  }

  return (
    <div className="rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <div>
          <h3 className="text-sm font-medium">Contract Tracker</h3>
          <p className="text-xs text-muted-foreground">
            Renewal dates, notice periods, and contract metadata per team member.
          </p>
        </div>
        <Button size="sm" variant={adding ? "outline" : "default"} onClick={() => setAdding((v) => !v)}>
          <Plus className="size-4" />
          <span className="ml-1">{adding ? "Cancel" : "New contract"}</span>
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
            <Label htmlFor="ct-userId">User ID</Label>
            <Input id="ct-userId" name="userId" required placeholder="user.id from People Cost Ledger" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-contractType">Type</Label>
            <select id="ct-contractType" name="contractType" defaultValue="Contractor" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {contractTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-startDate">Start date</Label>
            <Input id="ct-startDate" name="startDate" type="date" required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-endDate">End date (blank = indefinite)</Label>
            <Input id="ct-endDate" name="endDate" type="date" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-noticePeriodDays">Notice period (days)</Label>
            <Input id="ct-noticePeriodDays" name="noticePeriodDays" type="number" min={0} defaultValue={14} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-status">Status</Label>
            <select id="ct-status" name="status" defaultValue="active" className="w-full rounded-md border bg-background px-3 py-2 text-sm">
              {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="ct-scopeOfWork">Scope of work</Label>
            <Textarea id="ct-scopeOfWork" name="scopeOfWork" rows={2} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-paymentTerms">Payment terms</Label>
            <Input id="ct-paymentTerms" name="paymentTerms" placeholder="Bi-weekly within 14 days" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ct-dialogRequirement">Dialog requirement</Label>
            <Input id="ct-dialogRequirement" name="dialogRequirement" placeholder="Yes / 36 videos per week" />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="ct-complianceNotes">Compliance notes</Label>
            <Textarea id="ct-complianceNotes" name="complianceNotes" rows={2} />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>{submitting ? "Saving…" : "Save contract"}</Button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[840px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">User</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Type</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Start</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">End</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Renewal</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={`ctskel-${i}`}><td colSpan={7} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td></tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No contracts on file.
                </td>
              </tr>
            ) : (
              items.map((c) => (
                <tr key={c.id} className="hover:bg-muted/20">
                  <td className="px-3 py-2.5 font-mono text-xs">{c.userId.slice(0, 8)}…</td>
                  <td className="px-3 py-2.5">{c.contractType}</td>
                  <td className="px-3 py-2.5 tabular-nums text-xs">{fmtDate(c.startDate)}</td>
                  <td className="px-3 py-2.5 tabular-nums text-xs">{fmtDate(c.endDate)}</td>
                  <td className="px-3 py-2.5">{renewalBadge(c)}</td>
                  <td className="px-3 py-2.5">
                    <select value={c.status} onChange={(e) => void changeStatus(c.id, e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs">
                      {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => void remove(c.id)} title="Delete">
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
