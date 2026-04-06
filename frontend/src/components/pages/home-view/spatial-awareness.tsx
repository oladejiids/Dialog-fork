import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Map, { Marker, type MapRef } from "react-map-gl/mapbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { TeamMember, Meeting } from "./types";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;

type SpatialTab = "Presence" | "Meetings";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function timeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// --- Auto-rotate hook ---

function useAutoRotate(mapRef: React.RefObject<MapRef | null>, speed = 0.3) {
  const isInteracting = useRef(false);
  const resumeTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const animationFrame = useRef<number>(undefined);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;

    const onInteractionStart = () => {
      isInteracting.current = true;
      if (resumeTimeout.current) clearTimeout(resumeTimeout.current);
      if (animationFrame.current) cancelAnimationFrame(animationFrame.current);
    };

    const onInteractionEnd = () => {
      resumeTimeout.current = setTimeout(() => {
        isInteracting.current = false;
        rotate();
      }, 3000);
    };

    function rotate() {
      if (isInteracting.current || !map) return;
      const center = map.getCenter();
      center.lng += speed * 0.01;
      map.setCenter(center);
      animationFrame.current = requestAnimationFrame(rotate);
    }

    map.on("mousedown", onInteractionStart);
    map.on("touchstart", onInteractionStart);
    map.on("wheel", onInteractionStart);
    map.on("mouseup", onInteractionEnd);
    map.on("touchend", onInteractionEnd);
    map.on("dragend", onInteractionEnd);

    const startTimer = setTimeout(() => rotate(), 1000);

    return () => {
      clearTimeout(startTimer);
      if (animationFrame.current) cancelAnimationFrame(animationFrame.current);
      if (resumeTimeout.current) clearTimeout(resumeTimeout.current);
      map.off("mousedown", onInteractionStart);
      map.off("touchstart", onInteractionStart);
      map.off("wheel", onInteractionStart);
      map.off("mouseup", onInteractionEnd);
      map.off("touchend", onInteractionEnd);
      map.off("dragend", onInteractionEnd);
    };
  }, [mapRef, speed]);
}

// --- Marker with activity-style hover card ---

function MemberMarker({ member }: { member: TeamMember }) {
  const [showPopup, setShowPopup] = useState(false);

  if (member.latitude == null || member.longitude == null) return null;

  const hasWorked = (member.totalWorkedSec ?? 0) > 0;

  return (
    <Marker
      longitude={member.longitude}
      latitude={member.latitude}
      anchor="bottom"
    >
      <div
        className="relative cursor-pointer"
        onMouseEnter={() => setShowPopup(true)}
        onMouseLeave={() => setShowPopup(false)}
      >
        <Avatar className="size-7 border-2 border-white/80 shadow-lg">
          <AvatarImage src={member.avatarUrl} alt={member.name} />
          <AvatarFallback className="text-[10px] bg-slate-600 text-white">
            {getInitials(member.name)}
          </AvatarFallback>
        </Avatar>
        {member.isOnline && (
          <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 border-2 border-white" />
        )}

        {showPopup && (
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 rounded-xl bg-[#1e1e1e] text-white text-xs shadow-2xl border border-white/10 whitespace-nowrap z-50 pointer-events-none p-3 min-w-[180px]">
            <div className="font-medium text-sm">{member.name}</div>
            {member.location && (
              <div className="text-[#888] mt-0.5">
                {member.location}
                {member.localTime && (
                  <span className="ml-2">{member.localTime}</span>
                )}
              </div>
            )}
            {(member.totalWorkedSec != null || member.sessions != null) && (
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-white/10">
                <div
                  className={`size-1.5 rounded-full ${hasWorked ? "bg-[#22c55e]" : "bg-[#ef4444]"}`}
                />
                <span
                  className={`text-xs font-medium ${hasWorked ? "text-[#22c55e]" : "text-[#ef4444]"}`}
                >
                  {formatDuration(member.totalWorkedSec ?? 0)} /{" "}
                  {member.sessions ?? 0} Session
                  {(member.sessions ?? 0) !== 1 ? "s" : ""}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Marker>
  );
}

// --- Shared Globe ---

function GlobeMap({
  members,
  mapRef,
}: {
  members: TeamMember[];
  mapRef: React.RefObject<MapRef | null>;
}) {
  const [mapLoaded, setMapLoaded] = useState(false);
  const onMapLoad = useCallback(() => setMapLoaded(true), []);

  useAutoRotate(mapRef, 0.3);

  if (!MAPBOX_TOKEN) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-slate-500">
        Map unavailable — Mapbox token not configured
      </div>
    );
  }

  return (
    <Map
      ref={mapRef}
      mapboxAccessToken={MAPBOX_TOKEN}
      initialViewState={{
        longitude: 20,
        latitude: 25,
        zoom: 1.5,
      }}
      projection={{ name: "globe" }}
      mapStyle="mapbox://styles/mapbox/outdoors-v12"
      style={{ width: "100%", height: "100%" }}
      fog={{
        color: "rgb(186, 210, 235)",
        "high-color": "rgb(36, 92, 223)",
        "horizon-blend": 0.02,
        "space-color": "rgb(17, 24, 39)",
        "star-intensity": 0.6,
      }}
      attributionControl={false}
      onLoad={onMapLoad}
    >
      {mapLoaded &&
        members.map((member) => (
          <MemberMarker key={member.id} member={member} />
        ))}
    </Map>
  );
}

// --- Meeting card widget ---

function MeetingCard({
  meeting,
  onJoin,
}: {
  meeting: Meeting;
  onJoin: (code: string) => void;
}) {
  return (
    <div className="rounded-xl bg-[#1e1e1e]/90 border border-white/10 p-3 backdrop-blur-sm">
      <div className="text-xs font-medium text-white">
        {meeting.title}{" "}
        <span className="text-emerald-400">(Live)</span>
      </div>
      <div className="text-[11px] text-[#888] mt-0.5">
        {meeting.participants.length} participants &middot; Started{" "}
        {timeAgo(meeting.scheduledAt)}
      </div>
      <button
        onClick={() => meeting.meetingCode && onJoin(meeting.meetingCode)}
        className="mt-2 w-full py-1.5 rounded-lg bg-white text-[#111] text-xs font-medium hover:bg-[#eee] transition-colors"
      >
        Join call
      </button>
    </div>
  );
}

// --- Presence sidebar content ---

function PresenceSidebar({
  locations,
  onlineCount,
}: {
  locations: number;
  onlineCount: number;
}) {
  return (
    <>
      <div className="flex flex-col items-end gap-1 text-right">
        <span className="text-[11px] text-slate-500">View</span>
        <span className="text-xs text-slate-300">Presence &middot; Today</span>
        <span className="text-[11px] text-slate-500 mt-2">Active regions</span>
      </div>
      <div className="text-xs text-slate-400 text-right">
        {locations} locations &middot; {onlineCount} people online
      </div>
    </>
  );
}

// --- Meetings sidebar content ---

function MeetingsSidebar({
  activeMeetings,
  currentIdx,
  onSelectMeeting,
  onJoin,
}: {
  activeMeetings: Meeting[];
  currentIdx: number;
  onSelectMeeting: (idx: number) => void;
  onJoin: (code: string) => void;
}) {
  const totalParticipants = activeMeetings.reduce(
    (sum, m) => sum + m.participants.length,
    0,
  );

  const current = activeMeetings[currentIdx];

  return (
    <>
      <div className="flex flex-col items-end gap-1 text-right">
        <span className="text-[11px] text-slate-500">Live meetings</span>
        <span className="text-xs text-white font-medium">
          {activeMeetings.length} active &middot; {totalParticipants}{" "}
          participants
        </span>
      </div>

      <div className="w-full space-y-2">
        {current && <MeetingCard meeting={current} onJoin={onJoin} />}

        {activeMeetings.length > 1 && (
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() =>
                onSelectMeeting(
                  (currentIdx - 1 + activeMeetings.length) %
                    activeMeetings.length,
                )
              }
              className="p-0.5 text-slate-500 hover:text-white transition-colors"
            >
              <ChevronLeft className="size-3" />
            </button>
            <div className="flex gap-1">
              {activeMeetings.map((_, i) => (
                <button
                  key={i}
                  onClick={() => onSelectMeeting(i)}
                  className={`rounded-full transition-all ${
                    i === currentIdx
                      ? "w-4 h-1.5 bg-white"
                      : "size-1.5 bg-slate-600 hover:bg-slate-500"
                  }`}
                />
              ))}
            </div>
            <button
              onClick={() =>
                onSelectMeeting((currentIdx + 1) % activeMeetings.length)
              }
              className="p-0.5 text-slate-500 hover:text-white transition-colors"
            >
              <ChevronRight className="size-3" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

// --- Main export ---

export function SpatialAwareness({
  members,
  meetings,
}: {
  members: TeamMember[];
  meetings: Meeting[];
}) {
  const [activeTab, setActiveTab] = useState<SpatialTab>("Presence");
  const [selectedMeetingIdx, setSelectedMeetingIdx] = useState(0);
  const mapRef = useRef<MapRef | null>(null);

  const activeMeetings = useMemo(
    () => meetings.filter((m) => m.isActive),
    [meetings],
  );

  // For meetings tab: resolve selected meeting's participant IDs to members
  const selectedMeeting = activeMeetings[selectedMeetingIdx];

  const meetingMembers = useMemo(() => {
    if (!selectedMeeting) return [];
    const ids = new Set(selectedMeeting.participants.map((p) => p.id));
    return members.filter((m) => ids.has(m.id));
  }, [members, selectedMeeting]);

  const displayMembers = activeTab === "Presence" ? members : meetingMembers;

  const onlineCount = members.filter((m) => m.isOnline).length;
  const locations = new Set(members.map((m) => m.location).filter(Boolean));

  const handleJoinMeeting = (code: string) => {
    window.location.href = `/live-call/${code}`;
  };

  // Reset selected meeting index when switching tabs or meetings change
  useEffect(() => {
    setSelectedMeetingIdx(0);
  }, [activeTab, activeMeetings.length]);

  return (
    <div className="h-full rounded-xl bg-slate-900 overflow-hidden">
      <div className="relative h-full">
        {/* Title overlay */}
        <h2 className="absolute top-4 left-5 z-10 text-sm font-semibold text-white">
          Spatial awareness
        </h2>

        {/* Globe fills entire card */}
        <div className="h-full rounded-lg overflow-hidden">
          <GlobeMap members={displayMembers} mapRef={mapRef} />
        </div>

        {/* Right sidebar overlay with gradient fade */}
        <div
          className="absolute top-0 right-0 h-full w-52 z-10 flex flex-col items-end justify-between p-4"
          style={{
            background:
              "linear-gradient(to right, transparent 0%, rgb(15 23 42 / 0.6) 30%, rgb(15 23 42 / 0.95) 70%, rgb(15 23 42) 100%)",
          }}
        >
          {/* Tab toggle */}
          <div className="flex gap-0 rounded-lg border border-slate-700 overflow-hidden">
            {(["Presence", "Meetings"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 text-xs transition-colors ${
                  activeTab === tab
                    ? "bg-slate-700 text-white"
                    : "bg-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Tab-specific sidebar content */}
          {activeTab === "Presence" ? (
            <PresenceSidebar
              locations={locations.size}
              onlineCount={onlineCount}
            />
          ) : (
            <MeetingsSidebar
              activeMeetings={activeMeetings}
              currentIdx={selectedMeetingIdx}
              onSelectMeeting={setSelectedMeetingIdx}
              onJoin={handleJoinMeeting}
            />
          )}
        </div>
      </div>
    </div>
  );
}
