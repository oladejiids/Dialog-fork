import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Video, Plus, Link as LinkIcon, Loader2 } from 'lucide-react';
import { ProjectSelector } from '@/components/partials/project-selector';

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
      <main className="container mx-auto flex-1 py-12">
        <div className="mx-auto max-w-4xl space-y-8">
          <div className="text-center space-y-2">
            <h1 className="text-4xl font-bold tracking-tight">Video Calls</h1>
            <p className="text-lg text-muted-foreground">
              Start a new call or join an existing one
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Create New Call */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plus className="size-5" />
                  Create New Call
                </CardTitle>
                <CardDescription>
                  Start a new video call and invite others
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="title" className="text-sm font-medium">
                    Call Title
                  </label>
                  <Input
                    id="title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Team Standup, Client Meeting, etc."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && title.trim()) {
                        createCall();
                      }
                    }}
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="project" className="text-sm font-medium">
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
                  <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                    {error}
                  </div>
                )}

                <Button
                  onClick={createCall}
                  disabled={!title.trim() || !projectSlug || isCreating}
                  className="w-full"
                  size="lg"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Video className="mr-2 size-4" />
                      Create & Join Call
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            {/* Join Existing Call */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <LinkIcon className="size-5" />
                  Join Existing Call
                </CardTitle>
                <CardDescription>
                  Enter a call ID to join an ongoing call
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="meetingCode" className="text-sm font-medium">
                    Meeting Code
                  </label>
                  <Input
                    id="meetingCode"
                    type="text"
                    value={meetingCode}
                    onChange={(e) => setMeetingCode(e.target.value)}
                    placeholder="Enter meeting code"
                    className="font-mono"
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
                  className="w-full"
                  variant="secondary"
                  size="lg"
                >
                  <Video className="mr-2 size-4" />
                  Join Call
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Instructions */}
          <Card className="border-muted">
            <CardHeader>
              <CardTitle className="text-lg">How it works</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex gap-3">
                <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                  1
                </div>
                <p>
                  <strong className="text-foreground">Create a call:</strong> Give your call a title and click "Create & Join Call"
                </p>
              </div>
              <div className="flex gap-3">
                <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                  2
                </div>
                <p>
                  <strong className="text-foreground">Share the meeting ID:</strong> Copy the URL from your browser and share it with others
                </p>
              </div>
              <div className="flex gap-3">
                <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                  3
                </div>
                <p>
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
