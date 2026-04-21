import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { ProjectMember, TaskActivity, TaskView } from "@/types/tasks";
import { initialsFromName } from "../util";
import {
  Calendar,
  Circle,
  GitCommit,
  LinkIcon,
  MessageSquare,
  Pencil,
  Plus,
  Tag,
  Type,
  User,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { formatTimeAgo } from "@/lib/date";
import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { cn } from "@/lib/utils";
import {
  addTaskComment,
  fetchTaskActivity,
  fetchProjectMembers,
} from "@/lib/tasks-api";
import { Button } from "@/components/ui/button";
import { PriorityIndicator } from "../priority-indicator";
import { UserPopover } from "../user-popover";
import { TaskPopover } from "../task-popover";
import { RichTextWithPreviews } from "@/components/link-previews/rich-text-with-previews";
import { AttachmentPicker } from "@/components/attachments/attachment-picker";
import { AttachmentList } from "@/components/attachments/attachment-list";
import type { FileAsset } from "@/lib/files-api";
import { attachFilesToContext, listContextFiles } from "@/lib/files-api";
import { TimeInsertPopover } from "@/components/time/time-insert-popover";
import { DiscordTimeText } from "@/components/time/discord-time-text";

const ACTIVITY_ICONS: Record<string, any> = {
  task_created: User,
  state_changed: Circle,
  title_updated: Type,
  description_updated: Pencil,
  priority_updated: Pencil,
  assignee_added: UserPlus,
  assignee_removed: UserMinus,
  comment_added: MessageSquare,
  tag_added: Tag,
  tag_removed: Tag,
  due_date_updated: Calendar,
  parent_changed: GitCommit,
  dependency_added: LinkIcon,
  dependency_removed: LinkIcon,
  progress_updated: Pencil,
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
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [totalActivities, setTotalActivities] = useState(0);
  const [commentAttachments, setCommentAttachments] = useState<FileAsset[]>([]);
  const [attachmentsByActivityId, setAttachmentsByActivityId] = useState<
    Record<string, FileAsset[]>
  >({});

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionTriggerIndex, setMentionTriggerIndex] = useState<number | null>(
    null
  );
  const [mentionIndex, setMentionIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const PAGE_SIZE = 20;

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return members
      .filter(
        (m) =>
          (m.name || "").toLowerCase().includes(q) ||
          (m.userName || "").toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [mentionQuery, members]);

  const loadActivities = async (offset = 0) => {
    try {
      const resp = await fetchTaskActivity(task.projectSlug, task.number, {
        limit: PAGE_SIZE,
        offset: offset,
      });
      if (offset === 0) {
        setActivities(resp.items);
      } else {
        setActivities((prev) => [...prev, ...resp.items]);
      }
      setTotalActivities(resp.total);
    } catch (error) {
      console.error("Failed to load activities", error);
    }
  };

  const loadMore = async () => {
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    await loadActivities(activities.length);
    setIsLoadingMore(false);
  };

  const loadMembers = async () => {
    try {
      const data = await fetchProjectMembers(task.projectSlug);
      setMembers(data);
    } catch (error) {
      console.error("Failed to load project members", error);
    }
  };

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      await Promise.all([loadActivities(), loadMembers()]);
      setIsLoading(false);
    };
    init();
  }, [task.projectSlug, task.number, nonce]);

  useEffect(() => {
    let active = true;
    const loadAttachmentMap = async () => {
      const commentActivities = activities.filter(
        (activity) => activity.type === "comment_added",
      );
      if (commentActivities.length === 0) {
        if (active) setAttachmentsByActivityId({});
        return;
      }
      try {
        const results = await Promise.all(
          commentActivities.map((activity) =>
            listContextFiles("task_comment", activity.id),
          ),
        );
        if (!active) return;
        const next: Record<string, FileAsset[]> = {};
        commentActivities.forEach((activity, idx) => {
          next[activity.id] = (results[idx] ?? []).map((item) => item.file);
        });
        setAttachmentsByActivityId(next);
      } catch {
        if (active) setAttachmentsByActivityId({});
      }
    };
    void loadAttachmentMap();
    return () => {
      active = false;
    };
  }, [activities]);

  const insertMention = useCallback(
    (user: ProjectMember) => {
      if (mentionTriggerIndex === null) return;
      const before = commentText.slice(0, mentionTriggerIndex);
      const queryLen = (mentionQuery ?? "").length;
      const after = commentText.slice(mentionTriggerIndex + 1 + queryLen);
      const name = (user.name || user.userName || "").replace(/\s+/g, "_");
      const mentionText = `@${name} `;
      const nextValue = `${before}${mentionText}${after}`;
      setCommentText(nextValue);
      setMentionQuery(null);
      setMentionTriggerIndex(null);
      setMentionIndex(0);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const caretPos = (before + mentionText).length;
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(caretPos, caretPos);
        }
      });
    },
    [mentionTriggerIndex, mentionQuery, commentText]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % mentionSuggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex(
          (prev) =>
            (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length
        );
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const selected =
          mentionSuggestions[mentionIndex] || mentionSuggestions[0];
        if (selected) insertMention(selected);
        return;
      }
      if (e.key === "Escape") {
        setMentionQuery(null);
        setMentionTriggerIndex(null);
        setMentionIndex(0);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handlePostComment();
    }
  };

  const handlePostComment = async () => {
    if (!commentText.trim()) return;
    try {
      const created = await addTaskComment(task.projectSlug, task.number, commentText);
      if (commentAttachments.length > 0) {
        await attachFilesToContext({
          contextType: "task_comment",
          contextId: created.id,
          fileIds: commentAttachments.map((file) => file.id),
        });
      }
      setCommentText("");
      setCommentAttachments([]);
      setMentionQuery(null);
      setMentionTriggerIndex(null);
      setMentionIndex(0);
      // Reset view to top and load activities to show the new comment
      await loadActivities(0);
    } catch (error) {
      console.error("Failed to post comment", error);
    }
  };

  const renderCommentBody = (text?: string) => {
    if (!text) return null;
    const parts = text.split(/(@\w+)/g);
    return parts.map((part, i) => {
      if (part.startsWith("@")) {
        const nameWithUnderscores = part.slice(1);
        const nameWithSpaces = nameWithUnderscores.replace(/_/g, " ");
        return (
          <span
            key={i}
            className="text-blue-400 font-medium hover:underline cursor-pointer"
          >
            @{nameWithSpaces}
          </span>
        );
      }
      return <DiscordTimeText key={i} text={part} />;
    });
  };

  const handleInsertTimeToken = useCallback(
    (token: string) => {
      const insertion = `${token} `;
      const textarea = textareaRef.current;
      if (!textarea) {
        setCommentText((prev) => `${prev}${insertion}`);
        return;
      }

      const start = textarea.selectionStart ?? commentText.length;
      const end = textarea.selectionEnd ?? commentText.length;
      const next = `${commentText.slice(0, start)}${insertion}${commentText.slice(end)}`;
      setCommentText(next);

      requestAnimationFrame(() => {
        textarea.focus();
        const cursor = start + insertion.length;
        textarea.setSelectionRange(cursor, cursor);
      });
    },
    [commentText]
  );

  const hasMore = activities.length < totalActivities;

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

      <div className="relative pl-1 space-y-0 min-h-[220px] max-h-[360px] sm:max-h-[calc(100vh-520px)] overflow-y-auto custom-scrollbar">
        {isLoading ? (
          <div className="text-xs text-[#858699] animate-pulse py-4">
            Loading activity...
          </div>
        ) : activities.length === 0 ? (
          <div className="text-xs text-[#52526F] py-4 italic">
            No activity yet.
          </div>
        ) : (
          <>
            {activities.map((activity, i) => {
              const Icon = ACTIVITY_ICONS[activity.type] || MessageSquare;
              const isVideoUpdate =
                activity.type === "comment_added" &&
                activity.commentBody?.toLowerCase().includes("video update");
              const isSelfAssigned =
                activity.type === "assignee_added" &&
                activity.newValue === activity.userName;

              const initiator = members.find(
                (m) => m.userId === activity.userId
              );
              const getMemberByName = (name: string) =>
                members.find((m) => m.name === name || m.userName === name);

              return (
                <div key={activity.id} className="relative group">
                  {/* Timeline Line */}
                  {(i !== activities.length - 1 || hasMore) && (
                    <div className="absolute left-[11.5px] top-8 bottom-0 w-[1px] bg-white/[0.06]" />
                  )}

                  <div className="flex gap-4 py-3">
                    <div className="relative flex-shrink-0 w-6 flex justify-center">
                      {activity.type === "task_created" ||
                      (activity.type === "assignee_added" && isSelfAssigned) ? (
                        <Avatar className="h-6 w-6 ring-1 ring-white/[0.05]">
                          <AvatarImage src={activity.userAvatar} />
                          <AvatarFallback className="text-[10px] bg-[#2C2D31] text-[#EEEFFC]">
                            {initialsFromName(activity.userName)}
                          </AvatarFallback>
                        </Avatar>
                      ) : isVideoUpdate ? (
                        <div className="h-6 w-6 flex items-center justify-center">
                          <Plus className="h-4 w-4 text-[#858699]" />
                        </div>
                      ) : (
                        <div className="h-6 w-6 flex items-center justify-center">
                          <Icon
                            className={cn(
                              "h-[14px] w-[14px]",
                              activity.type === "state_changed"
                                ? "text-yellow-500/80 stroke-[2.5px]"
                                : "text-[#858699]"
                            )}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 pt-0.5">
                      <div className="flex items-center flex-wrap gap-x-1.5 text-[13.5px] leading-tight">
                        <UserPopover
                          user={
                            initiator || {
                              name: activity.userName,
                              avatarUrl: activity.userAvatar,
                            }
                          }
                        >
                          <span className="font-medium text-[#EEEFFC]">
                            {activity.userName || "anon"}
                          </span>
                        </UserPopover>

                        {/* Content Renderer */}
                        {activity.type === "task_created" && (
                          <span className="text-[#858699]">
                            created the issue.
                          </span>
                        )}
                        {activity.type === "title_updated" && (
                          <span className="text-[#858699]">
                            updated the title to{" "}
                            <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                              {activity.newValue}
                            </span>
                            .
                          </span>
                        )}
                        {activity.type == "dependency_added" && (
                          <span className="text-[#858699]">
                            added dependency{" "}
                            <TaskPopover
                              projectSlug={task.projectSlug}
                              taskNumber={activity.newValue || ""}
                            >
                              <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                                {activity.newValue}
                              </span>
                            </TaskPopover>
                            .
                          </span>
                        )}
                        {activity.type == "dependency_removed" && (
                          <span className="text-[#858699]">
                            removed dependency{" "}
                            <TaskPopover
                              projectSlug={task.projectSlug}
                              taskNumber={activity.oldValue || ""}
                            >
                              <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                                {activity.oldValue}
                              </span>
                            </TaskPopover>
                            .
                          </span>
                        )}
                        {activity.type === "state_changed" && (
                          <span className="text-[#858699]">
                            changed status from{" "}
                            <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                              {activity.oldValue}
                            </span>{" "}
                            to{" "}
                            <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                              {activity.newValue}
                            </span>
                            .
                          </span>
                        )}
                        {activity.type === "progress_updated" && (
                          <span className="text-[#858699]">
                            changed progress from{" "}
                            <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                              {activity.oldValue}
                            </span>{" "}
                            to{" "}
                            <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                              {activity.newValue}
                            </span>
                            .
                          </span>
                        )}
                        {activity.type === "priority_updated" && (
                          <span className="text-[#858699] flex items-center gap-1">
                            <span>changed priority from</span>
                            <div className="flex items-center gap-1 bg-white/[0.03] px-1.5 py-0.5 rounded">
                              <PriorityIndicator
                                priority={activity.oldValue || ""}
                              />
                              <span className="text-[#EEEFFC]">
                                {activity.oldValue}
                              </span>
                            </div>
                            <span>to</span>
                            <div className="flex items-center gap-1 bg-white/[0.03] px-1.5 py-0.5 rounded">
                              <PriorityIndicator
                                priority={activity.newValue || ""}
                              />
                              <span className="text-[#EEEFFC]">
                                {activity.newValue}
                              </span>
                            </div>
                            <span>.</span>
                          </span>
                        )}
                        {activity.type === "parent_changed" && (
                          <span className="text-[#858699]">
                            changed parent from{" "}
                            {activity.oldValue ? (
                              <TaskPopover
                                projectSlug={task.projectSlug}
                                taskNumber={activity.oldValue}
                              >
                                <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                                  {activity.oldValue}
                                </span>
                              </TaskPopover>
                            ) : (
                              <span className="text-[#EEEFFC]">none</span>
                            )}{" "}
                            to{" "}
                            {activity.newValue ? (
                              <TaskPopover
                                projectSlug={task.projectSlug}
                                taskNumber={activity.newValue}
                              >
                                <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                                  {activity.newValue}
                                </span>
                              </TaskPopover>
                            ) : (
                              <span className="text-[#EEEFFC]">none</span>
                            )}
                            .
                          </span>
                        )}
                        {activity.type === "assignee_added" && (
                          <span className="text-[#858699]">
                            {isSelfAssigned ? (
                              "self-assigned the issue."
                            ) : (
                              <>
                                assigned{" "}
                                <UserPopover
                                  user={getMemberByName(
                                    activity.newValue || ""
                                  )}
                                >
                                  <span className="text-[#EEEFFC]">
                                    {activity.newValue}
                                  </span>
                                </UserPopover>
                                .
                              </>
                            )}
                          </span>
                        )}
                        {activity.type == "assignee_removed" && (
                          <span className="text-[#858699]">
                            unassigned{" "}
                            <UserPopover
                              user={getMemberByName(activity.oldValue || "")}
                            >
                              <span className="text-[#EEEFFC]">
                                {activity.oldValue}
                              </span>
                            </UserPopover>
                            .
                          </span>
                        )}
                        {activity.type === "description_updated" && (
                          <span className="text-[#858699]">
                            updated the description of the issue.
                          </span>
                        )}
                        {activity.type === "tag_added" && (
                          <span className="text-[#858699]">
                            added labels{" "}
                            <span className="text-[#EEEFFC]">
                              {activity?.newValue?.split(":")[1] ||
                                activity?.newValue}
                            </span>
                            .
                          </span>
                        )}
                        {activity.type === "tag_removed" && (
                          <span className="text-[#858699]">
                            removed labels{" "}
                            <span className="text-[#EEEFFC]">
                              {activity.oldValue?.split(":")[1] ||
                                activity.oldValue}
                            </span>
                            .
                          </span>
                        )}
                        {activity.type === "comment_added" && (
                          <span className="text-[#858699]">
                            {isVideoUpdate
                              ? "added a video update"
                              : "commented."}
                          </span>
                        )}
                        {activity.type === "due_date_updated" &&
                          activity.newValue && (
                            <span className="text-[#858699]">
                              updated the due date to{" "}
                              <span className="text-[#EEEFFC] bg-white/[0.03] px-1.5 py-0.5 rounded">
                                {new Date(
                                  activity?.newValue || ""
                                ).toLocaleDateString("en-US", {
                                  year: "numeric",
                                  month: "short",
                                  day: "numeric",
                                })}
                              </span>
                              .
                            </span>
                          )}

                        {activity.type === "due_date_updated" &&
                          activity.oldValue && (
                            <span className="text-[#858699]">
                              removed the due date.
                            </span>
                          )}

                        <span className="text-[#52526F] text-[12px] ml-1">
                          {formatTimeAgo(activity.createdAt)}
                        </span>
                      </div>

                      {!isVideoUpdate &&
                        activity.type === "comment_added" &&
                        activity.commentBody && (
                          <div className="space-y-2">
                            <RichTextWithPreviews
                              className="mt-2.5 p-3 bg-white/[0.02] rounded-lg border border-white/[0.04] text-[#EEEFFC] text-[13px] leading-relaxed max-w-2xl"
                              linkPreviews={activity.linkPreviews}
                              previewClassName="mt-2 space-y-2"
                              renderText={() => (
                                <>{renderCommentBody(activity.commentBody)}</>
                              )}
                            />
                            <AttachmentList
                              items={attachmentsByActivityId[activity.id] ?? []}
                              compact
                              showEmptyState={false}
                            />
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="py-4 flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={loadMore}
                  disabled={isLoadingMore}
                  className="text-xs text-[#858699] hover:text-[#EEEFFC] hover:bg-white/[0.04]"
                >
                  {isLoadingMore ? "Loading..." : "Show older activity"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Comment Input */}
      <div className="relative">
        {mentionQuery !== null && mentionSuggestions.length > 0 && (
          <div className="absolute left-0 bottom-full mb-2 w-64 z-50 rounded-xl bg-[#262626] border border-white/[0.08] shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="p-1 px-2 border-b border-white/[0.04] bg-white/[0.02]">
              <span className="text-[10px] uppercase font-bold text-[#858699] tracking-wider">
                Select User
              </span>
            </div>
            <div className="max-h-60 overflow-y-auto custom-scrollbar">
              {mentionSuggestions.map((user, idx) => {
                const isActive = idx === mentionIndex;
                return (
                  <button
                    key={user.userId}
                    type="button"
                    className={cn(
                      "w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] transition-all",
                      isActive
                        ? "bg-white/[0.08] text-white"
                        : "text-[#EEEFFC] hover:bg-white/[0.04]"
                    )}
                    onMouseEnter={() => setMentionIndex(idx)}
                    onClick={() => insertMention(user)}
                  >
                    <Avatar className="h-6 w-6 ring-1 ring-white/[0.05]">
                      <AvatarImage src={user.avatarUrl} alt={user.name} />
                      <AvatarFallback className="text-[10px] bg-[#2C2D31] text-[#EEEFFC]">
                        {initialsFromName(user.name || user.userName || "")}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">
                        {user.name || user.userName}
                      </div>
                      {user.email && (
                        <div className="text-[11px] text-[#858699] truncate">
                          {user.email}
                        </div>
                      )}
                    </div>
                    {isActive && (
                      <div className="h-1.5 w-1.5 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="bg-[#262626] rounded-xl border border-white/[0.04] p-3 space-y-3">
          <textarea
            ref={textareaRef}
            value={commentText}
            onChange={(e) => {
              const value = e.target.value;
              const caret = e.target.selectionStart ?? value.length;
              const pre = value.slice(0, caret);
              const match = pre.match(/@([\w.\-_]{0,32})$/);
              if (match) {
                setMentionQuery(match[1]);
                setMentionTriggerIndex(caret - match[0].length);
                setMentionIndex(0);
              } else {
                setMentionQuery(null);
                setMentionTriggerIndex(null);
                setMentionIndex(0);
              }
              setCommentText(value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Leave a comment..."
            className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 resize-none min-h-[80px] text-[#EEEFFC]"
          />
            <div className="flex items-center justify-between pt-2 border-t border-white/[0.04]">
              <div className="flex-1 mr-3">
                <AttachmentPicker
                  value={commentAttachments}
                  onChange={setCommentAttachments}
                  projectSlug={task.projectSlug}
                />
              </div>
              <TimeInsertPopover
                onInsert={handleInsertTimeToken}
                buttonClassName="text-[#858699] hover:text-[#EEEFFC]"
                contentClassName="bg-[#1A1B1E] border-white/[0.08]"
              />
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
