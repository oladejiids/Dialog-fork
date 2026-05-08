import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ListTodo, Send } from "lucide-react";
import type { BroadcastMessage, BroadcastReply } from "./types";
import { RichTextWithPreviews } from "@/components/link-previews/rich-text-with-previews";
import type { FileAsset } from "@/lib/files-api";
import { listContextFiles } from "@/lib/files-api";
import { AttachmentList } from "@/components/attachments/attachment-list";
import { AttachmentPicker } from "@/components/attachments/attachment-picker";
import type { ChatTaskSource } from "@/types/tasks";
import { CreateTaskFromChatDialog } from "@/components/tasks/create-task-from-chat-dialog";
import { TimeInsertPopover } from "@/components/time/time-insert-popover";
import { DiscordTimeText } from "@/components/time/discord-time-text";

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

function truncateTaskText(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 3)}...`;
}

function buildThreadDescription(message: BroadcastMessage): string {
  const root = `> ${message.authorName}: ${truncateTaskText(message.content, 220)}`;
  const recentReplies = (message.replies ?? [])
    .slice(-3)
    .map((reply) => `> ${reply.authorName}: ${truncateTaskText(reply.content, 180)}`);
  const quoted = [root, ...recentReplies].join("\n");
  return `From global message board\n\n${quoted}`;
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
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [createTaskSource, setCreateTaskSource] = useState<ChatTaskSource | null>(null);
  const [createTaskTitle, setCreateTaskTitle] = useState("");
  const [createTaskDescription, setCreateTaskDescription] = useState("");
  const replyInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = () => {
    if (!replyText.trim()) return;
    onReply?.(replyText.trim(), replyFiles);
    setReplyText("");
    setReplyFiles([]);
  };

  const handleInsertTimeToken = (token: string) => {
    const insertion = `${token} `;
    const input = replyInputRef.current;
    if (!input) {
      setReplyText((prev) => `${prev}${insertion}`);
      return;
    }

    const start = input.selectionStart ?? replyText.length;
    const end = input.selectionEnd ?? replyText.length;
    const next = `${replyText.slice(0, start)}${insertion}${replyText.slice(end)}`;
    setReplyText(next);

    requestAnimationFrame(() => {
      input.focus();
      const cursor = start + insertion.length;
      input.setSelectionRange(cursor, cursor);
    });
  };

  const replies = message.replies ?? [];

  const openCreateTaskDialog = (
    source: ChatTaskSource,
    title: string,
    description: string,
  ) => {
    setCreateTaskSource(source);
    setCreateTaskTitle(title);
    setCreateTaskDescription(description);
    setIsCreateTaskOpen(true);
  };

  const handleCreateTaskFromThread = () => {
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "broadcast_thread",
      scope: "thread",
      contextId: message.id,
      contextTitle: "Global message board",
      preview: truncateTaskText(message.content, 220),
      capturedAt: message.createdAt,
    };
    openCreateTaskDialog(
      source,
      truncateTaskText(message.content || `Follow up: ${message.type}`, 96),
      buildThreadDescription(message),
    );
  };

  const handleCreateTaskFromReply = (reply: BroadcastReply) => {
    const source: ChatTaskSource = {
      type: "chat",
      chatArea: "broadcast_thread",
      scope: "message",
      contextId: message.id,
      contextTitle: "Global message board",
      itemId: reply.id,
      preview: truncateTaskText(reply.content, 220),
      capturedAt: reply.createdAt,
    };
    const title = truncateTaskText(reply.content || `Follow up from ${reply.authorName}`, 96);
    const description = `From global message board\n\n> ${reply.authorName}: ${truncateTaskText(reply.content, 220)}`;
    openCreateTaskDialog(source, title, description);
  };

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
                  <button
                    className="p-1 rounded hover:bg-muted transition-colors"
                    onClick={handleCreateTaskFromThread}
                    title="Create task from thread"
                  >
                    <ListTodo className="size-4 text-muted-foreground" />
                  </button>
                </div>
              </div>
            </div>
            <RichTextWithPreviews
              className="text-sm text-muted-foreground"
              linkPreviews={message.linkPreviews}
              previewClassName="mt-2 space-y-2"
              renderText={() => <DiscordTimeText text={message.content} />}
            />
            <div className="mt-2">
              <AttachmentList items={messageFiles} compact showEmptyState={false} />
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
                  <button
                    className="p-1 rounded hover:bg-muted transition-colors"
                    onClick={() => handleCreateTaskFromReply(reply)}
                    title="Create task from message"
                  >
                    <ListTodo className="size-3.5 text-muted-foreground" />
                  </button>
                </div>
                <RichTextWithPreviews
                  className="text-sm text-muted-foreground"
                  linkPreviews={reply.linkPreviews}
                  previewClassName="mt-2 space-y-2"
                  renderText={() => <DiscordTimeText text={reply.content} />}
                />
                <div className="mt-2">
                  <AttachmentList
                    items={replyFilesById[reply.id] ?? []}
                    compact
                    showEmptyState={false}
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
                  ref={replyInputRef}
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                  placeholder="Reply to this broadcast..."
                  className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                <AttachmentPicker value={replyFiles} onChange={setReplyFiles} />
              </div>
              <TimeInsertPopover onInsert={handleInsertTimeToken} />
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

      <CreateTaskFromChatDialog
        open={isCreateTaskOpen}
        onOpenChange={(nextOpen) => {
          setIsCreateTaskOpen(nextOpen);
          if (!nextOpen) {
            setCreateTaskSource(null);
          }
        }}
        source={createTaskSource}
        initialTitle={createTaskTitle}
        initialDescription={createTaskDescription}
      />
    </Dialog>
  );
}
