"use client"

import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar"
import { Progress } from "@/components/ui/progress"
import { useAuth } from "@/context/AuthContext"

// Simple quota source: placeholder based on auth state for now.
// Later, wire this to real usage metrics from backend.
export function NavQuota() {
  const { isAuthenticated } = useAuth()

  // Hide entirely if signed out
  if (!isAuthenticated) return null

  // Demo values; replace with real fetched values when available
  const videoLimit = 1000 // max number of videos allowed
  const videosUsed = 420 // number of videos uploaded so far
  const pct = Math.min(100, Math.round((videosUsed / videoLimit) * 100))

  // Approx storage usage in GB (e.g., assume ~30MB/video => 0.03 GB)
  const storageUsedGB = videosUsed * 0.03
  const formatGB = (gb: number) => `${gb.toFixed(1)} GB used`

  return (
    <SidebarMenu className="px-2 pb-2">
      <SidebarMenuItem className="space-y-2 rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">Videos</span>
          <span>{videosUsed}/{videoLimit}</span>
        </div>
        <Progress value={pct} />
        <div className="text-[10px] text-muted-foreground">{formatGB(storageUsedGB)}</div>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export default NavQuota
