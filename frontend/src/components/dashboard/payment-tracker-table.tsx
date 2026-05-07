// Payment Tracker — per-cycle payment audit and invoice download.
//
// Each row is one team member for the active cycle, showing the auto-derived
// checklist (contract active, compliance met, deliverables complete, blockers
// resolved, lead approved) plus the current payment status. When an invoice
// has been generated the user can download the PDF (rebuilt against the
// contractor template).

import { useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, Download, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { toast } from "sonner";
import { getDashboardPayments, type PaymentTrackerRow } from "@/lib/dashboard-api";

function initials(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.substring(0, 2).toUpperCase();
}

function formatUSD(v: number | undefined | null): string {
  if (v == null) return "—";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
}

const statusVariants: Record<string, string> = {
  pending_review:
    "bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 border-amber-500/30 dark:text-amber-300",
  approved:
    "bg-sky-500/15 text-sky-600 hover:bg-sky-500/20 border-sky-500/30 dark:text-sky-300",
  accepted:
    "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 border-emerald-500/30 dark:text-emerald-300",
  not_eligible:
    "bg-muted text-muted-foreground border-muted",
};

const statusLabels: Record<string, string> = {
  pending_review: "Pending review",
  approved: "Approved",
  accepted: "Accepted",
  not_eligible: "Not eligible",
};

function CheckIcon({ ok }: { ok: boolean }) {
  return ok ? (
    <Check className="size-4 text-emerald-500" aria-label="OK" />
  ) : (
    <X className="size-4 text-rose-500" aria-label="Missing" />
  );
}

function InvoiceDownloadButton({ teamId, invoiceId }: { teamId: string; invoiceId: string }) {
  async function download() {
    try {
      const res = await fetch(
        apiUrl(`teams/${teamId}/invoices/${invoiceId}/export?format=pdf`),
        { credentials: "include" },
      );
      if (!res.ok) {
        toast.error("Failed to download invoice");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("content-disposition")?.match(/filename="?([^";]+)"?/)?.[1] ?? `invoice_${invoiceId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to download invoice");
    }
  }
  return (
    <Button size="sm" variant="outline" onClick={() => void download()} title="Download invoice PDF">
      <Download className="size-3.5" />
      <span className="ml-1">PDF</span>
    </Button>
  );
}

export function PaymentTrackerTable({
  teamId,
  weekStart,
}: {
  teamId: string;
  weekStart: string;
}) {
  const [rows, setRows] = useState<PaymentTrackerRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getDashboardPayments(teamId, weekStart)
      .then((res) => {
        if (cancelled) return;
        setRows(res.items);
      })
      .catch(() => {
        if (cancelled) return;
        setRows([]);
        toast.error("Failed to load payment tracker");
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId, weekStart]);

  return (
    <div className="rounded-lg border">
      <div className="border-b p-3">
        <h3 className="text-sm font-medium">Payment Tracker</h3>
        <p className="text-xs text-muted-foreground">
          Auto-derived checklist for this cycle's payouts. All boxes must be checked before a payment can be released.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="bg-muted/30">
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Member</th>
              <th className="px-3 py-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Active</th>
              <th className="px-3 py-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Compliance</th>
              <th className="px-3 py-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Deliverables</th>
              <th className="px-3 py-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Blockers</th>
              <th className="px-3 py-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Lead approved</th>
              <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">Suggested</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</th>
              <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Invoice</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={`pskel-${i}`}>
                  <td colSpan={9} className="px-3 py-3"><Skeleton className="h-6 w-full" /></td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No members in this cycle.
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
                          {r.serviceTier || "no tier"}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center"><CheckIcon ok={r.contractActive} /></td>
                  <td className="px-3 py-2.5 text-center">
                    <div className="flex flex-col items-center gap-0.5">
                      <CheckIcon ok={r.complianceMet} />
                      <span className="text-xs text-muted-foreground tabular-nums">{r.compliancePct}%</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center"><CheckIcon ok={r.deliverablesComplete} /></td>
                  <td className="px-3 py-2.5 text-center"><CheckIcon ok={r.blockersResolved} /></td>
                  <td className="px-3 py-2.5 text-center"><CheckIcon ok={r.leadApproved} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-medium">{formatUSD(r.suggestedAmount)}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="outline" className={statusVariants[r.paymentStatus] ?? ""}>
                      {statusLabels[r.paymentStatus] ?? r.paymentStatus}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    {r.invoiceId ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {r.invoiceNumber ?? "—"}
                        </span>
                        <InvoiceDownloadButton teamId={teamId} invoiceId={r.invoiceId} />
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">No invoice yet</span>
                    )}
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
