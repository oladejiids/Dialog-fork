import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Check, List, Send } from "lucide-react";
import type { BroadcastMessage } from "./types";
import { RichTextWithPreviews } from "@/components/link-previews/rich-text-with-previews";
import type { FileAsset } from "@/lib/files-api";
import { listContextFiles } from "@/lib/files-api";
import { AttachmentList } from "@/components/attachments/attachment-list";
import { AttachmentPicker } from "@/components/attachments/attachment-picker";
import { useEffect } from "react";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function timeAgo(dateStr: string): string {
  const now = new Date();
  const d = new Date(dateStr);
  const diffMs = now.getTime() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function BroadcastThread({
  open,
  onClose,
  message,
  onReply,
}: {
  open: boolean;
  onClose: () => void;
  message: BroadcastMessage;
  onReply?: (content: string, files: FileAsset[]) => void;
}) {
  const [replyText, setReplyText] = useState("");
  const [replyFiles, setReplyFiles] = useState<FileAsset[]>([]);
  const [messageFiles, setMessageFiles] = useState<FileAsset[]>([]);
  const [replyFilesById, setReplyFilesById] = useState<Record<string, FileAsset[]>>({});

  const handleSubmit = () => {
    if (!replyText.trim()) return;
    onReply?.(replyText.trim(), replyFiles);
    setReplyText("");
    setReplyFiles([]);
  };

  const replies = message.replies ?? [];

  useEffect(() => {
    let active = true;
    const loadFiles = async () => {
      try {
        const [messageContextFiles, ...replyContextFiles] = await Promise.all([
          listContextFiles("broadcast", message.id),
          ...replies.map((reply) => listContextFiles("broadcast_reply", reply.id)),
        ]);
        if (!active) return;
        setMessageFiles(messageContextFiles.map((item) => item.file));
        const next: Record<string, FileAsset[]> = {};
        replies.forEach((reply, idx) => {
          next[reply.id] = (replyContextFiles[idx] ?? []).map((item) => item.file);
        });
        setReplyFilesById(next);
      } catch {
        if (active) {
          setMessageFiles([]);
          setReplyFilesById({});
        }
      }
    };
    void loadFiles();
    return () => {
      active = false;
    };
  }, [message.id, replies]);

  // Collect unique participants
  const participants = new Map<
    string,
    { name: string; avatarUrl?: string; isOnline?: boolean }
  >();
  participants.set(message.authorId, {
    name: message.authorName,
    avatarUrl: message.authorAvatarUrl,
  });
  replies.forEach((r) => {
    if (!participants.has(r.authorId)) {
      participants.set(r.authorId, {
        name: r.authorName,
        avatarUrl: r.authorAvatarUrl,
        isOnline: r.isOnline,
      });
    }
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[720px] h-[600px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="p-1 rounded hover:bg-muted transition-colors"
            >
              <ArrowLeft className="size-5" />
            </button>
            <DialogTitle className="flex-1">Broadcast thread</DialogTitle>
            <div className="flex items-center gap-1">
              {Array.from(participants.values())
                .slice(0, 5)
                .map((p, i) => (
                  <div key={i} className="relative">
                    <Avatar className="size-6">
                      <AvatarImage src={p.avatarUrl} alt={p.name} />
                      <AvatarFallback className="text-[8px]">
                        {getInitials(p.name)}
                      </AvatarFallback>
                    </Avatar>
                    {p.isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-emerald-400 border border-background" />
                    )}
                  </div>
                ))}
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 -mx-6 px-6">
          {/* Original message */}
          <div className="rounded-lg border bg-muted/20 p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Avatar className="size-7">
                  <AvatarImage
                    src={message.authorAvatarUrl}
                    alt={message.authorName}
                  />
                  <AvatarFallback className="text-[9px]">
                    {getInitials(message.authorName)}
                  </AvatarFallback>
                </Avatar>
                <span className="text-sm font-medium">
                  {message.authorName}
                </span>
                <span className="text-xs text-muted-foreground">
                  Started this thread
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {timeAgo(message.createdAt)}
                </span>
                <div className="flex gap-1">
                  <button className="p-1 rounded hover:bg-muted transition-colors">
                    <Check className="size-4 text-muted-foreground" />
                  </button>
                  <button className="p-1 rounded hover:bg-muted transition-colors">
                    <List className="size-4 text-muted-foreground" />
                  </button>
                </div>
              </div>
            </div>
            <RichTextWithPreviews
              className="text-sm text-muted-foreground"
              linkPreviews={message.linkPreviews}
              previewClassName="mt-2 space-y-2"
              renderText={() => <p>{message.content}</p>}
            />
            <div className="mt-2">
              <AttachmentList items={messageFiles} compact emptyText="No files attached." />
            </div>
          </div>

          {/* Replies */}
          {replies.map((reply) => (
            <div key={reply.id} className="flex gap-3 px-1">
              <div className="relative shrink-0">
                <Avatar className="size-7">
                  <AvatarImage
                    src={reply.authorAvatarUrl}
                    alt={reply.authorName}
                  />
                  <AvatarFallback className="text-[9px]">
                    {getInitials(reply.authorName)}
                  </AvatarFallback>
                </Avatar>
                {reply.isOnline && (
                  <span className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-emerald-400 border border-background" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-medium">
                    {reply.authorName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {timeAgo(reply.createdAt)}
                  </span>
                </div>
                <RichTextWithPreviews
                  className="text-sm text-muted-foreground"
                  linkPreviews={reply.linkPreviews}
                  previewClassName="mt-2 space-y-2"
                  renderText={() => <p>{reply.content}</p>}
                />
                <div className="mt-2">
                  <AttachmentList
                    items={replyFilesById[reply.id] ?? []}
                    compact
                    emptyText="No files attached."
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Reply input */}
        {!message.isClosed && (
          <div className="pt-3 border-t -mx-6 px-6">
            <div className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2">
              <div className="flex-1 space-y-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                  placeholder="Reply to this broadcast..."
                  className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                <AttachmentPicker value={replyFiles} onChange={setReplyFiles} />
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="size-8 shrink-0"
                onClick={handleSubmit}
                disabled={!replyText.trim()}
              >
                <Send className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
