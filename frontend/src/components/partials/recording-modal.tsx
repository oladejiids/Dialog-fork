"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useDialog } from "@/context/DialogContext";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Progress from "@/components/ui/progress";
import {
  AlertCircle,
  X,
  RotateCcw,
  Trash2,
  Pause,
  Play,
  Square,
} from "lucide-react";
import {
  useMultipartUpload,
  type UploadProgress,
} from "@/hooks/use-multipart-upload";
import { apiUrl } from "@/lib/api";
import {
  MAX_RECORDING_SIZE,
  MAX_UPLOAD_RETRIES,
  RECORDING_FILENAME_PREFIX,
  RECORDING_FILE_EXTENSION,
} from "@/constants/recording";
import { videoStorage } from "@/lib/video-storage";

interface RecordingModalProps {
  open: boolean;
  defaultTitle?: string;
  onClose: () => void;
  isRecording: boolean;
  isPaused: boolean;
  isAcquiringMedia?: boolean;
  duration: number;
  videoBlob: Blob | null;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  onDelete: () => void;
  defaultProjectSlug?: string;
  onUploadComplete?: (videoId: string) => void;
  onReady?: (blob: Blob, metadata: { title: string; duration: number }) => void;
  onLoadSavedVideo?: (blob: Blob, metadata: { title: string; duration: number }) => void;
  deferredUpload?: boolean;
  blockNavigation?: boolean;
}

type ProjectListResponse = {
  slug: string;
  name: string;
};

type QuotaResponse = {
  storageBytesUsed: number;
  storageBytesLimit: number;
  videosCount: number;
  videosLimit: number;
};

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function RecordingModal({
  open,
  defaultTitle,
  onClose,
  isRecording,
  isPaused,
  isAcquiringMedia = false,
  duration,
  videoBlob,
  onStop,
  onPause,
  onResume,
  onReset,
  onDelete,
  defaultProjectSlug,
  onUploadComplete,
  onReady,
  onLoadSavedVideo,
  deferredUpload = false,
  blockNavigation = true,
}: RecordingModalProps) {
  const { confirm } = useDialog();
  const { uploadVideo, isUploading } = useMultipartUpload();
  const [title, setTitle] = useState("");
  const [projectSlug, setProjectSlug] = useState(defaultProjectSlug || "");
  const [projects, setProjects] = useState<
    Array<{ slug: string; name: string }>
  >([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(
    null,
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [showConfirmClose, setShowConfirmClose] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDiscardVideoConfirm, setShowDiscardVideoConfirm] = useState(false);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [hasSavedVideo, setHasSavedVideo] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const checkSaved = async () => {
      const saved = await videoStorage.hasSavedVideo();
      setHasSavedVideo(saved);
    };
    if (open) checkSaved();
  }, [open]);

  const handleSaveForLater = async () => {
    if (!videoBlob) return;
    try {
      await videoStorage.saveVideo(videoBlob, {
        title: title || defaultTitle || "Untitled Recording",
        duration: duration,
        recordedAt: new Date().toISOString(),
        type: videoBlob.type,
        projectSlug: projectSlug || undefined,
      });
      toast.success("Recording saved locally. You can load it next time.");
      cleanupBlob();
      onClose();
    } catch (err) {
      console.error("Failed to save for later:", err);
      toast.error("Failed to save recording locally.");
    }
  };

  const handleLoadLast = async () => {
    try {
      const saved = await videoStorage.getLastVideo();
      if (saved && onLoadSavedVideo) {
        onLoadSavedVideo(saved.blob, {
          title: saved.metadata.title,
          duration: saved.metadata.duration,
        });
      }
    } catch (err) {
      console.error("Failed to load last recording:", err);
    }
  };

  useEffect(() => {
    if (blockNavigation && (isRecording || isPaused) && open) {
      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
        e.preventDefault();
        e.returnValue =
          "Recording is in progress. Are you sure you want to leave?";
        return e.returnValue;
      };

      window.addEventListener("beforeunload", handleBeforeUnload);
      return () => {
        window.removeEventListener("beforeunload", handleBeforeUnload);
      };
    }
  }, [blockNavigation, isRecording, isPaused, open]);

  useEffect(() => {
    if (videoBlob && open) {
      const url = URL.createObjectURL(videoBlob);
      setVideoPreviewUrl(url);
      setVideoDuration(null);
      return () => {
        URL.revokeObjectURL(url);
        setVideoPreviewUrl(null);
        setVideoDuration(null);
      };
    } else {
      setVideoPreviewUrl(null);
      setVideoDuration(null);
    }
  }, [videoBlob, open]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoPreviewUrl) return;

    const handleLoadedMetadata = () => {
      if (video.duration && isFinite(video.duration)) {
        setVideoDuration(video.duration);
        video.currentTime = 0;
      }
    };

    const handleLoadedData = () => {
      video.currentTime = 0;
    };

    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("loadeddata", handleLoadedData);

    if (video.readyState >= 1) {
      handleLoadedMetadata();
    }

    if (video.readyState >= 2) {
      handleLoadedData();
    }

    return () => {
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("loadeddata", handleLoadedData);
    };
  }, [videoPreviewUrl]);

  useEffect(() => {
    if (open) {
      setTitle(defaultTitle || "");
      setProjectSlug(defaultProjectSlug || "");
      setUploadProgress(null);
      setUploadError(null);
      setQuotaError(null);
      setRetryCount(0);
      setCanRetry(false);
      setShowResetConfirm(false);
      setShowDeleteConfirm(false);
      setShowDiscardVideoConfirm(false);
    }
  }, [open, defaultProjectSlug]);

  useEffect(() => {
    if (!open || isRecording) return;

    const fetchProjects = async () => {
      setLoadingProjects(true);
      try {
        const response = await fetch(apiUrl("/me/projects"), {
          credentials: "include",
        });
        if (response.ok) {
          const data = await response.json();
          const list: ProjectListResponse[] = Array.isArray(data)
            ? data
            : Array.isArray(data?.projects)
              ? data.projects
              : [];
          setProjects(list);
          if ((!list || list.length === 0) && !defaultProjectSlug) {
            toast.info(
              "You are not a member of any project yet. Create or join a project to upload recordings.",
            );
          }
        }
      } catch (error) {
        console.error("Failed to fetch projects:", error);
      } finally {
        setLoadingProjects(false);
      }
    };

    fetchProjects();
  }, [open, isRecording, defaultProjectSlug]);

  const checkQuota = useCallback(
    async (
      blobSize: number,
    ): Promise<{ canUpload: boolean; error?: string }> => {
      try {
        const response = await fetch(apiUrl("/me/quota"), {
          credentials: "include",
        });
        if (!response.ok) {
          return { canUpload: true };
        }

        const data: QuotaResponse = await response.json();

        if (data.videosCount >= data.videosLimit) {
          return {
            canUpload: false,
            error: `Video quota exceeded. You have ${data.videosCount}/${data.videosLimit} videos. Please delete some videos or upgrade your plan.`,
          };
        }

        const estimatedStorage = (data.storageBytesUsed || 0) + blobSize;
        if (estimatedStorage > data.storageBytesLimit) {
          return {
            canUpload: false,
            error: `Storage quota exceeded. This recording (${(blobSize / 1024 / 1024).toFixed(1)}MB) would exceed your ${(data.storageBytesLimit / 1024 / 1024 / 1024).toFixed(1)}GB limit. Please delete some videos or upgrade your plan.`,
          };
        }

        return { canUpload: true };
      } catch {
        return { canUpload: true };
      }
    },
    [],
  );

  const validateFileSize = useCallback(
    (blob: Blob): { valid: boolean; error?: string } => {
      const sizeMB = blob.size / (1024 * 1024);

      if (blob.size > MAX_RECORDING_SIZE) {
        return {
          valid: false,
          error: `Recording is too large (${sizeMB.toFixed(1)}MB). Maximum size is 2GB. Please record a shorter video.`,
        };
      }

      return { valid: true };
    },
    [],
  );

  const getErrorMessage = useCallback((error: string): string => {
    if (error.includes("quota exceeded")) {
      return "Storage or video quota exceeded. Please delete some videos or upgrade your plan.";
    }
    if (error.includes("network") || error.includes("fetch")) {
      return "Network error. Please check your connection and try again.";
    }
    if (error.includes("timeout")) {
      return "Upload timed out. Please try again with a smaller file or better connection.";
    }
    return error || "Upload failed. Please try again.";
  }, []);

  const cleanupBlob = useCallback(() => {
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
      setVideoPreviewUrl(null);
    }
  }, [videoPreviewUrl]);

  const handleUpload = useCallback(async () => {
    if (!title.trim() || !projectSlug || !videoBlob) return;

    setUploadError(null);
    setQuotaError(null);
    setCanRetry(false);

    const quotaCheck = await checkQuota(videoBlob.size);
    if (!quotaCheck.canUpload) {
      setQuotaError(quotaCheck.error || "Quota check failed");
      return;
    }

    const sizeValidation = validateFileSize(videoBlob);
    if (!sizeValidation.valid) {
      setUploadError(sizeValidation.error || "File size validation failed");
      return;
    }

    setUploadProgress(null);

    const file = new File(
      [videoBlob],
      `${RECORDING_FILENAME_PREFIX}${Date.now()}${RECORDING_FILE_EXTENSION}`,
      {
        type: videoBlob.type || "video/webm",
      },
    );

    if (deferredUpload) {
      if (videoBlob) {
        onReady?.(videoBlob, { title: title.trim(), duration: duration });
        cleanupBlob();
        onClose();
      }
      return;
    }

    try {
      // For screen recordings, always use timer duration (what user saw)
      // The recorder's timer is the source of truth for recordings made in the app
      const result = await uploadVideo(file, projectSlug, title.trim(), {
        duration: duration, // Use recorder timer duration for screen recordings
        isScreenRecording: true, // Mark this as a screen recording
        onProgress: (progress) => {
          setUploadProgress(progress);
          if (progress.stage === "error") {
            setUploadError(progress.error || "Upload failed");
            if (retryCount < MAX_UPLOAD_RETRIES) {
              setCanRetry(true);
            }
          }
        },
      });

      if (result.success) {
        cleanupBlob();
        await videoStorage.clearVideo();
        onUploadComplete?.(result.videoId);
        onClose();
        if (projectSlug) {
          window.location.href = `/projects/${projectSlug}`;
        }
      } else if (retryCount < MAX_UPLOAD_RETRIES) {
        setUploadError(result.error || "Upload failed");
        setCanRetry(true);
      } else {
        setUploadError(result.error || "Upload failed");
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Upload failed";
      setUploadError(errorMessage);
      if (retryCount < MAX_UPLOAD_RETRIES) {
        setCanRetry(true);
      }
    }
  }, [
    title,
    projectSlug,
    videoBlob,
    checkQuota,
    validateFileSize,
    uploadVideo,
    retryCount,
    cleanupBlob,
    onUploadComplete,
    onClose,
    duration,
  ]);

  const handleRetry = useCallback(() => {
    if (retryCount >= MAX_UPLOAD_RETRIES) {
      setUploadError("Maximum retry attempts reached. Please try again later.");
      return;
    }

    setRetryCount((prev) => prev + 1);
    setUploadError(null);
    setCanRetry(false);
    handleUpload();
  }, [retryCount, handleUpload]);

  const handleClose = useCallback(async () => {
    if (blockNavigation && (isRecording || isPaused)) {
      const ok = await confirm({
        title: "Stop Recording?",
        message: "Recording is in progress. Do you want to stop and discard the recording?",
        variant: "destructive",
      });
      if (!ok) {
        return;
      }
      onStop();
      return;
    }

    if (canRetry && uploadError) {
      setShowConfirmClose(true);
      return;
    }

    if (videoBlob && !isRecording && !isPaused) {
      setShowDiscardVideoConfirm(true);
      return;
    }

    cleanupBlob();
    onClose();
  }, [
    blockNavigation,
    isRecording,
    isPaused,
    canRetry,
    uploadError,
    videoBlob,
    onStop,
    cleanupBlob,
    onClose,
  ]);

  const handleConfirmClose = useCallback(() => {
    setShowConfirmClose(false);
    cleanupBlob();
    onClose();
  }, [cleanupBlob, onClose]);

  const handleCancelClose = useCallback(() => {
    setShowConfirmClose(false);
  }, []);

  const handleResetClick = useCallback(() => {
    setShowResetConfirm(true);
  }, []);

  const handleResetConfirm = useCallback(() => {
    setShowResetConfirm(false);
    onReset();
  }, [onReset]);

  const handleDeleteClick = useCallback(() => {
    setShowDeleteConfirm(true);
  }, []);

  const handleDeleteConfirm = useCallback(() => {
    setShowDeleteConfirm(false);
    onDelete();
  }, [onDelete]);

  if (!open) {
    return null;
  }

  const canUpload = Boolean(
    title.trim() && projectSlug && videoBlob && !quotaError && !isRecording,
  );
  const videoSizeMB = videoBlob
    ? (videoBlob.size / (1024 * 1024)).toFixed(1)
    : "0";
  const videoDurationDisplay =
    videoDuration !== null && isFinite(videoDuration)
      ? formatDuration(Math.round(videoDuration))
      : "Loading...";

  const modalContent = (
    <div className="fixed inset-0 z-[100]">
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={
          blockNavigation && (isRecording || isPaused) ? undefined : handleClose
        }
        style={{
          pointerEvents:
            blockNavigation && (isRecording || isPaused) ? "auto" : "auto",
        }}
      />

      <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-lg border bg-background p-4 shadow-lg sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recording-modal-title"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-4 flex items-center justify-between">
            <div id="recording-modal-title" className="text-lg font-semibold">
              {isRecording || isPaused || isAcquiringMedia
                ? "Recording in Progress"
                : "Upload Recording"}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClose}
              aria-label="Close modal"
              disabled={
                isUploading || (blockNavigation && (isRecording || isPaused))
              }
            >
              <X className="size-4" />
            </Button>
          </div>

          {(isRecording || isPaused) && (
            <div className="mb-4 flex items-center justify-between rounded-lg border bg-muted/30 p-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-destructive animate-pulse" />
                  <span className="text-sm font-medium">
                    {isPaused ? "Paused" : "Recording..."}
                  </span>
                </div>
                <div className="h-4 w-px bg-border" />
                <span className="font-mono text-lg font-semibold tabular-nums">
                  {formatDuration(duration)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={isPaused ? onResume : onPause}
                  disabled={isUploading}
                >
                  {isPaused ? (
                    <>
                      <Play className="mr-2 h-4 w-4" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="mr-2 h-4 w-4" />
                      Pause
                    </>
                  )}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={onStop}
                  disabled={isUploading}
                >
                  <Square className="mr-2 h-4 w-4" />
                  Stop
                </Button>

                <div className="h-4 w-px bg-border" />

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetClick}
                  disabled={isUploading}
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Reset
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDeleteClick}
                  disabled={isUploading}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </Button>
              </div>
            </div>
          )}

          <div className="mb-4 rounded-md border overflow-hidden bg-muted">
            {isRecording || isPaused || isAcquiringMedia ? (
              <div className="flex items-center justify-center h-64 bg-muted">
                <div className="text-center">
                  <div className="h-16 w-16 rounded-full bg-destructive/20 flex items-center justify-center mx-auto mb-4">
                    <div className="h-4 w-4 rounded-full bg-destructive animate-pulse" />
                  </div>
                  <p className="text-muted-foreground font-medium">
                    {isAcquiringMedia
                      ? "Starting recording..."
                      : "Recording in progress..."}
                  </p>
                  <p className="text-sm text-muted-foreground mt-2">
                    Your recording will appear here when you stop
                  </p>
                </div>
              </div>
            ) : videoPreviewUrl ? (
              <>
                <video
                  ref={videoRef}
                  src={videoPreviewUrl}
                  controls
                  className="w-full max-h-64 object-contain"
                  preload="metadata"
                />
                <div className="px-3 py-2 text-xs text-muted-foreground bg-muted/50">
                  Size: {videoSizeMB}MB • Duration: {videoDurationDisplay}
                </div>
              </>
            ) : (
              <div className="flex items-center justify-center h-64 bg-muted flex-col gap-4">
                <p className="text-muted-foreground">No video available</p>
                {hasSavedVideo && !isRecording && !isPaused && (
                  <Button variant="outline" size="sm" onClick={handleLoadLast}>
                    <RotateCcw className="mr-2 h-4 w-4" />
                    Load Last Recording
                  </Button>
                )}
              </div>
            )}
          </div>

          {quotaError && (
            <div className="mb-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center gap-2">
                <AlertCircle className="size-4" />
                {quotaError}
              </div>
            </div>
          )}

          {uploadError && (
            <div className="mb-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="size-4" />
                {getErrorMessage(uploadError)}
              </div>
              {canRetry && (
                <Button
                  onClick={handleRetry}
                  variant="outline"
                  size="sm"
                  className="mt-2"
                >
                  <RotateCcw className="mr-2 size-4" />
                  Retry ({retryCount}/{MAX_UPLOAD_RETRIES})
                </Button>
              )}
            </div>
          )}

          {!loadingProjects && projects.length === 0 && !defaultProjectSlug && (
            <div className="mb-3 rounded-md border border-yellow-500/50 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-900 dark:text-yellow-200">
              <div className="flex items-center gap-2">
                <AlertCircle className="size-4" />
                You’re not a member of any projects yet. Create or join a
                project to upload your recording.
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 mb-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canUpload && !isUploading) {
                    e.preventDefault();
                    handleUpload();
                  }
                }}
                placeholder="Enter a title for your recording"
                disabled={isRecording || isPaused || isUploading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="project">Project</Label>
              <select
                id="project"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-70 disabled:cursor-not-allowed"
                value={projectSlug}
                onChange={(e) => setProjectSlug(e.target.value)}
                disabled={
                  Boolean(defaultProjectSlug) ||
                  loadingProjects ||
                  isRecording ||
                  isPaused ||
                  isUploading
                }
              >
                <option value="">
                  {loadingProjects ? "Loading projects..." : "Select a project"}
                </option>
                {projects.map((project) => (
                  <option key={project.slug} value={project.slug}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(isUploading || uploadProgress) && (
            <div className="mb-4">
              <Progress value={uploadProgress?.progress || 0} />
              <div className="mt-1 text-xs text-muted-foreground">
                {uploadProgress?.message || "Preparing upload..."}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleClose}
              disabled={
                isUploading || (blockNavigation && (isRecording || isPaused))
              }
            >
              Cancel
            </Button>
            <Button
              onClick={handleUpload}
              disabled={
                !canUpload ||
                isUploading ||
                uploadProgress?.stage === "done" ||
                isRecording ||
                isPaused
              }
            >
              {isUploading
                ? "Uploading…"
                : uploadProgress?.stage === "done"
                  ? "Done"
                  : deferredUpload
                    ? "Use recording"
                    : "Upload"}
            </Button>
          </div>
        </div>
      </div>

      {showResetConfirm && (
        <div className="fixed inset-0 z-[110]">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowResetConfirm(false)}
          />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-base font-medium mb-2">
                Restart Recording?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                Your current video progress will be lost. The recording will
                restart from zero.
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowResetConfirm(false)}
                >
                  Cancel
                </Button>
                <Button variant="destructive" onClick={handleResetConfirm}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Restart Recording
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[110]">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowDeleteConfirm(false)}
          />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-base font-medium mb-2">
                Cancel Recording?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                Your current video progress will be lost. This action cannot be
                undone.
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowDeleteConfirm(false)}
                >
                  Resume
                </Button>
                <Button variant="destructive" onClick={handleDeleteConfirm}>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Cancel Recording
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showConfirmClose && (
        <div className="fixed inset-0 z-[110]">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={handleCancelClose}
          />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-base font-medium mb-2">
                Discard Recording?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                Upload failed. Closing will discard the recording. This action
                cannot be undone.
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={handleCancelClose}>
                  Cancel
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleSaveForLater}
                  className="bg-blue-600 hover:bg-blue-700 text-white border-none"
                >
                  Save and Close
                </Button>
                <Button variant="destructive" onClick={handleConfirmClose}>
                  Discard
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showDiscardVideoConfirm && (
        <div className="fixed inset-0 z-[110]">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowDiscardVideoConfirm(false)}
          />
          <div className="relative z-10 flex h-full items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
            <div
              className="w-full max-w-sm rounded-lg border bg-background p-4 shadow-lg"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-base font-medium mb-2">
                Discard Recording?
              </div>
              <div className="text-sm text-muted-foreground mb-4">
                You have a recording that hasn't been uploaded yet. Closing will
                discard it forever.
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowDiscardVideoConfirm(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleSaveForLater}
                  className="bg-blue-600 hover:bg-blue-700 text-white border-none"
                >
                  Save and Close
                </Button>
                <Button variant="destructive" onClick={handleConfirmClose}>
                  Discard Recording
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof window === "undefined") return null;

  return createPortal(modalContent, document.body);
}
