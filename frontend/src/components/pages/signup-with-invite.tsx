import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiUrl } from '@/lib/api';

export function SignupWithInvitePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const meetingCode = searchParams.get('invite');
  const isGuest = searchParams.get('guest') === 'true';
  const returnTo = searchParams.get('returnTo');

  useEffect(() => {
    const hankoApi = import.meta.env.VITE_HANKO_API_URL;
    if (!hankoApi) {
      toast.error('Authentication service not configured');
      return;
    }

    import('@teamhanko/hanko-elements').then(({ register }) => {
      register(hankoApi).catch((err) => {
        console.error('Failed to register Hanko elements:', err);
      });
    });
  }, []);

  useEffect(() => {
    const hankoApi = import.meta.env.VITE_HANKO_API_URL;
    if (!hankoApi || !meetingCode) return;

    let unsubscribe: (() => void) | undefined;

    (async () => {
      try {
        const mod = await import('@teamhanko/hanko-elements');
        const HankoClass = (mod as unknown as { Hanko: new (api: string) => { onSessionCreated: (cb: () => void) => () => void } }).Hanko;
        const hanko = new HankoClass(hankoApi);

        unsubscribe = hanko.onSessionCreated(async () => {
          if (!meetingCode) {
            toast.error('Meeting code is missing. Please try again from the meeting link.');
            return;
          }

          const guestSession = localStorage.getItem('guest_session');
          const guestSessionId = guestSession 
            ? JSON.parse(guestSession).guestId 
            : null;

          try {
            const response = await fetch(apiUrl('auth/complete-signup'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                inviteCode: meetingCode,
                isGuest: isGuest,
                guestSessionId: guestSessionId,
              }),
            });

            if (response.ok) {
              await response.json();

              if (guestSessionId) {
                localStorage.removeItem('guest_session');
              }

              localStorage.removeItem('guest_team_invite_code');
              localStorage.removeItem('guest_meeting_code');
              localStorage.removeItem('onboarding_meeting_code');

              setTimeout(() => {
                const destination = returnTo || `/live-call/${meetingCode}`;
                navigate(destination, { replace: true });
              }, 100)
            } else {
              const error = await response.json();
              
              if (response.status === 410) {
                toast.error('This invite code has expired. The meeting has ended.');
              } else {
                const errorMessage = error.error?.message || error.message || 'Failed to complete signup';
                toast.error(errorMessage);
              }
            }
          } catch {
            toast.error('Network error. Please try again.');
          }
        });
      } catch {
        console.error('Failed to initialize Hanko');
        toast.error('Authentication service error');
      }
    })();

    return () => {
      unsubscribe?.();
    };
  }, [meetingCode, isGuest, navigate, returnTo]);

  if (!meetingCode) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Invalid Invite</CardTitle>
            <CardDescription>
              No meeting invite code provided
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background to-muted p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Sign Up & Join Organization</h1>
          <p className="text-muted-foreground">
            Create an account to join the team and meeting
          </p>
        </div>

        <Card className="shadow-lg">
          <CardContent className="pt-6">
            <hanko-auth />
          </CardContent>
        </Card>

        <div className="text-center text-sm">
          <p className="text-muted-foreground">
            Already have an account?{' '}
            <button
              onClick={() => navigate(`/login?returnTo=${encodeURIComponent(`/live-call/${meetingCode}`)}`)}
              className="text-primary hover:underline font-medium"
            >
              Sign In
            </button>
          </p>
        </div>
      </div>

      <div id="signup-processing" className="hidden fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50">
        <div className="bg-card p-6 rounded-lg shadow-lg flex flex-col items-center gap-4">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Creating your account...</p>
        </div>
      </div>
    </div>
  );
}

