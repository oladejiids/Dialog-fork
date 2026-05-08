import { useState, useRef, useEffect } from "react";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import { ChevronDown, X, ListTodo, CalendarDays, Paperclip } from "lucide-react";
import type { BroadcastMessageType } from "./types";
import type { FileAsset } from "@/lib/files-api";
import { AttachmentPicker } from "@/components/attachments/attachment-picker";
import { TimeInsertPopover } from "@/components/time/time-insert-popover";

const messageTypes: BroadcastMessageType[] = [
  "Decision",
  "Request",
  "Idea",
  "Question",
];

type LinkContext = "Task" | "Meeting" | "None";

export function BroadcastComposer({
  open,
  onClose,
  onSend,
}: {
  open: boolean;
  onClose: () => void;
  onSend: (
    content: string,
    type: BroadcastMessageType,
    files: FileAsset[],
  ) => void;
}) {
  const [content, setContent] = useState("");
  const [type, setType] = useState<BroadcastMessageType | null>(null);
  const [linkContext, setLinkContext] = useState<LinkContext>("None");
  const [showTypeDropdown, setShowTypeDropdown] = useState(false);
  const [attachments, setAttachments] = useState<FileAsset[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => textareaRef.current?.focus(), 100);
    }
  }, [open]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowTypeDropdown(false);
      }
    }
    if (showTypeDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showTypeDropdown]);

  const handleSubmit = () => {
    if (!content.trim()) return;
    onSend(content.trim(), type ?? "Idea", attachments);
    setContent("");
    setType(null);
    setLinkContext("None");
    setAttachments([]);
  };

  const handleClose = () => {
    onClose();
    setContent("");
    setType(null);
    setLinkContext("None");
    setAttachments([]);
  };

  const handleInsertTimeToken = (token: string) => {
    const insertion = `${token} `;
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => `${prev}${insertion}`);
      return;
    }

    const start = textarea.selectionStart ?? content.length;
    const end = textarea.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${insertion}${content.slice(end)}`;
    setContent(next);

    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + insertion.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) handleClose();
      }}
    >
      <DialogContent className="w-[720px] h-[600px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] p-0 gap-0 flex flex-col bg-[#0c0c0c] border-[#222] text-white rounded-2xl overflow-hidden [&>button]:hidden">
        {/* Header */}
        <div className="flex items-center gap-2 px-5 py-3.5">
          {/* Type selector dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setShowTypeDropdown(!showTypeDropdown)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#333] bg-[#1a1a1a] text-xs text-[#999] hover:border-[#444] transition-colors"
            >
              {type ?? "Select type"}
              <ChevronDown className="size-3" />
            </button>
            {showTypeDropdown && (
              <div className="absolute top-full left-0 mt-1 py-1 rounded-lg bg-[#1a1a1a] border border-[#2a2a2a] shadow-xl z-50 min-w-[120px]">
                {messageTypes.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setType(t);
                      setShowTypeDropdown(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-[#252525] transition-colors ${
                      type === t ? "text-white" : "text-[#888]"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>

          <span className="text-[#555] text-sm">&rsaquo;</span>
          <span className="text-sm text-[#e0e0e0]">Broadcast message</span>

          <button
            onClick={handleClose}
            className="ml-auto p-1 rounded hover:bg-[#1a1a1a] transition-colors text-[#666] hover:text-[#aaa]"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Textarea */}
        <div className="px-5 py-4 flex-1 min-h-0">
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Add message content"
            className="w-full h-full bg-transparent text-sm text-white placeholder:text-[#555] outline-none resize-none"
          />
        </div>

        {/* Link context */}
        <div className="px-5 pb-4 flex items-center gap-2">
          <span className="text-sm font-medium text-[#999]">Link context:</span>
          {(["Task", "Meeting", "None"] as const).map((ctx) => (
            <button
              key={ctx}
              onClick={() => setLinkContext(ctx)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                linkContext === ctx
                  ? "border-[#444] bg-[#1a1a1a] text-[#ddd]"
                  : "border-[#2a2a2a] text-[#777] hover:text-[#aaa] hover:border-[#3a3a3a]"
              }`}
            >
              {ctx === "Task" && <ListTodo className="size-3" />}
              {ctx === "Meeting" && <CalendarDays className="size-3" />}
              {ctx}
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#1a1a1a] space-y-3">
          <AttachmentPicker
            value={attachments}
            onChange={setAttachments}
            disabled={!open}
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <button className="p-1.5 rounded hover:bg-[#1a1a1a] transition-colors text-[#666] hover:text-[#aaa]">
                <Paperclip className="size-4" />
              </button>
              <TimeInsertPopover
                onInsert={handleInsertTimeToken}
                buttonClassName="text-[#666] hover:text-[#aaa]"
                contentClassName="bg-[#0f0f0f] border-[#272727]"
              />
            </div>
            <button
              onClick={handleSubmit}
              disabled={!content.trim()}
              className="px-4 py-1.5 rounded-lg bg-white text-[#111] text-xs font-medium hover:bg-[#eee] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              Share as {type?.toLowerCase() ?? "selected type"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
