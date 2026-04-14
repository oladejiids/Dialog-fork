import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { apiUrl, coerceArrayResponse } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  deleteFileAsset,
  getFileDownloadUrl,
  getFilePreviewUrl,
  listFileOrigins,
  listFilesHub,
  type FileAsset,
  type FileContextType,
  type FileOriginLink,
} from "@/lib/files-api";
import { Download, Eye, Plus, Trash2, X } from "lucide-react";

const CONTEXT_OPTIONS: Array<{ label: string; value: "all" | FileContextType }> = [
  { label: "All contexts", value: "all" },
  { label: "Projects", value: "project" },
  { label: "Project Specs", value: "project_spec" },
  { label: "Tasks", value: "task" },
  { label: "Task Comments", value: "task_comment" },
  { label: "Broadcasts", value: "broadcast" },
  { label: "Broadcast Replies", value: "broadcast_reply" },
  { label: "Meetings", value: "call_chat" },
  { label: "Videos", value: "video" },
];

const MIME_PRESETS: Array<{ label: string; value: string }> = [
  { label: "All types", value: "all" },
  { label: "Images", value: "images" },
  { label: "PDF", value: "pdf" },
  { label: "Text", value: "text" },
  { label: "Audio", value: "audio" },
  { label: "Video", value: "video" },
  { label: "Code", value: "code" },
];

type ProjectFilterOption = {
  slug: string;
  name: string;
};

type TeamMemberOption = {
  userId: string;
  name: string;
  email: string;
};

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let idx = 0;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx += 1;
  }
  return `${size.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function matchesMimePreset(item: FileAsset, preset: string): boolean {
  const mime = (item.mimeType || "").toLowerCase();
  if (preset === "all") return true;
  if (preset === "images") return mime.startsWith("image/");
  if (preset === "pdf") return mime === "application/pdf";
  if (preset === "text") return mime.startsWith("text/");
  if (preset === "audio") return mime.startsWith("audio/");
  if (preset === "video") return mime.startsWith("video/");
  if (preset === "code") {
    return (
      mime.includes("json") ||
      mime.includes("xml") ||
      mime.includes("yaml") ||
      mime.includes("javascript") ||
      mime.includes("typescript") ||
      mime.includes("python") ||
      mime.includes("x-sh") ||
      mime.startsWith("text/")
    );
  }
  return true;
}

function toIsoDateRangeStart(value: string): string | undefined {
  if (!value.trim()) return undefined;
  return new Date(`${value}T00:00:00`).toISOString();
}

function toIsoDateRangeEnd(value: string): string | undefined {
  if (!value.trim()) return undefined;
  return new Date(`${value}T23:59:59`).toISOString();
}

export default function FilesHubPage() {
  const { profile } = useAuth();
  const projectsInitializedRef = useRef(false);

  const [items, setItems] = useState<FileAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [joinedProjects, setJoinedProjects] = useState<ProjectFilterOption[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [projectInput, setProjectInput] = useState("");
  const [projectSuggestOpen, setProjectSuggestOpen] = useState(false);
  const [contextType, setContextType] = useState<"all" | FileContextType>("all");
  const [teamMembers, setTeamMembers] = useState<TeamMemberOption[]>([]);
  const [uploaderQuery, setUploaderQuery] = useState("");
  const [uploaderSuggestOpen, setUploaderSuggestOpen] = useState(false);
  const [mimeExact, setMimeExact] = useState("");
  const [mimePreset, setMimePreset] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [selectedOrigins, setSelectedOrigins] = useState<FileOriginLink[]>([]);
  const [originsLoading, setOriginsLoading] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const projectFilterString = useMemo(
    () => selectedProjects.join(","),
    [selectedProjects],
  );

  const resolvedUploaderFilter = useMemo(() => {
    const query = uploaderQuery.trim();
    if (!query) return "";
    const lower = query.toLowerCase();
    const exact = teamMembers.find(
      (member) =>
        member.userId === query ||
        member.email.toLowerCase() === lower ||
        member.name.toLowerCase() === lower,
    );
    return exact ? exact.userId : query;
  }, [teamMembers, uploaderQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listFilesHub({
        q: search || undefined,
        project: projectFilterString || undefined,
        contextType: contextType === "all" ? undefined : contextType,
        uploader: resolvedUploaderFilter || undefined,
        mime: mimeExact || undefined,
        dateFrom: toIsoDateRangeStart(dateFrom),
        dateTo: toIsoDateRangeEnd(dateTo),
        limit: 200,
      });
      setItems(data.items);
      if (!selectedFileId && data.items.length > 0) {
        setSelectedFileId(data.items[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load files");
    } finally {
      setLoading(false);
    }
  }, [
    contextType,
    dateFrom,
    dateTo,
    mimeExact,
    projectFilterString,
    resolvedUploaderFilter,
    search,
    selectedFileId,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const loadFilterOptions = async () => {
      try {
        const [projectsRes, membersRes] = await Promise.all([
          fetch(apiUrl("me/projects"), { credentials: "include" }),
          profile?.team?.id
            ? fetch(apiUrl(`teams/${profile.team.id}/members`), {
                credentials: "include",
              })
            : Promise.resolve(null),
        ]);

        if (projectsRes.ok) {
          const payload = await projectsRes.json();
          const projects = coerceArrayResponse<{ slug: string; name: string }>(
            payload,
          ).map((item) => ({
            slug: item.slug,
            name: item.name || item.slug,
          }));
          if (!cancelled) {
            setJoinedProjects(projects);
            if (!projectsInitializedRef.current) {
              projectsInitializedRef.current = true;
              setSelectedProjects(projects.map((project) => project.slug));
            }
          }
        }

        if (membersRes && membersRes.ok) {
          const payload = await membersRes.json();
          const members = coerceArrayResponse<{
            userId: string;
            name?: string;
            email?: string;
          }>(payload).map((member) => ({
            userId: member.userId,
            name: member.name || member.userId,
            email: member.email || "",
          }));
          if (!cancelled) {
            setTeamMembers(members);
          }
        }
      } catch {
        if (!cancelled) {
          setJoinedProjects([]);
          setTeamMembers([]);
        }
      }
    };
    void loadFilterOptions();
    return () => {
      cancelled = true;
    };
  }, [profile?.team?.id]);

  const filtered = useMemo(
    () => items.filter((item) => matchesMimePreset(item, mimePreset)),
    [items, mimePreset],
  );

  const selectedFile = useMemo(
    () => filtered.find((item) => item.id === selectedFileId) ?? null,
    [filtered, selectedFileId],
  );

  const projectNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of joinedProjects) {
      map.set(project.slug, project.name);
    }
    return map;
  }, [joinedProjects]);

  const projectSuggestions = useMemo(() => {
    const query = projectInput.trim().toLowerCase();
    return joinedProjects
      .filter((project) => !selectedProjects.includes(project.slug))
      .filter((project) => {
        if (!query) return true;
        return (
          project.slug.toLowerCase().includes(query) ||
          project.name.toLowerCase().includes(query)
        );
      })
      .slice(0, 8);
  }, [joinedProjects, projectInput, selectedProjects]);

  const uploaderSuggestions = useMemo(() => {
    const query = uploaderQuery.trim().toLowerCase();
    return teamMembers
      .filter((member) => {
        if (!query) return true;
        return (
          member.userId.toLowerCase().includes(query) ||
          member.name.toLowerCase().includes(query) ||
          member.email.toLowerCase().includes(query)
        );
      })
      .slice(0, 8);
  }, [teamMembers, uploaderQuery]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedFileId(null);
      return;
    }
    if (!selectedFileId || !filtered.some((item) => item.id === selectedFileId)) {
      setSelectedFileId(filtered[0].id);
    }
  }, [filtered, selectedFileId]);

  useEffect(() => {
    if (!selectedFileId) {
      setSelectedOrigins([]);
      return;
    }
    let cancelled = false;
    const loadOrigins = async () => {
      setOriginsLoading(true);
      try {
        const origins = await listFileOrigins(selectedFileId);
        if (!cancelled) {
          setSelectedOrigins(origins);
        }
      } catch {
        if (!cancelled) {
          setSelectedOrigins([]);
        }
      } finally {
        if (!cancelled) {
          setOriginsLoading(false);
        }
      }
    };
    void loadOrigins();
    return () => {
      cancelled = true;
    };
  }, [selectedFileId]);

  const addProjectFilter = (slug: string) => {
    const trimmed = slug.trim();
    if (!trimmed) return;
    setSelectedProjects((prev) =>
      prev.includes(trimmed) ? prev : [...prev, trimmed],
    );
    setProjectInput("");
    setProjectSuggestOpen(false);
  };

  const removeProjectFilter = (slug: string) => {
    setSelectedProjects((prev) => prev.filter((value) => value !== slug));
  };

  const handleDelete = async (file: FileAsset) => {
    const shouldDelete = window.confirm(
      `Delete "${file.name}" from storage and all contexts?`,
    );
    if (!shouldDelete) return;
    setDeletingFileId(file.id);
    try {
      await deleteFileAsset(file.id);
      toast.success("File deleted.");
      setItems((prev) => prev.filter((item) => item.id !== file.id));
      if (selectedFileId === file.id) {
        setSelectedFileId(null);
        setSelectedOrigins([]);
      }
    } catch (deleteError) {
      toast.error(
        deleteError instanceof Error ? deleteError.message : "Failed to delete file",
      );
    } finally {
      setDeletingFileId(null);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 overflow-x-hidden">
      <div>
        <h1 className="text-xl font-semibold">Files Hub</h1>
        <p className="text-sm text-muted-foreground">
          Recent files across comments, tasks, broadcasts, meetings, and specs.
        </p>
      </div>

      <div className="rounded-lg border bg-card p-3 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 min-w-0">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by file name..."
            className="w-full"
          />

          <div className="relative">
            <div className="flex gap-2">
              <Input
                value={projectInput}
                onChange={(e) => setProjectInput(e.target.value)}
                onFocus={() => setProjectSuggestOpen(true)}
                onBlur={() => window.setTimeout(() => setProjectSuggestOpen(false), 120)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  if (projectSuggestions.length > 0) {
                    addProjectFilter(projectSuggestions[0].slug);
                    return;
                  }
                  const exactMatch = joinedProjects.find(
                    (project) => project.slug === projectInput.trim(),
                  );
                  if (exactMatch) {
                    addProjectFilter(exactMatch.slug);
                  }
                }}
                placeholder="Add project filter..."
                className="w-full"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => {
                  if (projectSuggestions.length > 0) {
                    addProjectFilter(projectSuggestions[0].slug);
                  }
                }}
                disabled={projectSuggestions.length === 0}
                title="Add project filter"
              >
                <Plus className="size-3.5" />
              </Button>
            </div>
            {projectSuggestOpen && projectSuggestions.length > 0 ? (
              <div className="absolute z-20 mt-1 w-full max-h-56 overflow-auto rounded-md border bg-popover p-1 shadow-md">
                {projectSuggestions.map((project) => (
                  <button
                    key={project.slug}
                    type="button"
                    className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                    onClick={() => addProjectFilter(project.slug)}
                  >
                    <p className="font-medium">{project.name}</p>
                    <p className="text-muted-foreground">{project.slug}</p>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="relative">
            <Input
              value={uploaderQuery}
              onChange={(e) => setUploaderQuery(e.target.value)}
              onFocus={() => setUploaderSuggestOpen(true)}
              onBlur={() => window.setTimeout(() => setUploaderSuggestOpen(false), 120)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (uploaderSuggestions.length > 0) {
                  setUploaderQuery(uploaderSuggestions[0].userId);
                }
              }}
              placeholder="Uploader (type name, email, or user id)"
              className="w-full"
            />
            {uploaderSuggestOpen && uploaderSuggestions.length > 0 ? (
              <div className="absolute z-20 mt-1 w-full max-h-56 overflow-auto rounded-md border bg-popover p-1 shadow-md">
                {uploaderSuggestions.map((member) => (
                  <button
                    key={member.userId}
                    type="button"
                    className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                    onClick={() => setUploaderQuery(member.userId)}
                  >
                    <p className="font-medium">{member.name}</p>
                    <p className="text-muted-foreground">
                      {member.email || member.userId}
                    </p>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-xs text-muted-foreground">Projects:</span>
          {selectedProjects.length === 0 ? (
            <span className="text-xs text-muted-foreground">None selected</span>
          ) : (
            selectedProjects.map((slug) => (
              <Badge key={slug} variant="secondary" className="gap-1">
                <span>{projectNameBySlug.get(slug) || slug}</span>
                <button
                  type="button"
                  className="rounded hover:bg-black/10 dark:hover:bg-white/10"
                  onClick={() => removeProjectFilter(slug)}
                  title={`Remove ${slug}`}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 min-w-0">
          <Select
            value={contextType}
            onValueChange={(value) =>
              setContextType(value as "all" | FileContextType)
            }
          >
            <SelectTrigger className="w-full min-w-0">
              <SelectValue placeholder="Context" />
            </SelectTrigger>
            <SelectContent>
              {CONTEXT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mimePreset} onValueChange={setMimePreset}>
            <SelectTrigger className="w-full min-w-0">
              <SelectValue placeholder="MIME preset" />
            </SelectTrigger>
            <SelectContent>
              {MIME_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={mimeExact}
            onChange={(e) => setMimeExact(e.target.value)}
            placeholder="Exact MIME (optional)"
            className="w-full"
          />
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <Button onClick={() => void load()} disabled={loading} className="w-full sm:flex-1">
            {loading ? "Loading..." : "Apply Filters"}
          </Button>
          <Button
            variant="outline"
            className="w-full sm:w-auto"
            onClick={async () => {
              const defaultProjects = joinedProjects.map((project) => project.slug);
              setSearch("");
              setSelectedProjects(defaultProjects);
              setProjectInput("");
              setContextType("all");
              setUploaderQuery("");
              setMimeExact("");
              setMimePreset("all");
              setDateFrom("");
              setDateTo("");

              setLoading(true);
              setError(null);
              try {
                const data = await listFilesHub({
                  project:
                    defaultProjects.length > 0
                      ? defaultProjects.join(",")
                      : undefined,
                  limit: 200,
                });
                setItems(data.items);
              } catch (loadError) {
                setError(
                  loadError instanceof Error
                    ? loadError.message
                    : "Failed to load files",
                );
              } finally {
                setLoading(false);
              }
            }}
          >
            Clear
          </Button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 min-w-0">
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            placeholder="From date"
            className="w-full"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            placeholder="To date"
            className="w-full"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] min-w-0">
        <div className="rounded-lg border bg-card min-w-0 overflow-hidden">
          <div className="border-b px-3 py-2 text-sm text-muted-foreground">
            {loading ? "Loading files..." : `${filtered.length} file(s)`}
          </div>
          <div className="max-h-[65vh] overflow-auto">
            {filtered.length === 0 ? (
              <div className="px-4 py-10 text-sm text-muted-foreground">
                No files found.
              </div>
            ) : (
              <div className="divide-y">
                {filtered.map((item) => {
                  const selected = selectedFileId === item.id;
                  const isImage = item.mimeType?.startsWith("image/");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`w-full text-left px-3 py-2 hover:bg-muted/40 ${selected ? "bg-muted/50" : ""} min-w-0`}
                      onClick={() => setSelectedFileId(item.id)}
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 h-10 w-14 rounded border bg-muted/40 overflow-hidden shrink-0">
                          {isImage && item.previewable ? (
                            <img
                              src={getFilePreviewUrl(item.id)}
                              alt={item.name}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div className="h-full w-full grid place-items-center text-[10px] text-muted-foreground">
                              {item.previewable ? "Preview" : "File"}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium">{item.name}</p>
                            {item.projectSlug ? (
                              <Badge variant="outline" className="text-[10px]">
                                {item.projectSlug}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {item.mimeType || "file"} · {formatBytes(item.sizeBytes)} ·{" "}
                            {item.createdAt
                              ? new Date(item.createdAt).toLocaleString()
                              : "Unknown upload time"}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border bg-card p-3 space-y-3 min-w-0 overflow-hidden">
          {selectedFile ? (
            <>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold truncate">{selectedFile.name}</h2>
                <p className="text-xs text-muted-foreground">
                  {selectedFile.mimeType || "file"} · {formatBytes(selectedFile.sizeBytes)}
                </p>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {selectedFile.previewable ? (
                    <Button size="sm" variant="outline" asChild>
                      <a
                        href={getFilePreviewUrl(selectedFile.id)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Eye className="size-3.5" /> Open Preview
                      </a>
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={getFileDownloadUrl(selectedFile.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="size-3.5" /> Download
                    </a>
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={deletingFileId === selectedFile.id}
                    onClick={() => void handleDelete(selectedFile)}
                  >
                    <Trash2 className="size-3.5" />
                    {deletingFileId === selectedFile.id ? "Deleting..." : "Delete"}
                  </Button>
                </div>
              </div>

              <div className="rounded-md border bg-muted/20 p-2 min-h-36 min-w-0 overflow-x-auto">
                {selectedFile.previewable ? (
                  selectedFile.mimeType?.startsWith("image/") ? (
                    <img
                      src={getFilePreviewUrl(selectedFile.id)}
                      alt={selectedFile.name}
                      className="max-h-72 w-full rounded object-contain"
                    />
                  ) : selectedFile.mimeType?.startsWith("video/") ? (
                    <video
                      src={getFilePreviewUrl(selectedFile.id)}
                      controls
                      className="w-full max-w-full rounded"
                    />
                  ) : selectedFile.mimeType?.startsWith("audio/") ? (
                    <audio src={getFilePreviewUrl(selectedFile.id)} controls className="w-full max-w-full" />
                  ) : (
                    <iframe
                      src={getFilePreviewUrl(selectedFile.id)}
                      title={selectedFile.name}
                      className="h-72 w-full max-w-full rounded border"
                    />
                  )
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Quick preview is not supported for this file type.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                  Uploaded From
                </h3>
                {originsLoading ? (
                  <p className="text-xs text-muted-foreground">Loading sources...</p>
                ) : selectedOrigins.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No context links found for this file.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedOrigins.map((origin) => (
                      <div key={origin.id} className="rounded-md border p-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">{origin.contextType}</Badge>
                          {origin.projectSlug ? (
                            <Badge variant="secondary">{origin.projectSlug}</Badge>
                          ) : null}
                          <span className="text-muted-foreground">
                            {new Date(origin.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {origin.viewPath ? (
                          <Link
                            to={origin.viewPath}
                            className="mt-1 inline-block text-primary hover:underline"
                          >
                            Open {origin.viewLabel || "source"}
                          </Link>
                        ) : (
                          <p className="mt-1 text-muted-foreground">
                            Context ID: {origin.contextId}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Select a file to view details, source links, preview, and actions.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
