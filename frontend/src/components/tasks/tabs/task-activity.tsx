import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import type { TaskView } from "@/types/tasks";
import { ChevronRight, Plus, PlayCircle } from "lucide-react";
import { ActivityTimeline } from "./activity-timeline";
import {
  fetchTaskReflectionVideos,
  type TaskReflectionVideo,
} from "@/lib/tasks-api";

export function TaskActivity({ task, nonce }: { task: TaskView; nonce: number }) {
  const navigate = useNavigate();
  const [videos, setVideos] = useState<TaskReflectionVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const meetingSource = task.source?.type === "meeting" ? task.source : null;
  const chatSource = task.source?.type === "chat" ? task.source : null;
  const sourceTimestamp = meetingSource?.meetingTimestamp
    ? new Date(meetingSource.meetingTimestamp)
    : null;
  const chatCapturedAt = chatSource?.capturedAt ? new Date(chatSource.capturedAt) : null;
  const hasValidSourceTimestamp =
    sourceTimestamp !== null && !Number.isNaN(sourceTimestamp.getTime());
  const hasValidChatCapturedAt =
    chatCapturedAt !== null && !Number.isNaN(chatCapturedAt.getTime());
  const sourceSectionTitle = meetingSource
    ? "Created from meeting"
    : chatSource
      ? "Created from chat"
      : "Created from source";
  const chatAreaLabel = chatSource
    ? ({
        call_chat: "Call chat",
        broadcast_thread: "Broadcast thread",
        video_comments: "Video comments",
      }[chatSource.chatArea] || chatSource.chatArea)
    : "";

  useEffect(() => {
    let mounted = true;
    const loadVideos = async () => {
      setLoading(true);
      try {
        const data = await fetchTaskReflectionVideos(
          task.projectSlug,
          task.number
        );
        if (mounted) {
          setVideos(data.items);
        }
      } catch (err) {
        console.error("Failed to load reflection videos", err);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    loadVideos();
    return () => {
      mounted = false;
    };
  }, [task.id, task.projectSlug, task.number, nonce]);

  return (
    <>
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2 text-[#A3A3A3]">
            <ChevronRight className="h-4 w-4 rotate-90" />
            <span className="text-xs font-medium uppercase tracking-wider">
              {sourceSectionTitle}
            </span>
          </div>
        </div>
        {meetingSource ? (
          <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
            <p className="text-sm font-medium text-white">{meetingSource.meetingTitle}</p>
            <p className="text-xs text-[#858699]">Meeting code: {meetingSource.meetingCode}</p>
            {hasValidSourceTimestamp && (
              <p className="text-xs text-[#858699]">
                {format(sourceTimestamp as Date, "MMM d, h:mm a")}
              </p>
            )}
          </div>
        ) : chatSource ? (
          <div className="p-4 bg-[#262626] rounded-xl border border-white/[0.04] space-y-1">
            <p className="text-sm font-medium text-white">{chatSource.contextTitle}</p>
            <p className="text-xs text-[#858699]">{chatAreaLabel} • {chatSource.scope}</p>
            {chatSource.preview && (
              <p className="text-xs text-[#858699] line-clamp-2">"{chatSource.preview}"</p>
            )}
            {hasValidChatCapturedAt && (
              <p className="text-xs text-[#858699]">
                {format(chatCapturedAt as Date, "MMM d, h:mm a")}
              </p>
            )}
          </div>
        ) : (
          <div className="p-4 bg-[#262626]/30 rounded-xl border border-white/[0.04] text-center border-dashed">
            <p className="text-xs text-[#858699]">No source</p>
          </div>
        )}
      </div>

      {/* Video updates */}
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 w-full group/sec">
          <div className="flex flex-wrap items-center gap-2 text-[#A3A3A3]">
            <ChevronRight className="h-4 w-4 rotate-90" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Video updates
            </span>
          </div>
          <Plus className="h-3.5 w-3.5 text-[#858699] opacity-0 group-hover/sec:opacity-100 transition-opacity cursor-pointer" />
        </div>

        {loading && (
          <div className="p-4 bg-[#262626]/50 rounded-xl border border-white/[0.04] text-center">
            <p className="text-xs text-[#858699] animate-pulse">
              Loading videos...
            </p>
          </div>
        )}

        {!loading && videos.length === 0 && (
          <div className="p-4 bg-[#262626]/30 rounded-xl border border-white/[0.04] text-center border-dashed">
            <p className="text-xs text-[#858699]">No reflection videos yet</p>
          </div>
        )}

        {!loading &&
          videos.map((video) => (
            <button
              key={video.id}
              onClick={() =>
                navigate(`/projects/${video.projectSlug}/${video.id}`)
              }
              className="flex flex-col sm:flex-row items-start gap-3 sm:gap-4 w-full min-w-0 p-4 bg-[#262626] rounded-xl border border-white/[0.04] text-left hover:bg-[#2e2e2e] transition-all group hover:border-white/10"
            >
              <div className="relative w-20 h-12 rounded-lg bg-[#1a1a1a] overflow-hidden flex-shrink-0 border border-white/5">
                {video.thumbnailUrl ? (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <PlayCircle className="h-5 w-5 text-[#858699]" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/20 group-hover:bg-black/0 transition-colors" />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/40">
                  <PlayCircle className="h-6 w-6 text-white" />
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-medium text-white line-clamp-1 group-hover:text-blue-400 transition-colors">
                  {video.title}
                </p>
                <p className="text-[11px] text-[#858699]">
                  {format(new Date(video.createdAt), "MMM d, h:mm a")}
                </p>
              </div>
            </button>
          ))}
      </div>

      <div className="h-[1px] bg-white/[0.04]" />

      {/* Activity Timeline */}
      <ActivityTimeline task={task} nonce={nonce} />
    </>
  );
}
