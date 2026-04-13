import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { ProjectVerticalStateCard } from "@/types/tasks";

type DraftByVertical = Record<
  string,
  { state: string; nextAction: string; blockerNote: string; saving?: boolean }
>;

const stateClasses: Record<string, string> = {
  "On Track": "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  "At Risk": "bg-amber-500/15 text-amber-300 border-amber-400/30",
  Blocked: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  Done: "bg-blue-500/15 text-blue-300 border-blue-400/30",
};

export function VerticalStateCards({
  projectSlug,
  states,
  onConfirm,
  showEmptyState,
  emptyHint,
}: {
  projectSlug: string;
  states: ProjectVerticalStateCard[];
  onConfirm: (args: {
    projectSlug: string;
    vertical: string;
    state?: string;
    nextAction?: string;
    blockerNote?: string;
    clearConfirmation?: boolean;
  }) => Promise<void>;
  showEmptyState?: boolean;
  emptyHint?: string;
}) {
  const [drafts, setDrafts] = useState<DraftByVertical>({});

  useEffect(() => {
    const next: DraftByVertical = {};
    for (const state of states) {
      next[state.vertical] = {
        state: state.confirmedState || state.effectiveState || "On Track",
        nextAction: state.nextAction || "",
        blockerNote: state.blockerNote || "",
      };
    }
    setDrafts(next);
  }, [states]);

  const ordered = useMemo(
    () => [...states].sort((a, b) => a.vertical.localeCompare(b.vertical)),
    [states]
  );

  if (ordered.length === 0 && !showEmptyState) {
    return null;
  }

  if (ordered.length === 0 && showEmptyState) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-[#404040] bg-[#0f0f10] p-3">
        <p className="text-sm font-medium text-slate-200">No workstream PM states yet</p>
        <p className="mt-1 text-xs text-[#9ca3af]">
          {emptyHint ||
            "Assign tasks to workstreams to auto-generate PM state cards."}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {ordered.map((state) => {
        const draft = drafts[state.vertical] || {
          state: state.effectiveState || "On Track",
          nextAction: state.nextAction || "",
          blockerNote: state.blockerNote || "",
        };

        const statusClass =
          stateClasses[state.effectiveState] ||
          "bg-slate-500/15 text-slate-300 border-slate-400/30";

        return (
          <div
            key={`${projectSlug}:${state.vertical}`}
            className="rounded-xl border border-[#404040] bg-[#0f0f10] p-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-200">
                {state.vertical}
              </p>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusClass}`}
              >
                {state.effectiveState}
              </span>
            </div>

            <div className="space-y-2">
              <div className="grid gap-1">
                <label className="text-[10px] uppercase tracking-wide text-[#9ca3af]">
                  State
                </label>
                <select
                  value={draft.state}
                  onChange={(event) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [state.vertical]: {
                        ...draft,
                        state: event.target.value,
                      },
                    }))
                  }
                  className="h-8 rounded-md border border-[#404040] bg-[#09090b] px-2 text-xs text-slate-200"
                >
                  {["On Track", "At Risk", "Blocked", "Done"].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-1">
                <label className="text-[10px] uppercase tracking-wide text-[#9ca3af]">
                  Next Action
                </label>
                <input
                  value={draft.nextAction}
                  onChange={(event) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [state.vertical]: {
                        ...draft,
                        nextAction: event.target.value,
                      },
                    }))
                  }
                  className="h-8 rounded-md border border-[#404040] bg-[#09090b] px-2 text-xs text-slate-200"
                  placeholder="What should happen next?"
                />
              </div>

              <div className="grid gap-1">
                <label className="text-[10px] uppercase tracking-wide text-[#9ca3af]">
                  Blocker
                </label>
                <input
                  value={draft.blockerNote}
                  onChange={(event) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [state.vertical]: {
                        ...draft,
                        blockerNote: event.target.value,
                      },
                    }))
                  }
                  className="h-8 rounded-md border border-[#404040] bg-[#09090b] px-2 text-xs text-slate-200"
                  placeholder="What is blocking this workstream?"
                />
              </div>

              <div className="mt-2 flex items-center gap-2">
                <Button
                  size="sm"
                  className="h-8 px-3 text-xs"
                  disabled={Boolean(draft.saving)}
                  onClick={async () => {
                    setDrafts((prev) => ({
                      ...prev,
                      [state.vertical]: { ...draft, saving: true },
                    }));
                    try {
                      await onConfirm({
                        projectSlug,
                        vertical: state.vertical,
                        state: draft.state,
                        nextAction: draft.nextAction,
                        blockerNote: draft.blockerNote,
                      });
                      toast.success(`${state.vertical} workstream updated`);
                    } catch (err: any) {
                      toast.error(err?.message || "Failed to update workstream");
                    } finally {
                      setDrafts((prev) => ({
                        ...prev,
                        [state.vertical]: { ...draft, saving: false },
                      }));
                    }
                  }}
                >
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 px-3 text-xs border-[#404040] bg-transparent text-slate-300"
                  disabled={Boolean(draft.saving)}
                  onClick={async () => {
                    setDrafts((prev) => ({
                      ...prev,
                      [state.vertical]: { ...draft, saving: true },
                    }));
                    try {
                      await onConfirm({
                        projectSlug,
                        vertical: state.vertical,
                        clearConfirmation: true,
                      });
                      toast.success(`${state.vertical} reset to auto state`);
                    } catch (err: any) {
                      toast.error(err?.message || "Failed to reset workstream");
                    } finally {
                      setDrafts((prev) => ({
                        ...prev,
                        [state.vertical]: { ...draft, saving: false },
                      }));
                    }
                  }}
                >
                  Reset
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
