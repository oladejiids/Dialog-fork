import { useState, useEffect, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MapPin, Users } from "lucide-react";
import type { TeamMember, Meeting, MeetingParticipant } from "./types";

type SpatialTab = "Presence" | "Meetings";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function MemberPin({
  member,
  mapWidth,
  mapHeight,
}: {
  member: TeamMember;
  mapWidth: number;
  mapHeight: number;
}) {
  if (member.latitude == null || member.longitude == null) return null;

  const x = ((member.longitude + 180) / 360) * mapWidth;
  const y = ((90 - member.latitude) / 180) * mapHeight;

  return (
    <div
      className="absolute z-10 group"
      style={{ left: x, top: y, transform: "translate(-50%, -100%)" }}
    >
      <div className="relative">
        <Avatar className="size-7 border-2 border-emerald-500 shadow-lg">
          <AvatarImage src={member.avatarUrl} alt={member.name} />
          <AvatarFallback className="text-[10px] bg-emerald-600 text-white">
            {getInitials(member.name)}
          </AvatarFallback>
        </Avatar>
        {member.isOnline && (
          <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 border border-background" />
        )}
      </div>
      <div className="hidden group-hover:block absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 rounded-lg bg-popover text-popover-foreground text-xs shadow-xl border whitespace-nowrap z-50">
        <div className="font-semibold">{member.name}</div>
        {member.location && (
          <div className="text-muted-foreground">{member.location}</div>
        )}
        {member.localTime && (
          <div className="text-muted-foreground">{member.localTime}</div>
        )}
        {member.sessionName && (
          <div className="mt-1 text-emerald-400 text-[10px]">
            {member.sessionName}
          </div>
        )}
      </div>
    </div>
  );
}

function PresenceView({ members }: { members: TeamMember[] }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ width: 600, height: 300 });

  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      setMapSize({ width, height });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const onlineCount = members.filter((m) => m.isOnline).length;
  const locations = new Set(members.map((m) => m.location).filter(Boolean));

  return (
    <div className="relative h-full flex flex-col">
      <div
        ref={mapRef}
        className="relative flex-1 min-h-0 bg-gradient-to-b from-slate-900/50 to-slate-800/30 rounded-lg overflow-hidden"
      >
        {/* Globe/Map background - using a CSS gradient sphere effect */}
        <div className="absolute inset-0 flex items-center justify-center opacity-20">
          <div className="w-[80%] aspect-square rounded-full bg-gradient-to-br from-blue-500/40 via-cyan-500/20 to-transparent border border-blue-500/10" />
        </div>
        {/* Grid lines for globe effect */}
        <svg
          className="absolute inset-0 w-full h-full opacity-10"
          viewBox="0 0 600 300"
          preserveAspectRatio="none"
        >
          {[...Array(7)].map((_, i) => (
            <line
              key={`h-${i}`}
              x1="0"
              y1={(i + 1) * (300 / 8)}
              x2="600"
              y2={(i + 1) * (300 / 8)}
              stroke="currentColor"
              strokeWidth="0.5"
            />
          ))}
          {[...Array(11)].map((_, i) => (
            <line
              key={`v-${i}`}
              x1={(i + 1) * (600 / 12)}
              y1="0"
              x2={(i + 1) * (600 / 12)}
              y2="300"
              stroke="currentColor"
              strokeWidth="0.5"
            />
          ))}
        </svg>
        {/* Member pins */}
        {members.map((member) => (
          <MemberPin
            key={member.id}
            member={member}
            mapWidth={mapSize.width}
            mapHeight={mapSize.height}
          />
        ))}
      </div>
      <div className="flex items-center justify-between mt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <MapPin className="size-3" />
          {locations.size} location{locations.size !== 1 ? "s" : ""} logged
        </span>
        <span className="flex items-center gap-1">
          <Users className="size-3" />
          {onlineCount} people online
        </span>
      </div>
    </div>
  );
}

function MeetingsView({ meetings }: { meetings: Meeting[] }) {
  const activeMeetings = meetings.filter((m) => m.isActive);

  if (activeMeetings.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        No active meetings right now
      </div>
    );
  }

  return (
    <div className="space-y-3 h-full overflow-y-auto scrollbar-hide">
      {activeMeetings.map((meeting) => (
        <div
          key={meeting.id}
          className="rounded-lg border bg-card/50 p-3 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">{meeting.title}</span>
            <span className="text-xs text-emerald-400 flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Live
            </span>
          </div>
          <div className="flex items-center gap-1">
            {meeting.participants.slice(0, 6).map((p: MeetingParticipant) => (
              <Avatar key={p.id} className="size-6 border border-border">
                <AvatarImage src={p.avatarUrl} alt={p.name} />
                <AvatarFallback className="text-[8px]">
                  {getInitials(p.name)}
                </AvatarFallback>
              </Avatar>
            ))}
            {meeting.participants.length > 6 && (
              <span className="text-xs text-muted-foreground ml-1">
                +{meeting.participants.length - 6}
              </span>
            )}
            <span className="text-xs text-muted-foreground ml-auto">
              {meeting.participants.length} participants
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function SpatialAwareness({
  members,
  meetings,
}: {
  members: TeamMember[];
  meetings: Meeting[];
}) {
  const [activeTab, setActiveTab] = useState<SpatialTab>("Presence");

  return (
    <Card className="h-full py-0 overflow-hidden">
      <CardContent className="p-4 h-full flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            Spatial awareness
          </h2>
          <div className="flex gap-1 rounded-lg bg-muted p-0.5">
            {(["Presence", "Meetings"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1 text-xs rounded-md transition-colors ${
                  activeTab === tab
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 min-h-0">
          {activeTab === "Presence" ? (
            <PresenceView members={members} />
          ) : (
            <MeetingsView meetings={meetings} />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
