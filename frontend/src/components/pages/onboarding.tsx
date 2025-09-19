import { useEffect, useMemo, useRef, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
// Using native inputs for OTP-style invite field
import { Label } from '@/components/ui/label'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { TeamCreateForm } from '@/components/partials/team-create'

export default function OnboardingPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [busy, setBusy] = useState(false)
  const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1/'

  useEffect(() => {
    // If user already has a team selected, go home
    if (profile?.team) navigate('/')
  }, [profile?.team])

  // 4-digit OTP-style invite code inputs
  const [inviteDigits, setInviteDigits] = useState<[string, string, string, string]>(['', '', '', ''])
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const steps = [
    { key: 'intro', title: 'Intro' },
    { key: 'projects', title: 'Projects' },
    { key: 'videos', title: 'Videos' },
    { key: 'team', title: 'Team' },
  ] as const
  const [stepIndex, setStepIndex] = useState(0)

  const focusIndex = (i: number) => {
    const el = inputRefs.current[i]
    if (el) {
      el.focus()
      el.select?.()
    }
  }

  const handleDigitChange = (index: number, raw: string) => {
    const val = (raw || '').replace(/\D/g, '').slice(0, 1)
    setInviteDigits(prev => {
      const next = [...prev] as [string, string, string, string]
      next[index] = val
      return next
    })
    if (val && index < 3) focusIndex(index + 1)
  }

  const handleKeyDown = (index: number, e: any) => {
    if (e.key === 'Backspace') {
      const el = inputRefs.current[index]
      if (el && el.value === '' && index > 0) {
        e.preventDefault()
        setInviteDigits(prev => {
          const next = [...prev] as [string, string, string, string]
          next[index - 1] = ''
          return next
        })
        focusIndex(index - 1)
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault()
      focusIndex(index - 1)
    } else if (e.key === 'ArrowRight' && index < 3) {
      e.preventDefault()
      focusIndex(index + 1)
    }
  }

  const handlePaste = (e: any) => {
    const text = e.clipboardData?.getData('text') || ''
    const digits = text.replace(/\D/g, '').slice(0, 4).split('')
    if (digits.length) {
      e.preventDefault?.()
      setInviteDigits(prev => {
        const next = [...prev] as [string, string, string, string]
        for (let i = 0; i < 4; i++) next[i] = digits[i] || ''
        return next
      })
      const lastIdx = Math.min(digits.length, 4) - 1
      focusIndex(Math.max(0, lastIdx))
    }
  }

  const canJoin = useMemo(() => inviteDigits.every(d => d.length === 1), [inviteDigits])

  const onTeamCreated = async (team: { id: string }) => {
    setBusy(true)
    try {
      await fetch(new URL('teams/switch', apiBase).toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ teamId: team.id }),
      })
      navigate('/')
    } finally {
      setBusy(false)
    }
  }

  const joinTeam = async () => {
    if (!canJoin) return
    setBusy(true)
    try {
      const code = inviteDigits.join('')
      const resp = await fetch(new URL('teams/join', apiBase).toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: code }),
      })
      if (resp.ok) {
        const team = await resp.json()
        await fetch(new URL('teams/switch', apiBase).toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ teamId: team.id }),
        })
        navigate('/')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-svh grid grid-rows-[auto,1fr,auto] gap-6 px-6 py-10 md:py-16">
      <header className="max-w-3xl mx-auto text-center space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Welcome to Ascents Dialog!</h1>
        <p className="text-muted-foreground">Let’s get you set up so you can start uploading and sharing videos, catching up with your teammates, and reflecting on your goals.</p>
      </header>
      <div className="w-full max-w-5xl mx-auto flex flex-col gap-6">
        {steps[stepIndex].key === 'intro' && (
      <Card className="p-8 md:p-10 space-y-4">
            <h2 className="text-xl font-medium">How Ascents works</h2>
            <p>Organize effort into projects and share videos with your team and stakeholders.</p>
          </Card>
        )}
        {steps[stepIndex].key === 'projects' && (
      <Card className="p-8 md:p-10 space-y-4">
            <h2 className="text-xl font-medium">Projects</h2>
            <p>Create projects to group related videos. You can add members per project.</p>
          </Card>
        )}
        {steps[stepIndex].key === 'videos' && (
      <Card className="p-8 md:p-10 space-y-4">
            <h2 className="text-xl font-medium">Videos</h2>
            <p>Upload demos, updates, and walkthroughs. Share via permalink when needed.</p>
          </Card>
        )}
        {steps[stepIndex].key === 'team' && (
      <div className="grid md:grid-cols-2 gap-6 lg:gap-8 items-start">
      <Card className="p-6 md:p-8 space-y-4">
              <div>
                <h3 className="text-lg font-medium">Create a new team</h3>
                <p className="text-muted-foreground text-sm">You’ll be the admin. You can invite others later.</p>
              </div>
              <TeamCreateForm apiBase={apiBase} onCreated={onTeamCreated} />
            </Card>
      <Card className="p-6 md:p-8 space-y-4">
              <div>
                <h3 className="text-lg font-medium">Join a team</h3>
                <p className="text-muted-foreground text-sm">Enter your invite code to join an existing team.</p>
              </div>
              <div className="space-y-2">
                <Label id="otp-label" htmlFor="otp-0">Invite code</Label>
                <div className="flex w-full items-center justify-center gap-3" role="group" aria-labelledby="otp-label" onPaste={handlePaste}>
                  {inviteDigits.map((_, i) => (
                    <input
                      key={i}
                      id={`otp-${i}`}
                      ref={el => { inputRefs.current[i] = el }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      name={`otp-${i}`}
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      maxLength={1}
                      className="h-12 w-12 rounded-md border bg-background text-center text-lg font-medium tracking-widest focus:outline-none focus:ring-2 focus:ring-ring"
                      value={inviteDigits[i]}
                      onChange={e => handleDigitChange(i, e.target.value)}
                      onKeyDown={e => handleKeyDown(i, e)}
                    />
                  ))}
                </div>
              </div>
              <Button onClick={joinTeam} disabled={!canJoin || busy}>Join team</Button>
            </Card>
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
