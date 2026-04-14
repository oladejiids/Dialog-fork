import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Paperclip, Loader2 } from "lucide-react";
import {
  MAX_ATTACHMENTS_PER_ACTION,
  MAX_ATTACHMENT_SIZE_BYTES,
  uploadFileAsset,
  type FileAsset,
} from "@/lib/files-api";
import { AttachmentList } from "@/components/attachments/attachment-list";

export function AttachmentPicker({
  value,
  onChange,
  projectSlug,
  disabled,
}: {
  value: FileAsset[];
  onChange: (next: FileAsset[]) => void;
  projectSlug?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const removeOne = (fileId: string) => {
    onChange(value.filter((item) => item.id !== fileId));
  };

  const handlePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const selected = Array.from(files);
    const nextCount = value.length + selected.length;
    if (nextCount > MAX_ATTACHMENTS_PER_ACTION) {
      setError(`You can attach up to ${MAX_ATTACHMENTS_PER_ACTION} files.`);
      return;
    }
    for (const file of selected) {
      if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
        setError(`"${file.name}" exceeds 25MB.`);
        return;
      }
    }

    setError(null);
    setUploading(true);
    try {
      const uploaded: FileAsset[] = [];
      for (const file of selected) {
        const item = await uploadFileAsset({ file, projectSlug });
        uploaded.push(item);
      }
      onChange([...value, ...uploaded]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to upload files.");
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          multiple
          onChange={(e) => void handlePick(e.target.files)}
          disabled={disabled || uploading}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Paperclip className="size-3.5" />
          )}
          Attach files
        </Button>
        <span className="text-xs text-muted-foreground">
          Max 5 files, 25MB each
        </span>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <AttachmentList
        items={value}
        compact
        emptyText="No files selected."
        onRemove={removeOne}
      />
    </div>
  );
}
