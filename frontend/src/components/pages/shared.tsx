"use client"
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { VideoGrid } from '@/components/partials/video-grid'
import type { VideoItem } from '@/components/partials/video-gallery'
import { apiUrl } from '@/lib/api'

type SharedVideoResponse = {
  id: string;
  title?: string;
  projectSlug: string;
  createdAt: string;
  thumbnailUrl?: string;
  streamUrl: string;
  downloadUrl: string;
  views?: number;
  comments?: number;
  shares?: number;
}

export default function SharedPage() {
  const { search } = useLocation()
  const [items, setItems] = useState<VideoItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const share = useMemo(() => new URLSearchParams(search).get('share') || '', [search])

  useEffect(() => {
    if (!share) return
    // Try resolving as a project listing first
    fetch(apiUrl(`share/${encodeURIComponent(share)}/videos`))
      .then(async (r) => {
        if (r.ok) {
          const arr = await r.json()
          // Map minimal fields to VideoItem
          const mapped: VideoItem[] = (arr as SharedVideoResponse[]).map(v => ({
            id: v.id,
            title: v.title || 'Untitled',
            projectSlug: v.projectSlug,
            createdAt: v.createdAt,
            thumbnailUrl: v.thumbnailUrl || (v.id ? apiUrl(`videos/${v.id}/thumbnail`) : undefined),
            views: v.views || 0,
            comments: v.comments || 0,
            shares: v.shares || 0,
          }))
          setItems(mapped)
          return
        }
        if (r.status === 404) {
          // try resolving as single video
          return fetch(apiUrl(`share/${encodeURIComponent(share)}/video`))
        }
        throw new Error(`Request failed: ${r.status}`)
      })
      .then(async (r2) => {
        if (!r2) return
        if (r2.ok) {
          const v = await r2.json()
          const item: VideoItem = {
            id: v.id,
            title: v.title || 'Untitled',
            projectSlug: v.projectSlug,
            createdAt: v.createdAt,
            thumbnailUrl: v.thumbnailUrl || (v.id ? apiUrl(`videos/${v.id}/thumbnail`) : undefined),
            views: (v.metrics?.views ?? 0),
            comments: (v.metrics?.comments ?? 0),
            shares: (v.metrics?.shares ?? 0),
          }
          setItems([item])
          return
        }
        throw new Error(`Request failed: ${r2.status}`)
      })
      .catch((e) => {
        setError(e.message || 'Failed to load shared content')
        setItems([])
      })
  }, [share])

  if (!share) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4">
        <div className="rounded-md border p-3 text-sm">No share token provided. Go back <Link className="underline" to="/">home</Link>.</div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="rounded-md border bg-card p-3">
        <div className="text-base font-medium">Shared content</div>
        <div className="text-xs text-muted-foreground">Accessible via link — no sign-in required.</div>
      </div>
      {error ? (
        <div className="rounded-md border p-3 text-sm text-destructive">{error}</div>
      ) : items === null ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-muted-foreground">No items found for this share token.</div>
      ) : (
        <VideoGrid items={items} />
      )}
    </div>
  )
}
