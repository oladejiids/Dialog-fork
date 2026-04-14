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

function hasValidCoordinates(member: TeamMember): boolean {
  if (
    !Number.isFinite(member.latitude) ||
    !Number.isFinite(member.longitude)
  ) {
    return false;
  }
  const lat = member.latitude ?? 0;
  const lng = member.longitude ?? 0;
  // Backend returns 0,0 when no location is available; treat that as unknown.
  return !(Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001);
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

function useAutoRotate(
  mapRef: React.RefObject<MapRef | null>,
  speed = 0.3,
  enabled = true,
) {
  const isInteracting = useRef(false);
  const resumeTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const animationFrame = useRef<number>(undefined);

  useEffect(() => {
    if (!enabled) return;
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
  }, [mapRef, speed, enabled]);
}

function useMemberTour(
  mapRef: React.RefObject<MapRef | null>,
  members: TeamMember[],
  enabled: boolean,
) {
  const indexRef = useRef(0);
  const pauseUntilRef = useRef(0);

  useEffect(() => {
    indexRef.current = 0;
  }, [members]);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !enabled || members.length < 2) return;

    const pauseTour = () => {
      pauseUntilRef.current = Date.now() + 7000;
    };

    const timer = setInterval(() => {
      if (Date.now() < pauseUntilRef.current) return;
      const target = members[indexRef.current % members.length];
      indexRef.current += 1;
      if (!hasValidCoordinates(target)) return;
      map.easeTo({
        center: [target.longitude as number, target.latitude as number],
        zoom: Math.max(map.getZoom(), 2.2),
        duration: 1700,
        essential: true,
      });
    }, 5500);

    map.on("dragstart", pauseTour);
    map.on("touchstart", pauseTour);
    map.on("mousedown", pauseTour);
    map.on("wheel", pauseTour);

    return () => {
      clearInterval(timer);
      map.off("dragstart", pauseTour);
      map.off("touchstart", pauseTour);
      map.off("mousedown", pauseTour);
      map.off("wheel", pauseTour);
    };
  }, [enabled, members, mapRef]);
}

// --- Marker with activity-style hover card ---

function MemberMarker({ member }: { member: TeamMember }) {
  const [showPopup, setShowPopup] = useState(false);

  if (!hasValidCoordinates(member)) return null;

  const hasWorked = (member.totalWorkedSec ?? 0) > 0;
  const latitude = member.latitude as number;
  const longitude = member.longitude as number;

  return (
    <Marker
      longitude={longitude}
      latitude={latitude}
      anchor="bottom"
    >
      <div
        className="relative cursor-pointer p-1 -m-1"
        onMouseEnter={() => setShowPopup(true)}
        onMouseLeave={() => setShowPopup(false)}
        onClick={() => setShowPopup((prev) => !prev)}
      >
        <Avatar className="size-8 border-2 border-white/85 shadow-lg">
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
  isMobile,
}: {
  members: TeamMember[];
  mapRef: React.RefObject<MapRef | null>;
  isMobile: boolean;
}) {
  const [mapLoaded, setMapLoaded] = useState(false);
  const onMapLoad = useCallback(() => setMapLoaded(true), []);

  useAutoRotate(mapRef, isMobile ? 0.55 : 0.3, true);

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
    <div className="rounded-md border border-slate-600/55 bg-slate-950/55 backdrop-blur-sm px-2.5 py-2 max-w-[240px] shadow-sm">
      <div className="text-[12px] font-medium text-white truncate">
        {meeting.title} <span className="text-emerald-400">(Live)</span>
      </div>
      <div className="text-[11px] text-slate-200 mt-1">
        {meeting.participants.length} participants &middot; Started{" "}
        {timeAgo(meeting.scheduledAt)}
      </div>
      {meeting.meetingCode && (
        <div className="mt-1.5 flex justify-end">
          <button
            onClick={() => onJoin(meeting.meetingCode as string)}
            className="rounded border border-slate-500/70 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-100 hover:bg-slate-800 transition-colors"
          >
            Join call
          </button>
        </div>
      )}
    </div>
  );
}

// --- Presence sidebar content ---

function PresenceSidebar({
  locations,
  onlineCount,
  activeTodayCount,
}: {
  locations: number;
  onlineCount: number;
  activeTodayCount: number;
}) {
  const teammateLabel = activeTodayCount === 1 ? "teammate" : "teammates";
  const locationLabel = locations === 1 ? "location" : "locations";
  const onlineLabel = onlineCount === 1 ? "person" : "people";

  return (
    <div className="rounded-md border border-slate-600/55 bg-slate-950/55 backdrop-blur-sm px-2.5 py-2 max-w-[240px] shadow-sm">
      <div className="text-[13px] leading-none text-white font-medium">
        Presence &middot; Today
      </div>
      <div className="text-[11px] leading-tight text-slate-200 mt-1.5">
        {activeTodayCount} {teammateLabel} &middot; {locations} {locationLabel}
        <span className="text-slate-300"> &middot; </span>
        {onlineCount} {onlineLabel} online
      </div>
    </div>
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
  const activeLabel = activeMeetings.length === 1 ? "active" : "active";
  const participantLabel = totalParticipants === 1 ? "participant" : "participants";

  return (
    <div className="space-y-1.5 max-w-[240px]">
      <div className="rounded-md border border-slate-600/55 bg-slate-950/55 backdrop-blur-sm px-2.5 py-2 shadow-sm">
        <div className="text-[13px] leading-none text-white font-medium">
          Live meetings
        </div>
        <div className="text-[11px] leading-tight text-slate-200 mt-1.5">
          {activeMeetings.length} {activeLabel} &middot; {totalParticipants}{" "}
          {participantLabel}
        </div>
      </div>

      {current && <MeetingCard meeting={current} onJoin={onJoin} />}

      {activeMeetings.length > 1 && (
        <div className="rounded-md border border-slate-600/55 bg-slate-950/55 backdrop-blur-sm px-2 py-1.5 shadow-sm">
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() =>
                onSelectMeeting(
                  (currentIdx - 1 + activeMeetings.length) %
                    activeMeetings.length,
                )
              }
              className="p-0.5 text-slate-300 hover:text-white transition-colors"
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
                      : "size-1.5 bg-slate-500 hover:bg-slate-400"
                  }`}
                />
              ))}
            </div>
            <button
              onClick={() =>
                onSelectMeeting((currentIdx + 1) % activeMeetings.length)
              }
              className="p-0.5 text-slate-300 hover:text-white transition-colors"
            >
              <ChevronRight className="size-3" />
            </button>
          </div>
        </div>
      )}
    </div>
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
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" &&
      window.matchMedia("(max-width: 768px)").matches,
  );
  const mapRef = useRef<MapRef | null>(null);
  const manualFocusIndexRef = useRef(0);

  useEffect(() => {
    const mql = window.matchMedia("(max-width: 768px)");
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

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
  const mappableMembers = useMemo(
    () => displayMembers.filter(hasValidCoordinates),
    [displayMembers],
  );

  const onlineCount = members.filter((m) => m.isOnline).length;
  const locations = new Set(
    members.map((m) => m.location?.trim()).filter(Boolean),
  );

  useMemberTour(
    mapRef,
    mappableMembers,
    isMobile && activeTab === "Presence",
  );

  const handleJoinMeeting = (code: string) => {
    window.location.href = `/live-call/${code}`;
  };

  const focusNextMember = useCallback(() => {
    if (mappableMembers.length === 0) return;
    const target =
      mappableMembers[manualFocusIndexRef.current % mappableMembers.length];
    manualFocusIndexRef.current += 1;
    mapRef.current?.flyTo({
      center: [target.longitude as number, target.latitude as number],
      zoom: 2.4,
      duration: 1200,
      essential: true,
    });
  }, [mappableMembers]);

  // Reset selected meeting index when switching tabs or meetings change
  useEffect(() => {
    setSelectedMeetingIdx(0);
  }, [activeTab, activeMeetings.length]);

  return (
    <div className="h-full rounded-xl bg-slate-900 overflow-hidden">
      <div className="relative h-full">
        {/* Title overlay */}
        <h2 className="absolute top-3 left-3 sm:top-4 sm:left-5 z-10 text-sm font-semibold text-white">
          Spatial awareness
        </h2>

        {/* Globe fills entire card */}
        <div className="h-full rounded-lg overflow-hidden">
          <GlobeMap
            members={mappableMembers}
            mapRef={mapRef}
            isMobile={isMobile}
          />
        </div>

        {/* Right sidebar overlay with gradient fade */}
        <div className="absolute inset-x-0 top-0 h-auto md:inset-x-auto md:top-0 md:right-0 md:h-full md:w-56 z-10 flex flex-col items-stretch md:items-end justify-start md:justify-between gap-2 md:gap-3 p-3 pt-11 md:p-4 md:pt-4 pointer-events-none bg-gradient-to-b from-slate-950/42 via-transparent to-transparent md:bg-gradient-to-r md:from-transparent md:via-slate-900/55 md:to-slate-900/85">
          {/* Tab toggle */}
          <div className="pointer-events-auto space-y-1.5 self-start md:self-auto">
            <div className="flex gap-0 rounded-lg border border-slate-500/70 bg-slate-950/70 backdrop-blur-md overflow-hidden shadow-lg">
              {(["Presence", "Meetings"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-1.5 text-xs transition-colors ${
                    activeTab === tab
                      ? "bg-slate-100/20 text-white"
                      : "bg-transparent text-slate-200/80 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            {activeTab === "Presence" && isMobile && mappableMembers.length > 1 && (
              <button
                onClick={focusNextMember}
                className="rounded-md border border-slate-500/70 bg-slate-950/70 backdrop-blur-md px-2.5 py-1 text-[11px] text-slate-100 hover:bg-slate-800 transition-colors shadow-lg"
              >
                Focus next location
              </button>
            )}
          </div>

          {/* Tab-specific sidebar content */}
          <div className="pointer-events-auto self-start md:w-full">
            {activeTab === "Presence" ? (
              <PresenceSidebar
                locations={locations.size}
                onlineCount={onlineCount}
                activeTodayCount={members.length}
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
    </div>
  );
}
