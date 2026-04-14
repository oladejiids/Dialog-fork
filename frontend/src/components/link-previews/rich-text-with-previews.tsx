import type { ReactNode } from "react";
import { LinkPreviewCard } from "@/components/link-previews/link-preview-card";
import { linkPreviewsEnabled, mergeLinkPreviews } from "@/lib/link-previews";
import type { LinkPreview } from "@/types/link-previews";

interface RichTextWithPreviewsProps {
  text?: string;
  linkPreviews?: LinkPreview[];
  className?: string;
  textClassName?: string;
  previewClassName?: string;
  renderText?: () => ReactNode;
}

export function RichTextWithPreviews({
  text,
  linkPreviews,
  className,
  textClassName,
  previewClassName,
  renderText,
}: RichTextWithPreviewsProps) {
  const previews = linkPreviewsEnabled()
    ? mergeLinkPreviews(linkPreviews ?? [], 3)
    : [];

  return (
    <div className={className}>
      {renderText ? (
        renderText()
      ) : (
        <div className={textClassName}>{text ?? ""}</div>
      )}
      {previews.length > 0 && (
        <div className={previewClassName ?? "mt-2 space-y-2"}>
          {previews.map((preview) => (
            <LinkPreviewCard
              key={preview.normalizedUrl || preview.url}
              preview={preview}
            />
          ))}
        </div>
      )}
    </div>
  );
}
