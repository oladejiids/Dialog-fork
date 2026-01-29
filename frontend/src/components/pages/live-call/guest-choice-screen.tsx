import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UserPlus, LogIn, Video } from 'lucide-react';

interface GuestChoiceScreenProps {
  onJoinAsGuest: (displayName: string) => void;
  meetingTitle: string;
  meetingCode: string;
}

export function GuestChoiceScreen({ 
  onJoinAsGuest, 
  meetingTitle,
  meetingCode 
}: GuestChoiceScreenProps) {
  const [displayName, setDisplayName] = useState('');
  const [selectedOption, setSelectedOption] = useState<'guest' | 'signup' | null>(null);
  const navigate = useNavigate();

  const handleJoinAsGuest = () => {
    const name = displayName.trim() || 'Guest';
    onJoinAsGuest(name);
  };

  const handleSignUp = () => {
    navigate(`/signup?invite=${meetingCode}`);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background to-muted p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-3 mb-2">
            <div className="size-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Video className="size-5 text-primary" />
            </div>
            <div className="flex-1">
              <CardTitle className="text-xl">Join "{meetingTitle}"</CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Meeting Code: <code className="font-mono">{meetingCode}</code>
              </CardDescription>
            </div>
          </div>
          <CardDescription>
            How would you like to join this meeting?
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Option 1: Join as Guest */}
          <div 
            className={`border-2 rounded-lg p-4 cursor-pointer transition-all ${
              selectedOption === 'guest' 
                ? 'border-primary bg-primary/5 shadow-sm' 
                : 'border-border hover:border-primary/50 hover:bg-accent/50'
            }`}
            onClick={() => setSelectedOption('guest')}
          >
            <div className="flex items-start gap-3">
              <UserPlus className="size-5 mt-1 text-muted-foreground flex-shrink-0" />
              <div className="flex-1 space-y-2">
                <h3 className="font-semibold">Join as Guest</h3>
                <p className="text-sm text-muted-foreground">
                  Quick join - no account needed. Limited to meeting only.
                </p>
                
                {selectedOption === 'guest' && (
                  <div className="space-y-2 mt-3 pt-3 border-t">
                    <Label htmlFor="displayName" className="text-sm font-medium">
                      Display Name
                    </Label>
                    <Input
                      id="displayName"
                      placeholder="Enter your name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={50}
                      className="h-9"
                      autoFocus
                    />
                    <Button 
                      className="w-full mt-2" 
                      onClick={handleJoinAsGuest}
                      disabled={!displayName.trim()}
                    >
                      <Video className="size-4 mr-2" />
                      Join Meeting
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Option 2: Sign Up & Join */}
          <div 
            className={`border-2 rounded-lg p-4 cursor-pointer transition-all ${
              selectedOption === 'signup' 
                ? 'border-primary bg-primary/5 shadow-sm' 
                : 'border-border hover:border-primary/50 hover:bg-accent/50'
            }`}
            onClick={() => {
              setSelectedOption('signup');
              handleSignUp();
            }}
          >
            <div className="flex items-start gap-3">
              <LogIn className="size-5 mt-1 text-muted-foreground flex-shrink-0" />
              <div className="flex-1">
                <h3 className="font-semibold">Sign Up & Join Organization</h3>
                <p className="text-sm text-muted-foreground">
                  Create an account and get full access to projects and recordings.
                </p>
              </div>
            </div>
          </div>

          {/* Already have an account */}
          <div className="text-center pt-2 border-t">
            <p className="text-sm text-muted-foreground">
              Already have an account?{' '}
              <button 
                onClick={() => navigate(`/login?returnTo=${encodeURIComponent(`/live-call/${meetingCode}`)}`)}
                className="text-primary hover:underline font-medium"
              >
                Sign In
              </button>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

