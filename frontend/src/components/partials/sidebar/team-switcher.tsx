"use client";

import * as React from "react";
import { useDialog } from "@/context/DialogContext";
import { createPortal } from "react-dom";
import {
  ChevronsUpDown,
  Plus,
  Folder,
  Briefcase,
  Users as UsersRound,
  Building2,
  Rocket,
  Star,
  Target,
  Compass,
  CalendarDays,
  Coins,
  BarChart3,
  Clock,
  Bug,
  Flame,
  GitBranch,
  Globe,
  Key,
  Lightbulb,
  Map,
  Megaphone,
  MessageSquare,
  Monitor,
  Music,
  Package,
  PenTool,
  PieChart,
  Server,
  Shield,
  ShoppingCart,
  Sun,
  Terminal,
  ThumbsUp,
  Wrench,
  Trophy,
  Truck,
  User,
  Wand2,
  Cpu,
  Database,
  Camera,
  Code2,
  Cloud,
  Coffee,
  Brain,
  Bell,
  Beaker,
  Book,
  Video,
  Calculator,
  Copy,
  Check,
  X,
  ChevronRight,
  Users,
} from "lucide-react";

import QRCode from "qrcode";

import { apiUrl } from "@/lib/api";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from "@/components/ui/sheet";
import { EllipsisVertical } from "lucide-react";

type BackendTeam = {
  id: string;
  name: string;
  icon: string;
  type: string;
  logoUrl?: string;
};

type TeamMember = {
  userId: string;
  email: string;
  name: string;
  role: string;
};

type PropTeam = {
  name: string;
  logo: React.ElementType;
  type?: string;
};

export function TeamSwitcher({ teams: propTeams }: { teams?: PropTeam[] }) {
  const { alert } = useDialog();
  const { isMobile } = useSidebar();
  const [teams, setTeams] = React.useState<BackendTeam[]>([]);
  const [activeTeam, setActiveTeam] = React.useState<BackendTeam | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [manageOpen, setManageOpen] = React.useState(false);
  const [manageTeam, setManageTeam] = React.useState<BackendTeam | null>(null);
  const [createMode, setCreateMode] = React.useState(false);
  const [formName, setFormName] = React.useState("");
  const [formType, setFormType] = React.useState("company");
  const [formIcon, setFormIcon] = React.useState("briefcase");
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null);
  const [logoUploading, setLogoUploading] = React.useState(false);
  const logoFileRef = React.useRef<HTMLInputElement>(null);
  const [saving, setSaving] = React.useState(false);
  const [members, setMembers] = React.useState<
    Array<{ userId: string; email: string; name: string; role: string }>
  >([]);
  const [inviteCode, setInviteCode] = React.useState<string>("");
  const [inviteURL, setInviteURL] = React.useState<string>("");
  const [qrDataURL, setQrDataURL] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [currentUserId, setCurrentUserId] = React.useState<string>("");
  const [isOwner, setIsOwner] = React.useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = React.useState<
    string | null
  >(null);
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [joinCode, setJoinCode] = React.useState("");
  const [teamPreview, setTeamPreview] = React.useState<{
    name: string;
    type: string;
  } | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);

  const iconMap = React.useMemo<Record<string, React.ElementType>>(
    () => ({
      folder: Folder,
      compass: Compass,
      calendar: CalendarDays,
      coins: Coins,
      target: Target,
      briefcase: Briefcase,
      video: Video,
      book: Book,
      "bar-chart": BarChart3,
      clock: Clock,
      bug: Bug,
      flame: Flame,
      "git-branch": GitBranch,
      globe: Globe,
      key: Key,
      lightbulb: Lightbulb,
      map: Map,
      megaphone: Megaphone,
      message: MessageSquare,
      monitor: Monitor,
      music: Music,
      package: Package,
      "pen-tool": PenTool,
      "pie-chart": PieChart,
      rocket: Rocket,
      server: Server,
      shield: Shield,
      cart: ShoppingCart,
      star: Star,
      sun: Sun,
      terminal: Terminal,
      "thumbs-up": ThumbsUp,
      wrench: Wrench,
      trophy: Trophy,
      truck: Truck,
      user: User,
      users: UsersRound,
      wand: Wand2,
      cpu: Cpu,
      database: Database,
      camera: Camera,
      code: Code2,
      cloud: Cloud,
      coffee: Coffee,
      brain: Brain,
      bell: Bell,
      beaker: Beaker,
      building: Building2,
      calculator: Calculator,
    }),
    [],
  );

  const iconOptions = React.useMemo(
    () => [
      { key: "folder", label: "Folder", icon: Folder },
      { key: "compass", label: "Compass", icon: Compass },
      { key: "calendar", label: "Calendar", icon: CalendarDays },
      { key: "coins", label: "Coins", icon: Coins },
      { key: "target", label: "Target", icon: Target },
      { key: "briefcase", label: "Briefcase", icon: Briefcase },
      { key: "video", label: "Video", icon: Video },
      { key: "book", label: "Book", icon: Book },
      { key: "bar-chart", label: "Bar Chart", icon: BarChart3 },
      { key: "clock", label: "Clock", icon: Clock },
      { key: "bug", label: "Bug", icon: Bug },
      { key: "flame", label: "Flame", icon: Flame },
      { key: "git-branch", label: "Git Branch", icon: GitBranch },
      { key: "globe", label: "Globe", icon: Globe },
      { key: "key", label: "Key", icon: Key },
      { key: "lightbulb", label: "Lightbulb", icon: Lightbulb },
      { key: "map", label: "Map", icon: Map },
      { key: "megaphone", label: "Megaphone", icon: Megaphone },
      { key: "message", label: "Message", icon: MessageSquare },
      { key: "monitor", label: "Monitor", icon: Monitor },
      { key: "music", label: "Music", icon: Music },
      { key: "package", label: "Package", icon: Package },
      { key: "pen-tool", label: "Pen Tool", icon: PenTool },
      { key: "pie-chart", label: "Pie Chart", icon: PieChart },
      { key: "rocket", label: "Rocket", icon: Rocket },
      { key: "server", label: "Server", icon: Server },
      { key: "shield", label: "Shield", icon: Shield },
      { key: "cart", label: "Cart", icon: ShoppingCart },
      { key: "star", label: "Star", icon: Star },
      { key: "sun", label: "Sun", icon: Sun },
      { key: "terminal", label: "Terminal", icon: Terminal },
      { key: "thumbs-up", label: "Thumbs Up", icon: ThumbsUp },
      { key: "wrench", label: "Wrench", icon: Wrench },
      { key: "trophy", label: "Trophy", icon: Trophy },
      { key: "truck", label: "Truck", icon: Truck },
      { key: "user", label: "User", icon: User },
      { key: "users", label: "Users", icon: UsersRound },
      { key: "wand", label: "Wand", icon: Wand2 },
      { key: "cpu", label: "CPU", icon: Cpu },
      { key: "database", label: "Database", icon: Database },
      { key: "camera", label: "Camera", icon: Camera },
      { key: "code", label: "Code", icon: Code2 },
      { key: "cloud", label: "Cloud", icon: Cloud },
      { key: "coffee", label: "Coffee", icon: Coffee },
      { key: "brain", label: "Brain", icon: Brain },
      { key: "bell", label: "Bell", icon: Bell },
      { key: "beaker", label: "Beaker", icon: Beaker },
      { key: "building", label: "Building", icon: Building2 },
      { key: "calculator", label: "Calculator", icon: Calculator },
    ],
    [],
  );

  const categoryOptions = React.useMemo(
    () =>
      [
        { key: "company", label: "Company" },
        { key: "startup", label: "Startup" },
        { key: "community", label: "Community" },
        { key: "education", label: "Education" },
        { key: "club", label: "Club" },
        { key: "personal", label: "Personal" },
      ] as const,
    [],
  );

  const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

  async function openManage(team: BackendTeam) {
    setManageTeam(team);
    setFormName(team.name);
    setFormType(team.type || "company");
    setFormIcon((team.icon || "briefcase").toLowerCase());
    setLogoPreview(team.logoUrl ? `${team.logoUrl}?v=${Date.now()}` : null);
    setCreateMode(false);
    setManageOpen(true);
    // Clear any previous invite data
    setInviteCode("");
    setInviteURL("");
    setQrDataURL(null);
    try {
      const res = await fetch(apiUrl(`teams/${team.id}/members`), {
        credentials: "include",
      });
      if (res.ok) {
        const data: TeamMember[] = await res.json();
        setMembers(Array.isArray(data) ? data : []);
        setIsOwner(
          data.some(
            (m: TeamMember) => m.role === "owner" && m.userId === currentUserId,
          ),
        );
      } else {
        setMembers([]);
        setIsOwner(false);
      }
    } catch {
      setMembers([]);
    }
  }

  async function openCreate() {
    setManageTeam(null);
    setFormName("");
    setFormType("company");
    setFormIcon("briefcase");
    setLogoPreview(null);
    setCreateMode(true);
    setIsOwner(true); // User will be the owner of the new team
    setManageOpen(true);
    // Clear any previous invite data
    setInviteCode("");
    setInviteURL("");
    setQrDataURL(null);
    setMembers([]);
  }

  async function saveChanges() {
    if (createMode) {
      await createTeamFromForm();
    } else {
      await updateTeam();
    }
  }

  async function updateTeam() {
    if (!manageTeam) return;
    setSaving(true);
    try {
      const payload: Partial<BackendTeam> = {
        name: formName.trim(),
        type: formType,
        icon: formIcon,
      };
      const res = await fetch(apiUrl(`teams/${manageTeam.id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to update team");
      }
      const updated: BackendTeam = await res.json();
      setTeams((prev) =>
        prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
      );
      if (activeTeam?.id === updated.id) {
        setActiveTeam({ ...activeTeam, ...updated });
      }
      setManageOpen(false);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogoFile(file: File) {
    if (!manageTeam) return;
    if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
      alert("Logo must be a PNG or JPEG image");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      alert("Logo must be under 2 MB");
      return;
    }
    setLogoUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(apiUrl(`teams/${manageTeam.id}/logo`), {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to upload logo");
      }
      const data: { logoUrl?: string } = await res.json().catch(() => ({}));
      const bustedUrl = data.logoUrl
        ? `${data.logoUrl}?v=${Date.now()}`
        : null;
      setLogoPreview(bustedUrl);
      const updated = { ...manageTeam, logoUrl: data.logoUrl ?? undefined };
      setManageTeam(updated);
      setTeams((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      if (activeTeam?.id === updated.id)
        setActiveTeam({ ...activeTeam, ...updated });
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to upload logo");
    } finally {
      setLogoUploading(false);
      if (logoFileRef.current) logoFileRef.current.value = "";
    }
  }

  async function removeLogo() {
    if (!manageTeam) return;
    setLogoUploading(true);
    try {
      const res = await fetch(apiUrl(`teams/${manageTeam.id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ logoUrl: "" }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to remove logo");
      }
      const updated: BackendTeam = await res.json();
      setLogoPreview(null);
      setManageTeam(updated);
      setTeams((prev) =>
        prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
      );
      if (activeTeam?.id === updated.id)
        setActiveTeam({ ...activeTeam, ...updated });
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to remove logo");
    } finally {
      setLogoUploading(false);
    }
  }

  async function createTeamFromForm() {
    const name = formName.trim();
    if (!name) return;
    setSaving(true);
    try {
      const payload = { name, type: formType, icon: formIcon };
      const res = await fetch(apiUrl("teams"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to create team");
      }
      const team: BackendTeam = await res.json();
      // Refresh list and set active
      setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
      await switchTeam(team);
      setManageOpen(false);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to create team");
    } finally {
      setSaving(false);
    }
  }

  async function joinTeam() {
    if (joinCode.length !== 4) return;
    try {
      const res = await fetch(apiUrl(`teams/join/${joinCode}`), {
        method: "POST",
        credentials: "include",
      });
      if (res.ok) {
        const team = await res.json();
        setTeams((prev) => [team, ...prev.filter((t) => t.id !== team.id)]);
        await switchTeam(team);
        setJoinOpen(false);
        setJoinCode("");
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err?.error || "Failed to join team");
      }
    } catch {
      alert("Failed to join team");
    }
  }

  async function removeMember(team: BackendTeam, userId?: string) {
    if (!team?.id || !userId) return;
    try {
      const res = await fetch(apiUrl(`teams/${team.id}/members/${userId}`), {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to remove member");
      }
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
      // If the user left their active team, switch to another team
      if (userId === currentUserId && team.id === activeTeam?.id) {
        const otherTeams = teams.filter((t) => t.id !== team.id);
        if (otherTeams.length > 0) {
          await switchTeam(otherTeams[0]);
        }
        window.location.reload();
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to remove member");
    }
  }

  async function deleteTeam(team: BackendTeam) {
    if (!team?.id) return;
    // If deleting the active team, switch to another one first
    if (activeTeam?.id === team.id) {
      const otherTeams = teams.filter((t) => t.id !== team.id);
      if (otherTeams.length > 0) {
        await switchTeam(otherTeams[0]);
      }
    }
    try {
      const res = await fetch(apiUrl(`teams/${team.id}`), {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to delete team");
      }
      // Remove from teams list
      setTeams((prev) => prev.filter((t) => t.id !== team.id));
      // Clear active team if it was the deleted one
      if (activeTeam?.id === team.id) {
        setActiveTeam(null);
        localStorage.removeItem("currentTeam");
      }
      setManageOpen(false);
      // Reload the page to ensure all state is fresh
      window.location.reload();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to delete team");
    }
  }

  const copyQR = async () => {
    if (!qrDataURL) return;
    const response = await fetch(qrDataURL);
    const blob = await response.blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  React.useEffect(() => {
    let ignore = false;

    // Load cached team immediately
    try {
      const cachedTeam = localStorage.getItem("currentTeam");
      if (cachedTeam) {
        const parsed = JSON.parse(cachedTeam) as BackendTeam;
        setActiveTeam(parsed);
      }
    } catch {
      // Ignore localStorage errors
    }

    async function load() {
      setLoading(true);
      try {
        const [meRes, listRes] = await Promise.all([
          fetch(apiUrl("auth/me"), { credentials: "include" }),
          fetch(apiUrl("teams"), { credentials: "include" }),
        ]);
        const me = meRes.ok ? await meRes.json() : null;
        const list: BackendTeam[] = listRes.ok ? await listRes.json() : [];
        if (!ignore) {
          setTeams(list);
          const current = me?.team as BackendTeam | null;
          setActiveTeam(current ?? null);
          setCurrentUserId(me?.id || "");
          // Cache the current team
          if (current) {
            localStorage.setItem("currentTeam", JSON.stringify(current));
          } else {
            localStorage.removeItem("currentTeam");
          }
        }
      } catch {
        // Fallback to prop teams if provided
        if (!ignore && propTeams?.length) {
          const mapped = propTeams.map((t, i) => ({
            id: `local-${i}`,
            name: t.name,
            icon: t.name.slice(0, 1).toUpperCase(),
            type: t.type || "company",
          }));
          setTeams(mapped);
          setActiveTeam(mapped[0] ?? null);
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [propTeams]);

  React.useEffect(() => {
    if (deleteConfirmText !== null && inputRef.current) {
      inputRef.current.focus();
    }
  }, [deleteConfirmText]);

  React.useEffect(() => {
    if (joinCode.length === 4) {
      fetch(apiUrl(`teams/info/${joinCode}`), { credentials: "include" })
        .then((res) => {
          if (res.ok) {
            return res.json();
          } else if (res.status === 404) {
            throw new Error("Invalid or expired invite code");
          } else if (res.status === 410) {
            throw new Error("Invite code has expired");
          } else {
            throw new Error("Failed to lookup team");
          }
        })
        .then((data) => {
          setTeamPreview({ name: data.name, type: data.type });
          setPreviewError(null);
        })
        .catch((err) => {
          setTeamPreview(null);
          setPreviewError(err.message);
        });
    } else {
      setTeamPreview(null);
      setPreviewError(null);
    }
  }, [joinCode]);

  async function switchTeam(team: BackendTeam) {
    if (!team?.id) return;
    try {
      const res = await fetch(apiUrl("teams/switch"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ teamId: team.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || "Failed to switch team");
      }
      // Refresh current team from /auth/me to ensure source of truth
      const meRes = await fetch(apiUrl("auth/me"), { credentials: "include" });
      const me = meRes.ok ? await meRes.json() : null;
      const currentTeam = (me?.team as BackendTeam | null) ?? null;
      setActiveTeam(currentTeam);
      // Cache the current team
      if (currentTeam) {
        localStorage.setItem("currentTeam", JSON.stringify(currentTeam));
      } else {
        localStorage.removeItem("currentTeam");
      }
      // Optional: emit event so the app can react
      window.dispatchEvent(new CustomEvent("team:switched", { detail: team }));
      window.dispatchEvent(new CustomEvent("projects:changed"));

      // Always redirect to home after team switch to prevent auto-switching back
      window.location.href = "/";
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to switch team";
      alert(message);
    }
  }

  if (!activeTeam && !loading) {
    return null;
  }

  const displayTeams: BackendTeam[] = teams.length
    ? teams
    : (propTeams || []).map((t, i) => ({
        id: `local-${i}`,
        name: t.name,
        icon: t.name.slice(0, 1).toUpperCase(),
        type: t.type || "company",
      }));

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              disabled={loading}
            >
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                {(() => {
                  const key = (activeTeam?.icon || "").toLowerCase();
                  const Icon = iconMap[key] || Folder;
                  return <Icon className="size-4" />;
                })()}
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">
                  {activeTeam?.name || "Teams"}
                </span>
                <span className="truncate text-xs">
                  {cap(activeTeam?.type) || ""}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-muted-foreground text-xs">
              Teams
            </DropdownMenuLabel>
            {displayTeams.map((team, index) => (
              <DropdownMenuItem
                key={team.id || `${team.name}-${index}`}
                onClick={() => switchTeam(team)}
                className="gap-2 p-2"
              >
                <div className="flex size-6 items-center justify-center rounded-md border">
                  {(() => {
                    const key = (team.icon || "").toLowerCase();
                    const Icon = iconMap[key];
                    return Icon ? (
                      <Icon className="size-3.5 shrink-0" />
                    ) : (
                      <span className="text-[10px] font-semibold">
                        {team.name.slice(0, 1).toUpperCase()}
                      </span>
                    );
                  })()}
                </div>
                {team.name}
                <div className="ml-auto flex items-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openManage(team);
                    }}
                  >
                    <EllipsisVertical className="size-4" />
                  </Button>
                </div>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 p-2"
              onClick={() => setJoinOpen(true)}
            >
              <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                <User className="size-4" />
              </div>
              <div className="text-muted-foreground font-medium">Join team</div>
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2 p-2" onClick={openCreate}>
              <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                <Plus className="size-4" />
              </div>
              <div className="text-muted-foreground font-medium">
                Create team
              </div>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
      <Sheet
        open={manageOpen}
        onOpenChange={(open) => {
          setManageOpen(open);
          if (!open) {
            // Reset form state when closing
            setManageTeam(null);
            setFormName("");
            setFormType("company");
            setFormIcon("briefcase");
            setLogoPreview(null);
            setCreateMode(false);
            setIsOwner(false);
            setMembers([]);
            setInviteCode("");
            setInviteURL("");
            setQrDataURL(null);
          }
        }}
      >
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>
              {createMode ? "Create Team" : "Manage Team"}
            </SheetTitle>
          </SheetHeader>
          {!createMode && (
            <div className="flex items-center gap-2 px-4">
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                {(() => {
                  const key = (formIcon || "").toLowerCase();
                  const Icon = iconMap[key] || Folder;
                  return <Icon className="size-4" />;
                })()}
              </div>
              <div className="text-sm font-medium">{manageTeam?.name}</div>
            </div>
          )}
          <div className="space-y-4 px-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="tm-name">Name</Label>
              <Input
                id="tm-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                disabled={!isOwner}
              />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full justify-between"
                    disabled={!isOwner}
                  >
                    <span>
                      {categoryOptions.find((c) => c.key === formType)?.label ||
                        cap(formType)}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[240px]">
                  {categoryOptions.map((c) => (
                    <DropdownMenuItem
                      key={c.key}
                      onClick={() => setFormType(c.key)}
                    >
                      {c.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="space-y-2">
              <Label>Icon</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2"
                    disabled={!isOwner}
                  >
                    {(() => {
                      const Current =
                        iconOptions.find((i) => i.key === formIcon)?.icon ||
                        Folder;
                      return <Current className="size-4" />;
                    })()}
                    <span>
                      {iconOptions.find((i) => i.key === formIcon)?.label ||
                        cap(formIcon)}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[280px]">
                  <div className="max-h-64 overflow-auto">
                    <div className="grid grid-cols-2 gap-1 p-1">
                      {iconOptions.map((opt) => (
                        <DropdownMenuItem
                          key={opt.key}
                          className="gap-2"
                          onClick={() => setFormIcon(opt.key)}
                        >
                          <opt.icon className="size-4" />
                          <span className="text-sm">{opt.label}</span>
                        </DropdownMenuItem>
                      ))}
                    </div>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {!createMode && (
              <div className="space-y-2">
                <Label>Logo</Label>
                <p className="text-xs text-muted-foreground">
                  Shown on exported PDFs (invoices, reports). PNG or JPEG, up to
                  2&nbsp;MB.
                </p>
                <div className="flex items-center gap-3">
                  <div className="flex size-16 items-center justify-center rounded-md border bg-muted/30 overflow-hidden">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logoPreview}
                        alt="Team logo"
                        className="size-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-muted-foreground px-1 text-center">
                        No logo
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <input
                      ref={logoFileRef}
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadLogoFile(file);
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!isOwner || logoUploading}
                      onClick={() => logoFileRef.current?.click()}
                    >
                      {logoUploading
                        ? "Uploading…"
                        : logoPreview
                          ? "Replace logo"
                          : "Upload logo"}
                    </Button>
                    {logoPreview && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!isOwner || logoUploading}
                        onClick={() => void removeLogo()}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
            {!createMode && (
              <div className="space-y-2">
                <Label>Members</Label>
                <div className="border rounded-md divide-y max-h-64 overflow-y-auto">
                  {members.map((m) => (
                    <div
                      key={m.userId || m.email}
                      className="flex items-center gap-2 p-2 text-sm"
                    >
                      <div className="flex size-6 items-center justify-center rounded-md border">
                        <span className="text-[10px] font-semibold">
                          {(m.name || m.email || "?").slice(0, 1).toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1">
                        <div className="font-medium">{m.name || m.email}</div>
                        <div className="text-xs text-muted-foreground">
                          {m.role
                            ? m.role.charAt(0).toUpperCase() + m.role.slice(1)
                            : ""}
                        </div>
                      </div>
                      {(() => {
                        if (m.role === "owner" && isOwner) {
                          return (
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setDeleteConfirmText("")}
                            >
                              Delete Team
                            </Button>
                          );
                        } else if (isOwner && m.userId !== currentUserId) {
                          return (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                removeMember(manageTeam!, m.userId)
                              }
                            >
                              Remove
                            </Button>
                          );
                        } else if (!isOwner && m.userId === currentUserId) {
                          return (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                removeMember(manageTeam!, m.userId)
                              }
                            >
                              Leave Team
                            </Button>
                          );
                        } else {
                          return null;
                        }
                      })()}
                    </div>
                  ))}
                  {members.length === 0 && (
                    <div className="p-3 text-muted-foreground text-sm">
                      No members found.
                    </div>
                  )}
                </div>
                <div className="pt-2">
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const res = await fetch(
                        apiUrl(`teams/invitecode/${manageTeam?.id}`),
                        { credentials: "include" },
                      );
                      if (res.ok) {
                        const data = await res.json();
                        setInviteCode(data.code);
                        const url = `${window.location.origin}/invite/${data.code}`;
                        setInviteURL(url);
                        // Generate QR
                        const dataURL = await QRCode.toDataURL(url, {
                          width: 160,
                        });
                        setQrDataURL(dataURL);
                      }
                    }}
                  >
                    Create invite
                  </Button>
                </div>
                {inviteCode && (
                  <div className="pt-4">
                    <div className="flex items-start gap-4">
                      <div className="flex-1 space-y-4">
                        <div>
                          <div className="text-sm text-muted-foreground">
                            Invite code
                          </div>
                          <div className="text-3xl font-mono tracking-widest">
                            {inviteCode}
                          </div>
                        </div>
                        <div>
                          <div className="text-sm text-muted-foreground">
                            Share link
                          </div>
                          <a
                            href={inviteURL}
                            className="text-sm break-all text-blue-500 hover:underline"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {inviteURL}
                          </a>
                        </div>
                      </div>
                      <div
                        className="relative h-40 w-40 rounded-md bg-muted flex items-center justify-center group cursor-pointer"
                        onClick={copyQR}
                      >
                        {qrDataURL ? (
                          <img src={qrDataURL} className="rounded-md" />
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            QR
                          </span>
                        )}
                        <div className="absolute inset-0 bg-black/50 opacity-100 md:opacity-0 md:group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          {copied ? (
                            <Check className="size-8 text-white transition-all duration-300" />
                          ) : (
                            <Copy className="size-8 text-white transition-all duration-300" />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <SheetFooter>
            <Button variant="outline" onClick={() => setManageOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={saveChanges}
              disabled={saving || !formName.trim() || (!isOwner && !createMode)}
            >
              {createMode ? "Create team" : "Save changes"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {joinOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setJoinOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Join Team</div>
              <button
                onClick={() => setJoinOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                Enter the 4-digit invite code to join a team.
              </p>
              <input
                autoFocus
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                placeholder="1234"
                className="w-full rounded-md border bg-background px-2 py-1 text-sm text-center font-mono tracking-widest"
                maxLength={4}
              />
              {(teamPreview || previewError) && (
                <div
                  aria-live="polite"
                  className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2"
                >
                  <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                    <Users className="size-4" />
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    {teamPreview ? (
                      <>
                        <span className="truncate font-medium">
                          {teamPreview.name}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {teamPreview.type}
                        </span>
                      </>
                    ) : (
                      <span className="truncate text-xs text-destructive">
                        {previewError}
                      </span>
                    )}
                  </div>
                  <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                </div>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setJoinOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={joinTeam}
                disabled={joinCode.length !== 4 || !teamPreview}
              >
                Join
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete team confirmation modal */}
      {manageTeam &&
        deleteConfirmText !== null &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center"
            role="dialog"
            aria-modal="true"
          >
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setDeleteConfirmText(null)}
            />
            <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-base font-medium">Delete team</div>
                <button
                  onClick={() => setDeleteConfirmText(null)}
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
                    DELETE {manageTeam.name}
                  </code>
                </p>
                <input
                  ref={inputRef}
                  value={deleteConfirmText || ""}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={`DELETE ${manageTeam.name}`}
                  className="w-full rounded-md border bg-background px-2 py-1 text-sm"
                />
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteConfirmText(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={deleteConfirmText !== `DELETE ${manageTeam.name}`}
                  onClick={() => {
                    deleteTeam(manageTeam);
                    setDeleteConfirmText(null);
                  }}
                >
                  Delete
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </SidebarMenu>
  );
}
