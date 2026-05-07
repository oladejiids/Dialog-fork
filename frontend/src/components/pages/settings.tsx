import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/ui/tabs'
import { useAuth } from '@/context/AuthContext'
import { useRequireAuth } from '@/hooks/use-require-auth'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle2, Users } from 'lucide-react'
import {
  deleteDiscordTimeConverterMe,
  getDiscordIntegrationStatus,
  getDiscordInstallUrl,
  getDiscordLinkStatus,
  getDiscordLinkUrl,
  getDiscordTimeConverterMe,
  getDiscordTimeConverterSettings,
  patchDiscordTimeConverterMe,
  patchDiscordTimeConverterSettings,
  unlinkDiscordLink,
} from '@/lib/comms-api'
import { STANDARD_TIMEZONES } from '@/lib/timezones'
import type { DiscordTimeConverterMe, DiscordTimeConverterSettings } from '@/types/comms'
import { BillingProfileForm } from '@/components/dashboard/billing-profile-form'

export default function SettingsPage() {
  const location = useLocation()
  const navigate = useNavigate()

  // Require authentication - will redirect to home if not authenticated
  useRequireAuth()

  const { profile, loading } = useAuth()

  // Set page title
  useEffect(() => {
    document.title = 'Settings - Ascents Dialog'
  }, [])

  useEffect(() => {
    const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined
    if (hankoApi) {
      import('@teamhanko/hanko-elements').then(({ register }) => {
        register(hankoApi).catch(() => {})
      })
    }
  }, [])

  const currentTab = useMemo(() => {
    const match = location.pathname.match(/\/settings\/(account|security|integrations|billing|invoicing)/)
    return match?.[1] ?? 'account'
  }, [location.pathname])

  const [discordLinked, setDiscordLinked] = useState<boolean | null>(null)
  const [discordUsername, setDiscordUsername] = useState<string | null>(null)
  const [discordTeamConnected, setDiscordTeamConnected] = useState<boolean | null>(null)
  const [discordBlockingReason, setDiscordBlockingReason] = useState<string>('')
  const [discordBusy, setDiscordBusy] = useState(false)
  const [tcSettings, setTcSettings] = useState<DiscordTimeConverterSettings | null>(null)
  const [tcMe, setTcMe] = useState<DiscordTimeConverterMe | null>(null)
  const [tcManualTimezone, setTcManualTimezone] = useState('')
  const [tcBusy, setTcBusy] = useState(false)

  const timezoneOptions = useMemo(
    () => STANDARD_TIMEZONES.map((tz) => ({ value: tz.value, label: `${tz.value} (${tz.offset})` })),
    [],
  )

  const refreshTimeConverter = useCallback(async () => {
    try {
      const [settings, me] = await Promise.all([
        getDiscordTimeConverterSettings().catch(() => null),
        getDiscordTimeConverterMe().catch(() => null),
      ])
      setTcSettings(settings)
      setTcMe(me)
      setTcManualTimezone(me?.manualTimezone ?? '')
    } catch {
      setTcSettings(null)
      setTcMe(null)
    }
  }, [])

  const refreshDiscord = useCallback(async () => {
    try {
      const [linkStatus, integrationStatus] = await Promise.all([
        getDiscordLinkStatus(),
        getDiscordIntegrationStatus().catch(() => null),
      ])
      setDiscordLinked(Boolean(linkStatus?.linked))
      setDiscordUsername(linkStatus?.link?.discordUsername ?? null)
      setDiscordTeamConnected(integrationStatus ? Boolean(integrationStatus.teamConnected) : null)
      setDiscordBlockingReason(integrationStatus?.blockingReason ?? '')
      void refreshTimeConverter()
    } catch {
      setDiscordLinked(false)
      setDiscordTeamConnected(false)
    }
  }, [refreshTimeConverter])

  useEffect(() => {
    if (currentTab === 'integrations') {
      void refreshDiscord()
    }
  }, [currentTab, refreshDiscord])

  const handleTcToggle = useCallback(async (enabled: boolean) => {
    setTcBusy(true)
    try {
      const next = await patchDiscordTimeConverterSettings({ enabled })
      setTcSettings(next)
    } catch {
      toast.error('Failed to update time converter')
    } finally {
      setTcBusy(false)
    }
  }, [])

  const handleTcDefaultTimezone = useCallback(async (defaultTimezone: string) => {
    setTcBusy(true)
    try {
      const next = await patchDiscordTimeConverterSettings({ defaultTimezone })
      setTcSettings(next)
    } catch {
      toast.error('Failed to update default timezone')
    } finally {
      setTcBusy(false)
    }
  }, [])

  const handleTcManualSave = useCallback(async () => {
    const tz = tcManualTimezone.trim()
    if (!tz) return
    setTcBusy(true)
    try {
      const next = await patchDiscordTimeConverterMe({ timezone: tz })
      setTcMe(next)
      toast.success('Discord timezone updated')
    } catch {
      toast.error('Failed to set timezone')
    } finally {
      setTcBusy(false)
    }
  }, [tcManualTimezone])

  const handleTcManualClear = useCallback(async () => {
    setTcBusy(true)
    try {
      await deleteDiscordTimeConverterMe()
      setTcManualTimezone('')
      await refreshTimeConverter()
      toast.success('Manual timezone cleared')
    } catch {
      toast.error('Failed to clear timezone')
    } finally {
      setTcBusy(false)
    }
  }, [refreshTimeConverter])

  const handleDiscordLink = useCallback(async () => {
    setDiscordBusy(true)
    try {
      const { url } = await getDiscordLinkUrl()
      if (url) window.location.href = url
    } catch {
      toast.error('Failed to start Discord link')
    } finally {
      setDiscordBusy(false)
    }
  }, [])

  const handleDiscordUnlink = useCallback(async () => {
    setDiscordBusy(true)
    try {
      await unlinkDiscordLink()
      toast.success('Discord account unlinked')
      await refreshDiscord()
    } catch {
      toast.error('Failed to unlink Discord account')
    } finally {
      setDiscordBusy(false)
    }
  }, [refreshDiscord])

  const handleDiscordInstall = useCallback(async () => {
    setDiscordBusy(true)
    try {
      const { url } = await getDiscordInstallUrl()
      if (url) window.location.href = url
    } catch {
      toast.error('Failed to start Discord install')
    } finally {
      setDiscordBusy(false)
    }
  }, [])

  const displayName = profile?.displayName ?? profile?.name ?? 'Your account'
  const email = profile?.email ?? ''
  const avatarUrl = profile?.avatarUrl ?? profile?.picture ?? ''
  const initials = useMemo(() => {
    const source = displayName?.trim() || email || 'U'
    const parts = source.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    return source.substring(0, 2).toUpperCase()
  }, [displayName, email])

  return (
    <div className="mx-auto w-full max-w-7xl p-4 sm:p-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">Configure your account and workspace preferences.</p>
      </div>
      <Tabs value={currentTab} onValueChange={(v) => navigate(`/settings/${v}`, { replace: true })} className="w-full">
        <TabsList className="w-full grid grid-cols-1 gap-2 sm:grid-cols-5">
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="security">Login & Security</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="invoicing">Invoicing</TabsTrigger>
          <TabsTrigger value="billing">Billing</TabsTrigger>
        </TabsList>

        <TabsContent value="account" className="mt-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <h2 className="text-base font-medium">Profile</h2>
            <p className="text-sm text-muted-foreground">
              This is your current profile information. To update your profile picture, please visit <a href="https://gravatar.com" target="_blank" rel="noopener noreferrer" className="underline">Gravatar</a> and associate your email address.
            </p>

            <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
              {loading ? (
                <Skeleton className="h-16 w-16 rounded-2xl" />
              ) : (
                <Avatar className="h-16 w-16 rounded-2xl">
                  <AvatarImage src={avatarUrl} alt={displayName} />
                  <AvatarFallback className="rounded-2xl text-lg">{initials}</AvatarFallback>
                </Avatar>
              )}

              <div className="flex-1 space-y-2">
                {loading ? (
                  <>
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-52" />
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-lg font-semibold leading-tight">{displayName}</div>
                      <div className="text-sm text-muted-foreground leading-tight">{email || 'No email on file'}</div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      {profile?.emailVerified ? (
                        <CheckCircle2 className="size-4 text-emerald-500" />
                      ) : (
                        <AlertCircle className="size-4 text-amber-500" />
                      )}
                      <span>{profile?.emailVerified ? 'Email verified' : 'Email not verified yet'}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="mt-6 grid gap-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">User ID</span>
                <span className="font-mono text-xs">{profile?.id ?? '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Last synced</span>
                <span>{profile?.lastSyncedAt ? new Date(profile.lastSyncedAt).toLocaleString() : '—'}</span>
              </div>
              {profile?.team && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Active team</span>
                  <div className="flex items-center gap-2 text-sm">
                    <Users className="size-4 text-muted-foreground" />
                    <span className="font-medium">{profile.team.name}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="security" className="mt-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <h2 className="text-base font-medium mb-2">Login & Security</h2>
            <p className="text-sm text-muted-foreground mb-4">Manage your email addresses and credentials.</p>
            <div className="w-full">
              <hanko-profile />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="integrations" className="mt-4 space-y-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-medium">Discord</h2>
                <p className="text-sm text-muted-foreground">
                  Link your Discord account so Dialog can identify you on connected Discord servers.
                </p>
              </div>
              {discordLinked === null ? (
                <Skeleton className="h-6 w-24" />
              ) : discordLinked ? (
                <Badge variant="default" className="gap-1">
                  <CheckCircle2 className="size-3" /> Linked
                </Badge>
              ) : (
                <Badge variant="outline">Not linked</Badge>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {discordLinked ? (
                <>
                  {discordUsername && (
                    <span className="text-sm text-muted-foreground">
                      Connected as <span className="font-medium">{discordUsername}</span>
                    </span>
                  )}
                  <Button variant="outline" size="sm" disabled={discordBusy} onClick={handleDiscordUnlink}>
                    Unlink
                  </Button>
                </>
              ) : (
                <Button size="sm" disabled={discordBusy} onClick={handleDiscordLink}>
                  Link Discord account
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-lg border p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-medium">Discord server</h2>
                <p className="text-sm text-muted-foreground">
                  Install the Dialog bot in your Discord server to enable bot features for this team.
                </p>
              </div>
              {discordTeamConnected === null ? (
                <Skeleton className="h-6 w-28" />
              ) : discordTeamConnected ? (
                <Badge variant="default" className="gap-1">
                  <CheckCircle2 className="size-3" /> Connected
                </Badge>
              ) : (
                <Badge variant="outline">Not connected</Badge>
              )}
            </div>
            {discordBlockingReason && !discordTeamConnected && (
              <p className="mt-3 text-xs text-muted-foreground flex items-start gap-2">
                <AlertCircle className="size-4 mt-0.5 shrink-0 text-amber-500" />
                <span>{discordBlockingReason}</span>
              </p>
            )}
            <div className="mt-4">
              <Button size="sm" variant={discordTeamConnected ? 'outline' : 'default'} disabled={discordBusy} onClick={handleDiscordInstall}>
                {discordTeamConnected ? 'Reinstall bot' : 'Install bot in Discord server'}
              </Button>
            </div>
          </div>

          {discordTeamConnected && (
            <div className="rounded-lg border p-4 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium">Time converter</h2>
                  <p className="text-sm text-muted-foreground">
                    The Dialog bot scans messages for time references and replies with each viewer's local time.
                  </p>
                </div>
                {tcSettings ? (
                  <Badge variant={tcSettings.enabled ? 'default' : 'outline'}>
                    {tcSettings.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                ) : (
                  <Skeleton className="h-6 w-20" />
                )}
              </div>

              {tcSettings && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs uppercase text-muted-foreground">Server default timezone</label>
                    <select
                      className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={tcSettings.defaultTimezone}
                      disabled={tcBusy}
                      onChange={(e) => void handleTcDefaultTimezone(e.target.value)}
                    >
                      {timezoneOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <Button
                      variant={tcSettings.enabled ? 'outline' : 'default'}
                      size="sm"
                      disabled={tcBusy}
                      onClick={() => void handleTcToggle(!tcSettings.enabled)}
                    >
                      {tcSettings.enabled ? 'Disable bot replies' : 'Enable bot replies'}
                    </Button>
                  </div>
                </div>
              )}

              <div className="mt-6 space-y-2">
                <h3 className="text-sm font-medium">Your Discord timezone</h3>
                <p className="text-xs text-muted-foreground">
                  Used when the bot converts times in your messages. Falls back to your last Dialog session's
                  timezone, then the server default.
                </p>
                {tcMe ? (
                  <>
                    <div className="text-xs text-muted-foreground">
                      Effective: <span className="font-medium">{tcMe.effectiveTimezone}</span> ({tcMe.effectiveSource})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="rounded-md border bg-background px-3 py-2 text-sm"
                        value={tcManualTimezone}
                        disabled={tcBusy}
                        onChange={(e) => setTcManualTimezone(e.target.value)}
                      >
                        <option value="">— inherit —</option>
                        {timezoneOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <Button size="sm" disabled={tcBusy || !tcManualTimezone} onClick={handleTcManualSave}>
                        Save
                      </Button>
                      {tcMe.manualTimezone && (
                        <Button size="sm" variant="outline" disabled={tcBusy} onClick={handleTcManualClear}>
                          Clear
                        </Button>
                      )}
                    </div>
                  </>
                ) : (
                  <Skeleton className="h-8 w-full max-w-xs" />
                )}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="invoicing" className="mt-4">
          <BillingProfileForm
            teamId={profile?.team?.id ?? null}
            teamName={profile?.team?.name ?? ''}
          />
        </TabsContent>

        <TabsContent value="billing" className="mt-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <h2 className="text-base font-medium mb-2">Billing</h2>
            <p className="text-sm text-muted-foreground">Billing settings (coming soon).</p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
