import { useState, useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { timeTrackingApi } from "@/lib/api/time-tracking";
import { format } from "date-fns";
import { Card, CardHeader } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MessageSquare } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export default function TeamActivityFeed() {
  const { teamId } = useParams<{ teamId: string }>();
  const { profile } = useAuth();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const targetId = teamId || profile?.team?.id;
  const period =
    (searchParams.get("period") as "day" | "week" | "month") || "day";
  const date = searchParams.get("date") || format(new Date(), "yyyy-MM-dd");

  useEffect(() => {
    const fetchActivity = async () => {
      if (!targetId) return;
      setLoading(true);
      try {
        const result = await timeTrackingApi.getTeamActivity(
          targetId,
          period,
          date
        );
        setData(result);
      } catch (error) {
        console.error("Failed to fetch team activity:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchActivity();
  }, [targetId, period, date]);

  if (loading) return <div className="p-8">Loading feed...</div>;
  if (!data) return <div className="p-8">No activity data.</div>;

  const members = data.members || [];
  const activeSessions = data.active || [];

  return (
    <div className="p-6 space-y-8 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Team Activity Feed</h2>
        <div className="text-sm text-muted-foreground">{date}</div>
      </div>

      {/* Active Now Section */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Active Now
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeSessions.map((session: any) => {
            const member = members.find(
              (m: any) => m.userId === session.userId
            );
            return (
              <Card
                key={session.id}
                className="border-green-500/20 bg-green-500/5"
              >
                <CardHeader className="p-4 flex flex-row items-center gap-3">
                  <Avatar className="size-8">
                    <AvatarImage src={member?.avatarUrl} />
                    <AvatarFallback>{member?.name?.slice(0, 2)}</AvatarFallback>
                  </Avatar>
                  <div className="flex-1 overflow-hidden">
                    <div className="font-medium truncate">{member?.name}</div>
                    <div className="text-xs text-muted-foreground animate-pulse flex items-center gap-1">
                      <div className="size-1.5 rounded-full bg-green-500" />
                      Working at {session.locationName || "Unknown"}
                    </div>
                  </div>
                </CardHeader>
              </Card>
            );
          })}
          {activeSessions.length === 0 && (
            <div className="col-span-full text-sm text-muted-foreground italic">
              No one currently in a session.
            </div>
          )}
        </div>
      </section>

      {/* Detailed Feed */}
      <section className="space-y-6">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Daily Log
        </h3>
        <div className="text-center py-12 bg-muted/20 rounded-xl border border-dashed">
          <MessageSquare className="size-8 mx-auto text-muted-foreground/40 mb-2" />
          <p className="text-muted-foreground">
            Detailed daily feed implementation would aggregate all user
            activities here.
          </p>
        </div>
      </section>
    </div>
  );
}
