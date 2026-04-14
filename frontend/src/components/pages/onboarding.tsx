import { useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { ChevronLeft, ChevronRight, Sparkles, Search, BarChart3, Lightbulb, FolderKanban, PlayCircle, Users, Loader2 } from 'lucide-react'
import { TeamCreateForm } from '@/components/partials/team-create'
import { JoinTeamCard } from '@/components/partials/join-team-card'
import { apiUrl } from '@/lib/api'
import { useGuestOnboarding } from '@/hooks/useGuestOnboarding'

export default function OnboardingPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()
  const { data: guestData, isGuest, clearAll, save: saveGuestData } = useGuestOnboarding()
  
  // Get meeting code from guest data or URL params
  const meetingCode = guestData?.meetingCode || searchParams.get('invite')
  const teamInviteCode = guestData?.teamInviteCode || searchParams.get('teamCode')
  const projectSlug = guestData?.projectSlug
  
  // State for fetching invite code if missing
  const [isFetchingInviteCode, setIsFetchingInviteCode] = useState(false)
  const [inviteCodeError, setInviteCodeError] = useState<string | null>(null)
  const hasEstablishedGuestTeamContext = isGuest && !!meetingCode && !!profile?.team

  
  // Project info state
  const [projectInfo, setProjectInfo] = useState<{ name: string; description?: string } | null>(
    guestData?.projectName ? { name: guestData.projectName } : null
  )
  const [loadingProjectInfo, setLoadingProjectInfo] = useState(false)
  
  useEffect(() => {
    if (isGuest && meetingCode && !hasEstablishedGuestTeamContext && !teamInviteCode && !isFetchingInviteCode && !inviteCodeError) {
      setIsFetchingInviteCode(true);
      setInviteCodeError(null);
      
      fetch(apiUrl(`calls/team-invite-code/${encodeURIComponent(meetingCode)}`), {
        credentials: 'include',
      })
        .then(async res => {
          if (res.ok) {
            return res.json();
          }
          
          const errorData = await res.json().catch(() => ({ error: { message: 'Unknown error' } }));
          const errorMessage = errorData.error?.message || errorData.message || 'Failed to fetch team invite code';
          
          if (res.status === 400) {
            throw new Error(errorMessage || 'This meeting is not associated with a team.');
          } else if (res.status === 404) {
            throw new Error('Meeting not found. Please check the meeting code.');
          } else {
            throw new Error(errorMessage);
          }
        })
        .then(data => {
          saveGuestData({
            teamInviteCode: data.teamInviteCode,
            projectName: projectInfo?.name,
          });
        })
        .catch(err => {
          setInviteCodeError(err.message || 'Failed to load team invite code');
        })
        .finally(() => {
          setIsFetchingInviteCode(false);
        });
    }
  }, [isGuest, meetingCode, hasEstablishedGuestTeamContext, teamInviteCode, isFetchingInviteCode, inviteCodeError, guestData, saveGuestData, projectInfo?.name])

  // Fetch project info if we have projectSlug but no name
  useEffect(() => {
    if (projectSlug && !projectInfo && !loadingProjectInfo) {
      setLoadingProjectInfo(true)
      fetch(apiUrl(`projects/${projectSlug}/info`), {
        credentials: 'include',
      })
        .then(res => {
          if (res.ok) {
            return res.json()
          }
          return null
        })
        .then(data => {
          if (data?.projectName) {
            setProjectInfo({ name: data.projectName })
            // Update guest data with project name
            if (guestData) {
              // Use the hook's save function if available, or update directly
            }
          }
        })
        .catch(err => {
          console.error('Failed to fetch project info:', err)
        })
        .finally(() => {
          setLoadingProjectInfo(false)
        })
    }
  }, [projectSlug, projectInfo, loadingProjectInfo, guestData])

  useEffect(() => {
    if (profile?.team && !isGuest && !meetingCode) {
      navigate('/')
    }
  }, [profile?.team, isGuest, meetingCode, navigate])

  useEffect(() => {
    if (hasEstablishedGuestTeamContext && meetingCode) {
      navigate(`/live-call/${meetingCode}`, { replace: true })
    }
  }, [hasEstablishedGuestTeamContext, meetingCode, navigate])

  useEffect(() => {
    if (meetingCode && !profile?.team && !isGuest) {
      fetch(apiUrl('/teams'), { credentials: 'include' })
        .then(res => res.ok ? res.json() : [])
        .then(teams => {
          if (teams.length > 0) {
            const firstTeam = teams[0]
            fetch(apiUrl('teams/switch'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ teamId: firstTeam.id }),
            }).then(() => {
              navigate(`/live-call/${meetingCode}`)
            })
          }
        })
        .catch(() => {})
    }
  }, [meetingCode, profile?.team, isGuest, navigate])

  const steps = useMemo(() => ([
    { key: 'intro', title: 'Intro' },
    { key: 'projects', title: 'Projects' },
    { key: 'videos', title: 'Videos' },
    { key: 'team', title: 'Team' },
    { key: 'project-join', title: 'Join Project' },
  ] as const), [])
  
  const [stepIndex, setStepIndex] = useState(() => {
    const isGuestFromUrl = searchParams.get('guest') === 'true'
    const actualIsGuest = isGuest || isGuestFromUrl
    const actualMeetingCode = meetingCode || searchParams.get('invite')
    
    if (actualIsGuest && actualMeetingCode) {
      const projectJoinIndex = steps.findIndex(s => s.key === 'project-join')
      if (projectJoinIndex >= 0) {
        return projectJoinIndex
      }
      const teamStepIndex = steps.findIndex(s => s.key === 'team')
      return teamStepIndex
    } else if (actualMeetingCode) {
      const teamStepIndex = steps.findIndex(s => s.key === 'team')
      return teamStepIndex
    }
    return 0
  })

  useEffect(() => {
    const isGuestFromUrl = searchParams.get('guest') === 'true'
    const actualIsGuest = isGuest || isGuestFromUrl
    const actualMeetingCode = meetingCode || searchParams.get('invite')
    
    if (actualIsGuest && actualMeetingCode) {
      const projectJoinIndex = steps.findIndex(s => s.key === 'project-join')
      if (projectJoinIndex >= 0 && stepIndex !== projectJoinIndex) {
        setStepIndex(projectJoinIndex)
      }
    } else if (actualMeetingCode && !actualIsGuest) {
      const teamStepIndex = steps.findIndex(s => s.key === 'team')
      if (stepIndex !== teamStepIndex) {
        setStepIndex(teamStepIndex)
      }
    }
  }, [meetingCode, isGuest, stepIndex, searchParams, steps])

  const onTeamCreated = async (team: { id: string }) => {
    await fetch(apiUrl('teams/switch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ teamId: team.id }),
    })
    // If there's a meeting code, navigate to the meeting screen instead of home
    if (meetingCode) {
      navigate(`/live-call/${meetingCode}`)
    } else {
      navigate('/')
    }
  }

  const onProjectJoined = async (team: { id: string }) => {
    // Switch to team
    await fetch(apiUrl('teams/switch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ teamId: team.id }),
    })
    
    // Clear ALL guest data (comprehensive cleanup)
    clearAll()
    
    // Redirect to dashboard with meeting code
    if (meetingCode) {
      navigate(`/?meeting=${meetingCode}`)
    } else {
      navigate('/')
    }
  }

  // joining handled inside JoinTeamCard

  return (
  <div className="min-h-svh grid grid-rows-[auto,1fr,auto] gap-6 px-12 md:px-16 py-10 md:py-16">
      <header className="max-w-3xl mx-auto text-center space-y-6">
        <div className="flex justify-center">
          <img src="/assets/favicon.png" alt="Ascents Dialog Logo" className="h-16 w-16 md:h-20 md:w-20" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Welcome to Ascents Dialog!</h1>
          <p className="text-muted-foreground">Get set up to share quick video updates—Ascents Dialog will generate AI summaries, transcripts, and highlights so teammates can search and catch up fast, while progress insights and guided prompts help you reflect, align, and plan next steps.</p>
        </div>
      </header>
      <div className="w-full max-w-5xl mx-auto flex flex-col gap-6">
        {steps[stepIndex].key === 'intro' && (
          <Card className="p-8 md:p-10 space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-medium">How Dialog works</h2>
              <p className="text-muted-foreground">Share quick video updates and let AI do the heavy lifting so teammates can catch up fast.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Sparkles className="size-5" /></div>
                <div>
                  <div className="font-medium">AI summaries & transcripts</div>
                  <div className="text-sm text-muted-foreground">Every video is summarized and transcribed automatically.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Search className="size-5" /></div>
                <div>
                  <div className="font-medium">Search what was said</div>
                  <div className="text-sm text-muted-foreground">Find moments by keywords across transcripts.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><BarChart3 className="size-5" /></div>
                <div>
                  <div className="font-medium">Progress insights</div>
                  <div className="text-sm text-muted-foreground">See momentum and trends across projects.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Lightbulb className="size-5" /></div>
                <div>
                  <div className="font-medium">Reflect & plan</div>
                  <div className="text-sm text-muted-foreground">Interactive prompts help capture learnings and next steps.</div>
                </div>
              </div>
            </div>
          </Card>
        )}
        {steps[stepIndex].key === 'projects' && (
          <Card className="p-8 md:p-10 space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-medium">Projects</h2>
              <p className="text-muted-foreground">Group related work, invite collaborators, and see momentum at a glance.</p>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><FolderKanban className="size-5" /></div>
                <div>
                  <div className="font-medium">Organize updates</div>
                  <div className="text-sm text-muted-foreground">Keep work scoped to projects and audiences.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Users className="size-5" /></div>
                <div>
                  <div className="font-medium">Collaborate</div>
                  <div className="text-sm text-muted-foreground">Invite teammates and share context quickly.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><BarChart3 className="size-5" /></div>
                <div>
                  <div className="font-medium">See progress</div>
                  <div className="text-sm text-muted-foreground">Auto insights highlight momentum and gaps.</div>
                </div>
              </div>
            </div>
          </Card>
        )}
        {steps[stepIndex].key === 'videos' && (
          <Card className="p-8 md:p-10 space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-medium">Videos</h2>
              <p className="text-muted-foreground">Record or upload updates—Ascents generates summaries, transcripts, and highlights.</p>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Sparkles className="size-5" /></div>
                <div>
                  <div className="font-medium">Skim summaries</div>
                  <div className="text-sm text-muted-foreground">Catch up in seconds with AI-written recaps.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><PlayCircle className="size-5" /></div>
                <div>
                  <div className="font-medium">Key highlights</div>
                  <div className="text-sm text-muted-foreground">Jump straight to important moments.</div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
                <div className="rounded-full bg-primary/10 p-2 text-primary"><Search className="size-5" /></div>
                <div>
                  <div className="font-medium">Search transcripts</div>
                  <div className="text-sm text-muted-foreground">Full-text search across all videos.</div>
                </div>
              </div>
            </div>
          </Card>
        )}
        {steps[stepIndex].key === 'project-join' && (
          <div className="max-w-2xl mx-auto space-y-6">
            {/* Project Information (just text, no button) */}
            {projectInfo && (
              <div className="text-center space-y-2">
                <h2 className="text-2xl font-semibold">Join {projectInfo.name}</h2>
                {projectInfo.description && (
                  <p className="text-muted-foreground">{projectInfo.description}</p>
                )}
              </div>
            )}
            
            {meetingCode && (
              <div className="text-sm text-muted-foreground p-4 bg-muted/50 rounded-lg text-center">
                <p>Enter the 4-digit team invite code below to join.</p>
              </div>
            )}

            {/* Join Team Card - this is the only action */}
            {isFetchingInviteCode ? (
              <Card className="p-6 md:p-8 space-y-4 h-[24rem] flex items-center justify-center">
                <div className="text-center space-y-2">
                  <Loader2 className="size-8 animate-spin text-primary mx-auto" />
                  <p className="text-sm text-muted-foreground">Loading team invite code...</p>
                </div>
              </Card>
            ) : inviteCodeError ? (
              <Card className="p-6 md:p-8 space-y-4 h-[24rem]">
                <div className="text-center space-y-2">
                  <p className="text-destructive font-medium">Failed to load invite code</p>
                  <p className="text-sm text-muted-foreground">{inviteCodeError}</p>
                  <Button 
                    variant="outline" 
                    onClick={() => {
                      setInviteCodeError(null)
                      setIsFetchingInviteCode(false)
                    }}
                  >
                    Retry
                  </Button>
                </div>
              </Card>
            ) : !teamInviteCode ? (
              <Card className="p-6 md:p-8 space-y-4 h-[24rem]">
                <div className="text-center space-y-2">
                  <p className="text-destructive font-medium">Team invite code is missing</p>
                  <p className="text-sm text-muted-foreground">
                    The invite code should have been loaded automatically. Please contact the meeting organizer.
                  </p>
                </div>
              </Card>
            ) : (
              <JoinTeamCard 
                meetingCode={meetingCode || undefined}
                teamInviteCode={teamInviteCode}
                onTeamJoined={onProjectJoined}
              />
            )}
          </div>
        )}
        {steps[stepIndex].key === 'team' && (
          <div className={`grid ${(meetingCode || isGuest) ? 'md:grid-cols-1' : 'md:grid-cols-2'} gap-6 lg:gap-8 items-start`}>
            {!meetingCode && !isGuest && searchParams.get('guest') !== 'true' ? (
              <Card className="p-6 md:p-8 space-y-4 h-[24rem]">
                <div>
                  <h3 className="text-lg font-medium">Create a new team</h3>
                  <p className="text-muted-foreground text-sm">You'll be the owner. You can invite others later.</p>
                </div>
                <TeamCreateForm onCreated={onTeamCreated} />
              </Card>
            ) : (meetingCode || isGuest) ? (
              <div className="text-sm text-muted-foreground p-4 bg-muted/50 rounded-lg">
                <p>Please use the 4-digit team invite code below to complete your team membership.</p>
              </div>
            ) : null}
            {/* Always show "Join a team" card */}
            <JoinTeamCard 
              meetingCode={meetingCode || undefined}
              teamInviteCode={teamInviteCode || undefined}
              onTeamJoined={() => {
                // Clear all guest data first
                clearAll()
                
                // After joining team, navigate to meeting if guest, otherwise dashboard
                if (meetingCode && isGuest) {
                  navigate(`/live-call/${meetingCode}`)
                } else if (meetingCode) {
                  navigate(`/live-call/${meetingCode}`)
                } else {
                  navigate('/')
                }
              }}
            />
          </div>
        )}
    </div>
      {/* Spacer to avoid overlap with fixed mobile footer */}
      <div className="md:hidden" style={{ height: 'calc(3rem + 1.5rem + env(safe-area-inset-bottom))' }} />
      {/* Step controls: fixed on mobile with safe-area bottom */}
      <div
        className="fixed left-1/2 -translate-x-1/2 z-10 md:hidden"
        style={{ bottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <div className="inline-flex h-12 items-center gap-8 rounded-full border bg-background/80 px-3 py-0 shadow-sm backdrop-blur">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-full"
            onClick={() => setStepIndex(i => Math.max(0, i - 1))}
            disabled={stepIndex === 0}
            aria-label="Previous"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="flex items-center gap-5">
            {steps.map((_, i) => (
              <span key={i} className={`h-2.5 w-2.5 rounded-full ${i === stepIndex ? 'bg-foreground' : 'bg-muted-foreground/40'}`} />
            ))}
          </div>
          <Button
            size="sm"
            className="h-9 rounded-full px-4"
            onClick={() => setStepIndex(i => Math.min(steps.length - 1, i + 1))}
            disabled={stepIndex === steps.length - 1}
          >
            Next <ChevronRight className="ml-1 size-4" />
          </Button>
        </div>
      </div>
      {/* Step controls: desktop fixed (no added layout height) */}
      <div className="hidden md:block fixed left-1/2 bottom-6 -translate-x-1/2 z-10">
  <div className="inline-flex h-12 items-center gap-8 rounded-full border bg-background/80 px-3 py-0 shadow-sm backdrop-blur">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-full"
            onClick={() => setStepIndex(i => Math.max(0, i - 1))}
            disabled={stepIndex === 0}
            aria-label="Previous"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="flex items-center gap-5">
            {steps.map((_, i) => (
              <span key={i} className={`h-2.5 w-2.5 rounded-full ${i === stepIndex ? 'bg-foreground' : 'bg-muted-foreground/40'}`} />
            ))}
          </div>
          <Button
            size="sm"
            className="h-9 rounded-full px-4"
            onClick={() => setStepIndex(i => Math.min(steps.length - 1, i + 1))}
            disabled={stepIndex === steps.length - 1}
          >
            <div className="size-1"></div>Next <ChevronRight className="ml-1 size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
