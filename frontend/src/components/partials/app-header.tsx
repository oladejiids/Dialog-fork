import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { AlertCircle, X, Plus, ChevronRight } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import Progress from "@/components/ui/progress";
import { apiUrl, coerceArrayResponse } from "@/lib/api";
import { NewVideoButton } from "@/components/partials/new-video-button";
import {
  useMultipartUpload,
  type UploadProgress,
} from "@/hooks/use-multipart-upload";
import { useAuth } from "@/context/AuthContext";
import { NotificationTray } from "@/components/partials/notification-tray";
import { ProjectQuickJoinModal } from "@/components/partials/project-quick-join-modal";
import { TimeTrackingControls } from "@/components/partials/time-tracking-controls";

type ProjectListResponse = {
  slug: string;
  name: string;
};

type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: string;
  avatarUrl: string;
};

export default function AppHeader() {
  const location = useLocation();
  const segments = location.pathname.split("/").filter(Boolean);
  const st = (location.state || {}) as { videoTitle?: string };
  const isHome = location.pathname === "/";
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const { profile } = useAuth();

  // Fetch user names for /users/:userId routes
  useEffect(() => {
    const isUserRoute = segments[0] === "users" && segments.length === 2;
    if (!isUserRoute || !profile?.team?.id) return;

    const userId = segments[1];
    if (userNames[userId]) return; // Already have this user's name

    const fetchUserName = async () => {
      if (!profile?.team?.id) return;

      try {
        const response = await fetch(
          apiUrl(`teams/${profile.team.id}/members`),
          {
            credentials: "include",
          }
        );
        if (response.ok) {
          const members: TeamMember[] = await response.json();
          const user = members.find((m) => m.userId === userId);
          if (user) {
            setUserNames((prev) => ({ ...prev, [userId]: user.name }));
          }
        }
      } catch (error) {
        console.error("Failed to fetch user name:", error);
      }
    };

    fetchUserName();
  }, [segments, profile?.team?.id, userNames]);

  const toTitleCase = (str: string) =>
    str
      .toLowerCase()
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  const crumbs = [
    { label: "Home", to: "/" },
    ...(segments
      .map((seg, idx) => {
        const isLiveCall =
          segments[0] === "live-call" && segments.length === 2 && idx === 1;
        const isShare =
          segments[0] === "share" && segments.length === 2 && idx === 1;
        const isSharedCall =
          segments[0] === "shared" &&
          segments[1] === "call" &&
          segments.length === 3 &&
          idx === 2;
        // Skip displaying IDs for these routes
        if (isLiveCall || isShare || isSharedCall) return null;

        return {
          label: (() => {
            const isVideoDetail =
              segments[0] === "projects" && segments.length === 3;
            const isUserDetail =
              segments[0] === "users" && segments.length === 2;
            const isLast = idx === segments.length - 1;
            if (isVideoDetail && isLast && st.videoTitle) return st.videoTitle;
            if (isUserDetail && isLast && userNames[seg]) return userNames[seg];
            return toTitleCase(decodeURIComponent(seg.replace(/[-_]/g, " ")));
          })(),
          to: "/" + segments.slice(0, idx + 1).join("/"),
        };
      })
      .filter(Boolean) as Array<{ label: string; to: string }>),
  ];

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadProject, setUploadProject] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(
    null
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [projects, setProjects] = useState<
    Array<{ slug: string; name: string }>
  >([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [hasNoProjects, setHasNoProjects] = useState(false);
  const [teamProjectsExist, setTeamProjectsExist] = useState(false);
  const [showQuickJoinModal, setShowQuickJoinModal] = useState(false);
  const { uploadVideo, isUploading } = useMultipartUpload();
  const canUpload = Boolean(uploadTitle.trim() && uploadProject && uploadFile);

  const startUpload = async () => {
    if (!canUpload || isUploading) return;

    setUploadError(null);
    setUploadProgress(null);

    const result = await uploadVideo(
      uploadFile!,
      uploadProject,
      uploadTitle.trim(),
      {
        onProgress: (progress) => {
          setUploadProgress(progress);
          if (progress.stage === "done") {
            setTimeout(() => {
              setUploadOpen(false);
              window.location.reload();
            }, 1000);
          } else if (progress.stage === "error") {
            setUploadError(progress.error || "Upload failed");
          }
        },
      }
    );

    if (!result.success && result.error) {
      setUploadError(result.error);
    }
  };

  useEffect(() => {
    if (uploadOpen) {
      setUploadTitle("");
      setUploadProject("");
      setUploadFile(null);
      setUploadProgress(null);
      setUploadError(null);

      const fetchProjects = async () => {
        setLoadingProjects(true);
        try {
          // Fetch user's projects
          const myResponse = await fetch(apiUrl("/me/projects"), {
            credentials: "include",
          });
          if (myResponse.ok) {
            const myPayload = await myResponse.json();
            const myList = Array.isArray(myPayload)
              ? myPayload
              : Array.isArray(myPayload?.projects)
              ? myPayload.projects
              : [];
            const mappedList = myList.map(
              (p: { slug: string; name: string }) => ({
                slug: p.slug,
                name: p.name,
              })
            );
            setProjects(mappedList);
            setHasNoProjects(mappedList.length === 0);
          }
          // Fetch all team projects to check if any exist
          const teamResponse = await fetch(apiUrl("projects"), {
            credentials: "include",
          });
          if (teamResponse.ok) {
            const teamPayload = await teamResponse.json();
            const teamData =
              coerceArrayResponse<ProjectListResponse>(teamPayload);
            setTeamProjectsExist(teamData && teamData.length > 0);
          }
        } catch {
          // Failed to fetch projects
          setHasNoProjects(false);
          setTeamProjectsExist(false);
        } finally {
          setLoadingProjects(false);
        }
      };

      fetchProjects();
    }
  }, [uploadOpen]);

  return (
    <header className="sticky top-0 z-50 flex min-h-16 shrink-0 items-center gap-2 border-b bg-background/95 px-0 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex flex-1 min-w-0 items-center gap-2 px-3 sm:px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mr-1 sm:mr-2 data-[orientation=vertical]:h-4 hidden sm:block"
        />
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 font-semibold text-foreground hover:text-foreground/80 transition-colors"
        >
          <img
            src="/assets/favicon.png"
            alt="Ascents Dialog"
            className="h-6 w-6"
          />
          <span className="hidden sm:inline">Ascents Dialog</span>
        </Link>
        <Separator
          orientation="vertical"
          className="mx-1 sm:mx-2 data-[orientation=vertical]:h-4 hidden md:block"
        />
        <div className="min-w-0 flex-1 overflow-hidden">
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="min-w-0">
              {crumbs.map((c, i) => (
                <React.Fragment key={c.to}>
                  <BreadcrumbItem
                    className={`${i < crumbs.length - 1 ? "hidden md:inline-flex" : "inline-flex"} min-w-0`}
                  >
                    {i < crumbs.length - 1 ? (
                      <BreadcrumbLink asChild className="max-w-[10rem] truncate">
                        <Link to={c.to}>{c.label}</Link>
                      </BreadcrumbLink>
                    ) : (
                      <BreadcrumbPage className="max-w-[120px] sm:max-w-[220px] md:max-w-[420px] truncate">
                        {c.label}
                      </BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                  {i < crumbs.length - 1 && (
                    <BreadcrumbSeparator className="hidden md:flex" />
                  )}
                </React.Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {isHome && (
            <NewVideoButton onUploadClick={() => setUploadOpen(true)} />
          )}
          <TimeTrackingControls />
          <NotificationTray />
        </div>
      </div>
      {uploadOpen &&
        createPortal(
          <div className="fixed inset-0 z-[60]">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setUploadOpen(false)}
            />
            <div className="absolute left-1/2 top-1/2 w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="text-base font-medium">Upload Video</div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setUploadOpen(false);
                    setUploadProgress(null);
                    setUploadError(null);
                  }}
                  aria-label="Close upload modal"
                  disabled={isUploading}
                >
                  <X className="size-4" />
                </Button>
              </div>
              {!loadingProjects && hasNoProjects && (
                <div className="mt-4 rounded-md border border-yellow-500/50 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-900 dark:text-yellow-200">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="size-4 mt-0.5 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <p>
                        You're not a member of any projects yet.{" "}
                        {teamProjectsExist
                          ? "Join a project"
                          : "Create a project"}{" "}
                        to upload videos.
                      </p>
                      <div>
                        {teamProjectsExist ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-600/50 text-yellow-800 dark:text-yellow-200"
                            onClick={() => setShowQuickJoinModal(true)}
                          >
                            <ChevronRight className="mr-1 h-3 w-3" />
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
                            <Plus className="mr-1 h-3 w-3" />
                            Create a Project
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {/* Large top dropzone */}
                <div className="sm:col-span-2">
                  <div
                    className={`rounded-md border border-dashed p-8 sm:p-10 text-center min-h-48 sm:min-h-56 flex flex-col items-center justify-center ${
                      dragActive ? "bg-muted/40" : ""
                    } ${hasNoProjects ? "opacity-50 cursor-not-allowed" : ""}`}
                    onDragOver={(e) => {
                      if (hasNoProjects) return;
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={(e) => {
                      if (hasNoProjects) return;
                      e.preventDefault();
                      setDragActive(false);
                    }}
                    onDrop={(e) => {
                      if (hasNoProjects) return;
                      e.preventDefault();
                      setDragActive(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) setUploadFile(file);
                    }}
                  >
                    <input
                      type="file"
                      accept="video/*"
                      onChange={(e) =>
                        setUploadFile(e.target.files?.[0] || null)
                      }
                      className="hidden"
                      id="header-file-input"
                      disabled={hasNoProjects}
                    />
                    <label
                      htmlFor="header-file-input"
                      className={`block text-sm ${
                        hasNoProjects ? "cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      {uploadFile ? (
                        <span className="font-medium">{uploadFile.name}</span>
                      ) : (
                        <>
                          <span className="font-medium">Drag & drop</span> a
                          video file here, or{" "}
                          <span className="underline">browse</span>
                        </>
                      )}
                    </label>
                    {(isUploading || uploadProgress) && (
                      <div className="mt-4 w-full">
                        <Progress value={uploadProgress?.progress || 0} />
                        <div className="mt-1 text-xs text-muted-foreground">
                          {uploadProgress?.message || "Preparing upload..."}
                        </div>
                      </div>
                    )}
                    {uploadError && (
                      <div className="mt-4 p-3 bg-destructive/10 border border-destructive/20 rounded-md">
                        <div className="flex items-center gap-2 text-sm text-destructive">
                          <AlertCircle className="size-4" />
                          {uploadError}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="header-title">Title</Label>
                  <Input
                    id="header-title"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        startUpload();
                      }
                    }}
                    placeholder="Enter a title"
                    disabled={hasNoProjects}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="header-project">Project</Label>
                  <select
                    id="header-project"
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-70"
                    value={uploadProject}
                    onChange={(e) => setUploadProject(e.target.value)}
                    disabled={loadingProjects || isUploading || hasNoProjects}
                  >
                    <option value="">
                      {loadingProjects
                        ? "Loading projects..."
                        : "Select a project"}
                    </option>
                    {projects.map((project) => (
                      <option key={project.slug} value={project.slug}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setUploadOpen(false);
                    setUploadProgress(null);
                    setUploadError(null);
                  }}
                  disabled={isUploading}
                >
                  Cancel
                </Button>
                <Button
                  onClick={startUpload}
                  disabled={
                    !canUpload ||
                    isUploading ||
                    uploadProgress?.stage === "done" ||
                    hasNoProjects
                  }
                >
                  {isUploading
                    ? "Uploading…"
                    : uploadProgress?.stage === "done"
                    ? "Done"
                    : "Upload"}
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {showQuickJoinModal &&
        createPortal(
          <ProjectQuickJoinModal
            open={showQuickJoinModal}
            onNext={() => {
              setShowQuickJoinModal(false);
              setHasNoProjects(false);
              setUploadOpen(false);
            }}
            onClose={() => setShowQuickJoinModal(false)}
          />,
          document.body
        )}
    </header>
  );
}
