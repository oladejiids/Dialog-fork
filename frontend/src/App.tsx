import { Routes, Route, useParams, useSearchParams } from "react-router-dom";
import { apiUrl, coerceArrayResponse } from "@/lib/api";
import { AppSidebar } from "@/components/partials/sidebar/app-sidebar";
import { useAuth } from "@/context/AuthContext";
import { useCallback, useEffect, useRef, useState, lazy, Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import AppHeader from "@/components/partials/app-header";
import type { VideoItem } from "@/components/partials/video-gallery";
import { Toaster } from "@/components/ui/sonner";
import { PiPCallOverlay } from "@/components/call/pip-call-overlay";
import { GlobalDialog } from "@/components/partials/global-dialog";

// Lazy load all page components for code splitting
const LoginPage = lazy(() => import("./components/pages/login"));
const SignupWithInvitePage = lazy(() =>
  import("@/components/pages/signup-with-invite").then((m) => ({
    default: m.SignupWithInvitePage,
  })),
);
const HomeAnon = lazy(() => import("@/components/pages/home-anon"));
const Home = lazy(() => import("@/components/pages/home"));
const HomeView = lazy(() => import("@/components/pages/home-view"));
const OnboardingPage = lazy(() => import("@/components/pages/onboarding"));
const ShareResolver = lazy(() => import("@/components/pages/share-resolver"));
const SharedVideoPlayer = lazy(() => import("@/components/pages/shared-video"));
const SharedProjectPage = lazy(
  () => import("@/components/pages/shared-project"),
);
const VideoGalleryPage = lazy(
  () => import("@/components/pages/video-gallery-page"),
);
const AllVideosPage = lazy(() => import("@/components/pages/all-videos"));
const ProjectsIndexPage = lazy(() => import("@/components/pages/projects"));
const ComingSoon = lazy(() => import("@/components/pages/coming-soon"));
const SettingsPage = lazy(() => import("@/components/pages/settings"));
const VideoDetailPage = lazy(() => import("@/components/pages/video-detail"));
const NotFound = lazy(() => import("@/components/pages/not-found"));
const AuthCallbackPage = lazy(() => import("@/components/pages/auth-callback"));
const InvitePage = lazy(() => import("@/components/pages/invite"));
const ProjectSettingsPage = lazy(
  () => import("@/components/pages/project-settings"),
);
const CalendarPage = lazy(() => import("@/components/pages/calendar"));
const TasksPage = lazy(() => import("@/components/pages/tasks"));
const TaskDetail = lazy(() => import("@/components/pages/task-detail"));
const ProjectPmStatePage = lazy(
  () => import("@/components/pages/project-pm-state"),
);
const UsersPage = lazy(() => import("@/components/pages/users"));
const UserVideosPage = lazy(() => import("@/components/pages/user-videos"));
const ActivityPage = lazy(() => import("./components/pages/activity"));
const UserActivityPage = lazy(() => import("./components/pages/user-activity"));
const UserActivityTimeline = lazy(
  () => import("@/components/pages/activity-timeline"),
);
const DashboardPage = lazy(() => import("@/components/pages/dashboard"));
const CallsHome = lazy(() => import("@/components/pages/calls-home"));
const ActiveCallsPage = lazy(
  () => import("@/components/pages/active-calls-page"),
);
const FilesHubPage = lazy(() => import("@/components/pages/files-hub"));
const TimeConverterPage = lazy(() => import("@/components/pages/time-converter"));
const LiveCall = lazy(() => import("@/components/pages/live-call"));
const SharedCall = lazy(() => import("@/components/pages/shared-call"));
const CallDetail = lazy(() => import("@/components/pages/call-detail"));

// Loading fallback component
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[50vh]">
    <div className="text-muted-foreground">Loading...</div>
  </div>
);

type VideoApiResponse = {
  id: string;
  title: string;
  projectSlug: string;
  projectName: string;
  state: string;
  createdAt: string;
  thumbnailUrl: string;
  views: number;
  comments: number;
  shares: number;
  duration: string;
  uploadedById?: string;
  uploadedBy?: string;
  uploadedByAvatar?: string;
  processing?: boolean;
};

type PaginatedVideosResponse = {
  items: VideoApiResponse[];
  total: number;
  limit: number;
  offset: number;
};

function App() {
  const { isAuthenticated, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const shouldLockMainScroll = location.pathname === "/";

  // Redirect to onboarding when authenticated but no team selected
  useEffect(() => {
    if (isAuthenticated && !profile?.team) {
      // Skip if already on onboarding page to avoid redirect loops
      if (location.pathname.startsWith("/onboarding")) {
        return;
      }

      // Skip if on signup page (user is in the middle of signup flow)
      if (location.pathname.startsWith("/signup")) {
        return;
      }

      // First, fetch user's teams
      fetch(apiUrl("/teams"), { credentials: "include" })
        .then((res) => {
          if (!res.ok) {
            // Silently handle errors - just redirect to onboarding
            return [];
          }
          return res.json();
        })
        .then((userTeams) => {
          if (userTeams.length > 0) {
            // Switch to the first available team
            const firstTeam = userTeams[0];
            fetch(apiUrl("/teams/switch"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ teamId: firstTeam.id }),
            })
              .then(() => {
                // Refresh the page or trigger a reload to update the profile
                window.location.reload();
              })
              .catch(() => {
                // If switch fails, go to onboarding
                navigate("/onboarding", { replace: true });
              });
          } else {
            // No teams, go to onboarding (this is expected for new users)
            navigate("/onboarding", { replace: true });
          }
        })
        .catch(() => {
          // On error, silently go to onboarding (expected for new users)
          navigate("/onboarding", { replace: true });
        });
    }
  }, [isAuthenticated, profile?.team, navigate, location.pathname]);

  // Render a simple layout when signed out (no sidebar)
  // Include live-call route for recording bot access (when auth bypass is enabled)
  if (!isAuthenticated) {
    return (
      <main className="min-h-svh">
        <Toaster />
        <GlobalDialog />
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<HomeAnon />} />
            <Route path="/share/:id" element={<ShareResolver />} />
            <Route
              path="/shared/video/:shareId"
              element={<SharedVideoPlayer />}
            />
            <Route
              path="/shared/project/:shareId"
              element={<SharedProjectPage />}
            />
            <Route path="/shared/call/:shareId" element={<SharedCall />} />
            {/* Allow live-call route for recording bot (when VITE_DISABLE_LIVE_CALL_AUTH=true) */}
            <Route path="/live-call/:meetingCode" element={<LiveCall />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupWithInvitePage />} />
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/invite/:invitecode" element={<InvitePage />} />
            {/* Catch-all for signed-out */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
    );
  }

  // Authenticated layout with shadcn sidebar provider and inset
  // Special-case onboarding: render without sidebar/header (fullscreen)
  if (isAuthenticated && location.pathname.startsWith("/onboarding")) {
    return (
      <main className="min-h-svh">
        <Toaster />
        <GlobalDialog />
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/onboarding" element={<OnboardingPage />} />
            {/* fallback to onboarding for any nested path */}
            <Route path="*" element={<OnboardingPage />} />
          </Routes>
        </Suspense>
      </main>
    );
  }

  return (
    <SidebarProvider>
      <Toaster />
      <GlobalDialog />
      <AppSidebar />
      <SidebarInset>
        <AppHeader />
        <div
          className={`flex flex-1 flex-col min-h-0 ${
            shouldLockMainScroll
              ? "overflow-hidden"
              : "overflow-x-hidden overflow-y-auto"
          }`}
        >
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<HomeView />} />
              <Route path="/videos" element={<Home />} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/projects" element={<ProjectsIndexPage />} />
              <Route path="/my" element={<MyVideosPage />} />
              <Route path="/all" element={<AllVideosPage />} />
              <Route
                path="/projects/:slug/settings"
                element={<ProjectSettingsPage />}
              />
              <Route
                path="/projects/:slug/spec"
                element={<ProjectSettingsPage />}
              />
              <Route
                path="/projects/:slug/members"
                element={<ProjectsIndexPage />}
              />
              <Route path="/projects/:slug" element={<ProjectVideosPage />} />
              <Route
                path="/projects/:slug/:id"
                element={<VideoDetailPage />}
              />
              <Route path="/invite/:invitecode" element={<InvitePage />} />
              {/* Calendar route */}
              <Route path="/calendar" element={<CalendarPage />} />
              {/* Tasks route */}
              <Route path="/tasks" element={<TasksPage />} />
              <Route
                path="/tasks/:projectSlug/:taskNumber"
                element={<TaskDetail />}
              />
              <Route
                path="/projects/:slug/pm-state"
                element={<ProjectPmStatePage />}
              />
              {/* Users routes */}
              <Route path="/users" element={<UsersPage />} />
              <Route path="/users/:userId" element={<UserVideosPage />} />
              <Route
                path="/users/:userId/activity"
                element={<UserActivityTimeline />}
              />
              {/* Insights routes -> Coming Soon */}
              <Route path="/activity" element={<ActivityPage />} />
              <Route path="/activity/:userId" element={<UserActivityPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              {/* Legacy alias — accountability dashboard replaced the old comp page. */}
              <Route path="/activity/feed" element={<DashboardPage />} />
              <Route path="/summaries" element={<ComingSoon />} />
              <Route path="/summaries/*" element={<ComingSoon />} />
              <Route path="/goals" element={<ComingSoon />} />
              <Route path="/goals/*" element={<ComingSoon />} />
              <Route path="/qi" element={<ComingSoon />} />
              {/* User routes -> Coming Soon */}
              <Route path="/pricing" element={<ComingSoon />} />
              <Route path="/account" element={<ComingSoon />} />
              <Route path="/billing" element={<ComingSoon />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/:tab" element={<SettingsPage />} />
              {/* Share link routes */}
              <Route path="/share/:id" element={<ShareResolver />} />
              <Route
                path="/shared/video/:shareId"
                element={<SharedVideoPlayer />}
              />
              <Route
                path="/shared/project/:shareId"
                element={<SharedProjectPage />}
              />
              {/* Call routes */}
              <Route path="/calls" element={<CallsHome />} />
              <Route path="/calls/active" element={<ActiveCallsPage />} />
              <Route path="/files" element={<FilesHubPage />} />
              <Route path="/time-converter" element={<TimeConverterPage />} />
              <Route path="/live-call/:meetingCode" element={<LiveCall />} />
              {/* Call routes end */}
              <Route path="/shared/call/:shareId" element={<SharedCall />} />
              <Route path="/calls/:meetingCode" element={<CallDetail />} />
              {/* Catch-all for signed-in */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
      </SidebarInset>
      <PiPCallOverlay />
    </SidebarProvider>
  );
}

export default App;

// Simple pages using demo data from Home for now
function MyVideosPage() {
  const { profile } = useAuth();
  const [items, setItems] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchVideos = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const response = await fetch(apiUrl("/videos?mine=true"), {
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("Failed to fetch videos");
        }
        const payload = await response.json();
        const data = coerceArrayResponse<VideoApiResponse>(payload);
        const transformedItems = data.map((v: VideoApiResponse) => ({
          id: v.id,
          title: v.title,
          duration: v.duration,
          createdAt: v.createdAt,
          views: v.views,
          comments: v.comments,
          shares: v.shares,
          projectSlug: v.projectSlug,
          projectName: v.projectName,
          thumbnailUrl: v.thumbnailUrl,
          state: v.state,
          processing:
            typeof v.processing === "boolean"
              ? v.processing
              : v.state?.toLowerCase() === "processing",
          uploadedById: v.uploadedById,
          uploadedBy:
            v.uploadedBy ?? (profile?.name as string) ?? "Unknown uploader",
          uploadedByAvatar:
            v.uploadedByAvatar ??
            (typeof profile?.picture === "string"
              ? profile.picture
              : undefined),
        }));
        setItems(transformedItems);
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : "Failed to load videos",
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [profile?.name, profile?.picture],
  );

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  useEffect(() => {
    const hasProcessing = items.some(
      (item) => item.processing || item.state?.toLowerCase() === "processing",
    );
    if (!hasProcessing) {
      return;
    }

    const intervalId = window.setInterval(() => {
      fetchVideos({ silent: true })
    }, 30000)

    return () => {
      window.clearInterval(intervalId);
    };
  }, [items, fetchVideos]);

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    );
  }

  return (
    <VideoGalleryPage
      title="My Videos"
      items={items}
      showProjectInsteadOfUploader
      allowUpload
      loading={loading}
    />
  );
}

function ProjectVideosPage() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const { profile } = useAuth();
  const [items, setItems] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectNotFound, setProjectNotFound] = useState(false);
  const [checkingTeam, setCheckingTeam] = useState(false);
  const [hasAttemptedSwitch, setHasAttemptedSwitch] = useState(false);
  const offsetRef = useRef(0);
  const [hasMore, setHasMore] = useState(true);
  const observerTarget = useRef<HTMLDivElement>(null);
  const limit = 50;
  const reflectionTaskProjectSlug =
    slug === "reflections"
      ? (searchParams.get("reflectionTaskProjectSlug") || "").trim()
      : "";
  const projectName =
    (slug || "").charAt(0).toUpperCase() + (slug || "").slice(1);

  // Auto-team-switching logic
  useEffect(() => {
    const attemptTeamSwitch = async () => {
      // Only attempt if we have a 404, haven't tried yet, and user is authenticated
      if (
        !projectNotFound ||
        hasAttemptedSwitch ||
        !profile ||
        checkingTeam ||
        loading ||
        !slug
      ) {
        console.log("[ProjectTeamSwitch] Skipping attempt:", {
          projectNotFound,
          hasAttemptedSwitch,
          hasProfile: !!profile,
          checkingTeam,
          loading,
          slug,
        });
        return;
      }

      console.log(
        "[ProjectTeamSwitch] Starting team switch attempt for project:",
        slug,
      );
      setCheckingTeam(true);
      setHasAttemptedSwitch(true);

      try {
        // Use the project info endpoint to find which team owns this project
        const projectInfoResponse = await fetch(
          apiUrl(`projects/${slug}/info`),
          {
            credentials: "include",
          },
        );

        console.log(
          "[ProjectTeamSwitch] Project info response status:",
          projectInfoResponse.status,
        );

        if (!projectInfoResponse.ok) {
          // Project doesn't exist at all
          console.log("[ProjectTeamSwitch] Project not found");
          setCheckingTeam(false);
          return;
        }

        const projectInfo = await projectInfoResponse.json();
        console.log("[ProjectTeamSwitch] Project info:", projectInfo);
        console.log("[ProjectTeamSwitch] Current team:", profile.team?.id);

        // Check if user is a member of the team that owns this project
        if (!projectInfo.isMember) {
          // User is not a member of this team, can't auto-switch
          console.log("[ProjectTeamSwitch] User is not a member of the team");
          setCheckingTeam(false);
          return;
        }

        // Check if we're already on the correct team
        if (projectInfo.teamId === profile.team?.id) {
          // Already on correct team, the 404 is for a different reason
          console.log("[ProjectTeamSwitch] Already on correct team");
          setCheckingTeam(false);
          return;
        }

        // Switch to the team that owns this project
        console.log(
          "[ProjectTeamSwitch] Attempting to switch to team:",
          projectInfo.teamId,
        );
        const switchResponse = await fetch(apiUrl("/teams/switch"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ teamId: projectInfo.teamId }),
        });

        console.log(
          "[ProjectTeamSwitch] Switch response status:",
          switchResponse.status,
        );

        if (switchResponse.ok) {
          // Team switched successfully, reload to refresh auth context and load the project
          console.log("[ProjectTeamSwitch] Switch successful, reloading page");
          window.location.reload();
          return;
        }

        console.log("[ProjectTeamSwitch] Switch failed");
        setCheckingTeam(false);
      } catch (err) {
        console.error("[ProjectTeamSwitch] Error attempting team switch:", err);
        setCheckingTeam(false);
      }
    };

    attemptTeamSwitch();
  }, [
    projectNotFound,
    hasAttemptedSwitch,
    profile,
    slug,
    checkingTeam,
    loading,
  ]);

  const fetchProjectAndVideos = useCallback(
    async ({
      silent = false,
      append = false,
    }: { silent?: boolean; append?: boolean } = {}) => {
      if (!slug) return;

      if (!silent) {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
          setProjectNotFound(false);
        }
        setError(null);
      }

      try {
        if (!append) {
          const projectResponse = await fetch(apiUrl(`/projects/${slug}`), {
            credentials: "include",
            cache: "no-store",
          });
          if (projectResponse.status === 404) {
            setProjectNotFound(true);
            if (!silent) {
              setLoading(false);
            }
            return;
          }
          if (!projectResponse.ok) {
            throw new Error("Failed to fetch project");
          }
        }

        const currentOffset = append ? offsetRef.current : 0;
        const videoQuery = new URLSearchParams();
        if (reflectionTaskProjectSlug) {
          videoQuery.set("reflectionTaskProjectSlug", reflectionTaskProjectSlug);
        }
        videoQuery.set("limit", String(limit));
        videoQuery.set("offset", String(currentOffset));
        const videosPath = `/projects/${slug}/videos?${videoQuery.toString()}`;

        const videosResponse = await fetch(apiUrl(videosPath), {
          credentials: "include",
          cache: "no-store",
        });
        if (!videosResponse.ok) {
          throw new Error("Failed to fetch videos");
        }
        const data: PaginatedVideosResponse = await videosResponse.json();
        const transformedItems = data.items.map((v: VideoApiResponse) => ({
          id: v.id,
          title: v.title,
          duration: v.duration,
          createdAt: v.createdAt,
          views: v.views,
          comments: v.comments,
          shares: v.shares,
          projectSlug: v.projectSlug,
          projectName: v.projectName,
          thumbnailUrl: v.thumbnailUrl,
          state: v.state,
          processing:
            typeof v.processing === "boolean"
              ? v.processing
              : v.state?.toLowerCase() === "processing",
          uploadedById: v.uploadedById,
          uploadedBy: v.uploadedBy,
          uploadedByAvatar: v.uploadedByAvatar,
        }));

        const nextOffset = append
          ? currentOffset + transformedItems.length
          : transformedItems.length;

        if (append) {
          setItems((prev) => [...prev, ...transformedItems]);
        } else {
          setItems(transformedItems);
        }

        offsetRef.current = nextOffset;
        setHasMore(nextOffset < data.total);
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : "Failed to load videos",
          );
        }
      } finally {
        if (!silent) {
          if (append) {
            setLoadingMore(false);
          } else {
            setLoading(false);
          }
        }
      }
    },
    [slug, reflectionTaskProjectSlug],
  );

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore) return;
    fetchProjectAndVideos({ append: true });
  }, [hasMore, loading, loadingMore, fetchProjectAndVideos]);

  useEffect(() => {
    fetchProjectAndVideos();
  }, [fetchProjectAndVideos]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading && !loadingMore) {
          handleLoadMore();
        }
      },
      { threshold: 0.5 },
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, handleLoadMore]);

  useEffect(() => {
    if (projectNotFound || !slug) {
      return;
    }
    const hasProcessing = items.some(
      (item) => item.processing || item.state?.toLowerCase() === "processing",
    );
    if (!hasProcessing) {
      return;
    }

    const intervalId = window.setInterval(() => {
      fetchProjectAndVideos({ silent: true })
    }, 30000)

    return () => {
      window.clearInterval(intervalId);
    };
  }, [items, projectNotFound, slug, fetchProjectAndVideos]);

  // Show loading state while checking team access
  if (checkingTeam) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-muted-foreground">Checking team access...</div>
      </div>
    );
  }

  // Only show 404 if we've finished checking for team switching
  if (projectNotFound && !checkingTeam && hasAttemptedSwitch) {
    return <NotFound />;
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    );
  }

  const descriptions: Record<string, string> = {
    compass: "Internal product direction and roadmap discussions.",
    crypto: "Explorations of blockchain features, wallets, and integrations.",
    booking: "End-to-end booking flow, payments, and partner onboarding.",
    "daily-updates":
      "Short standups and daily progress snapshots across teams.",
  };
  return (
    <>
      <VideoGalleryPage
        title={projectName}
        items={items}
        description={descriptions[slug || ""] || ""}
        currentProjectSlug={slug || ""}
        loading={loading}
      />
      {hasMore && !loading && (
        <div
          ref={observerTarget}
          className="flex items-center justify-center py-4"
        >
          {loadingMore && (
            <div className="text-muted-foreground">Loading more...</div>
          )}
        </div>
      )}
    </>
  );
}
