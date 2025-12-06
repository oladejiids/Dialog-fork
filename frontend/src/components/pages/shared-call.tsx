import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { apiUrl } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Video, Loader2, AlertCircle, Calendar, Clock, Users } from 'lucide-react';

// Simple date formatting helper
const formatDate = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
  return date.toLocaleDateString();
};

interface CallInfo {
  callId: string;
  title: string;
  status: string;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
}

export default function SharedCall() {
  const { shareId } = useParams<{ shareId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, loading: authLoading, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [callInfo, setCallInfo] = useState<CallInfo | null>(null);

  // Check if this is a recording bot (headless browser from LiveKit Web Egress)
  const isRecordingBot = searchParams.get('recordingBot') === 'true';
  
  // Check if recording bot bypass is enabled via environment variable
  const recordingBotBypassEnabled = import.meta.env.VITE_DISABLE_LIVE_CALL_AUTH === 'true';
  
  // Allow bypass only if: (1) recordingBot param is present AND (2) bypass is enabled
  const allowBypass = isRecordingBot && recordingBotBypassEnabled;

  useEffect(() => {
    if (!shareId) {
      setError('Invalid share link');
      setLoading(false);
      return;
    }

    const fetchCallInfo = async () => {
      try {
        // For recording bot, try without credentials first (public endpoint)
        const response = await fetch(apiUrl(`share/${shareId}/call`), {
          credentials: allowBypass ? 'omit' : 'include',
        });

        if (!response.ok) {
          if (response.status === 404) {
            setError('This call is no longer available or the share link has expired.');
          } else {
            setError('Failed to load call information');
          }
          setLoading(false);
          return;
        }

        const data: CallInfo = await response.json();
        setCallInfo(data);
        setLoading(false);
      } catch (err) {
        console.error('Error loading shared call:', err);
        setError('Failed to load call information');
        setLoading(false);
      }
    };

    fetchCallInfo();
  }, [shareId, allowBypass]);

  // Auto-navigate to live-call if recording bot (bypass authentication)
  useEffect(() => {
    if (allowBypass && callInfo && !loading && !authLoading) {
      // Recording bot: auto-navigate to live-call with recordingBot parameter
      navigate(`/live-call/${callInfo.callId}?recordingBot=true`, { replace: true });
    }
  }, [allowBypass, callInfo, loading, authLoading, navigate]);

  const handleJoinCall = () => {
    // If recording bot bypass is allowed, navigate directly
    if (allowBypass && callInfo) {
      navigate(`/live-call/${callInfo.callId}?recordingBot=true`);
      return;
    }

    if (!isAuthenticated) {
      // Redirect to login with returnTo parameter (preserve recordingBot if present)
      const returnTo = encodeURIComponent(
        `/shared/call/${shareId}${isRecordingBot ? '?recordingBot=true' : ''}`
      );
      navigate(`/login?returnTo=${returnTo}`);
      return;
    }

    // If authenticated, navigate to the call (preserve recordingBot if present)
    if (callInfo) {
      const url = `/live-call/${callInfo.callId}${isRecordingBot ? '?recordingBot=true' : ''}`;
      navigate(url);
    }
  };

  const getStatusBadge = (status: string) => {
    const statusConfig = {
      scheduled: { label: 'Scheduled', className: 'bg-blue-500/10 text-blue-500' },
      active: { label: 'Active', className: 'bg-green-500/10 text-green-500' },
      ended: { label: 'Ended', className: 'bg-gray-500/10 text-gray-500' },
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.scheduled;
    return (
      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${config.className}`}>
        {config.label}
      </span>
    );
  };

  // Show loading state (or auto-navigating for recording bot)
  if (loading || authLoading || (allowBypass && callInfo && !error)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="size-12 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">
          {allowBypass ? 'Recording bot: Joining call...' : 'Loading call information...'}
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="flex items-center gap-2">
              <AlertCircle className="size-5 text-destructive" />
              <CardTitle>Unable to Access Call</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground mb-4">{error}</p>
            <Button onClick={() => navigate('/')} className="w-full">
              Go Home
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!callInfo) {
    return null;
  }

  const createdAt = new Date(callInfo.createdAt);
  const startedAt = callInfo.startedAt ? new Date(callInfo.startedAt) : null;
  const endedAt = callInfo.endedAt ? new Date(callInfo.endedAt) : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <Card className="w-full max-w-2xl">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-primary/10">
            <Video className="size-8 text-primary" />
          </div>
          <CardTitle className="text-2xl">{callInfo.title}</CardTitle>
          <CardDescription className="mt-2">
            {getStatusBadge(callInfo.status)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Call Details */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-sm">
              <Calendar className="size-4 text-muted-foreground" />
              <span className="text-muted-foreground">Created:</span>
              <span className="font-medium">
                {formatDate(createdAt)}
              </span>
            </div>
            {startedAt && (
              <div className="flex items-center gap-3 text-sm">
                <Clock className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">Started:</span>
                <span className="font-medium">
                  {formatDate(startedAt)}
                </span>
              </div>
            )}
            {endedAt && (
              <div className="flex items-center gap-3 text-sm">
                <Clock className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">Ended:</span>
                <span className="font-medium">
                  {formatDate(endedAt)}
                </span>
              </div>
            )}
          </div>

          {/* Join Button */}
          <div className="space-y-3">
            {allowBypass ? (
              <>
                <p className="text-center text-sm text-muted-foreground">
                  Recording bot: Auto-joining call...
                </p>
                <Button onClick={handleJoinCall} className="w-full" size="lg" disabled>
                  <Video className="mr-2 size-4" />
                  Joining...
                </Button>
              </>
            ) : !isAuthenticated ? (
              <>
                <p className="text-center text-sm text-muted-foreground">
                  Please sign in to join this call
                </p>
                <Button onClick={handleJoinCall} className="w-full" size="lg">
                  <Video className="mr-2 size-4" />
                  Sign In to Join Call
                </Button>
              </>
            ) : (
              <>
                <Button onClick={handleJoinCall} className="w-full" size="lg">
                  <Video className="mr-2 size-4" />
                  Join Call
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Joining as {profile?.name || 'Guest'}
                </p>
              </>
            )}
          </div>

          {/* Info Note */}
          {callInfo.status === 'ended' && (
            <div className="rounded-lg border border-muted bg-muted/50 p-3 text-sm text-muted-foreground">
              This call has ended. You can still view the call details, but cannot join.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

