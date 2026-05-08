import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ExternalLink } from "lucide-react";
import type { BroadcastMessage, BroadcastMessageType } from "./types";
import type { FileAsset } from "@/lib/files-api";
import { GlobalMessagesModal } from "./global-messages-modal";
import { BroadcastThread } from "./broadcast-thread";
import { BroadcastComposer } from "./broadcast-composer";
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

function MessagePreview({
  message,
  onClick,
}: {
  message: BroadcastMessage;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left p-3 rounded-lg hover:bg-muted/30 transition-colors space-y-1"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Avatar className="size-6">
            <AvatarImage
              src={message.authorAvatarUrl}
              alt={message.authorName}
            />
            <AvatarFallback className="text-[8px]">
              {getInitials(message.authorName)}
            </AvatarFallback>
          </Avatar>
          <span className="text-sm font-medium">{message.authorName}</span>
          <span className="text-xs text-muted-foreground">
            &bull; {message.type}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">
          {timeAgo(message.createdAt)}
        </span>
      </div>
      <RichTextWithPreviews
        className="text-sm text-muted-foreground"
        linkPreviews={message.linkPreviews}
        previewClassName="mt-2 space-y-2"
        renderText={() => (
          <DiscordTimeText text={message.content} className="block line-clamp-2" />
        )}
      />
      {message.relatedItem && (
        <div className="text-xs text-muted-foreground flex items-center gap-1">
          {message.relatedItemIcon && (
            <span>{message.relatedItemIcon}</span>
          )}
          {message.relatedItem}
        </div>
      )}
      {message.replyCount > 0 && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-emerald-400 flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            {message.replyCount} repl{message.replyCount === 1 ? "y" : "ies"}
          </span>
          {message.isClosed && (
            <span className="text-muted-foreground">
              &bull; Discussion Closed
            </span>
          )}
        </div>
      )}
    </button>
  );
}

export function GlobalMessageBoard({
  messages,
  onBroadcast,
  onReply,
  onOpenThread,
}: {
  messages: BroadcastMessage[];
  onBroadcast?: (content: string, type: BroadcastMessageType, files: FileAsset[]) => void;
  onReply?: (messageId: string, content: string, files: FileAsset[]) => void;
  onOpenThread?: (messageId: string) => void;
}) {
  const [showModal, setShowModal] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [showComposer, setShowComposer] = useState(false);

  // Derive the full message from props so it stays in sync after replies
  const selectedThread = selectedThreadId
    ? messages.find((m) => m.id === selectedThreadId) ?? null
    : null;

  const openThread = (id: string) => {
    setSelectedThreadId(id);
    onOpenThread?.(id);
  };

  const previewMessages = messages.slice(0, 2);

  return (
    <>
      <Card className="py-0 overflow-hidden min-h-[170px] lg:h-full">
        <CardContent className="p-4 flex flex-col lg:h-full">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-foreground">
              Global message board
            </h2>
            <button
              onClick={() => setShowModal(true)}
              className="p-1 rounded hover:bg-muted transition-colors"
              title="Expand"
            >
              <ExternalLink className="size-4 text-muted-foreground" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide space-y-1 divide-y divide-border/50">
            {previewMessages.length === 0 ? (
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
                No broadcast messages yet
              </div>
            ) : (
              previewMessages.map((msg) => (
                <MessagePreview
                  key={msg.id}
                  message={msg}
                  onClick={() => openThread(msg.id)}
                />
              ))
            )}
          </div>

          <div className="mt-3 pt-2 border-t">
            <Button
              variant="outline"
              className="w-full text-sm"
              onClick={() => setShowComposer(true)}
            >
              Broadcast Message
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Expanded Global Messages Modal */}
      <GlobalMessagesModal
        open={showModal}
        onClose={() => setShowModal(false)}
        messages={messages}
        onSelectThread={(msg) => openThread(msg.id)}
        onBroadcast={() => {
          setShowModal(false);
          setShowComposer(true);
        }}
      />

      {/* Broadcast Thread Detail */}
      {selectedThread && (
        <BroadcastThread
          open={!!selectedThread}
          onClose={() => setSelectedThreadId(null)}
          message={selectedThread}
          onReply={(content, files) => {
            onReply?.(selectedThread.id, content, files);
          }}
        />
      )}

      {/* Broadcast Composer */}
      <BroadcastComposer
        open={showComposer}
        onClose={() => setShowComposer(false)}
        onSend={(content, type, files) => {
          onBroadcast?.(content, type, files);
          setShowComposer(false);
        }}
      />
    </>
  );
}
