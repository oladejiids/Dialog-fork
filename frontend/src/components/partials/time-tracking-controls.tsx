import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Target,
  Pause,
  Play,
  X,
  Sun,
  ChevronDown,
  Plus,
  Search,
  LayoutGrid,
  Lock,
  PauseCircle,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  timeTrackingApi,
  type Session,
  type DayStats,
} from "@/lib/api/time-tracking";
import { fetchTasks, fetchProjects } from "@/lib/tasks-api";
import type { ApiTask, ProjectOption } from "@/types/tasks";
import { format } from "date-fns";
import { ReflectSessionPopover } from "@/components/partials/reflect-session-popover";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";

// Fix Leaflet marker icon issue
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerIconRetina from "leaflet/dist/images/marker-icon-2x.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { cn } from "@/lib/utils";

const DefaultIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function TimeTrackingControls() {
  const [stats, setStats] = useState<DayStats | null>(null);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [lastSession, setLastSession] = useState<Session | null>(null);
  const [daySessions, setDaySessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [_, setWiping] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [showReflection, setShowReflection] = useState<Session | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [showTimeTrackingControls, setShowTimeTrackingControls] =
    useState(false);

  const localDate = format(new Date(), "yyyy-MM-dd");

  const fetchStats = async () => {
    try {
      const data = await timeTrackingApi.getDayStats(localDate);
      if (data) {
        setStats(data.stats);
        setDaySessions(data.sessions);
        const active = data.sessions.find(
          (s) => s.status === "active" || s.status === "paused",
        );
        setActiveSession(active || null);

        // Find the most recent ended session
        const endedSessions = data.sessions
          .filter((s) => s.status === "ended")
          .sort(
            (a, b) =>
              new Date(b.startTime).getTime() - new Date(a.startTime).getTime(),
          );
        setLastSession(endedSessions[0] || null);

        // Handle pending reflections - auto prompt if no active session
        if (!active && data.pendingReflections?.length > 0) {
          setShowReflection(data.pendingReflections[0]);
        } else {
          setShowReflection(null);
        }
      }
    } catch (error) {
      console.error("Failed to fetch day stats:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  useEffect(() => {
    if (activeSession?.status === "active") {
      const lastActiveAt = new Date(activeSession.lastActiveAt).getTime();
      const totalAccumulated = activeSession.totalDurationSeconds * 1000;

      const updateElapsed = () => {
        const now = Date.now();
        setElapsed(
          Math.floor((totalAccumulated + (now - lastActiveAt)) / 1000),
        );
      };

      updateElapsed();
      timerRef.current = setInterval(updateElapsed, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      if (activeSession?.status === "paused") {
        setElapsed(activeSession.totalDurationSeconds);
      } else {
        setElapsed(0);
      }
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [activeSession]);

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${hrs} : ${mins.toString().padStart(2, "0")} : ${secs
      .toString()
      .padStart(2, "0")}`;
  };

  const handleStartDay = async () => {
    try {
      const data = await timeTrackingApi.startDay(localDate);
      setStats(data);
    } catch (error) {
      console.error("Failed to start day:", error);
    }
  };

  const handleWipe = async () => {
    if (
      !confirm(
        "Are you sure you want to WIPE all your activity for today? This cannot be undone.",
      )
    )
      return;
    setWiping(true);
    try {
      await timeTrackingApi.wipeDayActivity(localDate);
      await fetchStats();
      setActiveSession(null);
      setStats(null);
      setDaySessions([]);
    } catch (error) {
      console.error("Failed to wipe activity:", error);
    } finally {
      setWiping(false);
    }
  };

  if (loading) return null;

  const getButtonLabel = () => {
    if (activeSession) return formatTime(elapsed);
    if (!stats) return "Start my day";
    return `Start session ${stats.totalSessions + 1}`;
  };

  const handlePauseResume = async () => {
    if (!activeSession) return;
    try {
      if (activeSession.status === "active") {
        await timeTrackingApi.pauseSession(activeSession.id);
      } else {
        await timeTrackingApi.resumeSession(activeSession.id);
      }
      await fetchStats();
    } catch (error) {
      console.error("Failed to toggle pause:", error);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Popover
        open={showTimeTrackingControls}
        onOpenChange={setShowTimeTrackingControls}
      >
        <PopoverTrigger asChild>
          <Button
            variant="default"
            size="default"
            className="h-9 px-3 rounded-lg bg-white border-muted shadow-sm hover:bg-white flex items-center gap-2 transition-all cursor-pointer"
            onClick={!stats ? handleStartDay : undefined}
          >
            <Target className="size-[14px] text-black" />
            <span className="text-sm tracking-tight text-black">
              {getButtonLabel()}
            </span>
            {activeSession && (
              <div
                className={`ml-2 flex items-center justify-center size-7 rounded-full border-2 transition-colors ${
                  activeSession.status === "active"
                    ? "border-red-500 hover:bg-red-50"
                    : "border-green-500 hover:bg-green-50"
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePauseResume();
                }}
              >
                {activeSession.status === "active" ? (
                  <Pause className="size-3 text-red-500 fill-red-500" />
                ) : (
                  <Play className="size-3 text-green-500 fill-green-500 ml-0.5" />
                )}
              </div>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className={cn(
            "w-[512px] p-0 bg-[#0A0A0A] border-[#1f1f23] rounded-2xl shadow-2xl mt-2",
            showReflection && "max-h-[calc(100vh-100px)] overflow-y-auto",
          )}
          align="end"
        >
          {showReflection ? (
            <ReflectSessionPopover
              session={showReflection}
              onComplete={(takeBreak) => {
                setShowReflection(null);
                fetchStats();
                if (takeBreak) setShowTimeTrackingControls(false);
              }}
            />
          ) : activeSession ? (
            <ActiveSessionView
              session={activeSession}
              onEnd={(s) => setShowReflection(s)}
              onPauseResume={handlePauseResume}
              elapsed={elapsed}
              formatTime={formatTime}
              onUpdate={async () => {
                await fetchStats();
              }}
              stats={stats}
              daySessions={daySessions}
              onWipe={handleWipe}
            />
          ) : (
            <StartSessionView
              stats={stats}
              onStart={fetchStats}
              localDate={localDate}
              handleStartDay={handleStartDay}
              lastSession={lastSession}
              onWipe={handleWipe}
              disableNewSession={showReflection !== null}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function StartSessionView({
  stats,
  onStart,
  localDate,
  handleStartDay,
  lastSession,
  onWipe,
  disableNewSession,
}: {
  stats: DayStats | null;
  onStart: () => Promise<void>;
  localDate: string;
  handleStartDay: () => Promise<void>;
  lastSession: Session | null;
  onWipe: () => Promise<void>;
  disableNewSession?: boolean;
}) {
  const [view, setView] = useState<"default" | "map">("default");
  const [selectedTask, setSelectedTask] = useState<ApiTask | null>(null);
  const [isContinue, setIsContinue] = useState(true);
  const [location, setLocation] = useState({
    name: "Detecting location...",
    lat: 0,
    lng: 0,
  });
  const [detectedLocation, setDetectedLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ApiTask[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [mapType, setMapType] = useState<"standard" | "satellite">("standard");
  const [mapSearch, setMapSearch] = useState("");
  const [mapSearchResults, setMapSearchResults] = useState<any[]>([]);
  const [mapSearching, setMapSearching] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("all");

  const isFirstSession = !stats || stats.totalSessions === 0;

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const formatWithTimezone = (date: Date) => {
    const timeStr = date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZoneName: "short",
    }).formatToParts(date);
    const tzAbbr = parts.find((p) => p.type === "timeZoneName")?.value || "";
    // const offsetParts = new Intl.DateTimeFormat("en-US", {
    //   timeZoneName: "shortOffset",
    // }).formatToParts(date);
    // const tzOffset =
    //   offsetParts
    //     .find((p) => p.type === "timeZoneName")
    //     ?.value?.replace("GMT", "") || "";
    // return `${timeStr}, ${tzAbbr}${tzOffset ? " " + tzOffset : ""}`;
    return `${timeStr}, ${tzAbbr}`;
  };

  useEffect(() => {
    // Detect geolocation on mount
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude: lat, longitude: lng } = pos.coords;
          setLocation((prev) => ({ ...prev, lat, lng }));
          setDetectedLocation({ lat, lng });

          // Reverse geocode the detected location
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
            );
            const data = await res.json();
            if (data && data.display_name) {
              const parts = data.display_name.split(",");
              const city =
                parts[parts.length - 3]?.trim() ||
                parts[parts.length - 2]?.trim();
              const country = parts[parts.length - 1]?.trim();
              setLocation((prev) => ({
                ...prev,
                name:
                  city && country ? `${city}, ${country}` : data.display_name,
              }));
            }
          } catch (e) {
            console.error("Reverse geocoding failed", e);
          }
        },
        (err) => console.error("Geolocation failed:", err),
        { enableHighAccuracy: true },
      );
    }
  }, []);

  useEffect(() => {
    if (!isFirstSession && !lastSession) {
      setIsContinue(false);
    }
  }, [isFirstSession, lastSession]);

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const res = await fetchProjects();
        setProjects(res.items);
      } catch (err) {
        console.error("Failed to load projects:", err);
      }
    };
    loadProjects();
  }, []);

  useEffect(() => {
    if (search.length > 1) {
      const delayDebounceFn = setTimeout(async () => {
        setSearching(true);
        try {
          const res = await fetchTasks({
            search,
            limit: 10,
            projectSlug:
              selectedProject === "all" ? undefined : selectedProject,
          });
          setSearchResults(res.items);
          setShowResults(true);
        } catch (err) {
          console.error("Search failed:", err);
        } finally {
          setSearching(false);
        }
      }, 300);

      return () => clearTimeout(delayDebounceFn);
    } else {
      setShowResults(false);
    }
  }, [search]);

  const handleStart = async () => {
    if (!stats) {
      await handleStartDay();
    }
    setStarting(true);

    const taskToStart =
      isContinue && lastSession?.tasks?.[0]
        ? {
            id: lastSession.tasks[0].taskId,
            slug: lastSession.tasks[0].projectSlug,
            number: lastSession.tasks[0].taskNumber,
          }
        : selectedTask
          ? {
              id: selectedTask.id,
              slug: selectedTask.projectSlug,
              number: selectedTask.number,
            }
          : undefined;

    try {
      await timeTrackingApi.startSession({
        localDate,
        locationName: location.name,
        lat: location.lat,
        lng: location.lng,
        taskId: taskToStart?.id,
        projectSlug: taskToStart?.slug,
        taskNumber: taskToStart?.number,
      });
      await onStart();
    } catch (error) {
      console.error("Failed to start session:", error);
    } finally {
      setStarting(false);
    }
  };

  if (view === "map") {
    return (
      <div className="p-0 flex flex-col h-[600px] bg-[#0A0A0A]">
        {/* Header */}
        <div className="p-6 pb-2 flex items-center justify-between">
          <div>
            <h3 className="text-white font-semibold text-xl tracking-tight">
              Adjust Location
            </h3>
            <p className="text-muted-foreground text-[15px] mt-0.5">
              Drag the marker or click on the map to pick your location.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-white -mr-2"
            onClick={() => setView("default")}
          >
            <X className="size-5" />
          </Button>
        </div>

        {/* Current Location & Search */}
        <div className="px-6 py-4 space-y-4">
          <div className="flex items-center gap-3 text-white/90 font-medium">
            <Sun className="size-5" />
            <input
              className="flex-1 bg-transparent border-none p-0 text-[16px] focus:ring-0 placeholder:text-muted-foreground"
              value={location.name}
              onChange={(e) =>
                setLocation((prev) => ({ ...prev, name: e.target.value }))
              }
              placeholder="Location name..."
            />
          </div>

          <div className="relative">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  className="w-full bg-[#141414] border border-white/10 rounded-lg py-2 px-4 pl-10 text-sm text-white placeholder:text-[#505050] focus:outline-none focus:ring-2 focus:ring-white/5 transition-all"
                  placeholder="Search for a place..."
                  value={mapSearch}
                  onChange={(e) => setMapSearch(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === "Enter") {
                      setMapSearching(true);
                      try {
                        const res = await fetch(
                          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
                            mapSearch,
                          )}`,
                        );
                        const data = await res.json();
                        setMapSearchResults(data);
                      } catch (err) {
                        console.error("Search failed:", err);
                      } finally {
                        setMapSearching(false);
                      }
                    }
                  }}
                />
                <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                {mapSearching && (
                  <div className="absolute right-3 top-2.5 animate-spin border-2 border-white/20 border-t-white rounded-full size-4" />
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="bg-[#141414] border-white/10 text-white hover:bg-white/5"
                onClick={async () => {
                  setMapSearching(true);
                  try {
                    const res = await fetch(
                      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
                        mapSearch,
                      )}`,
                    );
                    const data = await res.json();
                    setMapSearchResults(data);
                  } catch (err) {
                    console.error("Search failed:", err);
                  } finally {
                    setMapSearching(false);
                  }
                }}
              >
                Find
              </Button>
            </div>

            {mapSearchResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-[1001] max-h-[200px] overflow-y-auto">
                {mapSearchResults.map((res: any) => (
                  <div
                    key={res.place_id}
                    className="p-3 hover:bg-white/5 cursor-pointer text-sm text-white border-b border-white/5 last:border-0"
                    onClick={() => {
                      const lat = parseFloat(res.lat);
                      const lng = parseFloat(res.lon);
                      setLocation({ name: res.display_name, lat, lng });
                      setMapSearchResults([]);
                      setMapSearch("");
                    }}
                  >
                    {res.display_name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Map Area */}
        <div className="flex-1 relative border-y border-white/10 bg-[#141414]">
          <MapContainer
            center={[location.lat, location.lng]}
            zoom={13}
            scrollWheelZoom={true}
            className="w-full h-full"
            zoomControl={false}
          >
            <MapProvider
              location={location}
              mapType={mapType}
              onChange={async (lat, lng) => {
                setLocation((prev) => ({ ...prev, lat, lng }));
                try {
                  const res = await fetch(
                    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
                  );
                  const data = await res.json();
                  if (data && data.display_name) {
                    const parts = data.display_name.split(",");
                    const city =
                      parts[parts.length - 3]?.trim() ||
                      parts[parts.length - 2]?.trim();
                    const country = parts[parts.length - 1]?.trim();
                    setLocation((prev) => ({
                      ...prev,
                      name:
                        city && country
                          ? `${city}, ${country}`
                          : data.display_name,
                    }));
                  }
                } catch (e) {
                  console.error("Reverse geocoding failed", e);
                }
              }}
            />
          </MapContainer>

          {/* Custom Controls */}
          <div className="absolute top-4 right-4 z-[1000] flex flex-col gap-2">
            <button
              className="bg-[#1A1A1A] border border-white/10 p-2 rounded-lg text-white hover:bg-[#222] transition-colors shadow-xl"
              onClick={() => {
                // Leaflet map instance would be needed for programmatic zoom,
                // but we can skip this for now or use a simpler approach if needed.
              }}
            >
              <Plus className="size-5" />
            </button>
            <button className="bg-[#1A1A1A] border border-white/10 p-2 rounded-lg text-white hover:bg-[#222] transition-colors shadow-xl">
              <div className="w-5 h-0.5 bg-current" />
            </button>
          </div>

          <div className="absolute bottom-4 left-4 z-[1000]">
            <button
              onClick={() =>
                setMapType((prev) =>
                  prev === "standard" ? "satellite" : "standard",
                )
              }
              className="bg-[#1A1A1A] border border-white/10 px-3 py-1.5 rounded-lg text-[13px] text-white hover:bg-[#222] transition-colors shadow-xl flex items-center gap-2"
            >
              <span
                className={`size-2 rounded-full ${
                  mapType === "satellite"
                    ? "bg-green-500 animate-pulse"
                    : "bg-white/20"
                }`}
              />
              {mapType === "satellite" ? "Satellite" : "Standard"}
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="p-6">
          {detectedLocation &&
            getDistance(
              detectedLocation.lat,
              detectedLocation.lng,
              location.lat,
              location.lng,
            ) > 0 && (
              <p className="text-[#707070] text-sm mb-4 text-center">
                This address is{" "}
                <span className="text-white font-medium">
                  {getDistance(
                    detectedLocation.lat,
                    detectedLocation.lng,
                    location.lat,
                    location.lng,
                  )}
                  km
                </span>{" "}
                away from your detected location.
              </p>
            )}
          <Button
            className="w-full h-12 bg-white text-black hover:bg-[#E8E8E8] rounded-xl text-lg font-medium transition-colors"
            onClick={() => setView("default")}
          >
            Save & Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#050505] text-white p-6 space-y-6 rounded-2xl shadow-2xl border border-white/5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[#FAFAFA] font-semibold text-lg tracking-tight">
            {isFirstSession
              ? "Good morning"
              : `Session ${
                  stats!.totalSessions + 1
                } – What are you focusing on next?`}
          </h3>
          {isFirstSession && (
            <p className="text-[#A3A3A3] text-sm mt-1">
              We'll use this as your start of day and next task.
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[11px] text-red-500/70 hover:text-red-500 hover:bg-red-500/10 ml-auto mr-2"
          onClick={onWipe}
        >
          Wipe Stats
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-white -mr-2"
        >
          <X className="size-5" />
        </Button>
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-2.5 text-white font-medium text-[16px]">
          <Sun className="size-5 text-white" />
          <span>{location.name}</span>
          <span className="text-muted-foreground font-normal ml-0.5 whitespace-nowrap">
            {formatWithTimezone(currentTime)}
          </span>
          <button
            onClick={() => setView("map")}
            className="ml-auto text-[15px] font-normal underline decoration-white/20 underline-offset-4 hover:text-white transition-colors"
          >
            Adjust on map
          </button>
        </div>
        <div className="text-[#707070] text-sm pl-7.5">Source IP Geo</div>
      </div>

      <div className="space-y-4">
        {selectedTask ? (
          <div className="space-y-3">
            <label className="text-[15px] font-medium text-white">
              Working on:
            </label>
            <div
              className="flex items-center justify-between p-4 mt-2 bg-[#1A1A1A] border border-white/10 rounded-xl cursor-pointer hover:bg-[#222] transition-colors group h-14"
              onClick={() => setSelectedTask(null)}
            >
              <div className="flex items-center gap-4 flex-1 min-w-0">
                <span className="text-[#888] font-mono text-sm shrink-0">
                  {selectedTask.projectSlug.toUpperCase()}-
                  {String(selectedTask.number).padStart(3, "0")}
                </span>
                <span className="text-[#E0E0E0] text-[15px] truncate font-normal">
                  {selectedTask.title}
                </span>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <span className="text-[#666] text-sm">
                  {format(new Date(selectedTask.updatedAt), "MMM d")}
                </span>
                <Avatar className="size-6 border border-white/10">
                  <AvatarImage
                    src={
                      selectedTask.assignees?.[0]
                        ? `https://www.gravatar.com/avatar/${selectedTask.assignees[0].userId}?d=mp`
                        : undefined
                    }
                  />
                  <AvatarFallback className="bg-[#2A2A2A] text-[10px] text-[#A0A0A0]">
                    {selectedTask.assignees?.[0]?.userName?.[0] || "?"}
                  </AvatarFallback>
                </Avatar>
                <X className="size-4 text-[#444] group-hover:text-red-500 transition-colors" />
              </div>
            </div>
          </div>
        ) : isFirstSession ? (
          <div className="space-y-3">
            <label className="text-[15px] font-medium text-white">
              What's your immediate next task?
            </label>
            <div className="flex gap-2 relative mt-2">
              <div className="relative flex-1">
                <input
                  className="w-full bg-[#141414] border border-white/10 rounded-lg py-2.5 px-4 text-[15px] text-white placeholder:text-[#505050] focus:outline-none focus:ring-2 focus:ring-white/5 transition-all"
                  placeholder="Search /pick task you'll work on next."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onFocus={() => {
                    if (searchResults.length > 0) setShowResults(true);
                  }}
                />
                {searching && (
                  <div className="absolute right-3 top-3 animate-spin border-2 border-white/20 border-t-white rounded-full size-4" />
                )}
              </div>

              <div className="relative shrink-0">
                <select
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                  className="appearance-none bg-[#141414] border border-white/10 rounded-lg h-full px-3 pr-8 text-white text-[13px] focus:outline-none focus:ring-2 focus:ring-white/5 transition-all cursor-pointer min-w-[70px]"
                >
                  <option value="all">All</option>
                  {projects.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </div>
              </div>

              {showResults && (
                <div
                  className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-[1001] max-h-[300px] overflow-y-auto"
                  onMouseLeave={() => setShowResults(false)}
                >
                  {searchResults.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => {
                        setSelectedTask(t);
                        setShowResults(false);
                        setSearch("");
                      }}
                      className="p-3 hover:bg-white/5 cursor-pointer flex flex-col gap-0.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[#707070] font-mono text-xs">
                          {t.projectSlug}-{t.number}
                        </span>
                        <span className="text-white text-sm">{t.title}</span>
                      </div>
                      <span className="text-[#505050] text-xs">
                        {t.state} • Updated{" "}
                        {format(new Date(t.updatedAt), "MMM d")}
                      </span>
                    </div>
                  ))}
                  {searchResults.length === 0 && (
                    <div className="p-4 text-center text-muted-foreground text-sm">
                      No tasks found
                    </div>
                  )}
                </div>
              )}
            </div>
            <p className="text-[#707070] text-[13px] italic">
              Choose one concrete task that moves your nearest goal forward.
            </p>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            <label
              className="flex items-center gap-3 cursor-pointer group"
              onClick={() => setIsContinue(true)}
            >
              <div
                className={`size-5 rounded-full border-2 flex items-center justify-center transition-all ${
                  isContinue
                    ? "border-white bg-white"
                    : "border-white/20 group-hover:border-white/40"
                }`}
              >
                {isContinue && <div className="size-2 bg-black rounded-full" />}
              </div>
              <span
                className={`text-[16px] ${
                  isContinue ? "text-white" : "text-muted-foreground"
                }`}
              >
                Continue on
              </span>
            </label>

            {isContinue && (
              <div className="ml-8 bg-[#141414] border border-white/10 rounded-xl p-3 flex items-center justify-between group hover:bg-[#1A1A1A] transition-colors cursor-pointer">
                <div className="flex items-center gap-3 truncate mr-4">
                  <span className="text-[#707070] font-mono text-sm shrink-0">
                    {lastSession?.tasks?.[0]
                      ? `${lastSession.tasks[0].projectSlug.toUpperCase()}-${String(
                          lastSession.tasks[0].taskNumber,
                        ).padStart(3, "0")}`
                      : "D-018"}
                  </span>
                  <span className="text-[15px] text-[#E0E0E0] truncate">
                    {lastSession?.tasks?.[0]
                      ? lastSession.tasks[0].taskTitle
                      : "Assign a new chat interface."}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[#707070] text-sm">
                    {lastSession
                      ? format(new Date(lastSession.startTime), "MMM d")
                      : "Mar 19"}
                  </span>
                  <Avatar className="size-5 border border-white/10">
                    <AvatarFallback className="text-[8px] bg-white/10 text-[#707070]">
                      {lastSession?.tasks?.[0]?.userName?.[0] || "ME"}
                    </AvatarFallback>
                  </Avatar>
                </div>
              </div>
            )}

            <label
              className="flex items-center gap-3 cursor-pointer group"
              onClick={() => setIsContinue(false)}
            >
              <div
                className={`size-5 rounded-full border-2 flex items-center justify-center transition-all ${
                  !isContinue
                    ? "border-white bg-white"
                    : "border-white/20 group-hover:border-white/40"
                }`}
              >
                {!isContinue && (
                  <div className="size-2 bg-black rounded-full" />
                )}
              </div>
              <span
                className={`text-[16px] ${
                  !isContinue ? "text-white" : "text-muted-foreground"
                }`}
              >
                Switch to another task...
              </span>
            </label>

            {!isContinue && (
              <div className="ml-8 space-y-3">
                <div className="flex gap-2 relative">
                  <div className="relative flex-1">
                    <input
                      className="w-full bg-[#141414] border border-white/10 rounded-lg py-2.5 px-4 text-[15px] text-white placeholder:text-[#505050] focus:outline-none focus:ring-2 focus:ring-white/5 transition-all"
                      placeholder="Search /pick task you'll work on next."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onFocus={() => {
                        if (searchResults.length > 0) setShowResults(true);
                      }}
                    />
                    {searching && (
                      <div className="absolute right-3 top-3 animate-spin border-2 border-white/20 border-t-white rounded-full size-4" />
                    )}
                  </div>

                  <div className="relative shrink-0">
                    <select
                      value={selectedProject}
                      onChange={(e) => setSelectedProject(e.target.value)}
                      className="appearance-none bg-[#141414] border border-white/10 rounded-lg h-full px-3 pr-8 text-white text-[13px] focus:outline-none focus:ring-2 focus:ring-white/5 transition-all cursor-pointer min-w-[70px]"
                    >
                      <option value="all">All</option>
                      {projects.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                      <ChevronDown className="size-3.5 text-muted-foreground" />
                    </div>
                  </div>

                  {showResults && (
                    <div
                      className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-[1001] max-h-[300px] overflow-y-auto"
                      onMouseLeave={() => setShowResults(false)}
                    >
                      {searchResults.map((t) => (
                        <div
                          key={t.id}
                          onClick={() => {
                            setSelectedTask(t);
                            setShowResults(false);
                            setSearch("");
                          }}
                          className="p-3 hover:bg-white/5 cursor-pointer flex flex-col gap-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-[#707070] font-mono text-xs">
                              {t.projectSlug}-{t.number}
                            </span>
                            <span className="text-white text-sm">
                              {t.title}
                            </span>
                          </div>
                          <span className="text-[#505050] text-xs">
                            {t.state} • Updated{" "}
                            {format(new Date(t.updatedAt), "MMM d")}
                          </span>
                        </div>
                      ))}
                      {searchResults.length === 0 && (
                        <div className="p-4 text-center text-muted-foreground text-sm">
                          No tasks found
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-[#707070] text-[13px] italic">
                  Choose one concrete task that moves your nearest goal forward.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          className="flex-1 h-12 rounded-xl bg-transparent border-white/10 text-white hover:bg-white/5 text-lg font-medium"
          onClick={() => {}}
        >
          Cancel
        </Button>
        <Button
          className="flex-[2] h-12 rounded-xl bg-[#E8E8E8] text-black hover:bg-white text-lg font-medium transition-colors"
          onClick={handleStart}
          disabled={starting || disableNewSession}
        >
          {starting
            ? "Starting..."
            : disableNewSession
              ? "Pending Reflection"
              : "Save & Start Session"}
        </Button>
      </div>
    </div>
  );
}

function ActiveSessionView({
  session,
  onEnd,
  onPauseResume,
  elapsed,
  formatTime,
  onUpdate,
  stats,
  daySessions,
  onWipe,
}: {
  session: Session;
  onEnd: (s: Session) => void;
  onPauseResume: () => Promise<void>;
  elapsed: number;
  formatTime: (s: number) => string;
  onUpdate: () => Promise<void>;
  stats: DayStats | null;
  daySessions: Session[];
  onWipe: () => Promise<void>;
}) {
  const [pausing, setPausing] = useState(false);
  const [ending, setEnding] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [isSwitchOpen, setIsSwitchOpen] = useState(false);

  const startTimeObj = new Date(session.startTime);
  // const diffHours =
  //   (new Date().getTime() - startTimeObj.getTime()) / (1000 * 60 * 60);
  // const isUpdateDisabled = diffHours < 2;
  const isUpdateDisabled = false;

  const handlePauseResume = async () => {
    setPausing(true);
    try {
      await onPauseResume();
    } finally {
      setPausing(false);
    }
  };

  const handleEnd = async () => {
    setEnding(true);
    try {
      const ended = await timeTrackingApi.endSession(session.id);
      onEnd(ended);
    } catch (error) {
      console.error("Failed to end session:", error);
    } finally {
      setEnding(false);
    }
  };

  const totalTodaySeconds =
    (stats?.totalWorkedSeconds || 0) +
    (session.status === "active" ? elapsed : session.totalDurationSeconds);

  return (
    <div className="bg-[#050505] text-white p-6 space-y-6 rounded-2xl shadow-2xl border border-white/5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-semibold tracking-tight text-white/90">
          Tracking Activity
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[11px] text-red-500/70 hover:text-red-500 hover:bg-red-500/10 ml-auto mr-2"
          onClick={onWipe}
        >
          Wipe Stats
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-white/40 hover:text-white -mr-2 h-8 w-8"
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Active Session Info */}
      <div className="space-y-4">
        <div className="flex items-center justify-between text-[13px] text-white/40">
          <span>Active Session</span>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <LayoutGrid className="size-4 text-white/60" />
              <span className="font-medium text-[15px]">
                Session {session.sessionNumber}
              </span>
              <span className="text-[14px] text-white/40 ml-1">
                {formatTime(elapsed)} / 2h
              </span>
            </div>
            <span className="text-[13px] text-white/40 font-mono">
              {format(startTimeObj, "hh:mm a")}
            </span>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between text-[13px] text-white/40">
              <span>Tasks worked on ({session.tasks?.length || 0})</span>
            </div>

            <div className="space-y-3">
              {session.tasks?.map((t, idx) => (
                <div
                  key={idx}
                  className="bg-[#121212] border border-white/5 rounded-xl p-4 space-y-4 group hover:bg-[#181818] transition-all"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-[13px] font-mono text-white/30 shrink-0">
                        {t.projectSlug?.toUpperCase()}-
                        {String(t.taskNumber || 0).padStart(3, "0")}
                      </span>
                      <span className="text-[14px] text-white/80 truncate font-medium">
                        {t.taskTitle || "General work"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 ml-2">
                      <span className="text-[12px] text-white/30">
                        {format(new Date(session.startTime), "MMM d")}
                      </span>
                      <Avatar className="size-5 border border-white/10">
                        <AvatarFallback className="text-[8px] bg-white/10 text-white/40">
                          ME
                        </AvatarFallback>
                      </Avatar>
                    </div>
                  </div>

                  {/* <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-white/40">Update progress</span>
                      <span className="text-white/60">
                        {t.progress === 100 ? "Completed" : `${t.progress}%`}
                      </span>
                    </div>
                    <div className="relative h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                      <div
                        className="absolute h-full bg-white/20 rounded-full transition-all duration-500"
                        style={{ width: `${t.progress}%` }}
                      />
                      {idx === (session.tasks?.length || 0) - 1 &&
                        session.status === "active" && (
                          <div
                            className="absolute h-3 w-3 bg-white border-2 border-black rounded-full shadow-lg top-1/2 -translate-y-1/2 -mt-px pointer-events-none"
                            style={{ left: `calc(${t.progress}% - 6px)` }}
                          />
                        )}
                    </div>
                  </div> */}
                </div>
              ))}
            </div>
          </div>

          <Popover open={isSwitchOpen} onOpenChange={setIsSwitchOpen}>
            <PopoverTrigger asChild>
              <button className="flex items-center gap-2 text-[14px] text-white/60 hover:text-white transition-colors pl-1">
                <span>Switch Task</span>
                <Plus className="size-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              className="w-[440px] p-0 bg-transparent border-none shadow-none"
              side="bottom"
              align="start"
              sideOffset={12}
            >
              <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl shadow-2xl">
                <div className="p-6 space-y-6">
                  <div className="flex items-center justify-between">
                    <h3 className="text-white font-medium">Switch Task</h3>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-white/40 hover:text-white -mr-2 h-8 w-8"
                      onClick={() => setIsSwitchOpen(false)}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                  <TaskSelector
                    onSelect={async (task) => {
                      setIsSwitching(true);
                      try {
                        await timeTrackingApi.updateSession(session.id, {
                          updateType: "text",
                          content: `Switched to ${task.projectSlug}-${task.number}: ${task.title}`,
                          newTaskID: task.id,
                          projectSlug: task.projectSlug,
                          taskNumber: task.number,
                        });
                        await onUpdate();
                        setIsSwitchOpen(false);
                      } catch (err) {
                        console.error("Failed to switch task:", err);
                      } finally {
                        setIsSwitching(false);
                      }
                    }}
                  />
                  <Button
                    variant="outline"
                    className="w-full bg-[#121212] border-white/10 text-white/80"
                    onClick={() => setIsSwitchOpen(false)}
                    disabled={isSwitching}
                  >
                    {isSwitching ? "Switching..." : "Cancel"}
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="h-px bg-white/5 mx-[-24px]" />

      {/* Past Sessions */}
      <div className="space-y-5">
        <div className="text-[13px] text-white/40">Past Sessions (Today)</div>

        <div className="space-y-6 max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
          {daySessions
            .filter((s) => s.id !== session.id && s.status === "ended")
            .sort(
              (a, b) =>
                new Date(b.startTime).getTime() -
                new Date(a.startTime).getTime(),
            )
            .map((ps) => (
              <div key={ps.id} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <LayoutGrid className="size-4 text-white/60" />
                    <span className="font-medium text-[15px]">
                      Session {ps.sessionNumber}
                    </span>
                    <span className="text-[14px] text-white/40 ml-1">
                      {formatTime(ps.totalDurationSeconds)}
                    </span>
                  </div>
                  <span className="text-[13px] text-white/40 font-mono">
                    {format(new Date(ps.startTime), "hh:mma")}
                    {ps.endTime
                      ? ` - ${format(new Date(ps.endTime), "hh:mma")}`
                      : ""}
                  </span>
                </div>
                {ps.tasks?.map((t, idx) => (
                  <div
                    key={idx}
                    className="bg-[#121212]/50 border border-white/5 rounded-xl p-3.5 flex items-center justify-between opacity-60 mt-2 first:mt-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-[13px] font-mono text-white/30">
                        {t.projectSlug.toUpperCase()}-
                        {String(t.taskNumber).padStart(3, "0")}
                      </span>
                      <span className="text-[14px] text-white/80 truncate">
                        {t.taskTitle}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          {daySessions.filter(
            (s) => s.id !== session.id && s.status === "ended",
          ).length === 0 && (
            <p className="text-[13px] text-white/20 italic text-center py-4">
              No past sessions today
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <span className="text-[15px] font-medium text-white/90">
          Total today
        </span>
        <span className="text-[15px] font-medium text-white/90">
          {formatTime(totalTodaySeconds)}
        </span>
      </div>

      <div className="h-px bg-white/5 mx-[-24px]" />

      {/* Footer Buttons */}
      <div className="flex items-center justify-between gap-3">
        {session.status === "paused" ? (
          <div className="flex gap-2 w-full">
            <Button
              className="flex-1 bg-white text-black hover:bg-white/90 h-[44px] rounded-xl font-medium text-[14px] flex items-center gap-2"
              onClick={handlePauseResume}
              disabled={pausing}
            >
              <Play className="size-4 fill-current" />
              {pausing ? "Resuming..." : "Resume session"}
            </Button>
            <Button
              variant="outline"
              className="flex-1 bg-transparent border-white/10 text-white hover:bg-white/5 h-[44px] rounded-xl font-medium text-[14px]"
              onClick={handleEnd}
              disabled={ending}
            >
              {ending ? "Ending..." : "End & reflect session"}
            </Button>
          </div>
        ) : (
          <>
            <Button
              variant="outline"
              className="bg-transparent border-white/10 text-white hover:bg-white/5 px-6 h-[44px] rounded-xl flex items-center gap-2.5 font-medium text-[14px]"
              onClick={handlePauseResume}
              disabled={pausing}
            >
              <PauseCircle className="size-[18px] text-red-500" />
              Pause session
            </Button>

            <Popover open={isUpdateOpen} onOpenChange={setIsUpdateOpen}>
              <PopoverTrigger asChild>
                <Button
                  className={`flex items-center gap-2 h-[44px] rounded-xl px-5 font-medium text-[14px] transition-all ${
                    isUpdateDisabled
                      ? "bg-white/10 text-white/20 cursor-not-allowed"
                      : "bg-[#222] text-white hover:bg-[#333]"
                  }`}
                  disabled={isUpdateDisabled}
                >
                  <Lock className="size-4" />
                  Add Update
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[440px] p-0 bg-transparent border-none shadow-none"
                side="top"
                align="end"
                sideOffset={12}
              >
                <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl shadow-2xl">
                  <AddUpdateView
                    session={session}
                    onClose={() => setIsUpdateOpen(false)}
                    onUpdate={onUpdate}
                  />
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}
      </div>
    </div>
  );
}

function TaskSelector({
  onSelect,
}: {
  onSelect: (task: ApiTask) => Promise<void> | void;
}) {
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState("all");
  const [searchResults, setSearchResults] = useState<ApiTask[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const res = await fetchProjects();
        setProjects(res.items);
      } catch (err) {
        console.error("Failed to load projects:", err);
      }
    };
    loadProjects();
  }, []);

  useEffect(() => {
    if (search.length > 1) {
      const delayDebounceFn = setTimeout(async () => {
        setSearching(true);
        try {
          const res = await fetchTasks({
            search,
            limit: 10,
            projectSlug:
              selectedProject === "all" ? undefined : selectedProject,
          });
          setSearchResults(res.items);
          setShowResults(true);
        } catch (err) {
          console.error("Search failed:", err);
        } finally {
          setSearching(false);
        }
      }, 300);
      return () => clearTimeout(delayDebounceFn);
    } else {
      setShowResults(false);
    }
  }, [search, selectedProject]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 relative">
        <div className="relative flex-1">
          <input
            className="w-full bg-[#121212] border border-white/10 rounded-xl py-2.5 px-4 text-[14px] text-white placeholder:text-white/20 focus:outline-none focus:ring-1 focus:ring-white/10"
            placeholder="Search /pick task..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {searching && (
            <div className="absolute right-3 top-3 animate-spin border-2 border-white/20 border-t-white rounded-full size-4" />
          )}
        </div>
        <div className="relative shrink-0">
          <select
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
            className="appearance-none bg-[#121212] border border-white/10 rounded-xl h-full px-3 pr-8 text-white text-[13px] focus:outline-none transition-all cursor-pointer min-w-[70px]"
          >
            <option value="all">All</option>
            {projects.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
            <ChevronDown className="size-3.5 text-white/40" />
          </div>
        </div>

        {showResults && searchResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-50 max-h-[300px] overflow-y-auto">
            {searchResults.map((t) => (
              <div
                key={t.id}
                onClick={async () => {
                  const res = onSelect(t);
                  if (res instanceof Promise) await res;
                  setShowResults(false);
                  setSearch("");
                }}
                className="p-3 hover:bg-white/5 cursor-pointer flex flex-col gap-0.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-white/40 font-mono text-xs">
                    {t.projectSlug}-{t.number}
                  </span>
                  <span className="text-white text-sm">{t.title}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const TASK_STATES = [
  { name: "Backlog", color: "slate" },
  { name: "Todo", color: "blue" },
  { name: "In Progress", color: "amber" },
  { name: "Review", color: "purple" },
  { name: "Blocked", color: "red" },
  { name: "Done", color: "green" },
];

function AddUpdateView({
  session,
  onClose,
  onUpdate,
}: {
  session: Session;
  onClose: () => void;
  onUpdate: () => Promise<void>;
}) {
  const activeTask = session.tasks?.[session.tasks.length - 1];

  const [progress, setProgress] = useState(activeTask?.progress || 0);
  const [taskState, setTaskState] = useState(
    activeTask?.state || "In Progress",
  );
  const [selectedNextTask, setSelectedNextTask] = useState<ApiTask | null>(
    null,
  );
  const [updating, setUpdating] = useState(false);

  const handleUpdate = async (shouldSwitch: boolean) => {
    setUpdating(true);
    try {
      const updateData: any = {
        updateType: "text",
        content: `Updated ${activeTask?.taskTitle || "task"} - ${progress}% (${taskState})${selectedNextTask ? `. Switching to ${selectedNextTask.projectSlug}-${selectedNextTask.number}` : ""}`,
        progress,
        state: taskState,
      };

      if (shouldSwitch && selectedNextTask) {
        updateData.newTaskID = selectedNextTask.id;
        updateData.projectSlug = selectedNextTask.projectSlug;
        updateData.taskNumber = selectedNextTask.number;
      }

      await timeTrackingApi.updateSession(session.id, updateData);
      await onUpdate();
      onClose();
    } catch (err) {
      console.error("Failed to update session:", err);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="space-y-4">
        <label className="text-[13px] text-white/40">Current:</label>
        <div className="bg-[#121212] border border-white/10 rounded-xl p-4 mt-2">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-[13px] font-mono text-white/30 shrink-0">
                {activeTask?.projectSlug?.toUpperCase()}-
                {String(activeTask?.taskNumber || 0).padStart(3, "0")}
              </span>
              <span className="text-[14px] text-white/80 truncate">
                {activeTask?.taskTitle || "General work"}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 ml-4">
              <span className="text-[12px] text-white/30">
                {format(new Date(session.startTime), "MMM d")}
              </span>
              <Avatar className="size-5 border border-white/10">
                <AvatarFallback className="text-[8px] bg-white/10 text-white/40">
                  ME
                </AvatarFallback>
              </Avatar>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-white/40 font-medium">Task Status</span>
                <span className="text-white/60">{taskState}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {TASK_STATES.map((s) => (
                  <button
                    key={s.name}
                    onClick={() => setTaskState(s.name)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all ${
                      taskState === s.name
                        ? "bg-white text-black scale-105 shadow-lg"
                        : "bg-[#1a1a1a] text-white/40 hover:text-white hover:bg-[#252525]"
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-white/40 font-medium">
                  Update progress
                </span>
                <span className="text-white/60">{progress}%</span>
              </div>
              <div className="relative h-6 flex items-center">
                <div className="absolute w-full h-1.5 bg-white/5 rounded-full" />
                <div
                  className="absolute h-1.5 bg-white/20 rounded-full transition-all"
                  style={{ width: `${progress}%` }}
                />
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={progress}
                  onChange={(e) => setProgress(parseInt(e.target.value))}
                  className="absolute w-full h-full opacity-0 cursor-pointer accent-white"
                />
                <div
                  className="absolute size-4 bg-white border-2 border-black rounded-full shadow-lg pointer-events-none transition-transform active:scale-125"
                  style={{ left: `calc(${progress}% - 8px)` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <label className="text-[13px] text-white/40">Next task:</label>
        <div className="mt-2" />
        {selectedNextTask ? (
          <div className="bg-[#121212] border border-white/10 rounded-xl p-3 flex items-center justify-between group">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-[13px] font-mono text-white/30 shrink-0">
                {selectedNextTask.projectSlug.toUpperCase()}-
                {selectedNextTask.number}
              </span>
              <span className="text-[14px] text-white/80 truncate">
                {selectedNextTask.title}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-white/20 hover:text-red-400 shrink-0"
              onClick={() => setSelectedNextTask(null)}
            >
              <X className="size-3" />
            </Button>
          </div>
        ) : (
          <TaskSelector onSelect={setSelectedNextTask} />
        )}
        <p className="text-[12px] text-white/30 italic">
          Choose one concrete task that moves your nearest goal forward.
        </p>
      </div>

      <div className="flex gap-3 pt-2">
        <Button
          className="flex-1 bg-[#222] text-white hover:bg-[#333] h-[48px] rounded-xl font-medium text-[15px]"
          onClick={() => {
            handleUpdate(false);
            onClose();
          }}
          disabled={updating}
        >
          {updating ? "Updating..." : "Continue Same Task"}
        </Button>
        <Button
          className="flex-1 bg-white text-black hover:bg-white/90 h-[48px] rounded-xl font-medium text-[15px]"
          onClick={() => {
            handleUpdate(true);
            onClose();
          }}
          disabled={updating || !selectedNextTask}
        >
          Switch & Continue
        </Button>
      </div>
    </div>
  );
}

function MapProvider({
  location,
  mapType,
  onChange,
}: {
  location: { lat: number; lng: number };
  mapType: "standard" | "satellite";
  onChange: (lat: number, lng: number) => void;
}) {
  const map = useMapEvents({
    click(e) {
      onChange(e.latlng.lat, e.latlng.lng);
      map.flyTo(e.latlng, map.getZoom());
    },
  });

  useEffect(() => {
    map.flyTo([location.lat, location.lng], map.getZoom());
  }, [location.lat, location.lng, map]);

  return (
    <>
      {mapType === "standard" ? (
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
      ) : (
        <TileLayer
          attribution="Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EBP, and the GIS User Community"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        />
      )}
      <Marker
        position={[location.lat, location.lng]}
        draggable={true}
        eventHandlers={{
          dragend: (e) => {
            const marker = e.target;
            const position = marker.getLatLng();
            onChange(position.lat, position.lng);
          },
        }}
      />
    </>
  );
}
