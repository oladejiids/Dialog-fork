import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { TaskActivity, TaskView } from "@/types/tasks";
import { initialsFromName } from "../util";
import {
  AlignLeft,
  Calendar,
  GitCommit,
  LinkIcon,
  MessageSquare,
  Plus,
  RefreshCw,
  Tag,
  Type,
  UserCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { formatTimeAgo } from "@/lib/date";
import { useEffect, useState } from "react";
import { addTaskComment, fetchTaskActivity } from "@/lib/tasks-api";
import { Button } from "@/components/ui/button";
import { UserIcon as User } from "../../ui/user";

const ACTIVITY_ICONS: Record<string, any> = {
  task_created: Plus,
  state_changed: RefreshCw,
  title_updated: Type,
  description_updated: AlignLeft,
  priority_updated: UserCheck,
  assignee_added: UserPlus,
  assignee_removed: UserMinus,
  comment_added: MessageSquare,
  tag_added: Tag,
  tag_removed: Tag,
  due_date_updated: Calendar,
  parent_changed: GitCommit,
  dependency_added: LinkIcon,
  dependency_removed: LinkIcon,
};

export function ActivityTimeline({
  task,
  nonce,
}: {
  task: TaskView;
  nonce: number;
}) {
  const [commentText, setCommentText] = useState("");
  const [activities, setActivities] = useState<TaskActivity[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadActivities = async () => {
    try {
      const data = await fetchTaskActivity(task.projectSlug, task.number);
      setActivities(data.items);
    } catch (error) {
      console.error("Failed to load activities", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadActivities();
  }, [task.projectSlug, task.number, nonce]);

  const handlePostComment = async () => {
    if (!commentText.trim()) return;
    try {
      await addTaskComment(task.projectSlug, task.number, commentText);
      setCommentText("");
      loadActivities();
    } catch (error) {
      console.error("Failed to post comment", error);
    }
  };
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">Activity</h3>
        <div className="flex -space-x-2">
          {Array.from(new Set(activities.map((a) => a.userId)))
            .slice(0, 3)
            .map((uid) => {
              const activity = activities.find((a) => a.userId === uid);
              return (
                <Avatar key={uid} className="h-6 w-6 border-2 border-[#1A1B1E]">
                  <AvatarImage src={activity?.userAvatar} />
                  <AvatarFallback className="text-[8px]">
                    {initialsFromName(activity?.userName || "")}
                  </AvatarFallback>
                </Avatar>
              );
            })}
        </div>
      </div>

      <div className="relative pl-6 space-y-8 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[1px] before:bg-white/[0.06] max-h-[calc(100vh-680px)] overflow-y-auto">
        {isLoading ? (
          <div className="text-xs text-[#858699] animate-pulse">
            Loading activity...
          </div>
        ) : (
          activities.map((activity) => {
            const Icon = ACTIVITY_ICONS[activity.type] || MessageSquare;
            return (
              <div key={activity.id} className="relative">
                <div className="absolute -left-[23px] top-1 h-2.5 w-2.5 rounded-full bg-[#1A1B1E] border border-[#858699] flex items-center justify-center">
                  <Icon className="h-1.5 w-1.5 text-white" />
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
                      {activity.type === "title_updated" &&
                        `updated the title from "${activity.oldValue}" to "${activity.newValue}".`}
                      {activity.type === "description_updated" &&
                        "updated the description."}
                      {activity.type === "comment_added" && "commented."}
                      {activity.type === "due_date_updated" &&
                        `set due date to ${activity.newValue}.`}
                      {activity.type === "assignee_added" &&
                        `assigned ${activity.newValue}.`}
                      {activity.type === "assignee_removed" &&
                        `unassigned ${activity.oldValue}.`}
                      {activity.type === "tag_added" &&
                        `added tag "${activity.newValue}".`}
                      {activity.type === "tag_removed" &&
                        `removed tag "${activity.oldValue}".`}
                      {activity.type === "parent_changed" &&
                        (activity.newValue
                          ? `changed parent to ${activity.newValue}.`
                          : "removed parent.")}
                      {activity.type === "dependency_added" &&
                        `added dependency ${activity.newValue}.`}
                      {activity.type === "dependency_removed" &&
                        `removed dependency ${activity.oldValue}.`}
                    </span>
                    <span className="text-xs text-[#52526F]">
                      {formatTimeAgo(activity.createdAt)}
                    </span>
                  </div>
                  {activity.type === "comment_added" && (
                    <div className="mt-2 p-3 bg-white/[0.02] rounded-lg border border-white/[0.04] text-[#EEEFFC] text-sm leading-relaxed">
                      {activity.commentBody}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Comment Input */}
      <div className="relative">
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
              onClick={handlePostComment}
              disabled={!commentText.trim()}
            >
              Comment
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
