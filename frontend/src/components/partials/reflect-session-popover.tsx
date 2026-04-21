import { useState, useEffect, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Video,
  Mic,
  Users,
  Plus,
  X,
  ChevronDown,
  CheckCircle2,
  Trash2,
  FolderOpen,
  RotateCcw,
} from "lucide-react";
import {
  timeTrackingApi,
  type Session,
  type SessionTask,
} from "@/lib/api/time-tracking";
import { useMultipartUpload } from "@/hooks/use-multipart-upload";
import { fetchProjectMembers } from "@/lib/tasks-api";
import type { ProjectMember } from "@/types/tasks";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScreenRecorder } from "@/components/partials/screen-recorder";
import { supportsScreenRecording } from "@/lib/device-utils";
import { TaskSelector } from "@/components/partials/task-selector";
import type { ApiTask } from "@/types/tasks";
import Progress from "@/components/ui/progress";
import { useAuth } from "@/context/AuthContext";
import { videoStorage } from "@/lib/video-storage";
import { toast } from "sonner";
import { extractErrorMessage } from "@/lib/error-handler";

interface ReflectSessionPopoverProps {
  session: Session;
  onComplete: (takeBreak: boolean) => void;
  onUpdate?: () => void;
}

const REFLECTION_SETUP_ERROR_MARKERS = [
  "failed to create reflections folder",
  "failed to create project",
  "reflections project is not ready",
  "reflections project mismatch",
  "different team",
  "unexpected project",
];

function isReflectionsSetupIssue(message: string): boolean {
  const normalized = message.toLowerCase();
  return REFLECTION_SETUP_ERROR_MARKERS.some((marker) =>
    normalized.includes(marker),
  );
}

export function ReflectSessionPopover({
  session,
  onComplete,
  onUpdate,
}: ReflectSessionPopoverProps) {
  const [reflection, setReflection] = useState({
    textSummary: "",
    blocker: "none",
    blockerDescription: "",
    meetingLink: "",
    collaborators: [] as string[],
    waitingOnMemberId: "",
  });
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [searchMember, setSearchMember] = useState("");
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [isScreenRecordingSupported, setIsScreenRecordingSupported] =
    useState(true);

  const { uploadVideo, isUploading } = useMultipartUpload();
  const { profile } = useAuth();
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [uploadedVideoId, setUploadedVideoId] = useState<string | null>(
    session.reflection?.videoId || null,
  );

  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMetadata, setRecordedMetadata] = useState<{
    title: string;
    duration: number;
    recordedAt: Date;
  } | null>(null);
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [localProgress, setLocalProgress] = useState<Record<number, number>>(
    {},
  );
  const [hasSavedVideo, setHasSavedVideo] = useState(false);
  const [saveIssue, setSaveIssue] = useState<{
    message: string;
    setupIssue: boolean;
  } | null>(null);
  const [lastSaveTakeBreak, setLastSaveTakeBreak] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsScreenRecordingSupported(supportsScreenRecording());
  }, []);

  // Load project members for collaborators and blockers
  useEffect(() => {
    const projectSlug = session.tasks?.[0]?.projectSlug;
    if (projectSlug) {
      fetchProjectMembers(projectSlug).then(setMembers).catch(console.error);
    }
  }, [session.tasks]);

  // Load draft from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem(`reflection_draft_${session.id}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setReflection((prev) => ({ ...prev, ...parsed }));
      } catch (e) {
        console.error("Failed to parse reflection draft", e);
      }
    }
  }, [session.id]);

  // Check for saved video on mount
  useEffect(() => {
    const checkSaved = async () => {
      const saved = await videoStorage.hasSavedVideo();
      setHasSavedVideo(saved);
    };
    checkSaved();
  }, []);

  // Save draft to localStorage on change
  useEffect(() => {
    localStorage.setItem(
      `reflection_draft_${session.id}`,
      JSON.stringify(reflection),
    );
  }, [reflection, session.id]);

  // Debounced progress updates
  useEffect(() => {
    const timers: Record<number, NodeJS.Timeout> = {};

    Object.entries(localProgress).forEach(([idStr, progress]) => {
      const id = parseInt(idStr);
      const task = session.tasks?.find((t) => t.id === id);
      if (!task) return;

      // Skip if progress is same as session (synced)
      if (task.progress === progress) return;

      timers[id] = setTimeout(async () => {
        try {
          await timeTrackingApi.updateSession(session.id, {
            updateType: "progress",
            sessionTaskID: id,
            progress,
            projectSlug: task.projectSlug,
            taskNumber: task.taskNumber,
          });
          onUpdate?.();
        } catch (err) {
          console.error("Failed to update task progress:", err);
        }
      }, 500);
    });

    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, [localProgress, session.id, onUpdate, session.tasks]);

  const handleSave = async (takeBreak: boolean) => {
    setLastSaveTakeBreak(takeBreak);
    setSaveIssue(null);
    const hasVideoInput = Boolean(uploadedVideoId || recordedBlob);
    if (!hasVideoInput) {
      toast.error("Please record or upload a reflection video before saving.");
      return;
    }

    setSaving(true);
    try {
      let videoId = uploadedVideoId;

      if (recordedBlob && recordedMetadata) {
        // If it's a recording from ScreenRecorder, it's a Blob.
        // If it's from manual file upload, it's a File.
        const isBlob = !(recordedBlob instanceof File);
        const file = isBlob
          ? new File([recordedBlob], `recording_${Date.now()}.webm`, {
              type: "video/webm",
            })
          : (recordedBlob as File);

        const result = await uploadVideo(
          file,
          "reflections",
          recordedMetadata.title,
          {
            duration: recordedMetadata.duration,
            isScreenRecording: isBlob,
            onProgress: (p) => setUploadProgress(p.progress),
          },
        );

        if (result.success) {
          videoId = result.videoId;
        } else {
          throw new Error(result.error || "Failed to upload video");
        }
      }

      await timeTrackingApi.reflectSession(session.id, {
        ...reflection,
        videoId: videoId || undefined,
      });
      localStorage.removeItem(`reflection_draft_${session.id}`);
      await videoStorage.clearVideo();
      toast.success("Reflection saved");
      onComplete(takeBreak);
    } catch (error) {
      console.error("Failed to save reflection:", error);
      const baseMessage = extractErrorMessage(error) || "Failed to save reflection";
      const setupIssue = isReflectionsSetupIssue(baseMessage);
      const message = setupIssue
        ? "Reflections project is not ready for this team yet. Refresh team context and retry."
        : baseMessage;

      setSaveIssue({ message, setupIssue });

      if (setupIssue) {
        toast.error(message, {
          description:
            "This usually means team/project context is stale after team changes.",
          action: {
            label: "Refresh Team",
            onClick: () => window.location.reload(),
          },
        });
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTaskProgressChange = (task: SessionTask, progress: number) => {
    setLocalProgress((prev) => ({
      ...prev,
      [task.id]: progress,
    }));
  };

  const handleAddTask = async (task: ApiTask) => {
    try {
      await timeTrackingApi.updateSession(session.id, {
        updateType: "text",
        content: `Added task: ${task.projectSlug}-${task.number}`,
        newTaskID: task.id,
        projectSlug: task.projectSlug,
        taskNumber: task.number,
      });
      setIsAddingTask(false);
      onUpdate?.();
    } catch (error) {
      console.error("Failed to add task:", error);
    }
  };

  const handleRemoveTask = async (taskID: number) => {
    try {
      await timeTrackingApi.updateSession(session.id, {
        updateType: "text",
        content: `Removed task`,
        removeSessionTaskID: taskID,
      });
      onUpdate?.();
    } catch (error) {
      console.error("Failed to remove task:", error);
    }
  };

  const filteredMembers = useMemo(() => {
    if (!searchMember) return [];
    return members.filter(
      (m) =>
        m.userId !== profile?.id &&
        (m.name?.toLowerCase().includes(searchMember.toLowerCase()) ||
          m.email?.toLowerCase().includes(searchMember.toLowerCase())),
    );
  }, [members, searchMember, profile?.id]);

  const formatTime = (dateStr: string) => {
    return new Date(dateStr).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const durationHours = Math.floor(session.totalDurationSeconds / 3600);
  const durationMinutes = Math.floor(
    (session.totalDurationSeconds % 3600) / 60,
  );

  const mockMeetings = [
    { id: "1", title: "Daily Standup", time: "09:30-10:00AM", attended: true },
  ];

  const title = `Reflection Update - Session ${session.sessionNumber}`;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Set blob and basic metadata immediately for responsiveness
    setRecordedBlob(file);
    const initialMetadata = {
      title,
      duration: 0,
      recordedAt: new Date(file.lastModified),
    };
    setRecordedMetadata(initialMetadata);

    // Then extract duration asynchronously
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      window.URL.revokeObjectURL(video.src);
      setRecordedMetadata({
        ...initialMetadata,
        duration: video.duration,
      });
    };
    video.onerror = () => {
      console.error("Failed to load video metadata");
    };
    video.src = URL.createObjectURL(file);
  };

  const handleLoadLast = async () => {
    try {
      const saved = await videoStorage.getLastVideo();
      if (saved) {
        setRecordedBlob(saved.blob);
        setRecordedMetadata({
          title: saved.metadata.title,
          duration: saved.metadata.duration,
          recordedAt: new Date(saved.metadata.recordedAt),
        });
        toast.success("Loaded last saved recording");
      }
    } catch (err) {
      console.error("Failed to load last recording:", err);
      toast.error("Failed to load saved recording");
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0F0F0F] text-white overflow-y-auto custom-scrollbar rounded-lg shadow-2xl border border-white/5">
      {/* Header */}
      <div className="p-4 border-b border-white/5 flex items-center justify-between sticky top-0 bg-[#0F0F0F] z-10">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            Session Reflection
          </h2>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
            {session.localDate}
            <span className="text-white/20">•</span>
            {formatTime(session.startTime)} -{" "}
            {session.endTime ? formatTime(session.endTime) : "Now"}
            <span className="text-white/20">•</span>({durationHours}h{" "}
            {durationMinutes}m active)
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="text-white/40 hover:text-white"
          onClick={() => onComplete(true)}
        >
          <X className="size-5" />
        </Button>
      </div>

      <div className="p-4 space-y-6">
        {/* Quick Update / Record Update / Video Summary */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-white/70">
              Quick update for this session
            </p>
            {!recordedBlob && !uploadedVideoId && !isUploading && (
              <div className="flex items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold cursor-pointer"
                    >
                      <Video className="size-3.5 mr-2" />
                      Record update
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-48 bg-[#1A1A1A] border-white/10"
                  >
                    {isScreenRecordingSupported && (
                      <DropdownMenuItem
                        className="text-xs py-2.5 focus:bg-white/10 focus:text-white cursor-pointer"
                        onClick={() => setRecorderOpen(true)}
                      >
                        <Video className="size-3.5 mr-2" />
                        Record update
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      className="text-xs py-2.5 focus:bg-white/10 focus:text-white cursor-pointer"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Video className="size-3.5 mr-2" />
                      Upload video
                    </DropdownMenuItem>
                    {hasSavedVideo && (
                      <DropdownMenuItem
                        className="text-xs py-2.5 focus:bg-white/10 focus:text-white cursor-pointer"
                        onClick={handleLoadLast}
                      >
                        <RotateCcw className="size-3.5 mr-2" />
                        Load last recording
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            {isUploading && (
              <div className="flex flex-col items-end gap-1.5 min-w-[120px]">
                <div className="flex items-center gap-2 text-[10px] font-medium text-white/40">
                  <span>Uploading</span>
                  <span className="text-white/20">•</span>
                  <span className="text-white/60">
                    {Math.round(uploadProgress)}%
                  </span>
                </div>
                <Progress
                  value={uploadProgress}
                  className="h-1.5 w-full bg-white/5"
                />
              </div>
            )}
            {uploadedVideoId && (
              <div className="flex items-center gap-2 text-xs text-green-400 bg-green-400/10 px-2.5 py-1.5 rounded-lg border border-green-400/20">
                <CheckCircle2 className="size-3.5" />
                Video uploaded
              </div>
            )}
          </div>

          {recordedBlob && recordedMetadata && (
            <div className="bg-[#141414] border border-white/5 rounded-xl p-4 relative group hover:border-white/10 transition-colors">
              <button
                onClick={() => {
                  setRecordedBlob(null);
                  setRecordedMetadata(null);
                }}
                className="absolute top-4 right-4 text-white/20 hover:text-red-400 p-1.5 rounded-lg hover:bg-white/5 transition-all"
                title="Remove video"
              >
                <Trash2 className="size-4" />
              </button>

              <div className="space-y-4">
                <div className="space-y-1 pr-10">
                  <h4 className="text-sm font-semibold text-white/90 truncate">
                    {recordedMetadata.title}
                  </h4>
                  <div className="flex items-center gap-2 text-[11px] text-white/40 lowercase font-medium">
                    <span>
                      Duration {Math.floor(recordedMetadata.duration / 60)}m{" "}
                      {Math.floor(recordedMetadata.duration % 60)}s
                    </span>
                    <span className="text-white/10">•</span>
                    <span>
                      {recordedBlob instanceof File ? "Modified" : "Recorded"}{" "}
                      at{" "}
                      {recordedMetadata.recordedAt.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {recordedMetadata.recordedAt.toDateString() !==
                        new Date().toDateString() &&
                        ` on ${recordedMetadata.recordedAt.toLocaleDateString()}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 px-3 py-2 bg-white/5 rounded-lg w-fit">
                    <FolderOpen className="size-3.5 text-white/30" />
                    <span className="text-xs font-medium text-white/60">
                      Project
                    </span>
                    <span className="text-xs font-semibold text-white/90">
                      {session.tasks?.[0]?.projectSlug
                        ? session.tasks[0].projectSlug.charAt(0).toUpperCase() +
                          session.tasks[0].projectSlug.slice(1)
                        : "General"}
                    </span>
                  </div>
                  {isUploading && (
                    <div className="flex-1 max-w-[140px] space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-bold text-white/30 uppercase">
                        <span>Uploading</span>
                        <span className="text-white/50">
                          {Math.round(uploadProgress)}%
                        </span>
                      </div>
                      <Progress
                        value={uploadProgress}
                        className="h-1 bg-white/10"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Tasks Section */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">
            Tasks worked on ({session.tasks?.length || 0})
          </h3>
          <div className="space-y-2.5">
            {session.tasks?.map((task) => (
              <div
                key={task.id}
                className="bg-white/5 border border-white/5 rounded-xl p-3.5 hover:border-white/10 transition-colors"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <span className="text-[10px] font-bold text-white/30 uppercase mr-2">
                      {task.projectSlug}-{task.taskNumber}
                    </span>
                    <p className="text-sm font-medium text-white/90 line-clamp-1">
                      {task.taskTitle || "Untitled Task"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-[10px] text-white/30 flex items-center gap-1.5">
                      Mar 19{" "}
                      <Avatar className="size-4.5">
                        <AvatarFallback className="text-[8px]">
                          U
                        </AvatarFallback>
                      </Avatar>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-white/20 hover:text-red-400 hover:bg-red-400/10"
                      onClick={() => handleRemoveTask(task.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-white/50">Update progress</span>
                    <span className="font-bold text-white/90">
                      {(localProgress[task.id] ?? task.progress) === 100
                        ? "Completed"
                        : `${localProgress[task.id] ?? task.progress}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={localProgress[task.id] ?? task.progress}
                    onChange={(e) =>
                      handleTaskProgressChange(task, parseInt(e.target.value))
                    }
                    className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-white"
                  />
                </div>
              </div>
            ))}
            {isAddingTask ? (
              <div className="bg-[#121212] border border-white/5 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-white/40">
                    Select a task to add
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-white/40 hover:text-white"
                    onClick={() => setIsAddingTask(false)}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                <TaskSelector onSelect={handleAddTask} />
              </div>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start text-white/40 hover:text-white hover:bg-white/5 text-xs h-9"
                onClick={() => setIsAddingTask(true)}
              >
                <Plus className="size-3.5 mr-2" />
                Add Task
              </Button>
            )}
          </div>
        </div>

        {/* Meeting Section */}
        <div className="space-y-3 border-t border-white/5 pt-5 text-[1px] opacity-60">
          <h3 className="text-[12px] font-bold uppercase tracking-wider text-white/40 flex items-center justify-between">
            <span>
              Link to meeting{" "}
              <span className="lowercase font-normal">optional</span>
            </span>
            <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded text-white/40 font-medium normal-case tracking-normal">
              Coming Soon
            </span>
          </h3>
          <div className="space-y-2">
            {mockMeetings.map((meeting) => (
              <div
                key={meeting.id}
                className="bg-white/[0.03] border border-white/5 rounded-xl px-4 py-3 flex items-center justify-between group hover:bg-white/[0.05] transition-colors"
              >
                <div>
                  <p className="text-sm font-medium text-white/80">
                    {meeting.title} ({meeting.time})
                  </p>
                </div>
                <button
                  disabled
                  className="text-[11px] font-medium text-white/20 underline underline-offset-4 decoration-white/10 cursor-not-allowed"
                >
                  I attended this meeting
                </button>
              </div>
            ))}
            <Button
              variant="ghost"
              size="sm"
              disabled
              className="w-full justify-start text-white/20 hover:bg-transparent text-xs h-9 cursor-not-allowed"
            >
              <Plus className="size-3.5 mr-2" />
              Link Meeting
            </Button>
          </div>
        </div>

        {/* Reflection Input */}
        <div className="space-y-3 border-t border-white/5 pt-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">
            what did you get done?{" "}
            <span className="lowercase font-normal">optional</span>
          </h3>
          <textarea
            className="w-full bg-[#1A1A1A] border border-white/5 rounded-xl p-4 text-sm min-h-[120px] resize-none focus:outline-none focus:ring-1 focus:ring-white/20 placeholder:text-white/20"
            placeholder="Enter your message"
            value={reflection.textSummary}
            onChange={(e) =>
              setReflection({ ...reflection, textSummary: e.target.value })
            }
          />
        </div>

        {/* Voice Recording */}
        <div className="space-y-3 border-t border-white/5 pt-5 text-[1px]">
          <h3 className="text-[12px] font-bold uppercase tracking-wider text-white/40">
            Use voice recording{" "}
            <span className="lowercase font-normal">optional</span>
          </h3>
          <Button
            variant="outline"
            className="w-full h-11 border-white/10 bg-white/5 hover:bg-white/10 justify-start px-4 text-sm font-medium"
          >
            <Mic className="size-4 mr-3" />
            Start Recording
          </Button>
        </div>

        {/* Collaborators */}
        <div className="space-y-3 border-t border-white/5 pt-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white/40">
            Collaborators{" "}
            <span className="lowercase font-normal">optional</span>
          </h3>
          <div className="relative">
            <div className="absolute left-4 top-1/2 -translate-y-1/2 text-white/30">
              <Users className="size-4" />
            </div>
            <Input
              className="pl-11 h-11 bg-[#1A1A1A] border-white/5 focus-visible:ring-1 focus-visible:ring-white/20 rounded-xl placeholder:text-white/20 text-sm"
              placeholder="Search team members"
              value={searchMember}
              onChange={(e) => setSearchMember(e.target.value)}
            />
            {filteredMembers.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-[#1A1A1A] border border-white/10 rounded-xl shadow-2xl z-20 max-h-48 overflow-y-auto overflow-x-hidden p-1.5 custom-scrollbar">
                {filteredMembers.map((m) => (
                  <button
                    key={m.userId}
                    className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-white/5 transition-colors text-left"
                    onClick={() => {
                      if (!reflection.collaborators.includes(m.userId)) {
                        setReflection({
                          ...reflection,
                          collaborators: [
                            ...reflection.collaborators,
                            m.userId,
                          ],
                        });
                      }
                      setSearchMember("");
                    }}
                  >
                    <Avatar className="size-7">
                      <AvatarImage src={m.avatarUrl} />
                      <AvatarFallback className="text-[10px]">
                        {m.name?.charAt(0) || "U"}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-xs font-medium">
                        {m.name || m.userName}
                      </p>
                      <p className="text-[10px] text-white/30">{m.email}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          {reflection.collaborators.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {reflection.collaborators.map((id) => {
                const member = members.find((m) => m.userId === id);
                return (
                  <div
                    key={id}
                    className="flex items-center gap-2 bg-white/10 px-2 py-1.5 rounded-lg border border-white/5"
                  >
                    <Avatar className="size-5">
                      <AvatarImage src={member?.avatarUrl} />
                      <AvatarFallback className="text-[8px]">
                        {member?.name?.charAt(0) || "U"}
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-[11px] font-medium">
                      {member?.name || member?.userName}
                    </span>
                    <button
                      onClick={() =>
                        setReflection({
                          ...reflection,
                          collaborators: reflection.collaborators.filter(
                            (c) => c !== id,
                          ),
                        })
                      }
                      className="text-white/30 hover:text-white"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Blockers */}
        <div className="space-y-3 border-t border-white/5 pt-5 pb-4 text-[1px]">
          <h3 className="text-[12px] font-bold uppercase tracking-wider text-white/40">
            Blockers
          </h3>
          <div className="space-y-1.5">
            {[
              { id: "none", label: "None" },
              { id: "waiting_someone", label: "Waiting on someone" },
              { id: "waiting_dev", label: "Waiting on dev feedback" },
              { id: "design_review", label: "Need design review" },
              { id: "other", label: "Other" },
            ].map((option) => (
              <div key={option.id} className="space-y-2.5">
                <label
                  className={`flex items-center gap-3 px-1 py-1 cursor-pointer transition-colors group`}
                  onClick={() => {
                    const updates: any = { blocker: option.id };
                    if (option.id === "none") {
                      updates.waitingOnMemberId = "";
                      updates.blockerDescription = "";
                    } else if (option.id !== "waiting_someone") {
                      updates.waitingOnMemberId = "";
                    }
                    setReflection({ ...reflection, ...updates });
                  }}
                >
                  <div
                    className={`size-5 rounded-full border flex items-center justify-center transition-all ${reflection.blocker === option.id ? "border-white bg-white" : "border-white/20 group-hover:border-white/40"}`}
                  >
                    {reflection.blocker === option.id && (
                      <div className="size-2 rounded-full bg-[#0F0F0F]" />
                    )}
                  </div>
                  <span
                    className={`text-[13px] font-medium transition-colors ${reflection.blocker === option.id ? "text-white" : "text-white/50 group-hover:text-white/70"}`}
                  >
                    {option.label}
                  </span>
                </label>

                {option.id === "waiting_someone" &&
                  reflection.blocker === "waiting_someone" && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          className="h-11 border-white/5 bg-[#1A1A1A] justify-between px-4 text-sm font-normal text-white/40 hover:bg-white/5 hover:text-white rounded-xl ml-8 w-[calc(100%-32px)]"
                        >
                          {reflection.waitingOnMemberId
                            ? members.find(
                                (m) =>
                                  m.userId === reflection.waitingOnMemberId &&
                                  m.userId !== profile?.id,
                              )?.name || "Team member"
                            : "Select team member you are waiting on"}
                          <ChevronDown className="size-4 opacity-30" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="w-64 bg-[#1A1A1A] border-white/10 max-h-48 overflow-y-auto custom-scrollbar">
                        {members.map((m) => (
                          <DropdownMenuItem
                            key={m.userId}
                            onClick={() =>
                              setReflection({
                                ...reflection,
                                waitingOnMemberId: m.userId,
                              })
                            }
                            className="flex items-center gap-3 py-2.5 px-3 focus:bg-white/10 cursor-pointer"
                          >
                            <Avatar className="size-6">
                              <AvatarImage src={m.avatarUrl} />
                              <AvatarFallback className="text-[9px]">
                                {m.name?.charAt(0) || "U"}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-xs font-medium">
                              {m.name || m.userName}
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                {option.id !== "none" &&
                  option.id !== "waiting_someone" &&
                  reflection.blocker === option.id && (
                    <div className="ml-8 w-[calc(100%-32px)]">
                      <Input
                        className="h-11 bg-[#1A1A1A] border-white/5 focus-visible:ring-1 focus-visible:ring-white/20 rounded-xl placeholder:text-white/20 text-sm"
                        placeholder="Extra details (optional)"
                        value={reflection.blockerDescription}
                        onChange={(e) =>
                          setReflection({
                            ...reflection,
                            blockerDescription: e.target.value,
                          })
                        }
                      />
                    </div>
                  )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-4 pt-2 border-t border-white/5 grid grid-cols-2 gap-3 sticky bottom-0 bg-[#0F0F0F] z-10 shadow-[0_-10px_20px_rgba(0,0,0,0.5)]">
        <Button
          variant="outline"
          className="px-4 py-2 rounded-lg bg-transparent border-white/10 text-white hover:bg-white/5 text-sm font-medium transition-colors"
          onClick={() => handleSave(true)}
          disabled={saving}
        >
          {isUploading
            ? `Uploading ${Math.round(uploadProgress)}%`
            : saving
              ? "Saving..."
              : "Save & take a break"}
        </Button>
        <Button
          className="px-4 py-2 rounded-lg bg-[#E8E8E8] text-black hover:bg-white text-sm font-medium transition-colors"
          onClick={() => handleSave(false)}
          disabled={saving}
        >
          {isUploading
            ? `Uploading ${Math.round(uploadProgress)}%`
            : saving
              ? "Saving..."
            : "Save reflection & continue"}
        </Button>
        {saveIssue && (
          <div className="col-span-2 rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2.5 text-xs text-red-100">
            <div className="mb-2">{saveIssue.message}</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-red-300/30 bg-transparent text-red-100 hover:bg-red-500/20"
                onClick={() => void handleSave(lastSaveTakeBreak)}
                disabled={saving || isUploading}
              >
                Retry save
              </Button>
              {saveIssue.setupIssue && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 border-red-300/30 bg-transparent text-red-100 hover:bg-red-500/20"
                  onClick={() => window.location.reload()}
                >
                  Refresh team context
                </Button>
              )}
            </div>
          </div>
        )}
        {!uploadedVideoId && !recordedBlob && !isUploading && (
          <p className="col-span-2 text-[11px] text-amber-300/90 mt-1">
            Reflection video is required before saving.
          </p>
        )}
      </div>

      <ScreenRecorder
        open={recorderOpen}
        defaultTitle={title || "Recording"}
        projectSlug={session.tasks?.[0]?.projectSlug || "general"}
        deferredUpload={true}
        onClose={() => setRecorderOpen(false)}
        onReady={(blob, metadata) => {
          setRecordedBlob(blob);
          setRecordedMetadata({
            ...metadata,
            recordedAt: new Date(),
          });
          setRecorderOpen(false);
        }}
        onUploadComplete={(videoId: string) => {
          setUploadedVideoId(videoId);
          setRecorderOpen(false);
        }}
      />
      <input
        type="file"
        ref={fileInputRef}
        id="reflection-file-upload"
        accept="video/*"
        onChange={handleFileUpload}
        className="hidden"
      />
    </div>
  );
}
