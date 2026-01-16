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
  Square,
  MapPin,
  CheckCircle2,
  X,
  Sun,
  ChevronDown,
  Plus,
  Search,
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

const DefaultIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

export function TimeTrackingControls() {
  const [stats, setStats] = useState<DayStats | null>(null);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [lastSession, setLastSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [showReflection, setShowReflection] = useState<Session | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const localDate = format(new Date(), "yyyy-MM-dd");

  const fetchStats = async () => {
    try {
      const data = await timeTrackingApi.getDayStats(localDate);
      if (data) {
        setStats(data.stats);
        const active = data.sessions.find(
          (s) => s.status === "active" || s.status === "paused"
        );
        setActiveSession(active || null);

        // Find the most recent ended session
        const endedSessions = data.sessions
          .filter((s) => s.status === "ended")
          .sort(
            (a, b) =>
              new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
          );
        setLastSession(endedSessions[0] || null);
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
      const start = new Date(activeSession.startTime).getTime();
      const totalInitial = activeSession.totalDurationSeconds * 1000;

      const updateElapsed = () => {
        const now = Date.now();
        setElapsed(Math.floor((totalInitial + (now - start)) / 1000));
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
      fetchStats();
    } catch (error) {
      console.error("Failed to toggle pause:", error);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Popover>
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
          className="w-[512px] p-0 bg-[#0A0A0A] border-[#1f1f23] rounded-2xl shadow-2xl"
          align="end"
        >
          {showReflection ? (
            <ReflectSessionPopover
              session={showReflection}
              onComplete={() => {
                setShowReflection(null);
                fetchStats();
              }}
            />
          ) : activeSession ? (
            <ActiveSessionView
              session={activeSession}
              onEnd={(s) => setShowReflection(s)}
              onPauseResume={handlePauseResume}
              elapsed={elapsed}
              formatTime={formatTime}
            />
          ) : (
            <StartSessionView
              stats={stats}
              onStart={fetchStats}
              localDate={localDate}
              handleStartDay={handleStartDay}
              lastSession={lastSession}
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
}: {
  stats: DayStats | null;
  onStart: () => Promise<void>;
  localDate: string;
  handleStartDay: () => Promise<void>;
  lastSession: Session | null;
}) {
  const [view, setView] = useState<"default" | "map">("default");
  const [selectedTask, setSelectedTask] = useState<ApiTask | null>(null);
  const [isContinue, setIsContinue] = useState(true);
  const [location, setLocation] = useState({
    name: "Detecting location...",
    lat: 0,
    lng: 0,
  });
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
    const offsetParts = new Intl.DateTimeFormat("en-US", {
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const tzOffset =
      offsetParts
        .find((p) => p.type === "timeZoneName")
        ?.value?.replace("GMT", "") || "";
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

          // Reverse geocode the detected location
          try {
            const res = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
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
        { enableHighAccuracy: true }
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
      onStart();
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
                            mapSearch
                          )}`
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
                        mapSearch
                      )}`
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
                    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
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
                  prev === "standard" ? "satellite" : "standard"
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
    <div className="p-6 space-y-6 text-white">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-white font-semibold text-xl tracking-tight">
            {isFirstSession
              ? "Good morning"
              : `Session ${
                  stats!.totalSessions + 1
                } – What are you focusing on next?`}
          </h3>
          {isFirstSession && (
            <p className="text-muted-foreground text-[15px] mt-0.5">
              We'll use this as your start of day and next task.
            </p>
          )}
        </div>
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
              className="flex items-center justify-between p-4 bg-[#1A1A1A] border border-white/10 rounded-xl cursor-pointer hover:bg-[#222] transition-colors group h-14"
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
                  className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-50 max-h-[300px] overflow-y-auto"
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
                          lastSession.tasks[0].taskNumber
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
                      className="absolute top-full left-0 right-0 mt-1 bg-[#1A1A1A] border border-white/10 rounded-lg shadow-2xl z-50 max-h-[300px] overflow-y-auto"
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

      <div className="flex items-center gap-3 pt-4">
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
          disabled={starting}
        >
          {starting ? "Starting..." : "Save & Start Session"}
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
}: {
  session: Session;
  onEnd: (s: Session) => void;
  onPauseResume: () => Promise<void>;
  elapsed: number;
  formatTime: (s: number) => string;
}) {
  const [pausing, setPausing] = useState(false);
  const [ending, setEnding] = useState(false);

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium underline decoration-green-500 underline-offset-4 decoration-2">
          Session {session.sessionNumber} Active
        </h3>
        <span className="text-sm font-mono bg-muted px-2 py-0.5 rounded">
          {formatTime(elapsed)}
        </span>
      </div>

      <div className="text-sm text-muted-foreground space-y-1">
        <div className="flex items-center gap-2">
          <MapPin className="size-3" />
          {session.locationName || "Unknown location"}
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="size-3" />
          {session.tasks?.[0]?.projectSlug
            ? `${session.tasks[0].projectSlug} #${session.tasks[0].taskNumber}`
            : "General work"}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={handlePauseResume}
          disabled={pausing}
        >
          {session.status === "active" ? (
            <Pause className="size-4 mr-2" />
          ) : (
            <Play className="size-4 mr-2" />
          )}
          {session.status === "active" ? "Pause" : "Resume"}
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className="w-full"
          onClick={handleEnd}
          disabled={ending}
        >
          <Square className="size-4 mr-2" />
          End Session
        </Button>
      </div>

      <div className="pt-2 border-t">
        <Button variant="ghost" size="sm" className="w-full text-xs h-8">
          View Today's Timeline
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
