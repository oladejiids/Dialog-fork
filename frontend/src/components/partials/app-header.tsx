import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Button } from '@/components/ui/button'
import { Upload } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import Progress from '@/components/ui/progress'
import { useAuth } from '@/context/AuthContext'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'

type ProjectListResponse = {
  slug: string;
  name: string;
}

export default function AppHeader() {
  const location = useLocation()
  const { profile, loading } = useAuth()
  const segments = location.pathname.split('/').filter(Boolean)
  const st = (location.state || {}) as { videoTitle?: string }
  const isHome = location.pathname === '/'
  const toTitleCase = (str: string) =>
    str
      .toLowerCase()
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  const crumbs = [
    { label: 'Home', to: '/' },
    ...segments.map((seg, idx) => ({
      label: (() => {
  // On video detail route /projects/:slug/:id, replace the last seg with title
  const isVideoDetail = segments[0] === 'projects' && segments.length === 3
        const isLast = idx === segments.length - 1
        if (isVideoDetail && isLast && st.videoTitle) return st.videoTitle
        return toTitleCase(decodeURIComponent(seg.replace(/[-_]/g, ' ')))
      })(),
      to: '/' + segments.slice(0, idx + 1).join('/'),
    })),
  ]

  // Local upload modal state (homepage header upload)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadProject, setUploadProject] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [projects, setProjects] = useState<Array<{slug: string, name: string}>>([])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const uploadTimerRef = useRef<number | null>(null)
  const canUpload = Boolean(uploadTitle.trim() && uploadProject && uploadFile)

  const avatarUrl = profile?.avatarUrl ?? profile?.picture ?? ''
  const fullName = profile?.displayName ?? profile?.name ?? 'You'
  const email = profile?.email ?? ''
  const initials = useMemo(() => {
    const source = fullName?.trim() || email || 'U'
    const parts = source.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    return source.substring(0, 2).toUpperCase()
  }, [fullName, email])
  const showSkeleton = loading || !profile

  const startUpload = () => {
    if (!canUpload || uploading) return
    setUploading(true)
    setProgress(0)
    uploadTimerRef.current = window.setInterval(() => {
      setProgress((p) => {
        const next = p + 7
        if (next >= 100) {
          if (uploadTimerRef.current) {
            window.clearInterval(uploadTimerRef.current)
            uploadTimerRef.current = null
          }
          // Close shortly after finishing
          setTimeout(() => setUploadOpen(false), 400)
          return 100
        }
        return next
      })
    }, 200)
  }

  useEffect(() => {
    if (uploadOpen) {
      setUploadTitle('')
      setUploadProject('')
      setUploadFile(null)
      setUploading(false)
      setProgress(0)
      
      // Fetch projects for the dropdown
      const fetchProjects = async () => {
        setLoadingProjects(true)
        try {
          const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
          const response = await fetch(`${apiBase}projects`, { credentials: 'include' })
          if (response.ok) {
            const data: ProjectListResponse[] = await response.json()
            setProjects(data.map((p: ProjectListResponse) => ({ slug: p.slug, name: p.name })))
          }
        } catch (error) {
          console.error('Failed to fetch projects:', error)
        } finally {
          setLoadingProjects(false)
        }
      }
      
      fetchProjects()
    } else {
      if (uploadTimerRef.current) {
        window.clearInterval(uploadTimerRef.current)
        uploadTimerRef.current = null
      }
    }
  }, [uploadOpen])

  return (
    <header className="sticky top-0 z-50 flex h-16 shrink-0 items-center gap-2 border-b bg-background/95 px-0 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex flex-1 items-center gap-2 px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
        <Breadcrumb>
          <BreadcrumbList>
            {crumbs.map((c, i) => (
              <React.Fragment key={c.to}>
                <BreadcrumbItem className={i === 0 ? 'hidden md:block' : undefined}>
                  {i < crumbs.length - 1 ? (
                    <BreadcrumbLink asChild>
                      <Link to={c.to}>{c.label}</Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage>{c.label}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
                {i < crumbs.length - 1 && (
                  <BreadcrumbSeparator className={i === 0 ? 'hidden md:block' : undefined} />
                )}
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        {/* Right side actions */}
        {isHome && (
          <div className="ml-auto">
            <Button onClick={() => setUploadOpen(true)}>
              <Upload className="mr-2 size-4" /> Upload Video
            </Button>
          </div>
        )}
      </div>
      {uploadOpen && createPortal(
        <div className="fixed inset-0 z-[60]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setUploadOpen(false)} />
          <div className="absolute left-1/2 top-1/2 w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-4 shadow-lg">
            <div className="text-base font-medium">Upload Video</div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {/* Large top dropzone */}
              <div className="sm:col-span-2">
                <div
                  className={`rounded-md border border-dashed p-8 sm:p-10 text-center min-h-48 sm:min-h-56 flex flex-col items-center justify-center ${dragActive ? 'bg-muted/40' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragActive(true)
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault()
                    setDragActive(false)
                  }}
                  onDrop={(e) => {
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
                    id="header-file-input"
                  />
                  <label htmlFor="header-file-input" className="block cursor-pointer text-sm">
                    {uploadFile ? (
                      <span className="font-medium">{uploadFile.name}</span>
                    ) : (
                      <>
                        <span className="font-medium">Drag & drop</span> a video file here, or <span className="underline">browse</span>
                      </>
                    )}
                  </label>
                  {uploading && (
                    <div className="mt-4 w-full">
                      <Progress value={progress} />
                      <div className="mt-1 text-xs text-muted-foreground">Uploading… {Math.round(progress)}%</div>
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="header-title">Title</Label>
                <Input
                  id="header-title"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      startUpload()
                    }
                  }}
                  placeholder="Enter a title"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="header-project">Project</Label>
                <select
                  id="header-project"
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={uploadProject}
                  onChange={(e) => setUploadProject(e.target.value)}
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
                  if (uploadTimerRef.current) {
                    window.clearInterval(uploadTimerRef.current)
                    uploadTimerRef.current = null
                  }
                  setUploading(false)
                  setProgress(0)
                  setUploadOpen(false)
                }}
              >
                Cancel
              </Button>
              <Button onClick={startUpload} disabled={!canUpload}>
                {uploading ? 'Uploading…' : 'Upload'}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </header>
  )
}
