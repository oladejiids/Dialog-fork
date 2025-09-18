import { useEffect } from 'react'
import { register } from '@teamhanko/hanko-elements'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/ui/tabs'

export default function SettingsPage() {
  useEffect(() => {
    const hankoApi = import.meta.env.VITE_HANKO_API_URL as string | undefined
    if (hankoApi) register(hankoApi).catch(() => {})
  }, [])

  return (
    <div className="mx-auto w-full max-w-7xl p-4 sm:p-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">Configure your account and workspace preferences.</p>
      </div>

      <Tabs defaultValue="account" className="w-full">
        <TabsList className="w-full grid grid-cols-1 gap-2 sm:grid-cols-3">
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="security">Login & Security</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
        </TabsList>

        <TabsContent value="account" className="mt-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <h2 className="text-base font-medium mb-2">Profile</h2>
            <p className="text-sm text-muted-foreground">Basic profile details (coming soon).</p>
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

        <TabsContent value="notifications" className="mt-4">
          <div className="rounded-lg border p-4 sm:p-6">
            <h2 className="text-base font-medium mb-2">Notifications</h2>
            <p className="text-sm text-muted-foreground">Notifications settings (coming soon).</p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
