import { useEffect, useMemo } from 'react'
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
import { AlertCircle, CheckCircle2, Users } from 'lucide-react'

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
    const match = location.pathname.match(/\/settings\/(account|security|billing)/)
    return match?.[1] ?? 'account'
  }, [location.pathname])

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
        <TabsList className="w-full grid grid-cols-1 gap-2 sm:grid-cols-3">
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="security">Login & Security</TabsTrigger>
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
