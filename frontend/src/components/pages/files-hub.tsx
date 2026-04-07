import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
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
import { Download, Eye, Trash2 } from "lucide-react";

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
  const [items, setItems] = useState<FileAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [project, setProject] = useState("");
  const [contextType, setContextType] = useState<"all" | FileContextType>("all");
  const [uploader, setUploader] = useState("");
  const [mimeExact, setMimeExact] = useState("");
  const [mimePreset, setMimePreset] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [selectedOrigins, setSelectedOrigins] = useState<FileOriginLink[]>([]);
  const [originsLoading, setOriginsLoading] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listFilesHub({
        q: search || undefined,
        project: project || undefined,
        contextType: contextType === "all" ? undefined : contextType,
        uploader: uploader || undefined,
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
    project,
    search,
    selectedFileId,
    uploader,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => items.filter((item) => matchesMimePreset(item, mimePreset)),
    [items, mimePreset],
  );

  const selectedFile = useMemo(
    () => filtered.find((item) => item.id === selectedFileId) ?? null,
    [filtered, selectedFileId],
  );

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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete file");
    } finally {
      setDeletingFileId(null);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div>
        <h1 className="text-xl font-semibold">Files Hub</h1>
        <p className="text-sm text-muted-foreground">
          Recent files across comments, tasks, broadcasts, meetings, and specs.
        </p>
      </div>

      <div className="rounded-lg border bg-card p-3 space-y-3">
        <div className="grid gap-2 md:grid-cols-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by file name..."
          />
          <Input
            value={project}
            onChange={(e) => setProject(e.target.value)}
            placeholder="Project slug (e.g. mobile-app)"
          />
          <Input
            value={uploader}
            onChange={(e) => setUploader(e.target.value)}
            placeholder="Uploader user ID"
          />
        </div>
        <div className="grid gap-2 md:grid-cols-4">
          <Select
            value={contextType}
            onValueChange={(value) =>
              setContextType(value as "all" | FileContextType)
            }
          >
            <SelectTrigger>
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
            <SelectTrigger>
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
          />
          <div className="flex items-center gap-2">
            <Button onClick={() => void load()} disabled={loading} className="flex-1">
              {loading ? "Loading..." : "Apply Filters"}
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                setSearch("");
                setProject("");
                setContextType("all");
                setUploader("");
                setMimeExact("");
                setMimePreset("all");
                setDateFrom("");
                setDateTo("");
                setLoading(true);
                setError(null);
                try {
                  const data = await listFilesHub({ limit: 200 });
                  setItems(data.items);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Failed to load files");
                } finally {
                  setLoading(false);
                }
              }}
            >
              Clear
            </Button>
          </div>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            placeholder="From date"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            placeholder="To date"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-lg border bg-card">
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
                      className={`w-full text-left px-3 py-2 hover:bg-muted/40 ${selected ? "bg-muted/50" : ""}`}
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

        <div className="rounded-lg border bg-card p-3 space-y-3">
          {selectedFile ? (
            <>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold truncate">{selectedFile.name}</h2>
                <p className="text-xs text-muted-foreground">
                  {selectedFile.mimeType || "file"} · {formatBytes(selectedFile.sizeBytes)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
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

              <div className="rounded-md border bg-muted/20 p-2 min-h-36">
                {selectedFile.previewable ? (
                  selectedFile.mimeType?.startsWith("image/") ? (
                    <img
                      src={getFilePreviewUrl(selectedFile.id)}
                      alt={selectedFile.name}
                      className="max-h-72 w-full rounded object-contain"
                    />
                  ) : selectedFile.mimeType?.startsWith("video/") ? (
                    <video src={getFilePreviewUrl(selectedFile.id)} controls className="w-full rounded" />
                  ) : selectedFile.mimeType?.startsWith("audio/") ? (
                    <audio src={getFilePreviewUrl(selectedFile.id)} controls className="w-full" />
                  ) : (
                    <iframe
                      src={getFilePreviewUrl(selectedFile.id)}
                      title={selectedFile.name}
                      className="h-72 w-full rounded border"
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
                          <Link to={origin.viewPath} className="mt-1 inline-block text-primary hover:underline">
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
