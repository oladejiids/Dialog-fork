import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Video, Plus, Link as LinkIcon, Loader2, Activity } from 'lucide-react';
import { ProjectSelector } from '@/components/partials/project-selector';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

interface Call {
  id: string;
  title: string;
  roomName: string;
  meetingCode: string;
  status: string;
  createdAt: string;
}

export default function CallsHome() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [title, setTitle] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [meetingCode, setMeetingCode] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createCall = async () => {
    if (!title.trim()) return;

    try {
      setIsCreating(true);
      setError(null);

      const call = await apiRequest<Call>('/calls', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          projectSlug: projectSlug,
        }),
      });

      // Use meeting code if available, otherwise fallback to ID
      const targetId = call.meetingCode || call.id.replace(/\s+/g, '-');
      navigate(`/live-call/${targetId}`);
    } catch (err) {
      console.error('Failed to create call:', err);
      setError(
        err instanceof Error ? err.message : 'Failed to create call'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const joinCall = () => {
    if (!meetingCode.trim()) return;
    navigate(`/live-call/${meetingCode.trim()}`);
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col bg-background">
      <main className={cn(
        "container mx-auto flex-1",
        isMobile ? "py-4 px-4" : "py-12"
      )}>
        <div className={cn(
          "mx-auto space-y-6",
          isMobile ? "max-w-full" : "max-w-4xl space-y-8"
        )}>
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div></div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/calls/active')}
                className="gap-2"
              >
                <Activity className="size-4" />
                View Active Meetings
              </Button>
            </div>
            <div className={cn(
              "space-y-2",
              isMobile ? "text-left px-1" : "text-center"
            )}>
              <h1 className={cn(
                "font-bold tracking-tight",
                isMobile ? "text-2xl" : "text-4xl"
              )}>
                Video Calls
              </h1>
              <p className={cn(
                "text-muted-foreground",
                isMobile ? "text-sm" : "text-lg"
              )}>
                Start a new call or join an existing one
              </p>
            </div>
          </div>

          <div className={cn(
            "grid gap-4",
            isMobile ? "grid-cols-1" : "md:grid-cols-2 gap-6"
          )}>
            <Card className={cn(
              isMobile && "border border-border/50 shadow-sm bg-card"
            )}>
              <CardHeader className={cn(isMobile && "pb-3 px-4 pt-4")}>
                <CardTitle className={cn(
                  "flex items-center gap-2",
                  isMobile ? "text-lg" : ""
                )}>
                  <Plus className={cn(isMobile ? "size-4" : "size-5")} />
                  Create New Call
                </CardTitle>
                <CardDescription className={cn(isMobile && "text-sm")}>
                  Start a new video call and invite others
                </CardDescription>
              </CardHeader>
              <CardContent className={cn(
                "space-y-4",
                isMobile && "px-4 pb-4 space-y-3"
              )}>
                <div className="space-y-2">
                  <label htmlFor="title" className={cn(
                    "font-medium",
                    isMobile ? "text-sm" : "text-sm"
                  )}>
                    Call Title
                  </label>
                  <Input
                    id="title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Team Standup, Client Meeting, etc."
                    className={cn(
                      isMobile && "h-12 text-base"
                    )}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && title.trim()) {
                        createCall();
                      }
                    }}
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="project" className={cn(
                    "font-medium",
                    isMobile ? "text-sm" : "text-sm"
                  )}>
                    Project
                  </label>
                  <ProjectSelector
                    value={projectSlug}
                    onValueChange={setProjectSlug}
                    placeholder="Select a project"
                    disabled={isCreating}
                  />
                </div>

                {error && (
                  <div className={cn(
                    "rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-destructive",
                    isMobile ? "text-sm" : "text-sm"
                  )}>
                    {error}
                  </div>
                )}

                <Button
                  onClick={createCall}
                  disabled={!title.trim() || !projectSlug || isCreating}
                  className={cn(
                    "w-full font-semibold rounded-xl active:scale-[0.98] transition-transform touch-manipulation",
                    isMobile ? "h-14 text-base" : "size-lg"
                  )}
                >
                  {isCreating ? (
                    <>
                      <Loader2 className={cn(
                        "animate-spin",
                        isMobile ? "mr-2 size-5" : "mr-2 size-4"
                      )} />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Video className={cn(isMobile ? "mr-2 size-5" : "mr-2 size-4")} />
                      Create & Join Call
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card className={cn(
              isMobile && "border border-border/50 shadow-sm bg-card"
            )}>
              <CardHeader className={cn(isMobile && "pb-3 px-4 pt-4")}>
                <CardTitle className={cn(
                  "flex items-center gap-2",
                  isMobile ? "text-lg" : ""
                )}>
                  <LinkIcon className={cn(isMobile ? "size-4" : "size-5")} />
                  Join Existing Call
                </CardTitle>
                <CardDescription className={cn(isMobile && "text-sm")}>
                  Enter a call ID to join an ongoing call
                </CardDescription>
              </CardHeader>
              <CardContent className={cn(
                "space-y-4",
                isMobile && "px-4 pb-4 space-y-3"
              )}>
                <div className="space-y-2">
                  <label htmlFor="meetingCode" className={cn(
                    "font-medium",
                    isMobile ? "text-sm" : "text-sm"
                  )}>
                    Meeting Code
                  </label>
                  <Input
                    id="meetingCode"
                    type="text"
                    value={meetingCode}
                    onChange={(e) => setMeetingCode(e.target.value)}
                    placeholder="Enter meeting code"
                    className={cn(
                      "font-mono",
                      isMobile && "h-12 text-base"
                    )}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && meetingCode.trim()) {
                        joinCall();
                      }
                    }}
                  />
                </div>

                <Button
                  onClick={joinCall}
                  disabled={!meetingCode.trim()}
                  className={cn(
                    "w-full font-semibold rounded-xl active:scale-[0.98] transition-transform touch-manipulation",
                    isMobile ? "h-14 text-base" : "size-lg"
                  )}
                  variant="secondary"
                >
                  <Video className={cn(isMobile ? "mr-2 size-5" : "mr-2 size-4")} />
                  Join Call
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className={cn(
            "border-muted",
            isMobile && "border border-border/50 shadow-sm bg-card"
          )}>
            <CardHeader className={cn(isMobile && "pb-3 px-4 pt-4")}>
              <CardTitle className={cn(
                isMobile ? "text-base" : "text-lg"
              )}>
                How it works
              </CardTitle>
            </CardHeader>
            <CardContent className={cn(
              "space-y-3 text-muted-foreground",
              isMobile ? "px-4 pb-4 text-sm space-y-2.5" : "text-sm space-y-3"
            )}>
              <div className={cn(
                "flex gap-3",
                isMobile && "gap-2.5"
              )}>
                <div className={cn(
                  "flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold",
                  isMobile ? "size-7 text-sm" : "size-6"
                )}>
                  1
                </div>
                <p className={cn(isMobile && "text-sm leading-relaxed")}>
                  <strong className="text-foreground">Create a call:</strong> Give your call a title and click "Create & Join Call"
                </p>
              </div>
              <div className={cn(
                "flex gap-3",
                isMobile && "gap-2.5"
              )}>
                <div className={cn(
                  "flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold",
                  isMobile ? "size-7 text-sm" : "size-6"
                )}>
                  2
                </div>
                <p className={cn(isMobile && "text-sm leading-relaxed")}>
                  <strong className="text-foreground">Share the meeting ID:</strong> Copy the URL from your browser and share it with others
                </p>
              </div>
              <div className={cn(
                "flex gap-3",
                isMobile && "gap-2.5"
              )}>
                <div className={cn(
                  "flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold",
                  isMobile ? "size-7 text-sm" : "size-6"
                )}>
                  3
                </div>
                <p className={cn(isMobile && "text-sm leading-relaxed")}>
                  <strong className="text-foreground">Join together:</strong> Others can join using the meeting ID you shared
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
