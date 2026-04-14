import { useEffect, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { SpatialAwareness } from "./spatial-awareness";
import { OrgPulseBar } from "./org-pulse-bar";
import { TeamReflections } from "./team-reflections";
import { UpcomingMeetings } from "./upcoming-meetings";
import { GlobalMessageBoard } from "./global-message-board";
import { TasksSection } from "./tasks-section";
import { LiveActivities } from "./live-activities";
import type {
  BroadcastMessageType,
  TeamMember,
  Meeting,
  OrgPulseStats,
  ReflectionDay,
  BroadcastMessage,
  TaskItem,
  LiveActivity,
} from "./types";
import {
  fetchPresence,
  fetchPulse,
  fetchReflections,
  fetchHomeMeetings,
  fetchMyTasks,
  fetchActivities,
  fetchBroadcasts,
  fetchProjectList,
  createBroadcast,
  addBroadcastReply,
  fetchBroadcastThread,
} from "@/lib/home-api";
import { attachFilesToContext, type FileAsset } from "@/lib/files-api";

export default function HomeView() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedProject, setSelectedProject] = useState("all");

  // Data state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [pulseStats, setPulseStats] = useState<OrgPulseStats>({
    tasksCreated: 0,
    tasksCompleted: 0,
    activeMeetings: 0,
  });
  const [reflectionDays, setReflectionDays] = useState<ReflectionDay[]>([]);
  const [messages, setMessages] = useState<BroadcastMessage[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [activities, setActivities] = useState<LiveActivity[]>([]);
  const [projects, setProjects] = useState<{ slug: string; name: string }[]>(
    [],
  );

  // Auto-navigate to meeting if meeting code is in URL params
  useEffect(() => {
    const meetingCode = searchParams.get("meeting");
    if (meetingCode) {
      navigate(`/live-call/${meetingCode}`, { replace: true });
    }
  }, [searchParams, navigate]);

  // Set page title
  useEffect(() => {
    document.title = "Home - Ascents Dialog";
  }, []);

  // Initial data fetch — all sections load independently
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadAll() {
      const [
        presenceRes,
        meetingsRes,
        reflectionsRes,
        tasksRes,
        activitiesRes,
        broadcastsRes,
        projectsRes,
        pulseRes,
      ] = await Promise.allSettled([
        fetchPresence(signal),
        fetchHomeMeetings(signal),
        fetchReflections(28, signal),
        fetchMyTasks(signal),
        fetchActivities(30, signal),
        fetchBroadcasts(signal),
        fetchProjectList(signal),
        fetchPulse("all", signal),
      ]);

      if (presenceRes.status === "fulfilled") setMembers(presenceRes.value);
      if (meetingsRes.status === "fulfilled") setMeetings(meetingsRes.value);
      if (reflectionsRes.status === "fulfilled")
        setReflectionDays(reflectionsRes.value);
      if (tasksRes.status === "fulfilled") setTasks(tasksRes.value);
      if (activitiesRes.status === "fulfilled")
        setActivities(activitiesRes.value);
      if (broadcastsRes.status === "fulfilled")
        setMessages(broadcastsRes.value);
      if (projectsRes.status === "fulfilled") setProjects(projectsRes.value);
      if (pulseRes.status === "fulfilled") setPulseStats(pulseRes.value);
    }

    loadAll();
    return () => controller.abort();
  }, []);

  // Refresh pulse stats when project filter changes
  useEffect(() => {
    const controller = new AbortController();
    fetchPulse(selectedProject, controller.signal)
      .then(setPulseStats)
      .catch(() => {});
    return () => controller.abort();
  }, [selectedProject]);

  const handleBroadcast = useCallback(
    async (content: string, type: BroadcastMessageType, files: FileAsset[]) => {
      try {
        const newMsg = await createBroadcast(content, type);
        if (files.length > 0) {
          await attachFilesToContext({
            contextType: "broadcast",
            contextId: newMsg.id,
            fileIds: files.map((file) => file.id),
          });
        }
        setMessages((prev) => [newMsg, ...prev]);
      } catch (err) {
        console.error("Failed to create broadcast:", err);
      }
    },
    [],
  );

  const handleReply = useCallback(
    async (messageId: string, content: string, files: FileAsset[]) => {
      try {
        const reply = await addBroadcastReply(messageId, content);
        if (files.length > 0) {
          await attachFilesToContext({
            contextType: "broadcast_reply",
            contextId: reply.id,
            fileIds: files.map((file) => file.id),
          });
        }
        // Refresh the broadcast thread to get updated reply count + replies
        const updated = await fetchBroadcastThread(messageId);
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? updated : m)),
        );
      } catch (err) {
        console.error("Failed to reply:", err);
      }
    },
    [],
  );

  const handleOpenThread = useCallback(async (messageId: string) => {
    try {
      // Fetch full thread with replies so they're available immediately
      const full = await fetchBroadcastThread(messageId);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? full : m)),
      );
    } catch (err) {
      console.error("Failed to load thread:", err);
    }
  }, []);

  return (
    <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 min-h-0 h-full overflow-y-auto overflow-x-hidden">
      {/* Top row: Spatial Awareness (left, wide) + Org Pulse + Team Reflections (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 shrink-0 xl:h-[340px]">
        <div className="xl:col-span-2 min-h-[260px] sm:min-h-[320px] xl:min-h-0">
          <SpatialAwareness members={members} meetings={meetings} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-4 min-h-0">
          <OrgPulseBar
            stats={pulseStats}
            projects={projects}
            selectedProject={selectedProject}
            onProjectChange={setSelectedProject}
          />
          <div className="min-h-[150px] xl:min-h-0 xl:flex-1">
            <TeamReflections days={reflectionDays} />
          </div>
        </div>
      </div>

      {/* Bottom row: Meetings + Tasks (left), Global Messages (center), Live Activities (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pb-2 lg:flex-1 lg:min-h-0">
        {/* Left column: Upcoming Meetings + Tasks */}
        <div className="flex flex-col gap-4 min-h-0 lg:overflow-y-auto scrollbar-hide">
          <UpcomingMeetings meetings={meetings} />
          <TasksSection tasks={tasks} />
        </div>

        {/* Center column: Global Message Board */}
        <div className="min-h-[140px] lg:min-h-0 lg:h-full">
          <GlobalMessageBoard
            messages={messages}
            onBroadcast={handleBroadcast}
            onReply={handleReply}
            onOpenThread={handleOpenThread}
          />
        </div>

        {/* Right column: Live Activities */}
        <div className="min-h-[180px] lg:min-h-0 lg:h-full">
          <LiveActivities activities={activities} />
        </div>
      </div>
    </div>
  );
}
