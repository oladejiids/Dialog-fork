import { useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { ChevronLeft, ChevronRight, Sparkles, Search, BarChart3, Lightbulb, FolderKanban, PlayCircle, Users } from 'lucide-react'
import { TeamCreateForm } from '@/components/partials/team-create'
import { JoinTeamCard } from '@/components/partials/join-team-card'
import { apiUrl } from '@/lib/api'

export default function OnboardingPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  useEffect(() => {
    // If user already has a team selected, go home
    if (profile?.team) navigate('/')
  }, [profile?.team, navigate])

  // join team inputs handled inside JoinTeamCard component

  const steps = [
    { key: 'intro', title: 'Intro' },
    { key: 'projects', title: 'Projects' },
    { key: 'videos', title: 'Videos' },
    { key: 'team', title: 'Team' },
  ] as const
  const [stepIndex, setStepIndex] = useState(0)

  const onTeamCreated = async (team: { id: string }) => {
  await fetch(apiUrl('teams/switch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ teamId: team.id }),
    })
    navigate('/')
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
        {steps[stepIndex].key === 'team' && (
      <div className="grid md:grid-cols-2 gap-6 lg:gap-8 items-start">
    <Card className="p-6 md:p-8 space-y-4 h-[24rem]">
              <div>
                <h3 className="text-lg font-medium">Create a new team</h3>
                <p className="text-muted-foreground text-sm">You’ll be the owner. You can invite others later.</p>
              </div>
              <TeamCreateForm onCreated={onTeamCreated} />
            </Card>
  <JoinTeamCard />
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
