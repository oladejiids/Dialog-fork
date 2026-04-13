import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import type { ProjectVerticalStateHistoryEntry } from "@/types/tasks";

const sourceClass: Record<string, string> = {
  auto: "bg-slate-500/15 text-slate-300 border-slate-400/30",
  manual: "bg-sky-500/15 text-sky-300 border-sky-400/30",
};

type Props = {
  items: ProjectVerticalStateHistoryEntry[];
  loading?: boolean;
  total?: number;
  memberNameById?: Record<string, string>;
  onRefresh?: () => void;
};

export function VerticalStateHistory({
  items,
  loading,
  total,
  memberNameById,
  onRefresh,
}: Props) {
  const displayed = useMemo(() => (items || []).slice(0, 15), [items]);

  return (
    <div className="mt-3 rounded-xl border border-[#404040] bg-[#0f0f10] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#9ca3af]">
            Workstream State History
          </p>
          <p className="text-[11px] text-[#6b7280]">
            {typeof total === "number"
              ? `Showing ${displayed.length} of ${total} updates`
              : `${displayed.length} recent updates`}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 border-[#404040] bg-transparent px-2 text-[11px]"
          onClick={onRefresh}
          disabled={Boolean(loading)}
        >
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {displayed.length === 0 ? (
        <p className="text-xs text-[#9ca3af]">
          {loading ? "Loading history..." : "No state history yet."}
        </p>
      ) : (
        <div className="space-y-2">
          {displayed.map((entry) => {
            const actorLabel = entry.actorUserId
              ? memberNameById?.[entry.actorUserId] || entry.actorUserId
              : "System";
            const stateChange = entry.oldState
              ? `${entry.oldState} -> ${entry.newState}`
              : entry.newState;
            const sourceLabel = (entry.source || "auto").toLowerCase();

            return (
              <div
                key={entry.id}
                className="rounded-md border border-[#262626] bg-[#0a0a0a] px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded bg-[#1a1a1a] px-2 py-0.5 font-medium text-slate-200">
                    {entry.vertical}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-medium ${
                      sourceClass[sourceLabel] ||
                      "bg-slate-500/15 text-slate-300 border-slate-400/30"
                    }`}
                  >
                    {sourceLabel}
                  </span>
                  <span className="font-medium text-slate-200">{stateChange}</span>
                  <span className="text-[#6b7280]">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9ca3af]">
                  <span>By: {actorLabel}</span>
                  {entry.nextTaskNumber ? <span>Next: #{entry.nextTaskNumber}</span> : null}
                  {entry.note ? <span className="max-w-full truncate">Note: {entry.note}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
