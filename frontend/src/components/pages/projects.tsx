"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialog } from "@/context/DialogContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal,
  Users,
  Trash2,
  Plus,
  X,
  UserMinus,
  Check,
  PenTool,
  ArrowRightLeft,
  FileText,
} from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { slugify } from "@/lib/utils";
import {
  projectIconOptions,
  type ProjectIconKey,
} from "@/components/partials/project-icon-options";
import { apiUrl, coerceArrayResponse } from "@/lib/api";

type Project = {
  name: string;
  slug: string;
  startedAt: string; // ISO date
  updatedAt: string; // ISO date
  videoDurations: string[]; // e.g., ["03:21", "1:02:03"]
  videosCount: number;
  thumbnailUrl?: string;
  iconKey?: string;
  description?: string;
  ownerId?: string;
  ownerName?: string;
};

type ProjectMemberApiResponse = {
  userId: string;
  name: string;
  email?: string;
  role: string;
  avatarUrl?: string;
};

type ProjectMember = {
  id: string;
  name: string;
  email?: string;
  avatar: string;
  role: string;
};

type TeamMemberApiResponse = {
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string;
};

type ProjectApiResponse = {
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
  videosCount: number;
  thumbnailUrl?: string;
  icon?: string;
  description?: string;
  ownerId?: string;
  ownerName?: string;
};

type PaginatedProjectsResponse = {
  items: ProjectApiResponse[];
  total: number;
  limit: number;
  offset: number;
};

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
};

type ProjectPayload = {
  name: string;
  description?: string;
  icon?: string;
  thumbnailUrl?: string | null;
};

type ProjectFormErrors = {
  name?: string;
  slug?: string;
  description?: string;
  thumbnail?: string;
};

const PROJECT_DESCRIPTION_LIMIT = 280;

function parseDurationToSeconds(s: string): number {
  const parts = s.split(":").map(Number);
  if (parts.length === 3) {
    const [h, m, sec] = parts;
    return h * 3600 + m * 60 + sec;
  }
  if (parts.length === 2) {
    const [m, sec] = parts;
    return m * 60 + sec;
  }
  return Number(s) || 0;
}

function formatSeconds(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0)
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function ProjectsIndexPage() {
  const { alert } = useDialog();
  const navigate = useNavigate();
  const { pathname, state, search } = useLocation() as {
    pathname: string;
    search: string;
    state?: { from?: string };
  };
  const params = useParams();

  // Require authentication - will redirect to home if not authenticated
  useRequireAuth();

  const { profile } = useAuth();

  // Set page title
  useEffect(() => {
    document.title = "Projects - Ascents Dialog";
  }, []);

  const [deleteFor, setDeleteFor] = useState<Project | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [membersFor, setMembersFor] = useState<Project | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState<{
    project: Project;
    member: ProjectMember;
  } | null>(null);
  const [transferConfirm, setTransferConfirm] = useState<{
    project: Project
    member: ProjectMember
  } | null>(null)
  const [transferring, setTransferring] = useState(false)
  const [members, setMembers] = useState<Record<string, ProjectMember[]>>({})
  const [teamMembers, setTeamMembers] = useState<Array<{ id: string; name: string; avatar: string; email: string }>>([])
  const [projectList, setProjectList] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offsetRef = useRef(0)
  const [hasMore, setHasMore] = useState(true)
  const observerTarget = useRef<HTMLDivElement>(null)
  const limit = 50
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState("")
  const [newDesc, setNewDesc] = useState("")
  const [creating, setCreating] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<ProjectFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  // Fetch project members
  const fetchProjectMembers = useCallback(
    async (projectSlug: string, options: { silent?: boolean } = {}) => {
      const { silent = false } = options;
      if (!projectSlug) return false;
      if (!silent) {
        setMembersLoading(true);
      }
      setMembersError(null);
      try {
        const response = await fetch(
          apiUrl(`projects/${projectSlug}/members`),
          { credentials: "include" }
        );
        if (!response.ok) {
          throw new Error("Request failed");
        }
        const data: ProjectMemberApiResponse[] = await response.json();
        const transformedMembers = data.map((m: ProjectMemberApiResponse) => {
          const email = m.email?.trim();
          const normalizedEmail = email ? email.toLowerCase() : "";
          const fallbackAvatar = email
            ? `https://i.pravatar.cc/48?u=${encodeURIComponent(
                normalizedEmail
              )}`
            : `https://i.pravatar.cc/48?u=${m.userId}`;
          const avatar = (m.avatarUrl && m.avatarUrl.trim()) || fallbackAvatar;
          return {
            id: m.userId,
            name: m.name,
            email,
            avatar,
            role: m.role || "member",
          };
        });
        setMembers((prev) => ({
          ...prev,
          [projectSlug]: transformedMembers,
        }));
        return true;
      } catch (error) {
        console.error("Failed to fetch project members:", error);
        setMembersError("Failed to load project members. Please try again.");
        return false;
      } finally {
        if (!silent) {
          setMembersLoading(false);
        }
      }
    },
    []
  );

  // Fetch team members
  const fetchTeamMembers = useCallback(async () => {
    if (!profile?.team?.id) return;
    try {
      const response = await fetch(apiUrl(`teams/${profile.team.id}/members`), {
        credentials: "include",
      });
      if (response.ok) {
        const data: TeamMemberApiResponse[] = await response.json();
        const transformedMembers = data.map((m: TeamMemberApiResponse) => ({
          id: m.userId,
          name: m.name,
          avatar: m.avatarUrl || `https://i.pravatar.cc/48?u=${m.email}`,
          email: m.email,
        }));
        setTeamMembers(transformedMembers);
      }
    } catch (error) {
      console.error("Failed to fetch team members:", error);
    }
  }, [profile?.team?.id]);

  // Fetch projects on mount
  const fetchProjects = useCallback(
    async ({
      silent = false,
      append = false,
    }: { silent?: boolean; append?: boolean } = {}) => {
      if (!silent) {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);
      }

    try {
      const currentOffset = append ? offsetRef.current : 0
      const response = await fetch(apiUrl(`projects?limit=${limit}&offset=${currentOffset}`), { credentials: 'include' })
      if (!response.ok) {
        throw new Error('Failed to fetch projects')
      }
      const data: PaginatedProjectsResponse = await response.json()
      const projectsData = data.items

      // Fetch videos for each project to populate videoDurations
      const projectsWithVideos = await Promise.all(
        projectsData.map(async (p: ProjectApiResponse) => {
          let videoDurations: string[] = []
          try {
            const videosResponse = await fetch(apiUrl(`projects/${p.slug}/videos`), { credentials: 'include' })
            if (videosResponse.ok) {
              const payload = await videosResponse.json()
              const videosData = coerceArrayResponse<VideoApiResponse>(payload)
              // Extract durations from videos, filter out empty ones
              videoDurations = videosData
                .map((v: VideoApiResponse) => v.duration)
                .filter((d: string) => d && d.trim() !== '')
            } else {
              console.warn(`Failed to fetch videos for project ${p.slug}`)
            }
          } catch (error) {
            console.warn(`Error fetching videos for project ${p.slug}:`, error)
          }
          return {
            name: p.name,
            slug: p.slug,
            startedAt: p.createdAt || new Date().toISOString(),
            updatedAt: p.updatedAt || new Date().toISOString(),
            videoDurations,
            videosCount: p.videosCount,
            thumbnailUrl: p.thumbnailUrl,
            iconKey: p.icon,
            description: p.description,
            ownerId: p.ownerId,
            ownerName: p.ownerName,
          }
        })
      )

      const nextOffset = append ? currentOffset + projectsWithVideos.length : projectsWithVideos.length

      if (append) {
        setProjectList(prev => [...prev, ...projectsWithVideos])
      } else {
        setProjectList(projectsWithVideos)
      }

      offsetRef.current = nextOffset
      setHasMore(nextOffset < data.total)
    } catch (err: unknown) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load projects')
      }
    } finally {
      if (!silent) {
        if (append) {
          setLoadingMore(false)
        } else {
          setLoading(false)
        }
      }
    }
  }, [limit])

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore) return;
    fetchProjects({ append: true });
  }, [hasMore, loading, loadingMore, fetchProjects]);

  useEffect(() => {
    // Fetch team members for user selection
    fetchTeamMembers()
    fetchProjects()
  }, [fetchTeamMembers, fetchProjects])

  // Infinite scroll observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading && !loadingMore) {
          handleLoadMore();
        }
      },
      { threshold: 0.5 }
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, handleLoadMore]);

  // Fetch team members when profile changes
  useEffect(() => {
    if (profile?.team?.id) {
      fetchTeamMembers();
    }
  }, [profile?.team?.id, fetchTeamMembers]);

  useEffect(() => {
    const handleTeamScopeRefresh = () => {
      offsetRef.current = 0;
      setHasMore(true);
      setProjectList([]);
      void fetchTeamMembers();
      void fetchProjects();
    };

    window.addEventListener("team:switched", handleTeamScopeRefresh);
    return () =>
      window.removeEventListener("team:switched", handleTeamScopeRefresh);
  }, [fetchProjects, fetchTeamMembers]);
  const iconOptions = projectIconOptions;
  const [newIcon, setNewIcon] = useState<ProjectIconKey>("folder");
  const [iconQuery, setIconQuery] = useState("");
  const [newThumbUrl, setNewThumbUrl] = useState<string | undefined>(undefined);
  const [newThumbFile, setNewThumbFile] = useState<File | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadProjectThumbnail = useCallback(
    async (projectSlug: string, file: File) => {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(
        apiUrl(`projects/${projectSlug}/thumbnail`),
        {
          method: "POST",
          credentials: "include",
          body: formData,
        }
      );

      if (!response.ok) {
        throw new Error("Failed to upload thumbnail");
      }

      const result = await response.json();
      return result.thumbnailUrl;
    },
    []
  );
  const clearThumbPreview = useCallback(() => {
    setNewThumbUrl((prev) => {
      if (prev && prev.startsWith("blob:")) {
        URL.revokeObjectURL(prev);
      }
      return undefined;
    });
    setNewThumbFile(undefined);
  }, []);
  const slugPreview = useMemo(() => {
    const trimmed = newName.trim();
    return trimmed ? slugify(trimmed) : "";
  }, [newName]);
  const validateNewProject = useCallback(() => {
    const trimmedName = newName.trim();
    const trimmedDesc = newDesc.trim();
    const nextErrors: ProjectFormErrors = {};
    const generatedSlug = trimmedName ? slugify(trimmedName) : "";

    if (!trimmedName) {
      nextErrors.name = "Project name is required";
    }
    if (!generatedSlug) {
      nextErrors.slug = "Unable to generate a project slug";
    } else if (projectList.some((project) => project.slug === generatedSlug)) {
      nextErrors.slug = "A project with this slug already exists";
    }
    if (trimmedDesc.length > PROJECT_DESCRIPTION_LIMIT) {
      nextErrors.description = `Description must be ${PROJECT_DESCRIPTION_LIMIT} characters or fewer`;
    }

    return { nextErrors, generatedSlug, trimmedName, trimmedDesc };
  }, [newName, newDesc, projectList]);
  const resetCreateForm = useCallback(() => {
    setNewName("");
    setNewDesc("");
    setNewIcon("folder");
    setIconQuery("");
    clearThumbPreview();
    setFieldErrors({});
    setFormError(null);
  }, [clearThumbPreview]);
  useEffect(() => {
    const searchParams = new URLSearchParams(search);
    if (searchParams.get("create") === "1") {
      resetCreateForm();
      setNewOpen(true);
    }
  }, [resetCreateForm, search]);
  const handleCreateProject = useCallback(async () => {
    if (creating) return;

    const { nextErrors, trimmedName, trimmedDesc } = validateNewProject();
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError(null);
      return;
    }

    setCreating(true);
    setFieldErrors({});
    setFormError(null);

    try {
      const payload: ProjectPayload = {
        name: trimmedName,
        description: trimmedDesc || undefined,
        icon: newIcon,
      };

      const response = await fetch(apiUrl("projects"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let message = "Failed to create project";
        try {
          const data = await response.json();
          if (typeof data?.message === "string") {
            message = data.message;
          }
        } catch (err) {
          console.warn("Failed to parse project creation error response", err);
        }
        throw new Error(message);
      }

      const created = await response.json();
      const createdProject: Project = {
        name: created.name,
        slug: created.slug,
        startedAt: created.createdAt || new Date().toISOString(),
        updatedAt: created.updatedAt || new Date().toISOString(),
        videoDurations: [],
        videosCount: created.videosCount || 0,
        thumbnailUrl: created.thumbnailUrl,
        iconKey: created.icon,
        description: created.description,
        ownerId: created.ownerId || profile?.id,
        ownerName: created.ownerName || profile?.name,
      };

      setProjectList((prev) => [createdProject, ...prev]);

      if (newThumbFile) {
        try {
          const thumbnailUrl = await uploadProjectThumbnail(
            created.slug,
            newThumbFile
          );
          setProjectList((prev) =>
            prev.map((p) =>
              p.slug === created.slug ? { ...p, thumbnailUrl } : p
            )
          );
        } catch (thumbError) {
          console.warn("Failed to upload thumbnail:", thumbError);
        }
      }

      try {
        await fetch(apiUrl(`projects/${created.slug}/members`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ emails: [profile?.email], role: "owner" }),
        });
      } catch (memberError) {
        console.warn("Failed to add creator as project member:", memberError);
      }

      window.dispatchEvent(new CustomEvent("projects:changed"));
      setNewOpen(false);
      resetCreateForm();
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : "Failed to create project"
      );
    } finally {
      setCreating(false);
    }
  }, [creating, newIcon, newThumbFile, profile?.email, profile?.id, profile?.name, resetCreateForm, uploadProjectThumbnail, validateNewProject])
  const potentialUsers = useMemo(() => {
    const me = profile
      ? [
          {
            id: profile.id || "me",
            name: String(profile.name || "You"),
            avatar: String(profile.picture || "https://i.pravatar.cc/48?u=me"),
            email: profile.email || "",
          },
        ]
      : [];
    // Filter out current user from team members to avoid duplicates
    const otherTeamMembers = teamMembers.filter(
      (member) => member.id !== profile?.id
    );
    return [...me, ...otherTeamMembers];
  }, [profile, teamMembers]);
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>(
    undefined
  );
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [membersFeedback, setMembersFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  useEffect(() => {
    return () => {
      if (newThumbUrl && newThumbUrl.startsWith("blob:")) {
        URL.revokeObjectURL(newThumbUrl);
      }
    };
  }, [newThumbUrl]);

  const isMembersRoute =
    pathname.endsWith("/members") &&
    typeof params.slug === "string" &&
    params.slug.length > 0;

  // Available users to add to the current project (excluding existing members)
  const currentUserIsOwner = useMemo(() => {
    if (!membersFor) return false;
    return membersFor.ownerId === profile?.id;
  }, [membersFor, profile?.id]);

  const availableUsersToAdd = useMemo(() => {
    if (!membersFor) return potentialUsers;
    const currentMembers = members[membersFor.slug] || [];
    const memberIds = new Set(currentMembers.map((m) => m.id).filter(Boolean));
    const memberEmails = new Set(
      currentMembers
        .map((m) => m.email?.toLowerCase())
        .filter((email): email is string => !!email)
    );
    const filtered = potentialUsers.filter((user) => {
      if (memberIds.has(user.id)) {
        return false;
      }
      const email = user.email?.toLowerCase();
      if (email && memberEmails.has(email)) {
        return false;
      }
      return true;
    });
    if (currentUserIsOwner) {
      return filtered;
    }

    const currentUserEmail = profile?.email?.toLowerCase();
    return filtered.filter((user) => {
      if (profile?.id && user.id === profile.id) {
        return true;
      }
      if (currentUserEmail && user.email?.toLowerCase() === currentUserEmail) {
        return true;
      }
      return false;
    });
  }, [
    currentUserIsOwner,
    members,
    membersFor,
    potentialUsers,
    profile?.email,
    profile?.id,
  ]);

  const currentProjectMembers = useMemo(() => {
    if (!membersFor) return [] as ProjectMember[];
    return members[membersFor.slug] || [];
  }, [members, membersFor]);

  const currentUserProjectMember = useMemo(() => {
    if (!membersFor) return undefined;
    if (!profile?.id && !profile?.email) return undefined;
    const userEmail = profile?.email?.toLowerCase();
    return currentProjectMembers.find((member) => {
      if (profile?.id && member.id === profile.id) {
        return true;
      }
      if (
        userEmail &&
        member.email &&
        member.email.toLowerCase() === userEmail
      ) {
        return true;
      }
      return false;
    });
  }, [currentProjectMembers, membersFor, profile?.email, profile?.id]);

  const currentUserCanManageMembers = currentUserIsOwner;

  // Open/close the members modal based on the URL (/projects/:slug/members)
  useEffect(() => {
    if (isMembersRoute) {
      const slug = params.slug as string | undefined;
      if (!slug) return;
      const proj = projectList.find((p) => p.slug === slug);
      if (proj) {
        if (!membersFor || membersFor.slug !== proj.slug) {
          setMembersFor(proj);
        }
        setMembersFeedback(null);
        setMembersError(null);
        fetchProjectMembers(proj.slug);
      }
    } else if (membersFor) {
      setMembersFor(null);
    }
  }, [
    fetchProjectMembers,
    isMembersRoute,
    membersFor,
    params.slug,
    projectList,
  ]);

  // Default selected user to first available user when opening the modal
  useEffect(() => {
    if (membersFor) {
      const defaultId = availableUsersToAdd[0]?.id;
      setSelectedUserId(defaultId);
    }
  }, [membersFor, availableUsersToAdd]);

  const readApiError = useCallback(async (response: Response) => {
    try {
      const data = await response.json();
      if (typeof (data as { message?: string })?.message === "string") {
        return data.message;
      }
    } catch {
      // ignore
    }
    return response.statusText || "Request failed";
  }, []);

  const handleAddExistingMember = useCallback(async () => {
    if (!selectedUserId || !membersFor) return;
    const user = availableUsersToAdd.find((u) => u.id === selectedUserId);
    if (!user) return;

    setIsAddingMember(true);
    setMembersFeedback(null);
    setMembersError(null);

    try {
      const response = await fetch(
        apiUrl(`projects/${membersFor.slug}/members`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ userIds: [selectedUserId], role: "member" }),
        }
      );

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      await response.json().catch(() => null);

      const refreshed = await fetchProjectMembers(membersFor.slug, {
        silent: true,
      });
      if (!refreshed) {
        setMembersFeedback({
          kind: "error",
          text: "Member added, but failed to refresh the list. Please reopen the modal.",
        });
      } else {
        setMembersFeedback({
          kind: "success",
          text: `${user.name} was added to ${membersFor.name}.`,
        });
        // Notify sidebar to refresh project list
        window.dispatchEvent(new CustomEvent("projects:changed"));
      }
    } catch (err: unknown) {
      setMembersFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to add member.",
      });
    } finally {
      setIsAddingMember(false);
    }
  }, [
    availableUsersToAdd,
    fetchProjectMembers,
    membersFor,
    readApiError,
    selectedUserId,
  ]);

  // Check if current user is owner of a project
  const isProjectOwner = useMemo(
    () => (project: Project) => {
      // Super admin always has owner access
      if (profile?.isSuperAdmin) return true;
      return project.ownerId === profile?.id;
    },
    [profile?.id, profile?.isSuperAdmin]
  );

  const SelectedIcon = useMemo(() => {
    return (
      iconOptions.find((i) => i.key === newIcon)?.icon ?? iconOptions[0].icon
    );
  }, [iconOptions, newIcon]);

  const closeMembersModal = () => {
    setMembersFor(null);
    setMembersFeedback(null);
    setMembersError(null);
    setSelectedUserId(undefined);
    setRemoveConfirm(null);
    setTransferConfirm(null);
    setRemovingMemberId(null);
    if (isMembersRoute) {
      const slug = params.slug as string;
      if (state?.from) navigate(state.from, { replace: true });
      else if (slug) navigate(`/projects/${slug}`, { replace: true });
      else navigate("/projects", { replace: true });
    }
  };
  return (
    <>
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="flex items-center justify-between">
          <div className="text-base font-medium">
            Projects{" "}
            {!loading && (
              <span className="text-muted-foreground">
                ({projectList.length})
              </span>
            )}
          </div>
          <Button
            onClick={() => {
              resetCreateForm();
              setNewOpen(true);
            }}
          >
            <Plus className="mr-2 size-4" /> New Project
          </Button>
        </div>
        {error && (
          <div className="flex items-center justify-center py-8">
            <div className="text-destructive">Error: {error}</div>
          </div>
        )}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {/* Skeleton loaders */}
          {loading &&
            Array.from({ length: 8 }).map((_, index) => (
              <li key={`skeleton-${index}`}>
                <Card className="overflow-hidden py-0 gap-0">
                  <Skeleton className="aspect-video w-full" />
                  <CardContent className="px-3 py-2">
                    <Skeleton className="h-5 w-3/4 mb-1" />
                    <Skeleton className="h-3 w-full mb-1" />
                    <Skeleton className="h-3 w-5/6 mb-2" />
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-3 w-16" />
                        <Skeleton className="h-3 w-8" />
                      </div>
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-3 w-12" />
                      </div>
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-3 w-14" />
                        <Skeleton className="h-3 w-16" />
                      </div>
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-3 w-16" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}

          {/* Project cards */}
          {!loading &&
            !error &&
            projectList.map((p) => {
              const totalSeconds = p.videoDurations.reduce(
                (acc, d) => acc + parseDurationToSeconds(d),
                0
              );
              const videoCount = p.videosCount;
              return (
                <li key={p.slug}>
                  <Card className="overflow-hidden py-0 gap-0">
                    <div className="relative">
                      <Link to={`/projects/${p.slug}`} className="block">
                        <div className="aspect-video w-full bg-muted flex items-center justify-center overflow-hidden">
                          {p.thumbnailUrl ? (
                            <img
                              src={p.thumbnailUrl}
                              alt={p.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="text-sm font-medium leading-tight px-2">
                              {p.name}
                            </span>
                          )}
                        </div>
                      </Link>
                      <div className="absolute right-2 top-2">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="secondary"
                              className="h-7 w-7"
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem
                              onClick={() => {
                                setMembersFor(p);
                                navigate(`/projects/${p.slug}/members`, {
                                  state: { from: "/projects" },
                                });
                              }}
                            >
                              <Users className="size-4 text-muted-foreground" />
                              <span>Members</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => navigate(`/projects/${p.slug}/spec`)}
                            >
                              <FileText className="size-4 text-muted-foreground" />
                              <span>Spec workspace</span>
                            </DropdownMenuItem>
                            {isProjectOwner(p) && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() =>
                                    navigate(`/projects/${p.slug}/settings`)
                                  }
                                >
                                  <PenTool className="size-4 text-muted-foreground" />
                                  <span>Settings</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  onClick={() => {
                                    setDeleteFor(p);
                                    setConfirmText("");
                                  }}
                                >
                                  <Trash2 className="size-4" />
                                  <span>Delete</span>
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                    <CardContent className="px-3 py-4">
                      <h3 className="mb-2 font-medium text-base leading-tight">
                        {p.name}
                      </h3>
                      <p className="mb-4 line-clamp-2 text-xs text-muted-foreground min-h-[2rem]">
                        {p.description || "No description"}
                      </p>
                      <dl className="grid grid-cols-1 gap-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Videos</dt>
                          <dd className="font-medium">{videoCount}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            Total length
                          </dt>
                          <dd className="font-medium">
                            {formatSeconds(totalSeconds)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Started</dt>
                          <dd className="font-medium">
                            {new Date(p.startedAt).toLocaleDateString()}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            Last updated
                          </dt>
                          <dd className="font-medium">
                            {new Date(p.updatedAt).toLocaleDateString()}
                          </dd>
                        </div>
                      </dl>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
        </ul>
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
      </div>
      {/* New Project modal */}
      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => {
              setNewOpen(false);
              resetCreateForm();
            }}
          />
          <div className="relative z-10 w-full max-w-lg rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Create new project</div>
              <button
                onClick={() => {
                  setNewOpen(false);
                  resetCreateForm();
                }}
                className="text-muted-foreground transition hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">
                  Project name
                </label>
                <input
                  className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                  placeholder="Project name"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setFieldErrors((prev) => {
                      if (!prev.name && !prev.slug) return prev;
                      const next = { ...prev };
                      delete next.name;
                      delete next.slug;
                      return next;
                    });
                  }}
                />
                {fieldErrors.name ? (
                  <p className="text-xs text-destructive">{fieldErrors.name}</p>
                ) : null}
                {slugPreview ? (
                  <p
                    className={`text-xs ${
                      fieldErrors.slug
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }`}
                  >
                    Slug: <span className="font-medium">{slugPreview}</span>
                  </p>
                ) : null}
                {fieldErrors.slug ? (
                  <p className="text-xs text-destructive">{fieldErrors.slug}</p>
                ) : null}
              </div>
              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">Icon</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full justify-start gap-2"
                    >
                      <SelectedIcon className="size-4" />
                      <span className="text-sm">
                        {iconOptions.find((i) => i.key === newIcon)?.label}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-[280px]">
                    <div className="border-b p-2">
                      <input
                        className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                        placeholder="Search icons..."
                        value={iconQuery}
                        onChange={(e) => setIconQuery(e.target.value)}
                      />
                    </div>
                    <div className="max-h-64 overflow-auto">
                      <div className="grid grid-cols-2 gap-1 p-1">
                        {iconOptions
                          .filter(
                            (opt) =>
                              opt.label
                                .toLowerCase()
                                .includes(iconQuery.toLowerCase()) ||
                              opt.key.includes(iconQuery.toLowerCase())
                          )
                          .map((opt) => (
                            <DropdownMenuItem
                              key={opt.key}
                              className="gap-2"
                              onClick={() => setNewIcon(opt.key)}
                            >
                              <opt.icon className="size-4" />
                              <span className="text-sm">{opt.label}</span>
                              {newIcon === opt.key ? (
                                <Check className="ml-auto size-4" />
                              ) : null}
                            </DropdownMenuItem>
                          ))}
                      </div>
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">
                  Thumbnail
                </label>
                <input
                  ref={fileInputRef}
                  id="proj-thumb"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && f.type.startsWith("image/")) {
                      const url = URL.createObjectURL(f);
                      setNewThumbUrl((prev) => {
                        if (prev && prev.startsWith("blob:"))
                          URL.revokeObjectURL(prev);
                        return url;
                      });
                      setNewThumbFile(f);
                      setFieldErrors((prev) => {
                        if (!prev.thumbnail) return prev;
                        const next = { ...prev };
                        delete next.thumbnail;
                        return next;
                      });
                    } else if (f) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        thumbnail: "Please choose an image file",
                      }));
                    }
                  }}
                />
                <div
                  className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-4 text-center"
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f && f.type.startsWith("image/")) {
                      const url = URL.createObjectURL(f);
                      setNewThumbUrl((prev) => {
                        if (prev && prev.startsWith("blob:"))
                          URL.revokeObjectURL(prev);
                        return url;
                      });
                      setNewThumbFile(f);
                      setFieldErrors((prev) => {
                        if (!prev.thumbnail) return prev;
                        const next = { ...prev };
                        delete next.thumbnail;
                        return next;
                      });
                    } else if (f) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        thumbnail: "Please choose an image file",
                      }));
                    }
                  }}
                >
                  {newThumbUrl ? (
                    <>
                      <div className="w-full overflow-hidden rounded-md border">
                        <div className="aspect-video bg-muted">
                          <img
                            src={newThumbUrl}
                            alt="Project thumbnail preview"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Change image
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            clearThumbPreview();
                            if (fileInputRef.current)
                              fileInputRef.current.value = "";
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground">
                        Drag and drop an image here, or
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Choose image
                      </Button>
                    </>
                  )}
                </div>
                {fieldErrors.thumbnail ? (
                  <p className="text-xs text-destructive">
                    {fieldErrors.thumbnail}
                  </p>
                ) : null}
              </div>
              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">
                  Description
                </label>
                <textarea
                  className="min-h-24 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                  placeholder="What is this project about?"
                  value={newDesc}
                  onChange={(e) => {
                    setNewDesc(e.target.value);
                    setFieldErrors((prev) => {
                      if (!prev.description) return prev;
                      const next = { ...prev };
                      delete next.description;
                      return next;
                    });
                  }}
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>
                    Optional — max {PROJECT_DESCRIPTION_LIMIT} characters
                  </span>
                  <span>
                    {newDesc.trim().length}/{PROJECT_DESCRIPTION_LIMIT}
                  </span>
                </div>
                {fieldErrors.description ? (
                  <p className="text-xs text-destructive">
                    {fieldErrors.description}
                  </p>
                ) : null}
              </div>
              {formError ? (
                <div className="rounded-md border border-destructive/50 bg-destructive/10 px-2 py-1 text-xs text-destructive">
                  {formError}
                </div>
              ) : null}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setNewOpen(false);
                  resetCreateForm();
                }}
              >
                Cancel
              </Button>
              <Button
                disabled={creating || !newName.trim()}
                onClick={handleCreateProject}
              >
                {creating ? "Creating..." : "Create project"}
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* Delete confirmation modal */}
      {deleteFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setDeleteFor(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Delete project</div>
              <button
                onClick={() => setDeleteFor(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                This action is irreversible. To confirm, type:
              </p>
              <p>
                <code className="rounded bg-muted px-1.5 py-0.5">
                  DELETE {deleteFor!.name}
                </code>
              </p>
              <input
                autoFocus
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={`DELETE ${deleteFor!.name}`}
                className="w-full rounded-md border bg-background px-2 py-1 text-sm"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleteFor(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={confirmText !== `DELETE ${deleteFor!.name}`}
                onClick={async () => {
                  if (!deleteFor) return;
                  try {
                    const response = await fetch(
                      apiUrl(`projects/${deleteFor.slug}`),
                      {
                        method: "DELETE",
                        credentials: "include",
                      }
                    );
                    if (!response.ok) {
                      throw new Error("Failed to delete project");
                    }
                    setProjectList((prev) =>
                      prev.filter((p) => p.slug !== deleteFor.slug)
                    );
                    // Notify other components that projects have changed
                    window.dispatchEvent(new CustomEvent("projects:changed"));
                    setDeleteFor(null);
                  } catch (err: unknown) {
                    alert(
                      err instanceof Error
                        ? err.message
                        : "Failed to delete project"
                    );
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Members modal */}
      {membersFor && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 sm:p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={closeMembersModal}
          />
          <div className="relative z-10 w-[calc(100vw-1rem)] sm:w-full max-w-xl rounded-lg border bg-background p-3 sm:p-4 shadow-lg max-h-[calc(100vh-1rem)] overflow-hidden flex flex-col">
            <div className="mb-3 flex items-center justify-between shrink-0">
              <div className="text-base font-medium">
                Members — {membersFor!.name}
              </div>
              <button
                onClick={closeMembersModal}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            {membersFeedback ? (
              <div
                className={`mb-3 rounded-md border px-3 py-2 text-xs ${
                  membersFeedback.kind === "success"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                    : "border-destructive/60 bg-destructive/10 text-destructive"
                }`}
              >
                {membersFeedback.text}
              </div>
            ) : null}
            {membersError ? (
              <div className="mb-3 rounded-md border border-destructive/60 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {membersError}
              </div>
            ) : null}
            <div className="max-h-[55vh] overflow-auto pr-1">
              <ul className="divide-y">
                {membersLoading ? (
                  <li className="py-4 text-center text-sm text-muted-foreground">
                    Loading members…
                  </li>
                ) : (members[membersFor!.slug] || []).length === 0 ? (
                  <li className="py-4 text-center text-sm text-muted-foreground">
                    No members yet.
                  </li>
                ) : (
                  currentProjectMembers.map((m) => {
                    const isOwner = m.role === "owner";
                    const isCurrentUser = Boolean(
                      (profile?.id && m.id === profile.id) ||
                        (profile?.email &&
                          m.email &&
                          m.email.toLowerCase() === profile.email.toLowerCase())
                    );
                    const isCurrentUserOwner = isOwner && isCurrentUser;
                    const canRemoveSelf = isCurrentUser && !isCurrentUserOwner; // Owners can't leave, they must delete the project
                    const canRemoveOthers =
                      currentUserCanManageMembers && !isOwner;
                    const canRemove = canRemoveSelf || canRemoveOthers;

                    return (
                      <li
                        key={m.id || m.email || m.name}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={m.avatar}
                            alt={m.name}
                            className="h-6 w-6 rounded-full"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm truncate">
                              {m.name} {isCurrentUser && "(You)"}
                            </span>
                            <span className="text-xs text-muted-foreground capitalize">
                              {m.role}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                          {/* Transfer Ownership button - only for owners viewing other members */}
                          {currentUserIsOwner && !isCurrentUser && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={transferring}
                              onClick={() => {
                                setMembersFeedback(null);
                                setMembersError(null);
                                setTransferConfirm({
                                  project: membersFor!,
                                  member: m,
                                });
                              }}
                            >
                              <ArrowRightLeft className="mr-1 size-3" />{" "}
                              Transfer Ownership
                            </Button>
                          )}
                          {canRemove && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              disabled={removingMemberId !== null}
                              onClick={() => {
                                setMembersFeedback(null);
                                setMembersError(null);
                                setRemoveConfirm({
                                  project: membersFor!,
                                  member: m,
                                });
                              }}
                            >
                              <UserMinus className="mr-1 size-3" />{" "}
                              {isCurrentUser ? "Leave" : "Remove"}
                            </Button>
                          )}
                          {isCurrentUserOwner && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              onClick={() => {
                                closeMembersModal();
                                setDeleteFor(membersFor!);
                                setConfirmText("");
                              }}
                            >
                              <Trash2 className="mr-1 size-3" /> Delete Project
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
            <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-2 shrink-0">
              {/* Join/Leave project button */}
              {(() => {
                const isCurrentUserMember = Boolean(currentUserProjectMember);

                if (!isCurrentUserMember) {
                  return (
                    <Button
                      variant="default"
                      size="sm"
                      disabled={isAddingMember}
                      onClick={async () => {
                        setIsAddingMember(true);
                        setMembersFeedback(null);
                        setMembersError(null);
                        try {
                          const response = await fetch(
                            apiUrl(`projects/${membersFor!.slug}/join`),
                            {
                              method: "POST",
                              credentials: "include",
                            }
                          );
                          if (!response.ok) {
                            throw new Error(await readApiError(response));
                          }
                          const refreshed = await fetchProjectMembers(
                            membersFor!.slug,
                            { silent: true }
                          );
                          if (!refreshed) {
                            setMembersFeedback({
                              kind: "error",
                              text: "Joined project, but failed to refresh the list.",
                            });
                          } else {
                            setMembersFeedback({
                              kind: "success",
                              text: `You joined ${membersFor!.name}.`,
                            });
                            // Notify sidebar to refresh project list
                            window.dispatchEvent(
                              new CustomEvent("projects:changed")
                            );
                          }
                        } catch (error) {
                          const message =
                            error instanceof Error
                              ? error.message
                              : "Failed to join project.";
                          setMembersFeedback({ kind: "error", text: message });
                        } finally {
                          setIsAddingMember(false);
                        }
                      }}
                    >
                      <Plus className="mr-1 size-3" />{" "}
                      {isAddingMember ? "Joining…" : "Join Project"}
                    </Button>
                  );
                }
                return null;
              })()}

              {/* Add other members (only for project owners) */}
              {currentUserCanManageMembers && availableUsersToAdd.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 sm:ml-auto w-full sm:w-auto">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-8 max-w-full">
                        {(() => {
                          const u = availableUsersToAdd.find(
                            (x) => x.id === selectedUserId
                          );
                          return (
                            <>
                              <Avatar className="mr-2 h-5 w-5">
                                <AvatarImage
                                  src={u?.avatar}
                                  alt={u?.name || "User"}
                                />
                                <AvatarFallback className="text-[10px]">
                                  {(u?.name || "U").slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <span className="text-xs truncate max-w-[180px]">
                                {u?.name || "Select user"}
                              </span>
                            </>
                          );
                        })()}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      {availableUsersToAdd.map((u) => (
                        <DropdownMenuItem
                          key={u.id}
                          className="gap-2"
                          onClick={() => setSelectedUserId(u.id)}
                        >
                          <Avatar className="h-5 w-5">
                            <AvatarImage src={u.avatar} alt={u.name} />
                            <AvatarFallback className="text-[10px]">
                              {u.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span className="flex-1 text-sm">{u.name}</span>
                          {selectedUserId === u.id ? (
                            <Check className="ml-auto size-4" />
                          ) : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    disabled={!selectedUserId || isAddingMember}
                    onClick={handleAddExistingMember}
                  >
                    {isAddingMember ? "Adding…" : "Add member"}
                  </Button>
                </div>
              ) : !currentUserCanManageMembers &&
                availableUsersToAdd.length === 0 ? (
                <p className="ml-auto text-xs text-muted-foreground">
                  Everyone on your team is already in this project.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Confirm remove member modal */}
      {removeConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setRemoveConfirm(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">
                {removeConfirm.member.id === profile?.id
                  ? "Leave project"
                  : "Remove member"}
              </div>
              <button
                onClick={() => setRemoveConfirm(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              {removeConfirm.member.id === profile?.id ? (
                <p>
                  Are you sure you want to leave{" "}
                  <span className="font-medium">
                    {removeConfirm.project.name}
                  </span>
                  ?
                </p>
              ) : (
                <p>
                  Are you sure you want to remove{" "}
                  <span className="font-medium">
                    {removeConfirm.member.name}
                  </span>{" "}
                  from{" "}
                  <span className="font-medium">
                    {removeConfirm.project.name}
                  </span>
                  ?
                </p>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={removingMemberId !== null}
                onClick={() => {
                  if (removingMemberId !== null) return;
                  setRemoveConfirm(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={
                  !removeConfirm || removingMemberId === removeConfirm.member.id
                }
                onClick={async () => {
                  if (!removeConfirm) return;
                  const { project, member } = removeConfirm;
                  const isLeavingOwn = member.id === profile?.id;
                  setRemovingMemberId(member.id);
                  setMembersFeedback(null);
                  setMembersError(null);

                  try {
                    let response: Response;
                    if (isLeavingOwn) {
                      // Use the leave endpoint for self-removal
                      response = await fetch(
                        apiUrl(`projects/${project.slug}/leave`),
                        {
                          method: "POST",
                          credentials: "include",
                        }
                      );
                    } else {
                      // Use the remove endpoint for removing others
                      response = await fetch(
                        apiUrl(`projects/${project.slug}/members/${member.id}`),
                        {
                          method: "DELETE",
                          credentials: "include",
                        }
                      );
                    }

                    if (!response.ok) {
                      throw new Error(await readApiError(response));
                    }

                    await response.json().catch(() => null);

                    if (isLeavingOwn) {
                      window.dispatchEvent(new CustomEvent("projects:changed"));
                      setProjectList((prev) =>
                        prev.filter((p) => p.slug !== project.slug)
                      );

                      setMembersFor(null);
                      setMembersFeedback(null);
                      setMembersError(null);
                      setSelectedUserId(undefined);
                      setRemoveConfirm(null);
                      setTransferConfirm(null);
                      setRemovingMemberId(null);

                      if (state?.from) {
                        navigate(state.from, { replace: true });
                      } else {
                        navigate("/projects", { replace: true });
                      }
                      return;
                    }

                    const refreshed = await fetchProjectMembers(project.slug, {
                      silent: true,
                    });
                    if (!refreshed) {
                      setMembersFeedback({
                        kind: "error",
                        text: "Member removed, but failed to refresh the list. Please reopen the modal.",
                      });
                    } else {
                      setMembersFeedback({
                        kind: "success",
                        text: `${member.name} was removed from ${project.name}.`,
                      });
                      // Notify sidebar to refresh project list
                      window.dispatchEvent(new CustomEvent("projects:changed"));
                    }
                    setRemoveConfirm(null);
                  } catch (error) {
                    const message =
                      error instanceof Error
                        ? error.message
                        : `Failed to ${
                            isLeavingOwn ? "leave project" : "remove member"
                          }.`;
                    setMembersFeedback({ kind: "error", text: message });
                    setRemoveConfirm(null);
                  } finally {
                    setRemovingMemberId(null);
                  }
                }}
              >
                {removeConfirm && removingMemberId === removeConfirm.member.id
                  ? removeConfirm.member.id === profile?.id
                    ? "Leaving…"
                    : "Removing…"
                  : removeConfirm.member.id === profile?.id
                  ? "Leave"
                  : "Remove"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Ownership confirmation modal */}
      {transferConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setTransferConfirm(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Transfer Ownership</div>
              <button
                onClick={() => setTransferConfirm(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <p>
                Are you sure you want to transfer ownership of{" "}
                <span className="font-medium">
                  {transferConfirm.project.name}
                </span>{" "}
                to{" "}
                <span className="font-medium">
                  {transferConfirm.member.name}
                </span>
                ?
              </p>
              <p className="text-muted-foreground">
                You will become a regular member and will no longer have owner
                privileges.
              </p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={transferring}
                onClick={() => {
                  if (transferring) return;
                  setTransferConfirm(null);
                }}
              >
                Cancel
              </Button>
              <Button
                disabled={!transferConfirm || transferring}
                onClick={async () => {
                  if (!transferConfirm) return;
                  const { project, member } = transferConfirm;
                  setTransferring(true);
                  setMembersFeedback(null);
                  setMembersError(null);

                  try {
                    const response = await fetch(
                      apiUrl(`projects/${project.slug}/transfer-ownership`),
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({ newOwnerUserId: member.id }),
                      }
                    );

                    if (!response.ok) {
                      throw new Error(await readApiError(response));
                    }

                    await response.json().catch(() => null);

                    // Refresh member list to show updated roles
                    const refreshed = await fetchProjectMembers(project.slug, {
                      silent: true,
                    });
                    if (!refreshed) {
                      setMembersFeedback({
                        kind: "error",
                        text: "Ownership transferred, but failed to refresh the list. Please reopen the modal.",
                      });
                    } else {
                      setMembersFeedback({
                        kind: "success",
                        text: `Ownership of ${project.name} has been transferred to ${member.name}.`,
                      });

                      // Update the project list to reflect the new owner
                      setProjectList((prev) =>
                        prev.map((p) =>
                          p.slug === project.slug
                            ? {
                                ...p,
                                ownerId: member.id,
                                ownerName: member.name,
                              }
                            : p
                        )
                      );
                    }
                    setTransferConfirm(null);
                  } catch (error) {
                    const message =
                      error instanceof Error
                        ? error.message
                        : "Failed to transfer ownership.";
                    setMembersFeedback({ kind: "error", text: message });
                    setTransferConfirm(null);
                  } finally {
                    setTransferring(false);
                  }
                }}
              >
                {transferring ? "Transferring…" : "Transfer Ownership"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
