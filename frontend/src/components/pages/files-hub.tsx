import { useEffect, useMemo, useState } from "react";
import { listFilesHub, type FileAsset } from "@/lib/files-api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AttachmentList } from "@/components/attachments/attachment-list";

export default function FilesHubPage() {
  const [items, setItems] = useState<FileAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [mime, setMime] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listFilesHub({
        q: search || undefined,
        mime: mime || undefined,
        limit: 200,
      });
      setItems(data.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load files");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => items, [items]);

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div>
        <h1 className="text-xl font-semibold">Files Hub</h1>
        <p className="text-sm text-muted-foreground">
          Recent files across comments, tasks, broadcasts, meetings, and specs.
        </p>
      </div>

      <div className="grid gap-2 md:grid-cols-[2fr_1fr_auto]">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search file name..."
        />
        <Input
          value={mime}
          onChange={(e) => setMime(e.target.value)}
          placeholder="MIME type filter (e.g. application/pdf)"
        />
        <Button onClick={() => void load()} disabled={loading}>
          {loading ? "Loading..." : "Apply"}
        </Button>
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <AttachmentList
        items={filtered}
        emptyText={loading ? "Loading files..." : "No files found."}
      />
    </div>
  );
}
