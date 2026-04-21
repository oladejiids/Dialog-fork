import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { BroadcastMessage, BroadcastMessageType } from "./types";
import { RichTextWithPreviews } from "@/components/link-previews/rich-text-with-previews";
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

const messageTypes: BroadcastMessageType[] = [
  "Decision",
  "Request",
  "Idea",
  "Question",
];

export function GlobalMessagesModal({
  open,
  onClose,
  messages,
  onSelectThread,
  onBroadcast,
}: {
  open: boolean;
  onClose: () => void;
  messages: BroadcastMessage[];
  onSelectThread: (message: BroadcastMessage) => void;
  onBroadcast: () => void;
}) {
  const [activeFilter, setActiveFilter] =
    useState<BroadcastMessageType | null>(null);

  const filtered = activeFilter
    ? messages.filter((m) => m.type === activeFilter)
    : messages;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[720px] h-[600px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] flex flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle>Global messages</DialogTitle>
            <div className="flex gap-1">
              {messageTypes.map((type) => (
                <button
                  key={type}
                  onClick={() =>
                    setActiveFilter(activeFilter === type ? null : type)
                  }
                  className={`px-3 py-1 text-xs rounded-full border transition-colors ${
                    activeFilter === type
                      ? "bg-foreground text-background border-foreground"
                      : "border-border text-muted-foreground hover:text-foreground hover:border-foreground/50"
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-1 -mx-6 px-6">
          {filtered.map((msg) => (
            <button
              key={msg.id}
              onClick={() => {
                onClose();
                onSelectThread(msg);
              }}
              className="w-full text-left p-4 rounded-lg hover:bg-muted/30 transition-colors space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Avatar className="size-7">
                    <AvatarImage
                      src={msg.authorAvatarUrl}
                      alt={msg.authorName}
                    />
                    <AvatarFallback className="text-[9px]">
                      {getInitials(msg.authorName)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-sm font-medium">
                    {msg.authorName}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {timeAgo(msg.createdAt)}
                </span>
              </div>
              <RichTextWithPreviews
                className="text-sm text-muted-foreground"
                linkPreviews={msg.linkPreviews}
                previewClassName="mt-2 space-y-2"
                renderText={() => <DiscordTimeText text={msg.content} />}
              />
              {msg.relatedItem && (
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  {msg.relatedItemIcon && (
                    <span>{msg.relatedItemIcon}</span>
                  )}
                  {msg.relatedItem}
                </div>
              )}
              <div className="flex items-center gap-3 text-xs">
                {msg.replyCount > 0 && (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-400" />
                    {msg.replyCount} repl
                    {msg.replyCount === 1 ? "y" : "ies"}
                  </span>
                )}
                {msg.isClosed && (
                  <span className="text-muted-foreground">
                    Discussion Closed
                  </span>
                )}
              </div>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="text-center py-8 text-sm text-muted-foreground">
              No messages{activeFilter ? ` of type "${activeFilter}"` : ""}
            </div>
          )}
        </div>

        <div className="pt-3 border-t -mx-6 px-6">
          <Button variant="outline" className="w-full" onClick={onBroadcast}>
            Broadcast Message
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
