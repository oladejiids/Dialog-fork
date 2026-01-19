import type { TaskActivity, TaskView } from "@/types/tasks";
import { ChevronRight, Plus } from "lucide-react";
import { ActivityTimeline } from "./activity-timeline";

export function TaskActivity({
  task,
  nonce,
}: {
  task: TaskView;
  nonce: number;
}) {
  return (
    <>
      <div className="space-y-3">
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2 text-[#A3A3A3]">
            <ChevronRight className="h-4 w-4 rotate-90" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Created from meeting
            </span>
            <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded text-white/20 font-medium normal-case tracking-normal ml-2">
              Coming Soon
            </span>
          </div>
        </div>
        <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1 opacity-40 pointer-events-none select-none">
          <p className="text-sm font-medium text-white">Design Review</p>
          <p className="text-xs text-[#858699]">Dec 12, 11:30am - 12:30pm</p>
        </div>
      </div>

      {/* Video updates */}
      <div className="space-y-3">
        <button className="flex items-center justify-between w-full group/sec">
          <div className="flex items-center gap-2 text-[#A3A3A3]">
            <ChevronRight className="h-4 w-4 rotate-90" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Video updates
            </span>
          </div>
          <Plus className="h-3.5 w-3.5 text-[#858699] opacity-0 group-hover/sec:opacity-100 transition-opacity" />
        </button>
        <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
          <p className="text-sm font-medium text-white">
            GW- work updates- 29 Dec
          </p>
          <p className="text-xs text-[#858699]">Dec 29, 10:00pm</p>
        </div>
      </div>

      <div className="h-[1px] bg-white/[0.04] -mx-6" />

      {/* Activity Timeline */}
      <ActivityTimeline task={task} nonce={nonce} />
    </>
  );
}
