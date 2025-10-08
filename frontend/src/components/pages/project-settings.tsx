import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Check, ArrowLeft, ExternalLink, Share, Users } from 'lucide-react'
import { projectIconOptions, type ProjectIconKey } from '@/components/partials/project-icon-options'
import { slugify } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import NotFound from '@/components/pages/not-found'
import ShareLinksModal from '@/components/partials/share-links-modal'

const iconOptions = projectIconOptions
const PROJECT_DESCRIPTION_LIMIT = 280

type ProjectDetail = {
  name: string
  slug: string
  description?: string
  icon?: string
  thumbnailUrl?: string
  createdAt?: string
  updatedAt?: string
  ownerId?: string
  ownerName?: string
}

type ProjectListItem = {
  slug: string
  ownerId?: string
  ownerName?: string
}

type ProjectFormErrors = {
  name?: string
  slug?: string
  description?: string
  thumbnail?: string
}

type FormMessage = {
  kind: 'success' | 'error'
  text: string
}

const ensureValidIcon = (key: string | undefined): ProjectIconKey => {
  return iconOptions.some(opt => opt.key === key) ? (key as ProjectIconKey) : 'folder'
}

export default function ProjectSettingsPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [loading, setLoading] = useState(true)
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [otherSlugs, setOtherSlugs] = useState<string[]>([])
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [iconKey, setIconKey] = useState<ProjectIconKey>('folder')
  const [iconQuery, setIconQuery] = useState('')

  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null)
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null)
  const [thumbnailRemoved, setThumbnailRemoved] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [fieldErrors, setFieldErrors] = useState<ProjectFormErrors>({})
  const [formMessage, setFormMessage] = useState<FormMessage | null>(null)
  const [saving, setSaving] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [membersCount, setMembersCount] = useState<number | null>(null)
  const [membersLoading, setMembersLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!slug) {
        setFetchError('not-found')
        return
      }
      setLoading(true)
      setFetchError(null)
      setFormMessage(null)
      try {
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const [detailRes, listRes] = await Promise.all([
          fetch(`${apiBase}projects/${slug}`, { credentials: 'include' }),
          fetch(`${apiBase}projects`, { credentials: 'include' }),
        ])

        if (detailRes.status === 404) {
          setFetchError('not-found')
          return
        }
        if (!detailRes.ok) {
          throw new Error('Failed to load project')
        }
        const detail: ProjectDetail = await detailRes.json()
        const list: ProjectListItem[] = listRes.ok ? await listRes.json() : []

        if (cancelled) return

        const matchingSummary = list.find(item => item.slug === detail.slug)
        const detailWithOwner: ProjectDetail = {
          ...detail,
          ownerId: detail.ownerId ?? matchingSummary?.ownerId,
          ownerName: detail.ownerName ?? matchingSummary?.ownerName,
        }

        setProject(detailWithOwner)
        setName(detailWithOwner.name)
        setDescription(detailWithOwner.description ?? '')
        setIconKey(ensureValidIcon(detailWithOwner.icon))
        setIconQuery('')
        setThumbnailUrl(detailWithOwner.thumbnailUrl ?? null)
        setThumbnailFile(null)
        setThumbnailRemoved(false)
        setFieldErrors({})

        const others = list
          .map(item => item.slug)
          .filter(projectSlug => projectSlug && projectSlug !== detailWithOwner.slug)
        setOtherSlugs(others)
      } catch (error) {
        if (!cancelled) {
          setFormMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Failed to load project' })
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [slug])

  useEffect(() => {
    return () => {
      if (thumbnailUrl && thumbnailUrl.startsWith('blob:')) {
        URL.revokeObjectURL(thumbnailUrl)
      }
    }
  }, [thumbnailUrl])

  useEffect(() => {
    let cancelled = false
    const loadMembersCount = async () => {
      if (!project?.slug) {
        setMembersCount(null)
        return
      }
      setMembersLoading(true)
      try {
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const response = await fetch(`${apiBase}projects/${project.slug}/members`, { credentials: 'include' })
        if (!response.ok) {
          throw new Error('Failed to load members')
        }
        const data: Array<{ userId: string }> = await response.json()
        if (!cancelled) {
          setMembersCount(data.length)
        }
      } catch (error) {
        console.warn('Failed to load project members count:', error)
        if (!cancelled) {
          setMembersCount(null)
        }
      } finally {
        if (!cancelled) {
          setMembersLoading(false)
        }
      }
    }

    loadMembersCount()

    return () => {
      cancelled = true
    }
  }, [project?.slug])

  const clearStatus = useCallback(() => {
    setFormMessage(null)
  }, [])

  const applyThumbnailFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      setFieldErrors(prev => ({ ...prev, thumbnail: 'Please choose an image file' }))
      return
    }
    setThumbnailUrl(prev => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev)
      }
      return URL.createObjectURL(file)
    })
    setThumbnailFile(file)
    setThumbnailRemoved(false)
    setFieldErrors(prev => {
      if (!prev.thumbnail) return prev
      const next = { ...prev }
      delete next.thumbnail
      return next
    })
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    clearStatus()
  }, [clearStatus])

  const handleRemoveThumbnail = useCallback(() => {
    setThumbnailFile(null)
    setFieldErrors(prev => {
      if (!prev.thumbnail) return prev
      const next = { ...prev }
      delete next.thumbnail
      return next
    })
    setThumbnailUrl(prev => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev)
      }
      return null
    })
    setThumbnailRemoved(Boolean(project?.thumbnailUrl))
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
    clearStatus()
  }, [clearStatus, project?.thumbnailUrl])

  const resetForm = useCallback(() => {
    if (!project) return
    setName(project.name)
    setDescription(project.description ?? '')
    setIconKey(ensureValidIcon(project.icon))
    setIconQuery('')
    setFieldErrors({})
    setFormMessage(null)
    setThumbnailFile(null)
    setThumbnailRemoved(false)
    setThumbnailUrl(prev => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev)
      }
      return project.thumbnailUrl ?? null
    })
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [project])

  const validateForm = useCallback(() => {
    const trimmedName = name.trim()
    const trimmedDesc = description.trim()
    const errors: ProjectFormErrors = {}
    const slugCandidate = trimmedName ? slugify(trimmedName) : ''

    if (!trimmedName) {
      errors.name = 'Project name is required'
    }
    if (!slugCandidate) {
      errors.slug = 'Unable to generate a project slug'
    } else if (project && slugCandidate !== project.slug && otherSlugs.includes(slugCandidate)) {
      errors.slug = 'Another project already uses this slug'
    }
    if (trimmedDesc.length > PROJECT_DESCRIPTION_LIMIT) {
      errors.description = `Description must be ${PROJECT_DESCRIPTION_LIMIT} characters or fewer`
    }

    return { errors, trimmedName, trimmedDesc, slugCandidate }
  }, [name, description, project, otherSlugs])

  const uploadProjectThumbnail = useCallback(async (projectSlug: string, file: File) => {
    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
    const formData = new FormData()
    formData.append('file', file)

    const response = await fetch(`${apiBase}projects/${projectSlug}/thumbnail`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })

    if (!response.ok) {
      throw new Error('Failed to upload thumbnail')
    }

    const result = await response.json()
    return result.thumbnailUrl as string
  }, [])

  const handleSave = useCallback(async () => {
    if (!project || saving) return
    const isReadOnly = Boolean(project.ownerId && project.ownerId !== profile?.id)
    if (isReadOnly) return

    const { errors, trimmedName, trimmedDesc } = validateForm()
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setFormMessage(null)
      return
    }

    setSaving(true)
    setFieldErrors({})
    setFormMessage(null)

    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
      const payload: { name: string; description?: string; icon?: string; thumbnailUrl?: string | null } = {
        name: trimmedName,
        description: trimmedDesc || undefined,
        icon: iconKey,
      }

      if (thumbnailRemoved && project.thumbnailUrl && !thumbnailFile) {
        payload.thumbnailUrl = null
      }

      const response = await fetch(`${apiBase}projects/${project.slug}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      })

      if (!response.ok) {
        let message = 'Failed to update project'
        try {
          const data = await response.json()
          if (typeof data?.message === 'string') {
            message = data.message
          }
        } catch (parseError) {
          console.warn('Failed to parse project update error response', parseError)
        }
        throw new Error(message)
      }

      const updated: ProjectDetail = await response.json()

      const nextProject: ProjectDetail = {
        ...project,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        icon: updated.icon,
        thumbnailUrl: updated.thumbnailUrl ?? (thumbnailRemoved && !thumbnailFile ? undefined : project.thumbnailUrl),
        updatedAt: updated.updatedAt ?? new Date().toISOString(),
      }

      setProject(nextProject)
      setName(nextProject.name)
      setDescription(nextProject.description ?? '')
      setIconKey(ensureValidIcon(nextProject.icon))
      setThumbnailRemoved(false)

      let message: FormMessage | null = null
      let nextPreview = nextProject.thumbnailUrl ?? null

      if (thumbnailFile) {
        try {
          const uploadedUrl = await uploadProjectThumbnail(nextProject.slug, thumbnailFile)
          nextPreview = uploadedUrl
          setProject(prev => prev ? { ...prev, thumbnailUrl: uploadedUrl } : prev)
          message = { kind: 'success', text: 'Project updated and thumbnail uploaded.' }
        } catch (thumbError) {
          console.warn('Failed to upload thumbnail:', thumbError)
          message = { kind: 'error', text: 'Project updated, but uploading the thumbnail failed. Try again later.' }
        }
      }

      setThumbnailFile(null)
      setThumbnailUrl(prev => {
        if (prev && prev.startsWith('blob:')) {
          URL.revokeObjectURL(prev)
        }
        return nextPreview
      })

      if (!message) {
        message = { kind: 'success', text: 'Project updated successfully.' }
      }
      setFormMessage(message)

      window.dispatchEvent(new CustomEvent('projects:changed'))

      if (nextProject.slug !== project.slug) {
        navigate(`/projects/${nextProject.slug}/settings`, { replace: true })
      }
    } catch (error) {
      setFormMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Failed to update project' })
    } finally {
      setSaving(false)
    }
  }, [iconKey, navigate, profile?.id, project, saving, thumbnailFile, thumbnailRemoved, uploadProjectThumbnail, validateForm])

  const slugPreview = useMemo(() => {
    const trimmed = name.trim()
    return trimmed ? slugify(trimmed) : ''
  }, [name])

  const SelectedIcon = useMemo(() => {
    return iconOptions.find(option => option.key === iconKey)?.icon ?? iconOptions[0].icon
  }, [iconKey])

  const isReadOnly = useMemo(() => {
    return Boolean(project?.ownerId && project.ownerId !== profile?.id)
  }, [project?.ownerId, profile?.id])

  const shareResourceKey = useMemo(() => (project?.slug ? `project:${project.slug}` : ''), [project?.slug])

  const shareCurrentUrl = useMemo(() => {
    if (!project?.slug) return ''
    const encodedSlug = encodeURIComponent(project.slug)
    if (typeof window === 'undefined') {
      return `/projects/${encodedSlug}`
    }
    return `${window.location.origin}/projects/${encodedSlug}`
  }, [project?.slug])

  const hasChanges = useMemo(() => {
    if (!project) return false
    const initialName = project.name
    const initialDescription = project.description ?? ''
    const initialIcon = ensureValidIcon(project.icon)
    const initialThumbnail = project.thumbnailUrl ?? null

    const nameChanged = name.trim() !== initialName
    const descriptionChanged = description.trim() !== initialDescription
    const iconChanged = iconKey !== initialIcon
    const thumbnailAdded = Boolean(thumbnailFile)
    const thumbnailDeleted = thumbnailRemoved && Boolean(initialThumbnail)

    return nameChanged || descriptionChanged || iconChanged || thumbnailAdded || thumbnailDeleted
  }, [description, iconKey, name, project, thumbnailFile, thumbnailRemoved])

  if (!slug || fetchError === 'not-found') {
    return <NotFound />
  }

  return (
    <div className="flex flex-1 flex-col gap-6 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-fit px-2"
            onClick={() => navigate('/projects')}
          >
            <ArrowLeft className="mr-2 size-4" />
            Back to projects
          </Button>
          <div>
            <h1 className="text-xl font-semibold leading-tight">Project settings</h1>
            <p className="text-sm text-muted-foreground">
              Update the name, icon, and thumbnail for your project.
            </p>
          </div>
        </div>
        {project && (
          <Button variant="secondary" asChild>
            <Link to={`/projects/${project.slug}`}>
              View project
              <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
        )}
      </div>

      {formMessage && (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            formMessage.kind === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-destructive/60 bg-destructive/10 text-destructive'
          }`}
        >
          {formMessage.text}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>
                <Skeleton className="h-6 w-40" />
              </CardTitle>
              <CardDescription>
                <Skeleton className="h-4 w-56" />
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-32 w-full" />
            </CardContent>
            <CardFooter className="justify-end gap-2">
              <Skeleton className="h-9 w-24" />
              <Skeleton className="h-9 w-32" />
            </CardFooter>
          </Card>
          <div className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-32" />
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-52" />
                <Skeleton className="h-4 w-40" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-36" />
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-9 w-28" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  <Skeleton className="h-6 w-32" />
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-9 w-32" />
              </CardContent>
            </Card>
          </div>
        </div>
      ) : project ? (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Edit details</CardTitle>
              <CardDescription>All changes apply to the whole team.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isReadOnly && (
                <div className="rounded-md border border-amber-400/60 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                  You can view this project, but only the owner can make changes.
                </div>
              )}
              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">Project name</label>
                <input
                  className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                  placeholder="Project name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value)
                    setFieldErrors(prev => {
                      if (!prev.name && !prev.slug) return prev
                      const next = { ...prev }
                      delete next.name
                      delete next.slug
                      return next
                    })
                    clearStatus()
                  }}
                  disabled={isReadOnly}
                />
                {fieldErrors.name && (
                  <p className="text-xs text-destructive">{fieldErrors.name}</p>
                )}
                {slugPreview && (
                  <p className={`text-xs ${fieldErrors.slug ? 'text-destructive' : 'text-muted-foreground'}`}>
                    Slug preview: <span className="font-medium">{slugPreview}</span>
                  </p>
                )}
                {fieldErrors.slug && (
                  <p className="text-xs text-destructive">{fieldErrors.slug}</p>
                )}
              </div>

              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">Icon</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start gap-2" disabled={isReadOnly}>
                      <SelectedIcon className="size-4" />
                      <span className="text-sm">
                        {iconOptions.find(option => option.key === iconKey)?.label}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-[280px]">
                    <div className="border-b p-2">
                      <input
                        className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                        placeholder="Search icons..."
                        value={iconQuery}
                        onChange={(event) => setIconQuery(event.target.value)}
                        disabled={isReadOnly}
                      />
                    </div>
                    <div className="max-h-64 overflow-auto">
                      <div className="grid grid-cols-2 gap-1 p-1">
                        {iconOptions
                          .filter(option =>
                            option.label.toLowerCase().includes(iconQuery.toLowerCase()) ||
                            option.key.includes(iconQuery.toLowerCase())
                          )
                          .map(option => (
                            <DropdownMenuItem
                              key={option.key}
                              className="gap-2"
                              onClick={() => {
                                if (isReadOnly) return
                                setIconKey(option.key)
                                clearStatus()
                              }}
                            >
                              <option.icon className="size-4" />
                              <span className="text-sm">{option.label}</span>
                              {iconKey === option.key ? <Check className="ml-auto size-4" /> : null}
                            </DropdownMenuItem>
                          ))}
                      </div>
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">Thumbnail</label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) {
                      applyThumbnailFile(file)
                    }
                  }}
                  disabled={isReadOnly}
                />
                <div
                  className={`flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-4 text-center ${isReadOnly ? 'opacity-60' : ''}`}
                  onDragOver={(event) => {
                    if (isReadOnly) return
                    event.preventDefault()
                  }}
                  onDrop={(event) => {
                    if (isReadOnly) return
                    event.preventDefault()
                    const file = event.dataTransfer.files?.[0]
                    if (file) {
                      applyThumbnailFile(file)
                    }
                  }}
                >
                  {thumbnailUrl ? (
                    <div className="w-full space-y-2">
                      <div className="overflow-hidden rounded-md border">
                        <div className="aspect-video bg-muted">
                          <img src={thumbnailUrl} alt="Project thumbnail" className="h-full w-full object-cover" />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isReadOnly}
                        >
                          Replace image
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleRemoveThumbnail}
                          disabled={isReadOnly}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground">Drag and drop an image here, or</p>
                      <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isReadOnly}>
                        Choose image
                      </Button>
                    </>
                  )}
                </div>
                {fieldErrors.thumbnail && (
                  <p className="text-xs text-destructive">{fieldErrors.thumbnail}</p>
                )}
                {thumbnailRemoved && project?.thumbnailUrl && (
                  <p className="text-xs text-muted-foreground">
                    The current thumbnail will be removed when you save.
                  </p>
                )}
              </div>

              <div className="grid gap-1">
                <label className="text-xs text-muted-foreground">Description</label>
                <textarea
                  className="min-h-24 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                  placeholder="What is this project about?"
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value)
                    setFieldErrors(prev => {
                      if (!prev.description) return prev
                      const next = { ...prev }
                      delete next.description
                      return next
                    })
                    clearStatus()
                  }}
                  disabled={isReadOnly}
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Optional — max {PROJECT_DESCRIPTION_LIMIT} characters</span>
                  <span>{description.trim().length}/{PROJECT_DESCRIPTION_LIMIT}</span>
                </div>
                {fieldErrors.description && (
                  <p className="text-xs text-destructive">{fieldErrors.description}</p>
                )}
              </div>
            </CardContent>
            <CardFooter className="justify-end gap-2">
              <Button variant="outline" onClick={resetForm} disabled={isReadOnly || !hasChanges || saving}>
                Reset
              </Button>
              <Button onClick={handleSave} disabled={isReadOnly || !hasChanges || saving}>
                {saving ? 'Saving...' : 'Save changes'}
              </Button>
            </CardFooter>
          </Card>

          <div className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Project overview</CardTitle>
                <CardDescription>Quick context for this project.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Owner</span>
                  <span className="font-medium">{project.ownerName || 'Unknown owner'}</span>
                </div>
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Current slug</span>
                  <span className="font-mono text-xs">{project.slug}</span>
                </div>
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Created</span>
                  <span>{project.createdAt ? new Date(project.createdAt).toLocaleString() : '—'}</span>
                </div>
                <div className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Last updated</span>
                  <span>{project.updatedAt ? new Date(project.updatedAt).toLocaleString() : '—'}</span>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Share className="size-4" /> Share links
                </CardTitle>
                <CardDescription>Give external viewers access with unique URLs.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  Create links that bypass authentication for demo reviews or stakeholder previews.
                </p>
              </CardContent>
              <CardFooter className="justify-end gap-2">
                <Button variant="outline" onClick={() => setShareModalOpen(true)}>
                  Manage share links
                </Button>
              </CardFooter>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="size-4" /> Project members
                </CardTitle>
                <CardDescription>Keep your core team in sync.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground">
                  Manage who has access to this project and adjust their roles.
                </p>
                <p className="text-xs text-muted-foreground">
                  {membersLoading ? 'Loading members…' : membersCount === null ? 'Members data unavailable.' : `${membersCount} member${membersCount === 1 ? '' : 's'} currently have access.`}
                </p>
                {isReadOnly ? (
                  <p className="text-xs text-muted-foreground">Only the project owner can update members.</p>
                ) : null}
              </CardContent>
              <CardFooter className="justify-end gap-2">
                <Button
                  variant="outline"
                  disabled={isReadOnly}
                  onClick={() => {
                    if (!project) return
                    navigate(`/projects/${project.slug}/members`, {
                      state: { from: `/projects/${project.slug}/settings` },
                    })
                  }}
                >
                  Manage members
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-destructive/60 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          We couldn't load this project. Try refreshing the page.
        </div>
      )}

      {project ? (
        <ShareLinksModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          resourceKey={shareResourceKey}
          resourceTitle={project.name}
          currentUrl={shareCurrentUrl}
          currentUserName={String(profile?.name || 'You')}
        />
      ) : null}
    </div>
  )
}
