"use client"
import { useEffect, useMemo, useState } from "react"
import VideoGrid from "@/components/partials/video-grid"
import type { VideoItem } from "@/components/partials/video-gallery"
import { Button } from "@/components/ui/button"
import { useSearchParams } from "react-router-dom"

type SortKey = "date" | "views" | "comments" | "shares" | "title"

export type VideoGalleryPageProps = {
  title?: string
  items: VideoItem[]
  defaultSort?: SortKey
  showProjectInsteadOfUploader?: boolean
  description?: string
}

export default function VideoGalleryPage({ title = "Videos", items, defaultSort = "date", showProjectInsteadOfUploader, description }: VideoGalleryPageProps) {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialSort = (() => {
    const s = (searchParams.get("sort") || defaultSort) as SortKey
    return ["date","views","comments","shares","title"].includes(s) ? s : defaultSort
  })()
  const [query, setQuery] = useState<string>(searchParams.get("q") ?? "")
  const [sort, setSort] = useState<SortKey>(initialSort)
  const [startDate, setStartDate] = useState<string>(searchParams.get("from") ?? "")
  const [endDate, setEndDate] = useState<string>(searchParams.get("to") ?? "")

  // Sync state changes to URL
  useEffect(() => {
    const next = new URLSearchParams(searchParams)
    if (query) next.set("q", query); else next.delete("q")
    if (startDate) next.set("from", startDate); else next.delete("from")
    if (endDate) next.set("to", endDate); else next.delete("to")
    // Only include sort in URL if it differs from default
    if (sort && sort !== defaultSort) next.set("sort", sort); else next.delete("sort")
    const curr = searchParams.toString()
    const nxt = next.toString()
    if (curr !== nxt) setSearchParams(next, { replace: true })
  }, [query, sort, startDate, endDate, defaultSort, searchParams, setSearchParams])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let base = q
      ? items.filter(i => i.title.toLowerCase().includes(q) || i.uploadedBy?.toLowerCase().includes(q) || i.projectName?.toLowerCase().includes(q))
      : items
    // Date range filter (inclusive)
    if (startDate || endDate) {
      const startMs = startDate ? new Date(startDate).getTime() : Number.NEGATIVE_INFINITY
      const endMsRaw = endDate ? new Date(endDate).getTime() : Number.POSITIVE_INFINITY
      const [minMs, maxMs] = startMs <= endMsRaw ? [startMs, endMsRaw] : [endMsRaw, startMs]
      base = base.filter(i => {
        if (!i.createdAt) return false
        const t = new Date(i.createdAt).getTime()
        return t >= minMs && t <= maxMs
      })
    }
    const sorted = [...base].sort((a, b) => {
      switch (sort) {
        case "views": return (b.views || 0) - (a.views || 0)
        case "comments": return (b.comments || 0) - (a.comments || 0)
        case "shares": return (b.shares || 0) - (a.shares || 0)
        case "title": return a.title.localeCompare(b.title)
        case "date":
        default: {
          const ad = a.createdAt ? new Date(a.createdAt).getTime() : 0
          const bd = b.createdAt ? new Date(b.createdAt).getTime() : 0
          return bd - ad
        }
      }
    })
    return sorted
  }, [items, query, sort, startDate, endDate])

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
      <div className="rounded-md border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-base font-medium">{title} <span className="text-muted-foreground">({filtered.length})</span></div>
          <div className="flex items-center gap-2">
          <input
            placeholder="Search videos…"
            value={query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            className="h-8 w-[220px] rounded-md border bg-background px-2 text-sm"
          />
          <div className="flex items-center gap-1">
            <label className="text-xs text-muted-foreground">From</label>
            <input
              type="date"
              value={startDate}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStartDate(e.target.value)}
              className="h-8 rounded-md border bg-background px-2 text-sm"
            />
            <label className="text-xs text-muted-foreground">To</label>
            <input
              type="date"
              value={endDate}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEndDate(e.target.value)}
              className="h-8 rounded-md border bg-background px-2 text-sm"
            />
          </div>
          <select
            className="h-8 w-[160px] rounded-md border bg-background px-2 text-sm"
            value={sort}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSort(e.target.value as SortKey)}
          >
            <option value="date">Newest</option>
            <option value="views">Most views</option>
            <option value="comments">Most comments</option>
            <option value="shares">Most shares</option>
            <option value="title">Title A–Z</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setQuery("")
              setStartDate("")
              setEndDate("")
              setSort(defaultSort)
            }}
          >
            Reset
          </Button>
          </div>
        </div>
        {description ? (
          <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{description}</p>
        ) : null}
      </div>

      <VideoGrid items={filtered} showProjectInsteadOfUploader={showProjectInsteadOfUploader} />
    </div>
  )
}
