import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { apiUrl } from "@/lib/api";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/AuthContext";

type TeamMember = {
  userId: string;
  email: string;
  name: string;
  role: string;
  avatarUrl: string;
  videoCount: number;
  lastSeenAt?: string;
  isOnline?: boolean;
};

type PresenceMember = {
  id: string;
  isOnline?: boolean;
};

function toTimestamp(value?: string): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function sortUsers(users: TeamMember[]): TeamMember[] {
  return [...users].sort((a, b) => {
    const aOnline = Boolean(a.isOnline);
    const bOnline = Boolean(b.isOnline);

    if (aOnline !== bOnline) {
      return aOnline ? -1 : 1;
    }

    const aLastSeen = toTimestamp(a.lastSeenAt);
    const bLastSeen = toTimestamp(b.lastSeenAt);

    if (aLastSeen !== bLastSeen) {
      return bLastSeen - aLastSeen;
    }

    return a.name.localeCompare(b.name);
  });
}

function formatLastSeen(lastSeenAt?: string, isOnline?: boolean): string {
  if (isOnline) return "Online";
  if (!lastSeenAt) return "Never";

  const now = new Date();
  const lastSeen = new Date(lastSeenAt);
  const diffMs = now.getTime() - lastSeen.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

export default function UsersPage() {
  const [users, setUsers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { profile } = useAuth();

  useEffect(() => {
    document.title = "Users - Ascents Dialog";
  }, []);

  useEffect(() => {
    const fetchUsers = async () => {
      if (!profile?.team?.id) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          apiUrl(`teams/${profile.team.id}/members`),
          {
            credentials: "include",
          }
        );

        if (!response.ok) {
          throw new Error("Failed to fetch team members");
        }

        const data: TeamMember[] = await response.json();

        let onlineUserIDs = new Set<string>();
        try {
          const presenceResponse = await fetch(apiUrl("home/presence"), {
            credentials: "include",
          });
          if (presenceResponse.ok) {
            const presenceMembers: PresenceMember[] =
              await presenceResponse.json();
            onlineUserIDs = new Set(
              presenceMembers
                .filter((member) => member.isOnline)
                .map((member) => member.id)
            );
          }
        } catch (presenceError) {
          console.warn("Failed to load presence data:", presenceError);
        }

        const usersWithPresence = data.map((user) => ({
          ...user,
          isOnline: onlineUserIDs.has(user.userId),
        }));

        setUsers(sortUsers(usersWithPresence));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load users");
      } finally {
        setLoading(false);
      }
    };

    fetchUsers();
  }, [profile?.team?.id]);

  if (error) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="text-destructive">Error: {error}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <div className="text-base font-medium">
          Users{" "}
          {!loading && (
            <span className="text-muted-foreground">({users.length})</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {loading
          ? // Skeleton loaders
            Array.from({ length: 10 }).map((_, index) => (
              <Card key={`skeleton-${index}`}>
                <CardContent className="flex flex-col items-center justify-center p-6 gap-3">
                  <Skeleton className="h-20 w-20 rounded-full" />
                  <div className="text-center w-full space-y-2">
                    <Skeleton className="h-5 w-32 mx-auto" />
                    <Skeleton className="h-3 w-20 mx-auto" />
                    <div className="mt-2 space-y-1">
                      <Skeleton className="h-5 w-16 mx-auto" />
                      <Skeleton className="h-5 w-20 mx-auto" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          : users.map((user) => (
              <Card
                key={user.userId}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => navigate(`/users/${user.userId}`)}
              >
                <CardContent className="flex flex-col items-center justify-center p-6 gap-3">
                  <div className="relative">
                    <Avatar className="h-20 w-20">
                      <AvatarImage src={user.avatarUrl} alt={user.name} />
                      <AvatarFallback className="text-2xl">
                        {user.name ? user.name.charAt(0).toUpperCase() : "U"}
                      </AvatarFallback>
                    </Avatar>
                    {user.isOnline && (
                      <span
                        className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-background"
                        title="Online"
                      />
                    )}
                  </div>
                  <div className="text-center w-full">
                    <h3 className="font-semibold max-w-full overflow-hidden text-ellipsis">
                      {user.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1 capitalize">
                      {user.role}
                    </p>
                    <div className="mt-2 space-y-1">
                      {user.videoCount > 0 && (
                        <div className="inline-block text-[10px] text-muted-foreground/60 bg-muted/30 px-2 py-1 rounded">
                          {user.videoCount}{" "}
                          {user.videoCount === 1 ? "video" : "videos"}
                        </div>
                      )}
                      <div className="inline-block text-[10px] text-muted-foreground/60 bg-muted/30 px-2 py-1 rounded ml-1">
                        {formatLastSeen(user.lastSeenAt, user.isOnline)}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
      </div>

      {users.length === 0 && !loading && (
        <div className="flex items-center justify-center py-12">
          <p className="text-muted-foreground">No users found in this team.</p>
        </div>
      )}
    </div>
  );
}
