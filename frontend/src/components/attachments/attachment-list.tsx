import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Download, Eye, Paperclip, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileAsset } from "@/lib/files-api";
import { getFileDownloadUrl, getFilePreviewUrl } from "@/lib/files-api";

export type AttachmentListItem = Pick<
  FileAsset,
  "id" | "name" | "mimeType" | "sizeBytes" | "previewable"
>;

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

export function AttachmentList({
  items,
  title,
  emptyText = "No attachments yet.",
  compact = false,
  showEmptyState = true,
  onRemove,
}: {
  items: AttachmentListItem[];
  title?: string;
  emptyText?: string;
  compact?: boolean;
  showEmptyState?: boolean;
  onRemove?: (fileId: string) => void | Promise<void>;
}) {
  return (
    <div className={cn("space-y-2", compact && "space-y-1.5")}>
      {title ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Paperclip className="size-3.5" />
          <span>{title}</span>
        </div>
      ) : null}
      {items.length === 0 ? (
        showEmptyState ? (
        <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
          {emptyText}
        </div>
        ) : null
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-2 py-1.5",
                compact && "px-2 py-1",
              )}
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{item.name}</p>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span>{formatBytes(item.sizeBytes)}</span>
                  <Badge variant="outline" className="h-4 px-1 text-[9px]">
                    {item.mimeType || "file"}
                  </Badge>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {item.previewable ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    asChild
                    title="Preview"
                  >
                    <a href={getFilePreviewUrl(item.id)} target="_blank" rel="noreferrer">
                      <Eye className="size-3.5" />
                    </a>
                  </Button>
                ) : null}
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  asChild
                  title="Download"
                >
                  <a href={getFileDownloadUrl(item.id)} target="_blank" rel="noreferrer">
                    <Download className="size-3.5" />
                  </a>
                </Button>
                {onRemove ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7 text-destructive hover:text-destructive"
                    onClick={() => onRemove(item.id)}
                    title="Remove"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
