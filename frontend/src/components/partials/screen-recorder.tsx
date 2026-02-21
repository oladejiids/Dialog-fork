import { useState, useCallback, useEffect } from "react";
import { useDialog } from "@/context/DialogContext";
import { createPortal } from "react-dom";
import {
  Play,
  AlertCircle,
  X,
  Mic,
  Speaker,
  Plus,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

import { useScreenRecorder } from "@/hooks/use-screen-recorder";
import {
  MAX_RECORDING_DURATION_MS,
  COUNTDOWN_DURATION_MS,
} from "@/constants/recording";
import { RecordingModal } from "@/components/partials/recording-modal";
import { CountdownOverlay } from "@/components/partials/countdown-overlay";
import { ProjectQuickJoinModal } from "@/components/partials/project-quick-join-modal";
import { supportsSystemAudio } from "@/lib/audio-stream-utils";
import { useAuth } from "@/context/AuthContext";
import { apiUrl } from "@/lib/api";
import {
  loadAudioPreferences,
  saveAudioPreferences,
} from "@/lib/audio-preferences-storage";

interface ScreenRecorderProps {
  open: boolean;
  defaultTitle?: string;
  onClose: () => void;
  projectSlug?: string;
  onUploadComplete?: (videoId: string) => void;
  onReady?: (blob: Blob, metadata: { title: string; duration: number }) => void;
  deferredUpload?: boolean;
}

export function ScreenRecorder({
  open,
  defaultTitle,
  onClose,
  projectSlug,
  onUploadComplete,
  onReady,
  deferredUpload,
}: ScreenRecorderProps) {
  const { confirm } = useDialog();
  const { profile } = useAuth();
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [systemAudioEnabled, setSystemAudioEnabled] = useState(false);
  const [countdownStartTime, setCountdownStartTime] = useState<number | null>(
    null,
  );
  const [showCountdownOverlay, setShowCountdownOverlay] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [hasNoProjects, setHasNoProjects] = useState(false);
  const [teamProjectsExist, setTeamProjectsExist] = useState(false);
  const [showQuickJoinModal, setShowQuickJoinModal] = useState(false);

  const systemAudioSupported = supportsSystemAudio();

  useEffect(() => {
    if (open) {
      if (profile?.id) {
        const savedPrefs = loadAudioPreferences(profile.id);
        if (savedPrefs) {
          setMicrophoneEnabled(savedPrefs.microphoneEnabled);
          setSystemAudioEnabled(
            savedPrefs.systemAudioEnabled && systemAudioSupported,
          );
        } else {
          setMicrophoneEnabled(false);
          setSystemAudioEnabled(false);
        }
      } else {
        setMicrophoneEnabled(false);
        setSystemAudioEnabled(false);
      }
    }
  }, [open, profile?.id, systemAudioSupported]);

  // On open, check if user has any projects and notify early in setup modal
  useEffect(() => {
    if (!open) return;
    if (projectSlug) {
      setHasNoProjects(false);
      return;
    }
    let cancelled = false;
    const fetchProjects = async () => {
      setLoadingProjects(true);
      try {
        // Fetch user's projects
        const myRes = await fetch(apiUrl("/me/projects"), {
          credentials: "include",
        });
        if (myRes.ok) {
          const myData = await myRes.json();
          const myList = Array.isArray(myData)
            ? myData
            : Array.isArray(myData?.projects)
              ? myData.projects
              : [];
          if (!cancelled) {
            setHasNoProjects(!myList || myList.length === 0);
          }
        }
        // Fetch all team projects to check if any exist
        const teamRes = await fetch(apiUrl("/projects"), {
          credentials: "include",
        });
        if (teamRes.ok) {
          const teamData = await teamRes.json();
          const teamList = Array.isArray(teamData?.items)
            ? teamData.items
            : Array.isArray(teamData)
              ? teamData
              : [];
          if (!cancelled) {
            setTeamProjectsExist(teamList && teamList.length > 0);
          }
        }
      } catch {
        // Silent fail: setup modal remains usable; upload flow will also guard
        if (!cancelled) {
          setHasNoProjects(false);
          setTeamProjectsExist(false);
        }
      } finally {
        if (!cancelled) setLoadingProjects(false);
      }
    };
    fetchProjects();
    return () => {
      cancelled = true;
    };
  }, [open, projectSlug]);

  useEffect(() => {
    if (!systemAudioSupported && systemAudioEnabled) {
      setSystemAudioEnabled(false);
    }
  }, [systemAudioSupported, systemAudioEnabled]);

  const {
    status,
    isRecording,
    isPaused,
    duration,
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    resetRecording,
    error,
    clearError,
    isSupported,
    supportInfo,
  } = useScreenRecorder({
    microphoneEnabled,
    systemAudioEnabled,
    onStop: async (blob) => {
      setRecordedBlob(blob);
    },
    onError: () => {},
    maxRecordingDuration: MAX_RECORDING_DURATION_MS,
  });

  useEffect(() => {
    if (!open) {
      setCountdownStartTime(null);
      setShowCountdownOverlay(false);
      setRecordedBlob(null);
      clearError();
    }
  }, [open, clearError]);

  useEffect(() => {
    if (status === "recording" && countdownStartTime === null) {
      // Add a small delay to ensure MediaRecorder is ready
      const timeoutId = setTimeout(() => {
        pauseRecording();
        setShowCountdownOverlay(true);
        setCountdownStartTime(Date.now() + COUNTDOWN_DURATION_MS);
      }, 100);

      return () => clearTimeout(timeoutId);
    }
  }, [status, countdownStartTime, pauseRecording]);

  const handleStart = useCallback(() => {
    clearError();
    startRecording();
  }, [clearError, startRecording]);

  const handleReset = useCallback(() => {
    setCountdownStartTime(null);
    setShowCountdownOverlay(false);
    setRecordedBlob(null);
    resetRecording();
  }, [resetRecording]);

  const handleLoadSavedVideo = useCallback(
    (blob: Blob) => {
      setRecordedBlob(blob);
    },
    [setRecordedBlob],
  );

  const handleDelete = useCallback(() => {
    stopRecording();
    setRecordedBlob(null);
    onClose();
  }, [stopRecording, onClose]);

  const handleClose = useCallback(async () => {
    if (isRecording || isPaused) {
      const ok = await confirm({
        title: "Stop Recording?",
        message: "Recording is in progress. Do you want to stop and discard the recording?",
        variant: "destructive",
      });
      if (!ok) {
        return;
      }
      stopRecording();
    }
    onClose();
  }, [isRecording, isPaused, stopRecording, onClose, confirm]);

  const showSetup =
    (status === "idle" || status === "stopped") &&
    open &&
    !isRecording &&
    !isPaused &&
    !recordedBlob;
  const showRecordingModal =
    (isRecording ||
      isPaused ||
      status === "acquiring_media" ||
      recordedBlob !== null) &&
    open &&
    !showCountdownOverlay;

  const setupModal = showSetup ? (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden="true"
      />
      <Card className="relative z-10 w-full max-w-md shadow-2xl">
        <CardHeader className="space-y-1 pb-4">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <CardTitle className="text-xl">Screen Recording</CardTitle>
              <CardDescription>
                Configure audio sources before starting your recording.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleClose}
              className="h-8 w-8"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {!loadingProjects && hasNoProjects && !projectSlug && (
            <div className="rounded-lg border border-yellow-500/50 bg-yellow-500/10 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2">
                  <div className="font-medium text-yellow-700 dark:text-yellow-300">
                    No Project Membership
                  </div>
                  <p className="text-sm text-yellow-700/90 dark:text-yellow-300/90">
                    You're not a member of any projects yet.{" "}
                    {teamProjectsExist ? "Join a project" : "Create a project"}{" "}
                    to upload your recording.
                  </p>
                  <div className="pt-1">
                    {teamProjectsExist ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-600/50 text-yellow-800 dark:text-yellow-200"
                        onClick={() => setShowQuickJoinModal(true)}
                      >
                        <ChevronRight className="mr-1 h-4 w-4" />
                        Join a Project
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-600/50 text-yellow-800 dark:text-yellow-200"
                        onClick={() =>
                          (window.location.href = "/projects?create=1")
                        }
                      >
                        <Plus className="mr-1 h-4 w-4" />
                        Create a Project
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          {!isSupported && supportInfo.message && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2">
                  <div className="font-medium text-destructive">
                    Screen Recording Not Available
                  </div>
                  <p className="text-sm text-destructive/90">
                    {supportInfo.message}
                  </p>
                  <p className="text-xs text-destructive/70 mt-2">
                    You can still upload videos using the "Upload a video"
                    option.
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2">
                  <div className="font-medium text-destructive">
                    Recording Error
                  </div>
                  <p className="text-sm text-destructive/90">{error}</p>
                  {isSupported && (
                    <div className="flex gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          clearError();
                          handleStart();
                        }}
                        className="h-8 text-xs"
                      >
                        Retry
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={clearError}
                        className="h-8 text-xs"
                      >
                        Dismiss
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div
            className={`space-y-4 ${!isSupported ? "opacity-50 pointer-events-none" : ""}`}
          >
            <div className="space-y-3">
              <div>
                <Label className="text-base font-medium">Audio Sources</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Select which audio sources to include in your recording.
                </p>
              </div>

              <div
                className={`flex items-center justify-between rounded-lg border p-4 transition-colors ${
                  systemAudioSupported
                    ? "bg-muted/30 hover:bg-muted/50"
                    : "bg-muted/20 opacity-60"
                }`}
              >
                <div className="flex items-center gap-3 flex-1">
                  <Speaker className="h-5 w-5 text-primary" />
                  <div className="flex-1">
                    <Label
                      htmlFor="system-audio-toggle"
                      className={`text-sm font-medium ${systemAudioSupported ? "cursor-pointer" : "cursor-not-allowed"}`}
                    >
                      System Audio
                    </Label>
                    {systemAudioSupported ? (
                      <>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Capture audio from applications, videos, and system
                          sounds.
                        </p>
                        {systemAudioEnabled && (
                          <p className="text-xs text-primary mt-1 font-medium">
                            Check "Share system audio" in the browser dialog
                            when recording starts
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        System audio is not supported in this browser. Please
                        use Chrome or Edge.
                      </p>
                    )}
                  </div>
                </div>
                <Switch
                  id="system-audio-toggle"
                  checked={systemAudioEnabled}
                  onCheckedChange={(checked) => {
                    setSystemAudioEnabled(checked);
                    if (profile?.id) {
                      saveAudioPreferences(
                        profile.id,
                        microphoneEnabled,
                        checked,
                      );
                    }
                  }}
                  disabled={status !== "idle" || !systemAudioSupported}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-4 transition-colors hover:bg-muted/50">
                <div className="flex items-center gap-3 flex-1">
                  <Mic className="h-5 w-5 text-primary" />
                  <div className="flex-1">
                    <Label
                      htmlFor="microphone-toggle"
                      className="text-sm font-medium cursor-pointer"
                    >
                      Microphone
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Capture your voice and microphone input.
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Microphone permission will be requested when recording
                      starts.
                    </p>
                  </div>
                </div>
                <Switch
                  id="microphone-toggle"
                  checked={microphoneEnabled}
                  onCheckedChange={(checked) => {
                    setMicrophoneEnabled(checked);
                    if (profile?.id) {
                      saveAudioPreferences(
                        profile.id,
                        checked,
                        systemAudioEnabled,
                      );
                    }
                  }}
                  disabled={status !== "idle"}
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={handleClose}
              className="flex-1"
              disabled={false}
            >
              Cancel
            </Button>
            <Button
              onClick={handleStart}
              disabled={status !== "idle" || !isSupported || hasNoProjects}
              className="flex-1"
            >
              <Play className="mr-2 h-4 w-4" />
              Start Recording
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  ) : null;

  const handleCountdownComplete = useCallback(() => {
    setShowCountdownOverlay(false);
    resumeRecording();
  }, [resumeRecording]);

  const handleRecordingModalClose = useCallback(() => {
    if (isRecording || isPaused) {
      stopRecording();
      return;
    }
    setRecordedBlob(null);
    onClose();
  }, [isRecording, isPaused, stopRecording, onClose]);

  const handleUploadComplete = useCallback(() => {
    setRecordedBlob(null);
    onClose();
  }, [onClose]);

  if (typeof window === "undefined") return null;

  return (
    <>
      {setupModal && createPortal(setupModal, document.body)}
      {showCountdownOverlay &&
        createPortal(
          <CountdownOverlay
            show={showCountdownOverlay}
            countdownStartTime={countdownStartTime}
            onComplete={handleCountdownComplete}
          />,
          document.body,
        )}
      {showRecordingModal && (
        <RecordingModal
          open={showRecordingModal}
          defaultTitle={defaultTitle}
          onClose={handleRecordingModalClose}
          isRecording={isRecording}
          isPaused={isPaused}
          isAcquiringMedia={status === "acquiring_media"}
          duration={duration}
          videoBlob={recordedBlob}
          onStop={stopRecording}
          onPause={pauseRecording}
          onResume={resumeRecording}
          onReset={handleReset}
          onDelete={handleDelete}
          defaultProjectSlug={projectSlug}
          onUploadComplete={onUploadComplete || handleUploadComplete}
          onReady={onReady}
          onLoadSavedVideo={handleLoadSavedVideo}
          deferredUpload={deferredUpload}
          blockNavigation={isRecording || isPaused}
        />
      )}
      {showQuickJoinModal && (
        <ProjectQuickJoinModal
          open={showQuickJoinModal}
          onNext={() => {
            setShowQuickJoinModal(false);
            setHasNoProjects(false);
          }}
          onClose={() => setShowQuickJoinModal(false)}
        />
      )}
    </>
  );
}
