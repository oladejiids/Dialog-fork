import { useEffect, useMemo, useRef, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ChevronRight, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { apiUrl } from '@/lib/api'
import { ProjectQuickJoinModal } from '@/components/partials/project-quick-join-modal'

interface JoinTeamCardProps {
  meetingCode?: string // Meeting code from signup flow (e.g., "638-785-234")
  teamInviteCode?: string // Explicit team invite code (4-digit)
  onTeamJoined?: (team: { id: string }) => void // Callback when team is joined
}

export function JoinTeamCard({ meetingCode, teamInviteCode, onTeamJoined }: JoinTeamCardProps = {}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [showProjectModal, setShowProjectModal] = useState(false)

  const initialDigits = useMemo(() => {
    if (teamInviteCode && teamInviteCode.length === 4) {
      const digits = teamInviteCode.split('');
      return [
        digits[0] || '',
        digits[1] || '',
        digits[2] || '',
        digits[3] || '',
      ] as [string, string, string, string];
    }
    return ['', '', '', ''] as [string, string, string, string];
  }, [teamInviteCode])

  const [inviteDigits, setInviteDigits] = useState<[string, string, string, string]>(initialDigits)
  const [teamPreview, setTeamPreview] = useState<{ name: string; type: string } | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (teamInviteCode && teamInviteCode.length === 4) {
      const digits = teamInviteCode.split('');
      setInviteDigits([
        digits[0] || '',
        digits[1] || '',
        digits[2] || '',
        digits[3] || '',
      ]);
    } else if (!teamInviteCode) {
      setInviteDigits(['', '', '', '']);
    }
  }, [teamInviteCode])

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

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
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

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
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

  // Fetch team preview when code is complete
  useEffect(() => {
    if (canJoin) {
      const code = inviteDigits.join('')
  fetch(apiUrl(`teams/info/${code}`), {
        credentials: 'include',
      })
        .then(res => {
          if (res.ok) {
            return res.json()
          } else if (res.status === 404) {
            throw new Error('Invalid or expired invite code')
          } else if (res.status === 410) {
            throw new Error('Invite code has expired')
          } else {
            throw new Error('Failed to lookup team')
          }
        })
        .then(data => {
          setTeamPreview({ name: data.name, type: data.type })
          setPreviewError(null)
        })
        .catch(err => {
          setTeamPreview(null)
          setPreviewError(err.message)
        })
    } else {
      setTeamPreview(null)
      setPreviewError(null)
    }
  }, [canJoin, inviteDigits])

  const joinTeam = async () => {
    if (!canJoin) return
    setBusy(true)
    try {
      const code = inviteDigits.join('')
      const body: { meetingCode?: string } = {}
      if (meetingCode) {
        body.meetingCode = meetingCode
      }
      
      const resp = await fetch(apiUrl(`teams/join/${code}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      })
      if (resp.ok) {
        const team = await resp.json()
        await fetch(apiUrl('teams/switch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ teamId: team.id }),
        })
        if (onTeamJoined) {
          onTeamJoined(team)
        } else {
          navigate('/')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-6 md:p-8 space-y-4 h-[24rem]">
      <div>
        <h3 className="text-lg font-medium">Join a team</h3>
        <p className="text-muted-foreground text-sm">Enter your 4‑digit invite code to join an existing team.</p>
      </div>
      <div className="space-y-2">
        <Label id="otp-label" htmlFor="otp-0">Invite Code</Label>
        <div
          className="flex w-full items-center justify-center gap-3"
          role="group"
          aria-labelledby="otp-label"
          onPaste={handlePaste}
        >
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
      {(teamPreview || previewError) && (
        <div aria-live="polite" className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2">
          <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
            <Users className="size-4" />
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            {teamPreview ? (
              <>
                <span className="truncate font-medium">{teamPreview.name}</span>
                <span className="truncate text-xs text-muted-foreground">{teamPreview.type}</span>
              </>
            ) : (
              <span className="truncate text-xs text-destructive">{previewError}</span>
            )}
          </div>
          <ChevronRight className="ml-auto size-4 text-muted-foreground" />
        </div>
      )}
      <Button onClick={joinTeam} disabled={!teamPreview || busy}>Join team</Button>
      <ProjectQuickJoinModal
        open={showProjectModal}
        onNext={() => {
          setShowProjectModal(false)
          navigate('/')
        }}
        onClose={() => setShowProjectModal(false)}
      />
    </Card>
  )
}
