// Settings → Invoicing tab: billing-profile editor.
//
// Two side-by-side cards:
//   1. Your invoice details (FROM block) — name (read-only from auth), email
//      (read-only), phone, address, identifier, social handle, plus payment
//      method + crypto wallet.
//   2. Team billing details (BILL TO block) — only editable for team
//      owners/admins; the backend rejects non-managers anyway.

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  getMyBillingProfile,
  getTeamBillingProfile,
  patchMyBillingProfile,
  patchTeamBillingProfile,
  type TeamBillingProfile,
  type UserBillingProfile,
} from "@/lib/dashboard-api";

function nullable(v: string | undefined): string {
  return (v ?? "").toString();
}

export function BillingProfileForm({ teamId, teamName }: { teamId: string | null; teamName: string }) {
  const [me, setMe] = useState<UserBillingProfile | null>(null);
  const [team, setTeam] = useState<TeamBillingProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingMe, setSavingMe] = useState(false);
  const [savingTeam, setSavingTeam] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getMyBillingProfile().catch(() => null),
      teamId ? getTeamBillingProfile(teamId).catch((e: Error) => {
        // Most contractors don't have permission to view team billing —
        // surface a hint rather than dumping a toast on every page load.
        setTeamError(e?.message ?? "Failed to load team billing");
        return null;
      }) : Promise.resolve(null),
    ])
      .then(([m, t]) => {
        if (cancelled) return;
        setMe(m ?? {});
        setTeam(t);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  async function saveMe(form: HTMLFormElement) {
    const data = new FormData(form);
    const payload: UserBillingProfile = {
      phone: (data.get("phone") as string) || "",
      billingAddress: (data.get("billingAddress") as string) || "",
      billingIdentifier: (data.get("billingIdentifier") as string) || "",
      billingSocial: (data.get("billingSocial") as string) || "",
      signatureUrl: (data.get("signatureUrl") as string) || "",
      paymentMethod: (data.get("paymentMethod") as string) || "",
      walletAsset: (data.get("walletAsset") as string) || "",
      walletNetwork: (data.get("walletNetwork") as string) || "",
      walletAddress: (data.get("walletAddress") as string) || "",
    };
    setSavingMe(true);
    try {
      const next = await patchMyBillingProfile(payload);
      setMe(next);
      toast.success("Invoice details saved");
    } catch {
      toast.error("Failed to save invoice details");
    } finally {
      setSavingMe(false);
    }
  }

  async function saveTeam(form: HTMLFormElement) {
    if (!teamId) return;
    const data = new FormData(form);
    const payload = {
      billingAddress: (data.get("teamBillingAddress") as string) || "",
      licenseNumber: (data.get("licenseNumber") as string) || "",
    };
    setSavingTeam(true);
    try {
      const next = await patchTeamBillingProfile(teamId, payload);
      setTeam(next);
      toast.success("Team billing saved");
    } catch {
      toast.error("Failed to save team billing");
    } finally {
      setSavingTeam(false);
    }
  }

  if (loading) {
    return <Skeleton className="h-64 w-full" />;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border p-4 sm:p-6">
        <h2 className="text-base font-medium">Your invoice details</h2>
        <p className="text-sm text-muted-foreground">
          Printed under <span className="font-medium">FROM</span> on every invoice the dashboard generates for you, plus the
          payment instructions panel. All fields are optional but missing values show as placeholders on the rendered PDF.
        </p>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveMe(e.currentTarget);
          }}
        >
          <div className="sm:col-span-2 space-y-1">
            <Label htmlFor="billingAddress">Address</Label>
            <Textarea
              id="billingAddress"
              name="billingAddress"
              rows={3}
              placeholder={"P.O. Box 123\nCity, Country"}
              defaultValue={nullable(me?.billingAddress)}
            />
            <p className="text-xs text-muted-foreground">One line per row, or use semicolons. Empty lines are dropped.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" name="phone" defaultValue={nullable(me?.phone)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="billingIdentifier">Identifier (tax/registration ID)</Label>
            <Input id="billingIdentifier" name="billingIdentifier" defaultValue={nullable(me?.billingIdentifier)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="billingSocial">Social handle (optional)</Label>
            <Input id="billingSocial" name="billingSocial" defaultValue={nullable(me?.billingSocial)} placeholder="discord/telegram" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="signatureUrl">Signature image URL (optional)</Label>
            <Input id="signatureUrl" name="signatureUrl" defaultValue={nullable(me?.signatureUrl)} placeholder="https://..." />
          </div>

          <div className="sm:col-span-2 mt-2">
            <h3 className="text-sm font-medium">Payment instructions</h3>
            <p className="text-xs text-muted-foreground">Defaults to crypto stablecoin payments to match the company template.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="paymentMethod">Payment method</Label>
            <Input id="paymentMethod" name="paymentMethod" defaultValue={nullable(me?.paymentMethod)} placeholder="Cryptocurrency (stablecoin)" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="walletAsset">Asset</Label>
            <Input id="walletAsset" name="walletAsset" defaultValue={nullable(me?.walletAsset)} placeholder="USDC" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="walletNetwork">Network</Label>
            <Input id="walletNetwork" name="walletNetwork" defaultValue={nullable(me?.walletNetwork)} placeholder="SOL - Solana" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="walletAddress">Wallet address</Label>
            <Input id="walletAddress" name="walletAddress" defaultValue={nullable(me?.walletAddress)} />
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" disabled={savingMe} size="sm">
              {savingMe ? "Saving…" : "Save invoice details"}
            </Button>
          </div>
        </form>
      </div>

      <div className="rounded-lg border p-4 sm:p-6">
        <h2 className="text-base font-medium">Team billing details</h2>
        <p className="text-sm text-muted-foreground">
          Printed under <span className="font-medium">BILL TO</span> on invoices generated by <span className="font-medium">{teamName || "this team"}</span>. Editable by team owners and admins.
        </p>
        {teamError ? (
          <p className="mt-3 text-sm text-muted-foreground">
            You don't have permission to edit team billing details. Ask a team owner or admin to fill these in.
          </p>
        ) : (
          <form
            className="mt-4 grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveTeam(e.currentTarget);
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="teamBillingAddress">Registered address</Label>
              <Textarea
                id="teamBillingAddress"
                name="teamBillingAddress"
                rows={3}
                placeholder={"Street\nCity, Country"}
                defaultValue={nullable(team?.billingAddress)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="licenseNumber">License / registration number</Label>
              <Input id="licenseNumber" name="licenseNumber" defaultValue={nullable(team?.licenseNumber)} />
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={savingTeam || !teamId} size="sm">
                {savingTeam ? "Saving…" : "Save team billing"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
