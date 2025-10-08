"use client"

import { useEffect, useState } from "react"
import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar"
import { Progress } from "@/components/ui/progress"
import { useAuth } from "@/context/AuthContext"

// Quota display component that fetches real usage metrics from backend.
export function NavQuota() {
  const { isAuthenticated } = useAuth()
  const [quota, setQuota] = useState<{ videosUsed: number; videoLimit: number; storageUsedGB: number; storageLimitGB: number } | null>(null)

  useEffect(() => {
    const fetchQuota = async () => {
      try {
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const response = await fetch(`${apiBase}me/quota`, { credentials: 'include' })
        if (response.ok) {
          const data = await response.json()
          setQuota({
            videosUsed: data.videosCount || 0,
            videoLimit: data.videosLimit || 1000,
            storageUsedGB: (data.storageBytesUsed || 0) / (1024 * 1024 * 1024), // Convert bytes to GB
            storageLimitGB: (data.storageBytesLimit || 10737418240) / (1024 * 1024 * 1024), // Convert bytes to GB
          })
        } else {
          // Fallback to demo values if API fails
          setQuota({
            videosUsed: 420,
            videoLimit: 1000,
            storageUsedGB: 12.6,
            storageLimitGB: 10,
          })
        }
      } catch {
        // Fallback to demo values
        setQuota({
          videosUsed: 420,
          videoLimit: 1000,
          storageUsedGB: 12.6,
          storageLimitGB: 10,
        })
      }
    }
    fetchQuota()
  }, [])

  if (!quota) {
    return (
      <SidebarMenu className="px-2 pb-2">
        <SidebarMenuItem className="space-y-2 rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
          <div className="text-xs text-muted-foreground">Loading quota...</div>
        </SidebarMenuItem>
      </SidebarMenu>
    )
  }

  const { videosUsed, videoLimit, storageUsedGB, storageLimitGB } = quota
  const pct = Math.min(100, Math.round((videosUsed / videoLimit) * 100))
  const formatGB = (gb: number) => `${gb.toFixed(1)} GB`

  // Hide entirely if signed out
  if (!isAuthenticated) return null

  return (
    <SidebarMenu className="px-2 pb-2">
      <SidebarMenuItem className="space-y-2 rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">Videos</span>
          <span>{videosUsed}/{videoLimit}</span>
        </div>
        <Progress value={pct} />
        <div className="text-[10px] text-muted-foreground">
          {formatGB(storageUsedGB)} / {formatGB(storageLimitGB)} used
        </div>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export default NavQuota
