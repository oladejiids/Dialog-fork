import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { SpatialAwareness } from "./spatial-awareness";
import { OrgPulseBar } from "./org-pulse-bar";
import { TeamReflections } from "./team-reflections";
import { UpcomingMeetings } from "./upcoming-meetings";
import { GlobalMessageBoard } from "./global-message-board";
import { TasksSection } from "./tasks-section";
import { LiveActivities } from "./live-activities";
import type { BroadcastMessageType } from "./types";

// Mock data - to be replaced with API calls
import {
  mockMembers,
  mockMeetings,
  mockPulseStats,
  mockReflectionDays,
  mockMessages,
  mockTasks,
  mockActivities,
  mockProjects,
} from "./mock-data";

export default function HomeView() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedProject, setSelectedProject] = useState("all");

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

  const handleBroadcast = (content: string, type: BroadcastMessageType) => {
    // TODO: API call to create broadcast message
    console.log("Broadcast:", { content, type });
  };

  const handleReply = (messageId: string, content: string) => {
    // TODO: API call to reply to broadcast
    console.log("Reply:", { messageId, content });
  };

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 min-h-0 h-full overflow-hidden">
      {/* Top row: Spatial Awareness (left, wide) + Org Pulse + Team Reflections (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 shrink-0" style={{ height: "340px" }}>
        <div className="lg:col-span-2 min-h-0">
          <SpatialAwareness members={mockMembers} meetings={mockMeetings} />
        </div>
        <div className="flex flex-col gap-4 min-h-0">
          <OrgPulseBar
            stats={mockPulseStats}
            projects={mockProjects}
            selectedProject={selectedProject}
            onProjectChange={setSelectedProject}
          />
          <div className="flex-1 min-h-0">
            <TeamReflections days={mockReflectionDays} />
          </div>
        </div>
      </div>

      {/* Bottom row: Meetings + Tasks (left), Global Messages (center), Live Activities (right) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 flex-1 min-h-0">
        {/* Left column: Upcoming Meetings + Tasks */}
        <div className="flex flex-col gap-4 min-h-0 overflow-y-auto scrollbar-hide">
          <UpcomingMeetings meetings={mockMeetings} />
          <TasksSection tasks={mockTasks} />
        </div>

        {/* Center column: Global Message Board */}
        <div className="min-h-0 h-full">
          <GlobalMessageBoard
            messages={mockMessages}
            onBroadcast={handleBroadcast}
            onReply={handleReply}
          />
        </div>

        {/* Right column: Live Activities */}
        <div className="min-h-0 h-full">
          <LiveActivities activities={mockActivities} />
        </div>
      </div>
    </div>
  );
}
