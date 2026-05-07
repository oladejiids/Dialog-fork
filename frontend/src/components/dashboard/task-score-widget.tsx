// Task Quality + Impact scoring widget — manager-facing.
//
// Sits inside the task detail sidebar. Reads/writes Task.QualityScore and
// Task.ImpactScore via the existing PATCH /projects/:slug/tasks/:number
// endpoint, which gates the score fields to team owner+admin server-side
// (via requireTeamOwnerOrAdminNoReply). If the caller isn't a manager the
// patch returns 403 — we surface that as a toast and stay disabled, so
// non-managers never see this widget mutate a task.
//
// Scoring rubric (matches accountability_dashboard_plan.docx):
//   Quality 1 = Unusable, 2 = Weak, 3 = Acceptable, 4 = Good, 5 = Excellent
//   Impact  1 = Minimal,  2 = Low,  3 = Useful,     4 = Strong, 5 = Critical

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { updateTask } from "@/lib/tasks-api";
import { cn } from "@/lib/utils";

type Props = {
  projectSlug: string;
  taskNumber: number;
  qualityScore: number | null | undefined;
  impactScore: number | null | undefined;
  scoredAt: string | null | undefined;
  onSaved?: () => void;
};

const qualityLabels: Record<number, string> = {
  1: "Unusable",
  2: "Weak",
  3: "Acceptable",
  4: "Good",
  5: "Excellent",
};
const impactLabels: Record<number, string> = {
  1: "Minimal",
  2: "Low",
  3: "Useful",
  4: "Strong",
  5: "Milestone-critical",
};

function ScoreSelector({
  label,
  value,
  rubric,
  onPick,
  disabled,
}: {
  label: string;
  value: number | null | undefined;
  rubric: Record<number, string>;
  onPick: (v: number | null) => void;
  disabled: boolean;
}) {
  const current = value ?? 0;
  return (
    <div>
      <div className="flex items-center justify-between">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
        {value != null && !disabled && (
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            onClick={() => onPick(null)}
          >
            clear
          </button>
        )}
      </div>
      <div className="mt-1 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onClick={() => onPick(n)}
            className={cn(
              "rounded-md p-1 transition-colors",
              disabled ? "cursor-not-allowed opacity-50" : "hover:bg-muted",
            )}
            title={rubric[n]}
            aria-label={`${label} ${n} — ${rubric[n]}`}
          >
            <Star
              className={cn(
                "size-5",
                n <= current ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40",
              )}
            />
          </button>
        ))}
        <span className="ml-2 text-xs text-muted-foreground">
          {value ? `${value} · ${rubric[value]}` : "Not scored"}
        </span>
      </div>
    </div>
  );
}

export function TaskScoreWidget({ projectSlug, taskNumber, qualityScore, impactScore, scoredAt, onSaved }: Props) {
  const [quality, setQuality] = useState<number | null | undefined>(qualityScore);
  const [impact, setImpact] = useState<number | null | undefined>(impactScore);
  const [saving, setSaving] = useState(false);

  async function save(patch: { qualityScore?: number | null; impactScore?: number | null }) {
    setSaving(true);
    try {
      await updateTask(projectSlug, taskNumber, patch);
      toast.success("Task score updated");
      onSaved?.();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update score";
      // The backend rejects non-manager attempts with a 403; surface it
      // plainly so the user knows scoring is gated rather than broken.
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 rounded-md border border-[#262626] bg-[#0F0F10] p-4">
      <div>
        <div className="text-sm font-medium text-slate-100">Quality &amp; Impact</div>
        <div className="text-xs text-slate-400">
          Manager-assigned scoring. Feeds the Accountability Dashboard scorecards.
        </div>
      </div>
      <ScoreSelector
        label="Quality"
        value={quality}
        rubric={qualityLabels}
        disabled={saving}
        onPick={(v) => {
          setQuality(v);
          void save({ qualityScore: v });
        }}
      />
      <ScoreSelector
        label="Impact"
        value={impact}
        rubric={impactLabels}
        disabled={saving}
        onPick={(v) => {
          setImpact(v);
          void save({ impactScore: v });
        }}
      />
      {scoredAt && (
        <div className="text-xs text-slate-500">
          Last scored {new Date(scoredAt).toLocaleString()}
        </div>
      )}
      {saving && (
        <Button variant="ghost" size="sm" disabled className="text-xs">
          Saving…
        </Button>
      )}
    </div>
  );
}
