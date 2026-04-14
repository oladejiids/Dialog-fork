import type { LinkPreview } from "@/types/link-previews";

function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
}

export function LinkPreviewCard({ preview }: { preview: LinkPreview }) {
  const title = preview.title || preview.siteName || getDomain(preview.url);
  const description = preview.description || preview.siteName || preview.provider;
  const domain = preview.siteName || getDomain(preview.url);
  const thumbnail = preview.thumbnailUrl;
  const favicon = preview.faviconUrl;

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      className="block overflow-hidden rounded-md border border-border/60 bg-card/60 transition-colors hover:bg-muted/40"
    >
      <div className="flex">
        {thumbnail && (
          <div className="h-16 w-24 shrink-0 overflow-hidden border-r border-border/60 bg-muted/30">
            <img
              src={thumbnail}
              alt={title}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          </div>
        )}
        <div className="min-w-0 flex-1 px-2.5 py-2">
          <div className="line-clamp-1 text-xs font-medium text-foreground">
            {title}
          </div>
          {description && (
            <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
              {description}
            </div>
          )}
          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            {favicon && (
              <img
                src={favicon}
                alt=""
                className="h-3 w-3 shrink-0 rounded-sm"
                loading="lazy"
              />
            )}
            <span className="truncate">{domain}</span>
          </div>
        </div>
      </div>
    </a>
  );
}

