"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { VideoGrid } from "@/components/partials/video-grid"
import type { VideoItem } from "@/components/partials/video-gallery"
import { Button } from "@/components/ui/button"
import { useSearchParams } from "react-router-dom"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Progress from "@/components/ui/progress"
import { RotateCcw, AlertCircle, X, Plus, ChevronRight } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { useMultipartUpload, type UploadProgress } from "@/hooks/use-multipart-upload"
import { apiUrl, coerceArrayResponse } from "@/lib/api"
import { NewVideoButton } from "@/components/partials/new-video-button"
import { ProjectQuickJoinModal } from "@/components/partials/project-quick-join-modal"
import { videoStorage } from "@/lib/video-storage"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

type SortKey = "date" | "views" | "comments" | "shares" | "title"

type ProjectListResponse = {
  slug: string;
  name: string;
}

export type VideoGalleryPageProps = {
  title?: string
  items: VideoItem[]
  defaultSort?: SortKey
  showProjectInsteadOfUploader?: boolean
  description?: string
  currentProjectSlug?: string
  allowUpload?: boolean
  loading?: boolean
  userAvatar?: string
  userName?: string
}

export default function VideoGalleryPage({ title = "Videos", items, defaultSort = "date", showProjectInsteadOfUploader, description, currentProjectSlug, allowUpload, loading, userAvatar, userName }: VideoGalleryPageProps) {
  const { profile } = useAuth()
  const { uploadVideo, isUploading } = useMultipartUpload()
  const [searchParams, setSearchParams] = useSearchParams()
  const isReflectionsGallery = currentProjectSlug === "reflections"
  const dateParam = searchParams.get("date") ?? ""
  const fromParam = searchParams.get("from") ?? ""
  const toParam = searchParams.get("to") ?? ""
  const initialSort = (() => {
    const s = (searchParams.get("sort") || defaultSort) as SortKey
    return ["date","views","comments","shares","title"].includes(s) ? s : defaultSort
  })()
  const [query, setQuery] = useState<string>(searchParams.get("q") ?? "")
  const [sort, setSort] = useState<SortKey>(initialSort)
  const [startDate, setStartDate] = useState<string>(searchParams.get("from") ?? "")
  const [endDate, setEndDate] = useState<string>(searchParams.get("to") ?? "")
  const [reflectionTaskProjectSlug, setReflectionTaskProjectSlug] = useState<string>(searchParams.get("reflectionTaskProjectSlug") ?? "")
  const [reflectionFilterProjects, setReflectionFilterProjects] = useState<Array<{slug: string, name: string}>>([])
  const [loadingReflectionFilterProjects, setLoadingReflectionFilterProjects] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadTitle, setUploadTitle] = useState("")
  const [uploadProject, setUploadProject] = useState(currentProjectSlug || "")
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [projects, setProjects] = useState<Array<{slug: string, name: string}>>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [hasNoProjects, setHasNoProjects] = useState(false)
  const [teamProjectsExist, setTeamProjectsExist] = useState(false)

  const [isProjectMember, setIsProjectMember] = useState<boolean>(true) // Default to true for non-project pages
  const [checkingMembership, setCheckingMembership] = useState(false)
  const [joiningProject, setJoiningProject] = useState(false)
  const [showQuickJoinModal, setShowQuickJoinModal] = useState(false)
  const [hasSavedVideo, setHasSavedVideo] = useState(false)
  const canUpload = Boolean(uploadTitle.trim() && uploadProject && uploadFile)

  const startUpload = async () => {
    if (!canUpload || isUploading) return

    setUploadError(null)
    setUploadProgress(null)

    let uploadedVideoId = ''
    const placeholderId = `pending-${Date.now()}`

    const result = await uploadVideo(uploadFile!, uploadProject, uploadTitle.trim(), {
      onProgress: (progress) => {
        setUploadProgress(progress)
        if (progress.stage === 'done') {
          // Add the uploaded video to the pending items
          const id = uploadedVideoId || placeholderId
          const nameFromSlug = (slug: string) => slug
            .replace(/[-_]/g, ' ')
            .split(' ')
            .filter(Boolean)
            .map(w => w[0]?.toUpperCase() + w.slice(1))
            .join(' ')
          setPendingItems(prev => ([
            {
              id,
              title: uploadTitle.trim(),
              createdAt: new Date().toISOString(),
              projectSlug: uploadProject,
              projectName: nameFromSlug(uploadProject),
              uploadedById: profile?.id,
              uploadedBy: (profile?.name as string) || 'You',
              uploadedByAvatar: (typeof profile?.picture === 'string') ? profile.picture : undefined,
              state: 'processing',
              processing: true,
              views: 0,
              comments: 0,
              shares: 0,
            },
            ...prev,
          ]))
          // Close modal after successful upload and reload page
          setTimeout(() => {
            setUploadOpen(false)
            window.location.reload()
          }, 1000)
        } else if (progress.stage === 'error') {
          setUploadError(progress.error || 'Upload failed')
        }
      }
    })

    if (result.success) {
      uploadedVideoId = result.videoId
      await videoStorage.clearVideo()
      setPendingItems(prev => prev.map(item => item.id === placeholderId ? { ...item, id: uploadedVideoId } : item))
    } else if (result.error) {
      setUploadError(result.error)
    }
  }

  // Set page title
  useEffect(() => {
    document.title = title ? `${title} - Ascents Dialog` : 'Videos - Ascents Dialog'
    
    // Check for saved video on mount
    const checkSaved = async () => {
      const saved = await videoStorage.hasSavedVideo()
      setHasSavedVideo(saved)
    }
    checkSaved()
  }, [title, uploadOpen])

  // Reset and default project when opening modal
  useEffect(() => {
    if (uploadOpen) {
      setUploadProject(currentProjectSlug || "")
      setUploadTitle("")
      setUploadFile(null)
      setUploadProgress(null)
      setUploadError(null)
      
      // Fetch projects for the dropdown
      const fetchProjects = async () => {
        setLoadingProjects(true)
        try {
          // Fetch user's projects
          const myResponse = await fetch(apiUrl('/me/projects'), { credentials: 'include' })
          if (myResponse.ok) {
            const myPayload = await myResponse.json()
            const myList = Array.isArray(myPayload) ? myPayload : (Array.isArray(myPayload?.projects) ? myPayload.projects : [])
            const mappedList = myList.map((p: { slug: string; name: string }) => ({ slug: p.slug, name: p.name }))
            setProjects(mappedList)
            setHasNoProjects(mappedList.length === 0)
          }
          // Fetch all team projects to check if any exist
          const teamResponse = await fetch(apiUrl('/projects'), { credentials: 'include' })
          if (teamResponse.ok) {
            const teamPayload = await teamResponse.json()
            const teamData = coerceArrayResponse<ProjectListResponse>(teamPayload)
            setTeamProjectsExist(teamData && teamData.length > 0)
          }
        } catch (error) {
          console.error('Failed to fetch projects:', error)
          setHasNoProjects(false)
          setTeamProjectsExist(false)
        } finally {
          setLoadingProjects(false)
        }
      }
      
      fetchProjects()
    }
  }, [uploadOpen, currentProjectSlug])

  // Check if user is a member of the current project
  useEffect(() => {
    if (!currentProjectSlug) {
      setIsProjectMember(true) // Not viewing a specific project, allow upload
      return
    }

    const checkMembership = async () => {
      setCheckingMembership(true)
      try {
        const response = await fetch(apiUrl(`projects/${currentProjectSlug}/members`), { credentials: 'include' })
        if (response.ok) {
          const members = await response.json()
          const userEmail = profile?.email?.toLowerCase()
          const userId = profile?.id
          const isMember = members.some((m: { userId: string; email?: string }) => {
            if (userId && m.userId === userId) return true
            if (userEmail && m.email && m.email.toLowerCase() === userEmail) return true
            return false
          })
          setIsProjectMember(isMember)
        } else {
          // If we can't check, default to not allowing upload to be safe
          setIsProjectMember(false)
        }
      } catch (error) {
        console.error('Failed to check project membership:', error)
        setIsProjectMember(false)
      } finally {
        setCheckingMembership(false)
      }
    }

    checkMembership()
  }, [currentProjectSlug, profile?.email, profile?.id])

  // Join project function
  const handleJoinProject = async () => {
    if (!currentProjectSlug || joiningProject) return
    
    setJoiningProject(true)
    try {
      const response = await fetch(apiUrl(`projects/${currentProjectSlug}/join`), {
        method: 'POST',
        credentials: 'include',
      })
      
      if (response.ok) {
        // Reload the page to refresh the membership status
        window.location.reload()
      } else {
        console.error('Failed to join project:', await response.text())
      }
    } catch (error) {
      console.error('Error joining project:', error)
    } finally {
      setJoiningProject(false)
    }
  }

  const handleLoadLast = async () => {
    try {
      const saved = await videoStorage.getLastVideo()
      if (saved) {
        setUploadTitle(saved.metadata.title)
        if (saved.metadata.projectSlug) {
          setUploadProject(saved.metadata.projectSlug)
        }
        // Convert Blob to File for consistency with uploadFile state
        const file = new File([saved.blob], `recording_${Date.now()}.webm`, {
          type: saved.blob.type || "video/webm",
        })
        setUploadFile(file)
        toast.success("Loaded last saved recording")
      }
    } catch (err) {
      console.error("Failed to load last recording:", err)
      toast.error("Failed to load saved recording")
    }
  }

  const lastAppliedFiltersRef = useRef({ from: "", to: "", date: "" })

  const toStartOfDayUTC = (date: string): number | null => {
    if (!date) return null
    const ts = Date.parse(`${date}T00:00:00.000Z`)
    return Number.isNaN(ts) ? null : ts
  }

  const toEndOfDayUTC = (date: string): number | null => {
    if (!date) return null
    const ts = Date.parse(`${date}T23:59:59.999Z`)
    return Number.isNaN(ts) ? null : ts
  }

  useEffect(() => {
    const last = lastAppliedFiltersRef.current
    if (last.from === fromParam && last.to === toParam && last.date === dateParam) {
      return
    }

    lastAppliedFiltersRef.current = { from: fromParam, to: toParam, date: dateParam }

    const normalizedFrom = fromParam || dateParam || ""
    const normalizedTo = toParam || dateParam || ""

    setStartDate(normalizedFrom)
    setEndDate(normalizedTo)
  }, [fromParam, toParam, dateParam])

  useEffect(() => {
    if (!isReflectionsGallery) {
      setReflectionTaskProjectSlug("")
      setReflectionFilterProjects([])
      return
    }

    const urlValue = searchParams.get("reflectionTaskProjectSlug") ?? ""
    if (urlValue !== reflectionTaskProjectSlug) {
      setReflectionTaskProjectSlug(urlValue)
    }
  }, [isReflectionsGallery, searchParams])

  useEffect(() => {
    if (!isReflectionsGallery) return

    let cancelled = false
    const fetchReflectionProjects = async () => {
      setLoadingReflectionFilterProjects(true)
      try {
        const response = await fetch(apiUrl('/me/projects'), { credentials: 'include' })
        if (!response.ok) {
          throw new Error('Failed to fetch projects')
        }
        const payload = await response.json()
        const data = coerceArrayResponse<ProjectListResponse>(payload)
        if (cancelled) return
        setReflectionFilterProjects(
          data.filter((project) => project.slug !== "reflections"),
        )
      } catch (error) {
        console.error('Failed to fetch reflection filter projects:', error)
        if (!cancelled) {
          setReflectionFilterProjects([])
        }
      } finally {
        if (!cancelled) {
          setLoadingReflectionFilterProjects(false)
        }
      }
    }

    fetchReflectionProjects()

    return () => {
      cancelled = true
    }
  }, [isReflectionsGallery])

  // Sync state changes to URL
  useEffect(() => {
    const next = new URLSearchParams(searchParams)
    if (query) next.set("q", query); else next.delete("q")
    if (startDate) next.set("from", startDate); else next.delete("from")
    if (endDate) next.set("to", endDate); else next.delete("to")
    if (startDate && endDate && startDate === endDate) {
      next.set("date", startDate)
    } else {
      next.delete("date")
    }
    // Only include sort in URL if it differs from default
    if (sort && sort !== defaultSort) next.set("sort", sort); else next.delete("sort")
    if (isReflectionsGallery && reflectionTaskProjectSlug) {
      next.set("reflectionTaskProjectSlug", reflectionTaskProjectSlug)
    } else {
      next.delete("reflectionTaskProjectSlug")
    }
    const curr = searchParams.toString()
    const nxt = next.toString()
    if (curr !== nxt) setSearchParams(next, { replace: true })
  }, [query, sort, startDate, endDate, defaultSort, isReflectionsGallery, reflectionTaskProjectSlug, searchParams, setSearchParams])

  // Local staging for newly uploaded items in processing
  const [pendingItems, setPendingItems] = useState<VideoItem[]>([])

  useEffect(() => {
    setPendingItems(prev => {
      if (prev.length === 0 || items.length === 0) {
        return prev
      }
      const liveIds = new Set(items.map(item => item.id))
      const filtered = prev.filter(item => !liveIds.has(item.id))
      return filtered.length === prev.length ? prev : filtered
    })
  }, [items])

  const filtered = useMemo(() => {
    const raw = query.trim()
    // Extract @mentions (e.g. @alex) to filter by uploader, remaining text for generic search
    const mentionMatches = Array.from(raw.matchAll(/(^|\s)@(\S+)/g))
    const userTerms = mentionMatches.map(m => m[2].toLowerCase())
    const textQ = raw.replace(/(^|\s)@\S+/g, ' ').trim().toLowerCase()

    const localPending = currentProjectSlug
      ? pendingItems.filter(p => p.projectSlug === currentProjectSlug)
      : (allowUpload ? pendingItems : [])
    // Merge and deduplicate by id to avoid doubles
  const merged = [...items, ...localPending]
    const seen = new Set<string>()
    let base = merged.filter(i => {
      if (seen.has(i.id)) return false
      seen.add(i.id)
      return true
    })
    if (userTerms.length > 0) {
      base = base.filter(i => userTerms.some(t => i.uploadedBy?.toLowerCase().includes(t)))
    }
    if (textQ) {
      base = base.filter(i =>
        i.title.toLowerCase().includes(textQ) ||
        i.projectName?.toLowerCase().includes(textQ) ||
        i.uploadedBy?.toLowerCase().includes(textQ)
      )
    }
    // Date range filter (inclusive)
    if (startDate || endDate) {
      const startMs = toStartOfDayUTC(startDate ?? "") ?? Number.NEGATIVE_INFINITY
      const endMs = toEndOfDayUTC(endDate ?? "") ?? Number.POSITIVE_INFINITY
      const minMs = Math.min(startMs, endMs)
      const maxMs = Math.max(startMs, endMs)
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
  }, [items, pendingItems, currentProjectSlug, query, sort, startDate, endDate, allowUpload])

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="rounded-md border bg-card p-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            {userAvatar && userName && (
              <Avatar className="h-8 w-8">
                <AvatarImage src={userAvatar} alt={userName} />
                <AvatarFallback>
                  {userName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            )}
            <div className="text-base font-medium leading-tight">{title} <span className="text-muted-foreground">({filtered.length})</span></div>
          </div>
          <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <input
            placeholder="Search videos… Use @user to filter by uploader"
            value={query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm sm:h-8 sm:w-[220px]"
          />
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="text-xs text-muted-foreground">From</label>
            <input
              type="date"
              value={startDate}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStartDate(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm text-muted-foreground sm:h-8 sm:w-auto"
            />
            <label className="text-xs text-muted-foreground">To</label>
            <input
              type="date"
              value={endDate}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEndDate(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm text-muted-foreground sm:h-8 sm:w-auto"
            />
          </div>
          {isReflectionsGallery && (
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm text-muted-foreground sm:h-8 sm:w-[220px]"
              value={reflectionTaskProjectSlug}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setReflectionTaskProjectSlug(e.target.value)}
              aria-label="Task project filter"
            >
              <option value="">
                {loadingReflectionFilterProjects ? "Loading task projects..." : "All Task Projects"}
              </option>
              {reflectionFilterProjects.map((project) => (
                <option key={project.slug} value={project.slug}>
                  {project.name}
                </option>
              ))}
            </select>
          )}
          <select
            className="h-9 w-full rounded-md border bg-background px-2 text-sm text-muted-foreground sm:h-8 sm:w-[160px]"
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
            size="icon"
            title="Reset filters"
            aria-label="Reset filters"
            onClick={() => {
              setQuery("")
              setStartDate("")
              setEndDate("")
              setSort(defaultSort)
              setReflectionTaskProjectSlug("")
            }}
            className="w-full sm:w-9"
          >
            <RotateCcw className="size-4" />
          </Button>
          {(currentProjectSlug || allowUpload) && (
            <>
              {currentProjectSlug && !isProjectMember && !checkingMembership ? (
                <Button
                  className="w-full sm:w-auto sm:ml-2"
                  onClick={handleJoinProject}
                  disabled={joiningProject}
                >
                  {joiningProject ? 'Joining...' : '+ Join Project'}
                </Button>
              ) : (
                <NewVideoButton
                  onUploadClick={() => setUploadOpen(true)}
                  projectSlug={currentProjectSlug}
                  className="w-full sm:w-auto sm:ml-2"
                  disabled={checkingMembership}
                />
              )}
            </>
          )}
          </div>
        </div>
        {description ? (
          <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{description}</p>
        ) : null}
      </div>

      <VideoGrid items={filtered} showProjectInsteadOfUploader={showProjectInsteadOfUploader} loading={loading} />

      {filtered.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="text-muted-foreground">
            {query || startDate || endDate ? (
              <div>
                <p className="text-lg font-medium">No videos match your filters</p>
                <p className="text-sm">Try adjusting your search or date range</p>
              </div>
            ) : (
              <div>
                <p className="text-lg font-medium">No videos yet</p>
                <p className="text-sm">
                  {allowUpload ? "Upload your first video to get started" : "Videos will appear here when available"}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {uploadOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50" />
          <div className="absolute left-1/2 top-1/2 w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <div className="text-base font-medium">Upload Video</div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setUploadOpen(false)
                  setUploadProgress(null)
                  setUploadError(null)
                }}
                aria-label="Close upload modal"
                disabled={isUploading}
              >
                <X className="size-4" />
              </Button>
            </div>
            {!loadingProjects && hasNoProjects && (
              <div className="mt-4 rounded-md border border-yellow-500/50 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-900 dark:text-yellow-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="size-4 mt-0.5 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <p>You're not a member of any projects yet. {teamProjectsExist ? 'Join a project' : 'Create a project'} to upload videos.</p>
                    <div>
                      {teamProjectsExist ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-600/50 text-yellow-800 dark:text-yellow-200"
                          onClick={() => setShowQuickJoinModal(true)}
                        >
                          <ChevronRight className="mr-1 h-3 w-3" />
                          Join a Project
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-600/50 text-yellow-800 dark:text-yellow-200"
                          onClick={() => window.location.href = '/projects?create=1'}
                        >
                          <Plus className="mr-1 h-3 w-3" />
                          Create a Project
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {/* Large top dropzone */}
              <div className="sm:col-span-2">
                <div
                  className={`rounded-md border border-dashed p-8 sm:p-10 text-center min-h-48 sm:min-h-56 flex flex-col items-center justify-center ${dragActive ? 'bg-muted/40' : ''} ${hasNoProjects ? 'opacity-50 cursor-not-allowed' : ''}`}
                  onDragOver={(e) => {
                    if (hasNoProjects) return
                    e.preventDefault()
                    setDragActive(true)
                  }}
                  onDragLeave={(e) => {
                    if (hasNoProjects) return
                    e.preventDefault()
                    setDragActive(false)
                  }}
                  onDrop={(e) => {
                    if (hasNoProjects) return
                    e.preventDefault()
                    setDragActive(false)
                    const file = e.dataTransfer.files?.[0]
                    if (file) setUploadFile(file)
                  }}
                >
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    className="hidden"
                    id="file-input"
                    disabled={hasNoProjects}
                  />
                  <label htmlFor="file-input" className={`block text-sm ${hasNoProjects ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                    {uploadFile ? (
                      <span className="font-medium">{uploadFile.name}</span>
                    ) : (
                      <div className="flex flex-col items-center gap-3">
                        <span>
                          <span className="font-medium">Drag & drop</span> a video file here, or <span className="underline">browse</span>
                        </span>
                        {hasSavedVideo && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mt-2"
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              handleLoadLast()
                            }}
                          >
                            <RotateCcw className="mr-2 h-4 w-4" />
                            Load Last Recording
                          </Button>
                        )}
                      </div>
                    )}
                  </label>
                  {(isUploading || uploadProgress) && (
                    <div className="mt-4 w-full">
                      <Progress value={uploadProgress?.progress || 0} />
                      <div className="mt-1 text-xs text-muted-foreground">
                        {uploadProgress?.message || 'Preparing upload...'}
                      </div>
                    </div>
                  )}
                  {uploadError && (
                    <div className="mt-4 p-3 bg-destructive/10 border border-destructive/20 rounded-md">
                      <div className="flex items-center gap-2 text-sm text-destructive">
                        <AlertCircle className="size-4" />
                        {uploadError}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      startUpload()
                    }
                  }}
                  placeholder="Enter a title for your video"
                  disabled={hasNoProjects}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="project">Project</Label>
                <select
                  id="project"
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-70"
                  value={uploadProject}
                  onChange={(e) => setUploadProject(e.target.value)}
                  disabled={Boolean(currentProjectSlug) || loadingProjects || hasNoProjects}
                >
                  <option value="">
                    {loadingProjects ? 'Loading projects...' : 'Select a project'}
                  </option>
                  {projects.map((project) => (
                    <option key={project.slug} value={project.slug}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </div>
              
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button 
                variant="outline" 
                onClick={() => {
                  setUploadOpen(false)
                  setUploadProgress(null)
                  setUploadError(null)
                }}
                disabled={isUploading}
              >
                Cancel
              </Button>
              <Button 
                onClick={startUpload} 
                disabled={!canUpload || isUploading || uploadProgress?.stage === 'done'}
              >
                {isUploading ? 'Uploading…' : uploadProgress?.stage === 'done' ? 'Done' : 'Upload'}
              </Button>
            </div>
          </div>
        </div>
      )}
      {showQuickJoinModal && createPortal(
        <ProjectQuickJoinModal
          open={showQuickJoinModal}
          onNext={() => {
            setShowQuickJoinModal(false)
            setHasNoProjects(false)
          }}
          onClose={() => setShowQuickJoinModal(false)}
        />,
        document.body
      )}
    </div>
  )
}
