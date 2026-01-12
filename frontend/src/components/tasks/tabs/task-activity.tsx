import type { TaskActivity, TaskView } from "@/types/tasks";
import { ChevronRight, LinkIcon, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsFromName } from "../util";
import { formatTimeAgo } from "@/lib/date";
import { UserIcon as User } from "../../ui/user";
import { Button } from "@/components/ui/button";

export function TaskActivity({ task }: { task: TaskView }) {
  const [commentText, setCommentText] = useState("");

  const mockActivities: TaskActivity[] = useMemo(() => {
    if (!task) return [];
    return [
      {
        id: "1",
        type: "task_created",
        userId: "user-1",
        userName: "Antigravity",
        userAvatar:
          "https://api.dicebear.com/7.x/avataaars/svg?seed=Antigravity",
        createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "2",
        type: "state_changed",
        userId: "user-2",
        userName: "John Doe",
        userAvatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=John",
        oldValue: "Backlog",
        newValue: "Todo",
        createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "3",
        type: "comment",
        userId: "user-3",
        userName: "Jane Smith",
        userAvatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=Jane",
        commentBody:
          "I've started looking into the initial design requirements.",
        createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: "4",
        type: "state_changed",
        userId: "user-1",
        userName: "Antigravity",
        userAvatar:
          "https://api.dicebear.com/7.x/avataaars/svg?seed=Antigravity",
        oldValue: "Todo",
        newValue: "In Progress",
        createdAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ];
  }, [task]);

  return (
    <>
      <div className="space-y-3">
        <button className="flex items-center justify-between w-full group/sec">
          <div className="flex items-center gap-2 text-[#A3A3A3]">
            <ChevronRight className="h-4 w-4 rotate-90" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Created from meeting
            </span>
          </div>
          <Plus className="h-3.5 w-3.5 text-[#858699] opacity-0 group-hover/sec:opacity-100 transition-opacity" />
        </button>
        <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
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
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Activity</h3>
          <div className="flex -space-x-2">
            {Array.from(new Set(mockActivities.map((a) => a.userId)))
              .slice(0, 3)
              .map((uid) => {
                const activity = mockActivities.find((a) => a.userId === uid);
                return (
                  <Avatar
                    key={uid}
                    className="h-6 w-6 border-2 border-[#1A1B1E]"
                  >
                    <AvatarImage src={activity?.userAvatar} />
                    <AvatarFallback className="text-[8px]">
                      {initialsFromName(activity?.userName || "")}
                    </AvatarFallback>
                  </Avatar>
                );
              })}
          </div>
        </div>

        <div className="relative pl-6 space-y-8 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[1px] before:bg-white/[0.06]">
          {mockActivities.map((activity) => (
            <div key={activity.id} className="relative">
              <div className="absolute -left-[23px] top-1 h-2.5 w-2.5 rounded-full bg-[#1A1B1E] border border-[#858699] flex items-center justify-center">
                {activity.type === "state_changed" && (
                  <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                )}
                {activity.type === "comment" && (
                  <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                )}
              </div>
              <div className="space-y-1">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="font-semibold text-white">
                    {activity.userName}
                  </span>
                  <span className="text-[#858699]">
                    {activity.type === "task_created" && "created the issue."}
                    {activity.type === "state_changed" &&
                      `changed status from ${activity.oldValue} to ${activity.newValue}.`}
                    {activity.type === "title_updated" && "updated the title."}
                    {activity.type === "description_updated" &&
                      "updated the description."}
                  </span>
                  <span className="text-xs text-[#52526F]">
                    {formatTimeAgo(activity.createdAt)}
                  </span>
                </div>
                {activity.type === "comment" && (
                  <div className="mt-2 text-[#EEEFFC] text-sm leading-relaxed">
                    {activity.commentBody}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Comment Input */}
          <div className="relative pt-4">
            <User className="h-4.5 w-4.5 m-auto mt-1 text-[#858699]" />
            <div className="bg-[#262626] rounded-xl border border-white/[0.04] p-3 space-y-3">
              <textarea
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Leave a comment..."
                className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 resize-none min-h-[80px] text-[#EEEFFC]"
              />
              <div className="flex items-center justify-between pt-2 border-t border-white/[0.04]">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-[#858699]"
                >
                  <LinkIcon className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  className="bg-white text-black hover:bg-slate-200 h-8 font-semibold rounded-lg px-4"
                  onClick={() => {}}
                  disabled={!commentText.trim()}
                >
                  Comment
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
