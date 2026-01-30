import { useState, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { timeTrackingApi, type Session } from "@/lib/api/time-tracking";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Video,
  Mic,
} from "lucide-react";

export default function UserActivityTimeline() {
  const { userId } = useParams<{ userId: string }>();
  const [searchParams] = useSearchParams();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const date = searchParams.get("date") || format(new Date(), "yyyy-MM-dd");

  useEffect(() => {
    const fetchActivity = async () => {
      if (!userId) return;
      setLoading(true);
      try {
        const data = await timeTrackingApi.getUserActivity(userId, date);
        setSessions(data);
      } catch (error) {
        console.error("Failed to fetch user activity:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchActivity();
  }, [userId, date]);

  if (loading) return <div className="p-8">Loading activity...</div>;

  return (
    <div className="flex-1 p-6 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Activity for {date}</h2>
        <div className="flex items-center gap-2">
          {/* Date picker could go here */}
        </div>
      </div>

      <div className="relative border-l-2 border-muted ml-4 pl-8 space-y-12">
        {sessions.map((session) => (
          <div key={session.id} className="relative">
            <div className="absolute -left-12 top-0 bg-background border-2 border-primary rounded-full p-1.5 z-10">
              <Clock className="size-4 text-primary" />
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-lg">
                    Session {session.sessionNumber}
                  </h3>
                  <div className="text-sm text-muted-foreground flex items-center gap-4">
                    <span>
                      {format(parseISO(session.startTime), "HH:mm")} -{" "}
                      {session.endTime
                        ? format(parseISO(session.endTime), "HH:mm")
                        : "Active"}
                    </span>
                    <span className="flex items-center gap-1">
                      <MapPin className="size-3" /> {session.locationName}
                    </span>
                  </div>
                </div>
                {session.totalDurationSeconds > 0 && (
                  <div className="bg-muted px-3 py-1 rounded-full text-sm font-medium">
                    {Math.floor(session.totalDurationSeconds / 60)}m worked
                  </div>
                )}
              </div>

              <div className="grid gap-4">
                {/* Tasks */}
                {session.tasks?.map((task) => (
                  <Card
                    key={task.id}
                    className="bg-muted/30 border-none shadow-none"
                  >
                    <CardHeader className="p-4 pb-2">
                      <div className="flex items-center gap-2 text-primary">
                        <CheckCircle2 className="size-4" />
                        <span className="text-sm font-semibold">
                          {task.projectSlug} #{task.taskNumber}
                        </span>
                      </div>
                    </CardHeader>
                  </Card>
                ))}

                {/* Updates */}
                {session.updates?.map((update) => (
                  <div
                    key={update.id}
                    className="flex gap-4 items-start bg-muted/20 p-4 rounded-lg"
                  >
                    <div className="bg-background rounded-full p-2 shadow-sm border">
                      {update.updateType === "video" ? (
                        <Video className="size-4" />
                      ) : update.updateType === "audio" ? (
                        <Mic className="size-4" />
                      ) : (
                        <MessageSquare className="size-4" />
                      )}
                    </div>
                    <div className="flex-1 space-y-1">
                      <div className="text-xs text-muted-foreground">
                        {format(parseISO(update.createdAt), "HH:mm")}
                      </div>
                      <p className="text-sm">{update.content}</p>
                    </div>
                  </div>
                ))}

                {/* Reflection */}
                {session.reflection && (
                  <Card className="border-green-500/20 bg-green-500/5 shadow-none">
                    <CardHeader className="p-4">
                      <CardTitle className="text-base flex items-center gap-2">
                        <CheckCircle2 className="size-4 text-green-600" />
                        Reflection
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0 space-y-3">
                      {session.reflection.textSummary && (
                        <p className="text-sm text-muted-foreground">
                          {session.reflection.textSummary}
                        </p>
                      )}

                      {session.reflection.blocker !== "none" && (
                        <div className="flex items-start gap-2 bg-destructive/10 p-3 rounded-md border border-destructive/20 mt-2">
                          <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
                          <div>
                            <div className="text-sm font-bold text-destructive capitalize">
                              {session.reflection.blocker} Blocker
                            </div>
                            {session.reflection.blockerDescription && (
                              <p className="text-sm text-destructive/80">
                                {session.reflection.blockerDescription}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </div>
        ))}

        {sessions.length === 0 && (
          <div className="text-center py-20 bg-muted/10 rounded-xl border border-dashed">
            <Clock className="size-12 mx-auto text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-medium text-muted-foreground">
              No activity recorded for this day
            </h3>
            <p className="text-sm text-muted-foreground/60">
              Sessions will appear here once they are started.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
