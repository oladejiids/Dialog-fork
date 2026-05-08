import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Check, ArrowLeft, ExternalLink, Users } from 'lucide-react'
import { projectIconOptions, type ProjectIconKey } from '@/components/partials/project-icon-options'
import { slugify } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { useAuth } from '@/context/AuthContext'
import { useRequireAuth } from '@/hooks/use-require-auth'
import NotFound from '@/components/pages/not-found'
import { apiUrl, coerceArrayResponse } from '@/lib/api'
import {
  getProjectSpec,
  updateProjectSpec,
  listProjectSpecVersions,
  restoreProjectSpecVersion,
  listContextFiles,
  attachFilesToContext,
  type FileAsset,
  type ProjectSpecContent,
  type ProjectSpecVersion,
} from '@/lib/files-api'
import { AttachmentPicker } from '@/components/attachments/attachment-picker'
import { AttachmentList } from '@/components/attachments/attachment-list'
import {
  fetchTasks,
  listProjectMilestones,
  listProjectWorkstreams,
  upsertProjectMilestones,
  upsertProjectWorkstreams,
} from '@/lib/tasks-api'
import type { ProjectMilestoneSummary, ProjectWorkstream } from '@/types/tasks'
import type { ApiTask } from '@/types/tasks'

const iconOptions = projectIconOptions
const PROJECT_DESCRIPTION_LIMIT = 280
const EMPTY_SPEC_CONTENT: ProjectSpecContent = {
  goals: '',
  features: '',
  systems: '',
  assets: '',
  testing: '',
  releaseNotes: '',
}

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
  // Accountability Dashboard: project lead = the user other members report
  // to for this project. Optional; nil leaves no reporting manager set.
  leadId?: string | null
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

type MilestoneDraft = {
  id?: number
  name: string
  description: string
  requiredTaskNumbers: number[]
}

type WorkstreamDraft = {
  id?: number
  name: string
}

type ProjectSettingsMember = {
  userId: string
  name?: string
  email?: string
  role?: string
}

const ensureValidIcon = (key: string | undefined): ProjectIconKey => {
  return iconOptions.some(opt => opt.key === key) ? (key as ProjectIconKey) : 'folder'
}

const flattenTaskTree = (items: ApiTask[]): ApiTask[] => {
  const out: ApiTask[] = []
  const seen = new Set<number>()
  const walk = (task: ApiTask) => {
    if (!seen.has(task.id)) {
      seen.add(task.id)
      out.push(task)
    }
    ;(task.children || []).forEach(walk)
  }
  items.forEach(walk)
  return out
}

export default function ProjectSettingsPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { pathname, hash } = useLocation()

  // Require authentication - will redirect to home if not authenticated
  useRequireAuth()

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
  const [membersCount, setMembersCount] = useState<number | null>(null)
  const [membersLoading, setMembersLoading] = useState(false)
  // Project members list cached for the Project Lead picker; same fetch as
  // the count loader so we don't double-call the endpoint.
  const [projectMembers, setProjectMembers] = useState<ProjectSettingsMember[]>([])
  const [leadSaving, setLeadSaving] = useState(false)
  const [specLoading, setSpecLoading] = useState(false)
  const [specSaving, setSpecSaving] = useState(false)
  const [specSummary, setSpecSummary] = useState('')
  const [specContent, setSpecContent] = useState<ProjectSpecContent>(EMPTY_SPEC_CONTENT)
  const [specVersions, setSpecVersions] = useState<ProjectSpecVersion[]>([])
  const [specAttachments, setSpecAttachments] = useState<FileAsset[]>([])
  const [specPendingFiles, setSpecPendingFiles] = useState<FileAsset[]>([])
  const [milestonesLoading, setMilestonesLoading] = useState(false)
  const [milestonesSaving, setMilestonesSaving] = useState(false)
  const [milestoneDrafts, setMilestoneDrafts] = useState<MilestoneDraft[]>([])
  const [workstreamsLoading, setWorkstreamsLoading] = useState(false)
  const [workstreamsSaving, setWorkstreamsSaving] = useState(false)
  const [workstreamDrafts, setWorkstreamDrafts] = useState<WorkstreamDraft[]>([])
  const [projectTasks, setProjectTasks] = useState<ApiTask[]>([])
  const [projectTasksLoading, setProjectTasksLoading] = useState(false)
  const [milestoneTaskSearch, setMilestoneTaskSearch] = useState<Record<number, string>>({})
  const specCardRef = useRef<HTMLDivElement | null>(null)

  // Set page title when project loads
  useEffect(() => {
    if (project?.name) {
      document.title = `${project.name} Settings - Ascents Dialog`
    } else {
      document.title = 'Project Settings - Ascents Dialog'
    }
  }, [project?.name])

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
        const [detailRes, listRes] = await Promise.all([
          fetch(apiUrl(`projects/${slug}`), { credentials: 'include' }),
          fetch(apiUrl('projects'), { credentials: 'include' }),
        ])

        if (detailRes.status === 404) {
          setFetchError('not-found')
          return
        }
        if (!detailRes.ok) {
          throw new Error('Failed to load project')
        }
        const detail: ProjectDetail = await detailRes.json()
        let list: ProjectListItem[] = []
        if (listRes.ok) {
          const payload = await listRes.json()
          list = coerceArrayResponse<ProjectListItem>(payload)
        }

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
        const response = await fetch(apiUrl(`projects/${project.slug}/members`), { credentials: 'include' })
        if (!response.ok) {
          throw new Error('Failed to load members')
        }
        const data: ProjectSettingsMember[] = await response.json()
        if (!cancelled) {
          setMembersCount(data.length)
          setProjectMembers(data)
          const owner = data.find((member) => String(member.role || '').toLowerCase() === 'owner')
          const ownerNameFromMember = (owner?.name || '').trim()
          const ownerEmail = (owner?.email || '').trim()
          const fallbackProfileName =
            owner?.userId && owner.userId === profile?.id
              ? (profile?.displayName || profile?.name || profile?.email || '').trim()
              : ''
          const resolvedOwnerName = ownerNameFromMember || ownerEmail || fallbackProfileName

          setProject((prev) => {
            if (!prev) return prev
            const currentName = (prev.ownerName || '').trim()
            const needsOwnerName = currentName === '' || /^unknown owner$/i.test(currentName)
            const nextOwnerName = needsOwnerName ? (resolvedOwnerName || prev.ownerName) : prev.ownerName
            const nextOwnerId = prev.ownerId || owner?.userId
            if (nextOwnerName === prev.ownerName && nextOwnerId === prev.ownerId) {
              return prev
            }
            return {
              ...prev,
              ownerName: nextOwnerName,
              ownerId: nextOwnerId,
            }
          })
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

  useEffect(() => {
    let cancelled = false
    const loadSpecWorkspace = async () => {
      if (!project?.slug) return
      setSpecLoading(true)
      try {
        const [spec, versions, links] = await Promise.all([
          getProjectSpec(project.slug),
          listProjectSpecVersions(project.slug),
          listContextFiles('project_spec', project.slug),
        ])
        if (cancelled) return
        setSpecContent({
          ...EMPTY_SPEC_CONTENT,
          ...(spec.content || {}),
        })
        setSpecVersions(versions)
        setSpecAttachments(links.map((item) => item.file))
      } catch (err) {
        console.warn('Failed to load spec workspace:', err)
        if (!cancelled) {
          setSpecContent(EMPTY_SPEC_CONTENT)
          setSpecVersions([])
          setSpecAttachments([])
        }
      } finally {
        if (!cancelled) setSpecLoading(false)
      }
    }
    void loadSpecWorkspace()
    return () => {
      cancelled = true
    }
  }, [project?.slug, profile?.displayName, profile?.email, profile?.id, profile?.name])

  useEffect(() => {
    let cancelled = false
    const loadMilestones = async () => {
      if (!project?.slug) return
      setMilestonesLoading(true)
      try {
        const response = await listProjectMilestones(project.slug)
        if (cancelled) return
        const drafts = (response.items || []).map((milestone: ProjectMilestoneSummary) => ({
          id: milestone.id,
          name: milestone.name || '',
          description: milestone.description || '',
          requiredTaskNumbers: (milestone.requiredTasks || []).map((task) => task.taskNumber),
        }))
        setMilestoneDrafts(drafts)
      } catch (err) {
        console.warn('Failed to load milestones:', err)
        if (!cancelled) {
          setMilestoneDrafts([])
        }
      } finally {
        if (!cancelled) setMilestonesLoading(false)
      }
    }
    void loadMilestones()
    return () => {
      cancelled = true
    }
  }, [project?.slug])

  useEffect(() => {
    let cancelled = false
    const loadWorkstreams = async () => {
      if (!project?.slug) return
      setWorkstreamsLoading(true)
      try {
        const response = await listProjectWorkstreams(project.slug)
        if (cancelled) return
        const drafts = (response.items || []).map((item: ProjectWorkstream) => ({
          id: item.id,
          name: item.name || '',
        }))
        setWorkstreamDrafts(drafts)
      } catch (err) {
        console.warn('Failed to load workstreams:', err)
        if (!cancelled) {
          setWorkstreamDrafts([])
        }
      } finally {
        if (!cancelled) setWorkstreamsLoading(false)
      }
    }
    void loadWorkstreams()
    return () => {
      cancelled = true
    }
  }, [project?.slug])

  useEffect(() => {
    let cancelled = false
    const loadProjectTasks = async () => {
      if (!project?.slug) return
      setProjectTasksLoading(true)
      try {
        const response = await fetchTasks({
          projectSlug: project.slug,
          includeChildren: true,
          limit: 500,
        })
        if (cancelled) return
        const flattened = flattenTaskTree(response.items || [])
        flattened.sort((a, b) => a.number - b.number)
        setProjectTasks(flattened)
      } catch (err) {
        console.warn('Failed to load project tasks for milestones:', err)
        if (!cancelled) setProjectTasks([])
      } finally {
        if (!cancelled) setProjectTasksLoading(false)
      }
    }
    void loadProjectTasks()
    return () => {
      cancelled = true
    }
  }, [project?.slug])

  useEffect(() => {
    const shouldFocusSpec = pathname.endsWith('/spec') || hash === '#spec'
    if (!shouldFocusSpec) return
    const timer = window.setTimeout(() => {
      specCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [pathname, hash, specLoading])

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
    const formData = new FormData()
    formData.append('file', file)

    const response = await fetch(apiUrl(`projects/${projectSlug}/thumbnail`), {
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
    // Check read-only status with super admin support
    const effectiveReadOnly = profile?.isSuperAdmin ? false : Boolean(project.ownerId && project.ownerId !== profile?.id)
    if (effectiveReadOnly) return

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
      const payload: { name: string; description?: string; icon?: string; thumbnailUrl?: string | null } = {
        name: trimmedName,
        description: trimmedDesc || undefined,
        icon: iconKey,
      }

      if (thumbnailRemoved && project.thumbnailUrl && !thumbnailFile) {
        payload.thumbnailUrl = null
      }

  const response = await fetch(apiUrl(`projects/${project.slug}`), {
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
  }, [iconKey, navigate, profile?.id, profile?.isSuperAdmin, project, saving, thumbnailFile, thumbnailRemoved, uploadProjectThumbnail, validateForm])

  const handleSaveSpec = useCallback(async () => {
    if (!project?.slug || specSaving) return
    setSpecSaving(true)
    try {
      await updateProjectSpec({
        projectSlug: project.slug,
        content: specContent,
        summary: specSummary.trim() || undefined,
      })
      if (specPendingFiles.length > 0) {
        await attachFilesToContext({
          contextType: 'project_spec',
          contextId: project.slug,
          fileIds: specPendingFiles.map((file) => file.id),
        })
        setSpecPendingFiles([])
      }
      const [versions, links] = await Promise.all([
        listProjectSpecVersions(project.slug),
        listContextFiles('project_spec', project.slug),
      ])
      setSpecVersions(versions)
      setSpecAttachments(links.map((item) => item.file))
      setFormMessage({ kind: 'success', text: 'Project spec saved.' })
    } catch (err) {
      setFormMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save project spec',
      })
    } finally {
      setSpecSaving(false)
    }
  }, [project?.slug, specSaving, specContent, specSummary, specPendingFiles])

  const handleRestoreSpecVersion = useCallback(async (versionId: string) => {
    if (!project?.slug) return
    try {
      const restored = await restoreProjectSpecVersion({
        projectSlug: project.slug,
        versionId,
      })
      setSpecContent({
        ...EMPTY_SPEC_CONTENT,
        ...(restored.content || {}),
      })
      const versions = await listProjectSpecVersions(project.slug)
      setSpecVersions(versions)
      setFormMessage({ kind: 'success', text: 'Spec restored successfully.' })
    } catch (err) {
      setFormMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to restore spec version',
      })
    }
  }, [project?.slug])

  const handleSaveWorkstreams = useCallback(async () => {
    const effectiveReadOnly = profile?.isSuperAdmin ? false : Boolean(project?.ownerId && project.ownerId !== profile?.id)
    if (!project?.slug || workstreamsSaving || effectiveReadOnly) return
    setWorkstreamsSaving(true)
    try {
      const items = workstreamDrafts
        .map((draft, index) => {
          const name = draft.name.trim()
          if (!name) return null
          return {
            name,
            orderIndex: index + 1,
          }
        })
        .filter(Boolean) as Array<{
          name: string
          orderIndex: number
        }>

      const response = await upsertProjectWorkstreams(project.slug, items)
      setWorkstreamDrafts((response.items || []).map((item) => ({ id: item.id, name: item.name || '' })))
      setFormMessage({ kind: 'success', text: 'Workstreams saved.' })
    } catch (err) {
      setFormMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save workstreams',
      })
    } finally {
      setWorkstreamsSaving(false)
    }
  }, [project?.slug, project?.ownerId, profile?.id, profile?.isSuperAdmin, workstreamDrafts, workstreamsSaving])

  const handleSaveMilestones = useCallback(async () => {
    const effectiveReadOnly = profile?.isSuperAdmin ? false : Boolean(project?.ownerId && project.ownerId !== profile?.id)
    if (!project?.slug || milestonesSaving || effectiveReadOnly) return
    setMilestonesSaving(true)
    try {
      const items = milestoneDrafts
        .map((draft, index) => {
          const name = draft.name.trim()
          if (!name) return null
          const uniqueNumbers = Array.from(
            new Set((draft.requiredTaskNumbers || []).filter((value) => Number.isFinite(value) && value > 0)),
          )
          return {
            name,
            description: draft.description.trim(),
            orderIndex: index + 1,
            requiredTaskNumbers: uniqueNumbers,
          }
        })
        .filter(Boolean) as Array<{
        name: string
        description?: string
        orderIndex: number
        requiredTaskNumbers: number[]
      }>

      const response = await upsertProjectMilestones(project.slug, items)
      setMilestoneDrafts(
        (response.items || []).map((milestone) => ({
          id: milestone.id,
          name: milestone.name || '',
          description: milestone.description || '',
          requiredTaskNumbers: (milestone.requiredTasks || []).map((task) => task.taskNumber),
        })),
      )
      setFormMessage({ kind: 'success', text: 'Milestones saved.' })
    } catch (err) {
      setFormMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save milestones',
      })
    } finally {
      setMilestonesSaving(false)
    }
  }, [project?.slug, project?.ownerId, milestonesSaving, milestoneDrafts, profile?.id, profile?.isSuperAdmin])

  const slugPreview = useMemo(() => {
    const trimmed = name.trim()
    return trimmed ? slugify(trimmed) : ''
  }, [name])

  const SelectedIcon = useMemo(() => {
    return iconOptions.find(option => option.key === iconKey)?.icon ?? iconOptions[0].icon
  }, [iconKey])

  const isReadOnly = useMemo(() => {
    // Super admins can edit any project
    if (profile?.isSuperAdmin) return false
    return Boolean(project?.ownerId && project.ownerId !== profile?.id)
  }, [project?.ownerId, profile?.id, profile?.isSuperAdmin])

  const projectTaskByNumber = useMemo(() => {
    const lookup = new Map<number, ApiTask>()
    projectTasks.forEach((task) => {
      lookup.set(task.number, task)
    })
    return lookup
  }, [projectTasks])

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

  const ownerDisplayName = useMemo(() => {
    const byProject = (project?.ownerName || '').trim()
    if (byProject && !/^unknown owner$/i.test(byProject)) {
      return byProject
    }
    if (project?.ownerId && project.ownerId === profile?.id) {
      const mine = (profile?.displayName || profile?.name || profile?.email || '').trim()
      if (mine) return mine
    }
    return byProject || 'Unknown owner'
  }, [project?.ownerId, project?.ownerName, profile?.displayName, profile?.email, profile?.id, profile?.name])

  if (!slug || fetchError === 'not-found') {
    return <NotFound />
  }

  return (
    <div className="flex flex-1 flex-col gap-6 p-3 sm:p-4 overflow-x-hidden">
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
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr] min-w-0">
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
        <>
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr] min-w-0">
          <Card>
            <CardHeader>
              <CardTitle>Edit details</CardTitle>
              <CardDescription>All changes apply to the whole team.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!isReadOnly && profile?.isSuperAdmin && project?.ownerId !== profile?.id && (
                <div className="rounded-md border border-blue-400/60 bg-blue-50 px-3 py-2 text-sm text-blue-700">
                  ⚡ Super Admin Override: You have full editing permissions for this project.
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
                  <span className="font-medium">{ownerDisplayName}</span>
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
                <div className="pt-1">
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/projects/${project.slug}/pm-state`}>Open PM State</Link>
                  </Button>
                </div>
              </CardContent>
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
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="size-4" /> Project lead
                </CardTitle>
                <CardDescription>
                  Other members report to this person on the Accountability Dashboard. They also receive a notification when someone on the project drops below the compliance threshold.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {membersLoading ? (
                  <p className="text-xs text-muted-foreground">Loading members…</p>
                ) : projectMembers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Add project members first to assign a lead.</p>
                ) : (
                  <select
                    value={project?.leadId ?? ''}
                    disabled={isReadOnly || leadSaving}
                    onChange={async (e) => {
                      if (!project) return
                      const next = e.target.value || null
                      setLeadSaving(true)
                      try {
                        const res = await fetch(apiUrl(`projects/${project.slug}/lead`), {
                          method: 'PATCH',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ leadId: next }),
                        })
                        if (!res.ok) throw new Error('failed')
                        const updated = await res.json()
                        setProject((prev) => (prev ? { ...prev, leadId: updated.leadId ?? null } : prev))
                        toast.success('Project lead updated')
                      } catch {
                        toast.error('Failed to update project lead')
                      } finally {
                        setLeadSaving(false)
                      }
                    }}
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  >
                    <option value="">No lead assigned</option>
                    {projectMembers.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name || m.email || m.userId}
                      </option>
                    ))}
                  </select>
                )}
                {isReadOnly ? (
                  <p className="text-xs text-muted-foreground">Only the project owner can change the lead.</p>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
        <Card id="spec-workspace" ref={specCardRef}>
          <CardHeader>
            <CardTitle>Project Spec Workspace</CardTitle>
            <CardDescription>
              Draft goals, systems, and release notes. Attach supporting files and track versions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {specLoading ? (
              <p className="text-sm text-muted-foreground">Loading spec workspace...</p>
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  {[
                    ['goals', 'Goals'],
                    ['features', 'Features'],
                    ['systems', 'Systems'],
                    ['assets', 'Assets'],
                    ['testing', 'Testing'],
                    ['releaseNotes', 'Release notes'],
                  ].map(([key, label]) => (
                    <div key={key as string} className="grid gap-1">
                      <label className="text-xs text-muted-foreground">{label}</label>
                      <textarea
                        className="min-h-24 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                        value={specContent[key as keyof ProjectSpecContent] || ''}
                        onChange={(event) =>
                          setSpecContent((prev) => ({
                            ...prev,
                            [key]: event.target.value,
                          }))
                        }
                        disabled={isReadOnly}
                      />
                    </div>
                  ))}
                </div>

                <div className="grid gap-1">
                  <label className="text-xs text-muted-foreground">
                    Version summary (optional)
                  </label>
                  <input
                    className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    placeholder="What changed in this version?"
                    value={specSummary}
                    onChange={(event) => setSpecSummary(event.target.value)}
                    disabled={isReadOnly}
                  />
                </div>

                <AttachmentPicker
                  value={specPendingFiles}
                  onChange={setSpecPendingFiles}
                  projectSlug={project.slug}
                  disabled={isReadOnly}
                />
                <AttachmentList
                  items={specAttachments}
                  emptyText="No spec files attached yet."
                />

                <div className="flex justify-end">
                  <Button
                    onClick={() => void handleSaveSpec()}
                    disabled={isReadOnly || specSaving}
                  >
                    {specSaving ? 'Saving spec...' : 'Save Spec'}
                  </Button>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Version history</h3>
                  {specVersions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No saved versions yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {specVersions.map((version) => (
                        <div
                          key={version.id}
                          className="flex items-center justify-between rounded-md border px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium">Version {version.version}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {version.summary || 'No summary'} ·{' '}
                              {new Date(version.createdAt).toLocaleString()}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleRestoreSpecVersion(version.id)}
                            disabled={isReadOnly}
                          >
                            Restore
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Workstreams</CardTitle>
            <CardDescription>
              Define your project workstreams (for example: Development, UI, Map Design, Audio). Tasks can only choose from this list.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {workstreamsLoading ? (
              <p className="text-sm text-muted-foreground">Loading workstreams...</p>
            ) : (
              <>
                {workstreamDrafts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No workstreams yet. Add at least one to standardize task assignment.
                  </p>
                ) : null}
                <div className="space-y-2">
                  {workstreamDrafts.map((draft, index) => (
                    <div key={`workstream-${index}`} className="flex items-center gap-2">
                      <div className="w-6 shrink-0 text-center text-xs text-muted-foreground">
                        {index + 1}
                      </div>
                      <input
                        className="h-9 flex-1 rounded-md border bg-background px-2 text-sm"
                        value={draft.name}
                        onChange={(event) =>
                          setWorkstreamDrafts((prev) =>
                            prev.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, name: event.target.value } : item,
                            ),
                          )
                        }
                        disabled={isReadOnly}
                        placeholder="Workstream name"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isReadOnly}
                        onClick={() =>
                          setWorkstreamDrafts((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={isReadOnly}
                    onClick={() => setWorkstreamDrafts((prev) => [...prev, { name: '' }])}
                  >
                    Add workstream
                  </Button>
                  <Button onClick={() => void handleSaveWorkstreams()} disabled={isReadOnly || workstreamsSaving}>
                    {workstreamsSaving ? 'Saving workstreams...' : 'Save workstreams'}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Milestone Tracking</CardTitle>
            <CardDescription>
              Define launch milestones and pick required tasks directly by title/ID for smart progress tracking.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {milestonesLoading ? (
              <p className="text-sm text-muted-foreground">Loading milestones...</p>
            ) : (
              <>
                {milestoneDrafts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No milestones yet. Add one to start tracking launch progress.</p>
                ) : null}

                {milestoneDrafts.map((draft, index) => {
                  const query = (milestoneTaskSearch[index] || '').trim().toLowerCase()
                  const filteredTasks = projectTasks.filter((task) => {
                    if (!query) return true
                    return task.title.toLowerCase().includes(query) || String(task.number).includes(query)
                  })
                  const filteredTaskNumbers = filteredTasks.map((task) => task.number)

                  return (
                    <div key={`milestone-${index}`} className="rounded-md border p-3 space-y-2">
                      <div className="grid gap-1">
                        <label className="text-xs text-muted-foreground">Milestone name</label>
                        <input
                          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                          value={draft.name}
                          onChange={(event) =>
                            setMilestoneDrafts((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, name: event.target.value } : item,
                              ),
                            )
                          }
                          disabled={isReadOnly}
                          placeholder="Milestone name"
                        />
                      </div>
                      <div className="grid gap-1">
                        <label className="text-xs text-muted-foreground">Description</label>
                        <input
                          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                          value={draft.description}
                          onChange={(event) =>
                            setMilestoneDrafts((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, description: event.target.value } : item,
                              ),
                            )
                          }
                          disabled={isReadOnly}
                          placeholder="Optional description"
                        />
                      </div>
                      <div className="grid gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-muted-foreground">
                            Required tasks ({draft.requiredTaskNumbers.length})
                          </label>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isReadOnly || filteredTaskNumbers.length === 0}
                              onClick={() =>
                                setMilestoneDrafts((prev) =>
                                  prev.map((item, itemIndex) => {
                                    if (itemIndex !== index) return item
                                    const next = new Set(item.requiredTaskNumbers)
                                    filteredTaskNumbers.forEach((number) => next.add(number))
                                    return { ...item, requiredTaskNumbers: Array.from(next) }
                                  }),
                                )
                              }
                            >
                              Select filtered
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isReadOnly || draft.requiredTaskNumbers.length === 0}
                              onClick={() =>
                                setMilestoneDrafts((prev) =>
                                  prev.map((item, itemIndex) =>
                                    itemIndex === index ? { ...item, requiredTaskNumbers: [] } : item,
                                  ),
                                )
                              }
                            >
                              Clear
                            </Button>
                          </div>
                        </div>
                        <input
                          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                          value={milestoneTaskSearch[index] || ''}
                          onChange={(event) =>
                            setMilestoneTaskSearch((prev) => ({
                              ...prev,
                              [index]: event.target.value,
                            }))
                          }
                          disabled={isReadOnly || projectTasksLoading}
                          placeholder={projectTasksLoading ? 'Loading tasks...' : 'Search by title or #number'}
                        />
                        <div className="max-h-48 overflow-y-auto rounded-md border bg-background">
                          {filteredTasks.slice(0, 100).map((task) => {
                            const selected = draft.requiredTaskNumbers.includes(task.number)
                            return (
                              <button
                                key={`milestone-${index}-task-${task.id}`}
                                type="button"
                                className={`w-full border-b px-2 py-2 text-left text-sm transition-colors last:border-b-0 ${
                                  selected
                                    ? 'bg-primary/10 text-foreground'
                                    : 'text-muted-foreground hover:bg-muted/50'
                                }`}
                                onClick={() =>
                                  setMilestoneDrafts((prev) =>
                                    prev.map((item, itemIndex) =>
                                      itemIndex === index
                                        ? {
                                            ...item,
                                            requiredTaskNumbers: selected
                                              ? item.requiredTaskNumbers.filter((value) => value !== task.number)
                                              : [...item.requiredTaskNumbers, task.number],
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                disabled={isReadOnly}
                              >
                                <span className="mr-2 font-mono text-xs text-muted-foreground">#{task.number}</span>
                                <span>{task.title}</span>
                              </button>
                            )
                          })}
                          {!projectTasksLoading && projectTasks.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-muted-foreground">No tasks found in this project yet.</p>
                          ) : null}
                          {!projectTasksLoading && projectTasks.length > 0 && filteredTasks.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-muted-foreground">No matching tasks for this search.</p>
                          ) : null}
                        </div>
                        {draft.requiredTaskNumbers.length > 0 ? (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {draft.requiredTaskNumbers
                              .slice()
                              .sort((a, b) => a - b)
                              .map((number) => {
                                const task = projectTaskByNumber.get(number)
                                return (
                                  <button
                                    key={`milestone-${index}-selected-${number}`}
                                    type="button"
                                    className="inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                                    onClick={() =>
                                      setMilestoneDrafts((prev) =>
                                        prev.map((item, itemIndex) =>
                                          itemIndex === index
                                            ? {
                                                ...item,
                                                requiredTaskNumbers: item.requiredTaskNumbers.filter((value) => value !== number),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                    disabled={isReadOnly}
                                    title={task?.title || `Task #${number}`}
                                  >
                                    <span className="font-mono">#{number}</span>
                                    {task?.title ? <span className="ml-1 truncate">{task.title}</span> : null}
                                  </button>
                                )
                              })}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">No required tasks selected yet.</p>
                        )}
                      </div>
                      <div className="flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isReadOnly}
                          onClick={() =>
                            setMilestoneDrafts((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  )
                })}

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={isReadOnly}
                    onClick={() =>
                      setMilestoneDrafts((prev) => [
                        ...prev,
                        { name: '', description: '', requiredTaskNumbers: [] },
                      ])
                    }
                  >
                    Add milestone
                  </Button>
                  <Button onClick={() => void handleSaveMilestones()} disabled={isReadOnly || milestonesSaving}>
                    {milestonesSaving ? 'Saving milestones...' : 'Save milestones'}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
        </>
      ) : (
        <div className="rounded-md border border-destructive/60 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          We couldn't load this project. Try refreshing the page.
        </div>
      )}
    </div>
  )
}

