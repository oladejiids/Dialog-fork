import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { apiUrl } from "@/lib/api";
import {
  confirmProjectVerticalState,
  fetchProjectMembers,
  fetchProjectProgressSnapshots,
  listProjectVerticalStateHistory,
} from "@/lib/tasks-api";
import type {
  ProjectMember,
  ProjectProgressSnapshot,
  ProjectVerticalStateHistoryEntry,
} from "@/types/tasks";
import { Button } from "@/components/ui/button";
import { VerticalStateCards } from "@/components/tasks/vertical-state-cards";
import { VerticalStateHistory } from "@/components/tasks/vertical-state-history";

type HistoryState = {
  items: ProjectVerticalStateHistoryEntry[];
  total: number;
  loading: boolean;
};

export default function ProjectPmStatePage() {
  useRequireAuth();
  const { slug } = useParams<{ slug: string }>();

  const [loading, setLoading] = useState(true);
  const [projectName, setProjectName] = useState("");
  const [snapshot, setSnapshot] = useState<ProjectProgressSnapshot | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [history, setHistory] = useState<HistoryState>({
    items: [],
    total: 0,
    loading: false,
  });

  const loadHistory = useCallback(async () => {
    if (!slug) return;
    setHistory((prev) => ({ ...prev, loading: true }));
    try {
      const payload = await listProjectVerticalStateHistory(slug, { limit: 50 });
      setHistory({
        items: payload.items || [],
        total: payload.total ?? (payload.items || []).length,
        loading: false,
      });
    } catch (err) {
      console.warn("Failed to load PM state history", err);
      setHistory((prev) => ({ ...prev, loading: false }));
    }
  }, [slug]);

  const loadPage = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const [projectRes, snapshotRes, membersRes, historyRes] = await Promise.all([
        fetch(apiUrl(`projects/${slug}`), { credentials: "include" }),
        fetchProjectProgressSnapshots([slug]),
        fetchProjectMembers(slug),
        listProjectVerticalStateHistory(slug, { limit: 50 }),
      ]);

      if (projectRes.ok) {
        const project = await projectRes.json();
        setProjectName(project?.name || slug);
      } else {
        setProjectName(slug);
      }

      setSnapshot(snapshotRes.items?.[0] || null);
      setMembers(membersRes || []);
      setHistory({
        items: historyRes.items || [],
        total: historyRes.total ?? (historyRes.items || []).length,
        loading: false,
      });
    } catch (err: any) {
      toast.error(err?.message || "Failed to load PM state");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const memberNameById = useMemo(
    () =>
      Object.fromEntries(
        members.map((member) => [
          member.userId,
          member.name ||
            member.userName ||
            member.email ||
            member.userEmail ||
            member.userId,
        ]),
      ),
    [members],
  );

  const handleConfirmVerticalState = useCallback(
    async (args: {
      projectSlug: string;
      vertical: string;
      state?: string;
      nextAction?: string;
      blockerNote?: string;
      clearConfirmation?: boolean;
    }) => {
      await confirmProjectVerticalState(args.projectSlug, {
        vertical: args.vertical,
        state: args.state,
        nextAction: args.nextAction,
        blockerNote: args.blockerNote,
        clearConfirmation: args.clearConfirmation,
      });
      const updated = await fetchProjectProgressSnapshots([args.projectSlug]);
      setSnapshot(updated.items?.[0] || null);
      await loadHistory();
    },
    [loadHistory],
  );

  if (!slug) {
    return (
      <div className="flex-1 p-6">
        <p className="text-sm text-muted-foreground">Missing project slug.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-[#050505] text-slate-200">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-[#9ca3af]">
              Project Workstream State
            </p>
            <h1 className="text-lg font-semibold">{projectName || slug}</h1>
          </div>
          <Button
            asChild
            variant="outline"
            className="border-[#404040] bg-transparent text-slate-200"
          >
            <Link to="/tasks">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Tasks
            </Link>
          </Button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#404040] bg-[#111111] p-6">
            <div className="flex items-center gap-2 text-sm text-[#9ca3af]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading PM state...
            </div>
          </div>
        ) : (
          <>
            <VerticalStateCards
              projectSlug={slug}
              states={snapshot?.verticalStates || []}
              onConfirm={handleConfirmVerticalState}
              showEmptyState
            />
            <VerticalStateHistory
              items={history.items}
              total={history.total}
              loading={history.loading}
              memberNameById={memberNameById}
              onRefresh={() => {
                void loadHistory();
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
