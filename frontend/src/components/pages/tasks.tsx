import { FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Copy,
  Eye,
  Filter,
  Flag,
  FolderKanban,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import { apiUrl } from "@/lib/api"
import {
  createTask,
  deleteTask,
  fetchProjectMembers,
  fetchTasks,
  updateTask,
  type TaskSortDirection,
  type TaskSortKey,
} from "@/lib/tasks-api"
import type { ApiTask, ProjectMember } from "@/types/tasks"

const LABEL_OPTIONS = [
  { value: "feature", label: "Feature" },
  { value: "bug", label: "Bug" },
  { value: "documentation", label: "Documentation" },
  { value: "improvement", label: "Improvement" },
  { value: "ui", label: "UI" },
  { value: "research", label: "Research" },
  { value: "design", label: "Design" },
  { value: "maintenance", label: "Maintenance" },
  { value: "cleanup", label: "Cleanup" },
]

const PRIORITY_OPTIONS = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
]

const STATUS_PRESETS = ["Backlog", "Todo", "In Progress", "Review", "Blocked", "Done", "Canceled"]

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All" },
  ...STATUS_PRESETS.map((value) => ({ value, label: value })),
]

const PRIORITY_FILTER_OPTIONS = [
  { value: "all", label: "All" },
  ...PRIORITY_OPTIONS,
]

const DEFAULT_STATUS = "Todo"
const PRIORITY_FALLBACK = "medium"
const LABEL_FALLBACK = "feature"

type ProjectOption = {
  slug: string
  name: string
}

type TaskAssigneeView = {
  id: string
  name: string
  email: string
  avatarUrl: string
  initials: string
}

type TaskView = {
  key: string
  displayId: string
  projectSlug: string
  projectName: string
  number: number
  title: string
  description: string
  state: string
  stateSlug: string
  progress: number
  priority: string
  label: string
  otherTags: string[]
  assigneeIds: string[]
  assignees: TaskAssigneeView[]
  updatedAt: string
  raw: ApiTask
}

type TaskFormState = {
  projectSlug: string
  title: string
  description: string
  state: string
  priority: string
  label: string
  progress: number
  assignees: string[]
  otherTags: string[]
}

type ProjectGroup = {
  slug: string
  name: string
  tasks: TaskView[]
  total: number
  active: number
  completed: number
  blocked: number
  averageProgress: number
}

type SheetMode = "view" | "edit"

type MembersMap = Record<string, ProjectMember[]>
type MembersLoadingMap = Record<string, boolean>

type TagMetadata = {
  priority: string
  label: string
  otherTags: string[]
}
function toStateSlug(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "-")
}

function fallbackProjectName(slug: string) {
  if (!slug) return "Untitled Project"
  return slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function projectCodeFromName(name: string, slug: string) {
  const trimmed = name.trim()
  if (trimmed.toLowerCase().startsWith("ascents")) {
    return "ASC"
  }
  const letters = trimmed
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
  if (letters.length >= 2) {
    return letters
  }
  const slugLetters = slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
  return slugLetters || "TASK"
}

function formatTaskId(projectName: string, projectSlug: string, number: number) {
  const prefix = projectCodeFromName(projectName, projectSlug)
  return `${prefix}-${String(number).padStart(3, "0")}`
}

function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? "?"
  return ((parts[0][0] ?? "") + (parts[parts.length - 1][0] ?? "")).toUpperCase()
}

function parseTagMetadata(tags?: string[] | null): TagMetadata {
  if (!tags || tags.length === 0) {
    return { priority: PRIORITY_FALLBACK, label: LABEL_FALLBACK, otherTags: [] }
  }
  let priority = PRIORITY_FALLBACK
  let label = LABEL_FALLBACK
  const otherTags: string[] = []
  for (const tag of tags) {
    const normalized = tag.toLowerCase()
    if (normalized.startsWith("priority:")) {
      const value = normalized.split(":")[1]?.trim()
      if (value) {
        priority = PRIORITY_OPTIONS.some((option) => option.value === value) ? value : PRIORITY_FALLBACK
      }
      continue
    }
    if (normalized.startsWith("label:")) {
      const value = normalized.split(":")[1]?.trim()
      if (value) {
        label = LABEL_OPTIONS.some((option) => option.value === value) ? value : LABEL_FALLBACK
      }
      continue
    }
    otherTags.push(tag)
  }
  return { priority, label, otherTags }
}

function composeTags(label: string, priority: string, otherTags: string[]) {
  const clean = otherTags.filter((tag) => tag && tag.trim().length > 0)
  const tags = [...clean]
  if (label) {
    tags.push(`label:${label.toLowerCase()}`)
  }
  if (priority) {
    tags.push(`priority:${priority.toLowerCase()}`)
  }
  return tags
}

function gravatarUrl(email: string) {
  const hash = md5(email.trim().toLowerCase())
  return `https://www.gravatar.com/avatar/${hash}?s=128&d=identicon`
}

function md5(input: string) {
  const rotateLeft = (value: number, shift: number) => (value << shift) | (value >>> (32 - shift))
  const addUnsigned = (a: number, b: number) => {
    const lsw = (a & 0xffff) + (b & 0xffff)
    const msw = (a >>> 16) + (b >>> 16) + (lsw >>> 16)
    return (msw << 16) | (lsw & 0xffff)
  }

  const F = (x: number, y: number, z: number) => (x & y) | (~x & z)
  const G = (x: number, y: number, z: number) => (x & z) | (y & ~z)
  const H = (x: number, y: number, z: number) => x ^ y ^ z
  const I = (x: number, y: number, z: number) => y ^ (x | ~z)

  const FF = (a: number, b: number, c: number, d: number, x: number, s: number, ac: number) => {
    a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac))
    return addUnsigned(rotateLeft(a, s), b)
  }

  const GG = (a: number, b: number, c: number, d: number, x: number, s: number, ac: number) => {
    a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac))
    return addUnsigned(rotateLeft(a, s), b)
  }

  const HH = (a: number, b: number, c: number, d: number, x: number, s: number, ac: number) => {
    a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac))
    return addUnsigned(rotateLeft(a, s), b)
  }

  const II = (a: number, b: number, c: number, d: number, x: number, s: number, ac: number) => {
    a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac))
    return addUnsigned(rotateLeft(a, s), b)
  }

  const convertToWordArray = (bytes: Uint8Array) => {
    const messageLength = bytes.length
    const numberOfWordsTemp1 = messageLength + 8
    const numberOfWordsTemp2 = (numberOfWordsTemp1 - (numberOfWordsTemp1 % 64)) / 64
    const numberOfWords = (numberOfWordsTemp2 + 1) * 16
    const wordArray = new Array<number>(numberOfWords).fill(0)

    let bytePos = 0
    let byteCount = 0
    while (byteCount < messageLength) {
      const wordCount = (byteCount - (byteCount % 4)) / 4
      bytePos = (byteCount % 4) * 8
      wordArray[wordCount] |= bytes[byteCount] << bytePos
      byteCount += 1
    }

    const wordCount = (byteCount - (byteCount % 4)) / 4
    bytePos = (byteCount % 4) * 8
    wordArray[wordCount] |= 0x80 << bytePos
    wordArray[numberOfWords - 2] = messageLength << 3
    wordArray[numberOfWords - 1] = messageLength >>> 29
    return wordArray
  }

  const wordToHex = (value: number) => {
    let hex = ""
    for (let count = 0; count <= 3; count += 1) {
      const byte = (value >>> (count * 8)) & 255
      const temp = "0" + byte.toString(16)
      hex += temp.slice(-2)
    }
    return hex
  }

  const encodeUtf8 = (str: string) => {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str)
    }
    const utf8: number[] = []
    for (let i = 0; i < str.length; i += 1) {
      const charCode = str.charCodeAt(i)
      if (charCode < 0x80) {
        utf8.push(charCode)
      } else if (charCode < 0x800) {
        utf8.push((charCode >> 6) | 0xc0)
        utf8.push((charCode & 0x3f) | 0x80)
      } else if (charCode < 0xd800 || charCode >= 0xe000) {
        utf8.push((charCode >> 12) | 0xe0)
        utf8.push(((charCode >> 6) & 0x3f) | 0x80)
        utf8.push((charCode & 0x3f) | 0x80)
      } else {
        i += 1
        const surrogatePair = 0x10000 + (((charCode & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff))
        utf8.push((surrogatePair >> 18) | 0xf0)
        utf8.push(((surrogatePair >> 12) & 0x3f) | 0x80)
        utf8.push(((surrogatePair >> 6) & 0x3f) | 0x80)
        utf8.push((surrogatePair & 0x3f) | 0x80)
      }
    }
    return new Uint8Array(utf8)
  }

  const x = convertToWordArray(encodeUtf8(input))
  let a = 0x67452301
  let b = 0xefcdab89
  let c = 0x98badcfe
  let d = 0x10325476

  for (let k = 0; k < x.length; k += 16) {
    const AA = a
    const BB = b
    const CC = c
    const DD = d

    a = FF(a, b, c, d, x[k + 0], 7, 0xd76aa478)
    d = FF(d, a, b, c, x[k + 1], 12, 0xe8c7b756)
    c = FF(c, d, a, b, x[k + 2], 17, 0x242070db)
    b = FF(b, c, d, a, x[k + 3], 22, 0xc1bdceee)
    a = FF(a, b, c, d, x[k + 4], 7, 0xf57c0faf)
    d = FF(d, a, b, c, x[k + 5], 12, 0x4787c62a)
    c = FF(c, d, a, b, x[k + 6], 17, 0xa8304613)
    b = FF(b, c, d, a, x[k + 7], 22, 0xfd469501)
    a = FF(a, b, c, d, x[k + 8], 7, 0x698098d8)
    d = FF(d, a, b, c, x[k + 9], 12, 0x8b44f7af)
    c = FF(c, d, a, b, x[k + 10], 17, 0xffff5bb1)
    b = FF(b, c, d, a, x[k + 11], 22, 0x895cd7be)
    a = FF(a, b, c, d, x[k + 12], 7, 0x6b901122)
    d = FF(d, a, b, c, x[k + 13], 12, 0xfd987193)
    c = FF(c, d, a, b, x[k + 14], 17, 0xa679438e)
    b = FF(b, c, d, a, x[k + 15], 22, 0x49b40821)

    a = GG(a, b, c, d, x[k + 1], 5, 0xf61e2562)
    d = GG(d, a, b, c, x[k + 6], 9, 0xc040b340)
    c = GG(c, d, a, b, x[k + 11], 14, 0x265e5a51)
    b = GG(b, c, d, a, x[k + 0], 20, 0xe9b6c7aa)
    a = GG(a, b, c, d, x[k + 5], 5, 0xd62f105d)
    d = GG(d, a, b, c, x[k + 10], 9, 0x02441453)
    c = GG(c, d, a, b, x[k + 15], 14, 0xd8a1e681)
    b = GG(b, c, d, a, x[k + 4], 20, 0xe7d3fbc8)
    a = GG(a, b, c, d, x[k + 9], 5, 0x21e1cde6)
    d = GG(d, a, b, c, x[k + 14], 9, 0xc33707d6)
    c = GG(c, d, a, b, x[k + 3], 14, 0xf4d50d87)
    b = GG(b, c, d, a, x[k + 8], 20, 0x455a14ed)
    a = GG(a, b, c, d, x[k + 13], 5, 0xa9e3e905)
    d = GG(d, a, b, c, x[k + 2], 9, 0xfcefa3f8)
    c = GG(c, d, a, b, x[k + 7], 14, 0x676f02d9)
    b = GG(b, c, d, a, x[k + 12], 20, 0x8d2a4c8a)

    a = HH(a, b, c, d, x[k + 5], 4, 0xfffa3942)
    d = HH(d, a, b, c, x[k + 8], 11, 0x8771f681)
    c = HH(c, d, a, b, x[k + 11], 16, 0x6d9d6122)
    b = HH(b, c, d, a, x[k + 14], 23, 0xfde5380c)
    a = HH(a, b, c, d, x[k + 1], 4, 0xa4beea44)
    d = HH(d, a, b, c, x[k + 4], 11, 0x4bdecfa9)
    c = HH(c, d, a, b, x[k + 7], 16, 0xf6bb4b60)
    b = HH(b, c, d, a, x[k + 10], 23, 0xbebfbc70)
    a = HH(a, b, c, d, x[k + 13], 4, 0x289b7ec6)
    d = HH(d, a, b, c, x[k + 0], 11, 0xeaa127fa)
    c = HH(c, d, a, b, x[k + 3], 16, 0xd4ef3085)
    b = HH(b, c, d, a, x[k + 6], 23, 0x04881d05)
    a = HH(a, b, c, d, x[k + 9], 4, 0xd9d4d039)
    d = HH(d, a, b, c, x[k + 12], 11, 0xe6db99e5)
    c = HH(c, d, a, b, x[k + 15], 16, 0x1fa27cf8)
    b = HH(b, c, d, a, x[k + 2], 23, 0xc4ac5665)

    a = II(a, b, c, d, x[k + 0], 6, 0xf4292244)
    d = II(d, a, b, c, x[k + 7], 10, 0x432aff97)
    c = II(c, d, a, b, x[k + 14], 15, 0xab9423a7)
    b = II(b, c, d, a, x[k + 5], 21, 0xfc93a039)
    a = II(a, b, c, d, x[k + 12], 6, 0x655b59c3)
    d = II(d, a, b, c, x[k + 3], 10, 0x8f0ccc92)
    c = II(c, d, a, b, x[k + 10], 15, 0xffeff47d)
    b = II(b, c, d, a, x[k + 1], 21, 0x85845dd1)
    a = II(a, b, c, d, x[k + 8], 6, 0x6fa87e4f)
    d = II(d, a, b, c, x[k + 15], 10, 0xfe2ce6e0)
    c = II(c, d, a, b, x[k + 6], 15, 0xa3014314)
    b = II(b, c, d, a, x[k + 13], 21, 0x4e0811a1)
    a = II(a, b, c, d, x[k + 4], 6, 0xf7537e82)
    d = II(d, a, b, c, x[k + 11], 10, 0xbd3af235)
    c = II(c, d, a, b, x[k + 2], 15, 0x2ad7d2bb)
    b = II(b, c, d, a, x[k + 9], 21, 0xeb86d391)

    a = addUnsigned(a, AA)
    b = addUnsigned(b, BB)
    c = addUnsigned(c, CC)
    d = addUnsigned(d, DD)
  }

  const hash = wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)
  return hash.toLowerCase()
}

function buildTaskView(task: ApiTask, projectName: string): TaskView {
  const { priority, label, otherTags } = parseTagMetadata(task.tags)
  const assignees: TaskAssigneeView[] = (task.assignees ?? []).map((assignee) => {
    const name = assignee.userName || assignee.userEmail || assignee.userId
    return {
      id: assignee.userId,
      name,
      email: assignee.userEmail,
      avatarUrl: gravatarUrl(assignee.userEmail || assignee.userId),
      initials: initialsFromName(name || assignee.userId),
    }
  })
  const stateSlug = toStateSlug(task.state)
  return {
    key: String(task.id),
    displayId: formatTaskId(projectName, task.projectSlug, task.number),
    projectSlug: task.projectSlug,
    projectName,
    number: task.number,
    title: task.title,
    description: task.description ?? "",
    state: task.state,
    stateSlug,
    progress: task.progress,
    priority,
    label,
    otherTags,
    assigneeIds: assignees.map((item) => item.id),
    assignees,
    updatedAt: task.updatedAt,
    raw: task,
  }
}

function computeProjectGroups(tasks: TaskView[], projectOptions: ProjectOption[]): ProjectGroup[] {
  const groups = new Map<string, { name: string; tasks: TaskView[] }>()
  const order = new Map(projectOptions.map((project, index) => [project.slug, index]))
  for (const task of tasks) {
    if (!groups.has(task.projectSlug)) {
      const projectName =
        projectOptions.find((project) => project.slug === task.projectSlug)?.name ?? task.projectName
      groups.set(task.projectSlug, { name: projectName, tasks: [] })
    }
    groups.get(task.projectSlug)!.tasks.push(task)
  }
  return Array.from(groups.entries())
    .map(([slug, entry]) => {
      const total = entry.tasks.length
      const completed = entry.tasks.filter((task) => task.stateSlug === "done").length
      const blocked = entry.tasks.filter((task) => ["blocked", "canceled"].includes(task.stateSlug)).length
      const active = Math.max(0, total - completed - blocked)
      const averageProgress =
        total === 0 ? 0 : entry.tasks.reduce((sum, task) => sum + task.progress, 0) / total
      return {
        slug,
        name: entry.name,
        tasks: entry.tasks,
        total,
        active,
        completed,
        blocked,
        averageProgress,
      }
    })
    .sort((a, b) => {
      const orderA = order.get(a.slug) ?? Number.MAX_SAFE_INTEGER
      const orderB = order.get(b.slug) ?? Number.MAX_SAFE_INTEGER
      if (orderA !== orderB) {
        return orderA - orderB
      }
      return a.name.localeCompare(b.name)
    })
}
export default function TasksPage() {
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedQuery(query), 275)
    return () => window.clearTimeout(handle)
  }, [query])

  const [filters, setFilters] = useState({ project: "all", status: "all", priority: "all" })
  const [sort, setSort] = useState<{ key: TaskSortKey; direction: TaskSortDirection }>({
    key: "updatedAt",
    direction: "desc",
  })
  const [tasks, setTasks] = useState<ApiTask[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set())
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null)
  const [sheetMode, setSheetMode] = useState<SheetMode>("view")
  const [mutatingTasks, setMutatingTasks] = useState<Record<number, boolean>>({})
  const [projectMembers, setProjectMembers] = useState<MembersMap>({})
  const [projectMembersLoading, setProjectMembersLoading] = useState<MembersLoadingMap>({})
  const [refreshNonce, setRefreshNonce] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      try {
        const response = await fetch(apiUrl("projects?limit=200"), {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(`Failed to load projects (${response.status})`)
        }
        const payload = (await response.json()) as { items?: Array<{ slug: string; name?: string }> }
        const items = Array.isArray(payload.items) ? payload.items : []
        setProjects(
          items.map((item) => ({
            slug: item.slug,
            name: item.name ?? fallbackProjectName(item.slug),
          })),
        )
      } catch (err) {
        if (!controller.signal.aborted) {
          console.warn("Failed to load projects", err)
        }
      }
    })()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    fetchTasks(
      {
        projectSlug: filters.project !== "all" ? filters.project : undefined,
        state: filters.status !== "all" ? filters.status : undefined,
        search: debouncedQuery || undefined,
        sort: sort.key,
        direction: sort.direction,
        limit: 200,
      },
      controller.signal,
    )
      .then((payload) => {
        const items = Array.isArray(payload.items) ? payload.items : []
        setTasks(items)
      })
      .catch((err) => {
        if (controller.signal.aborted) {
          return
        }
        const message = err instanceof Error ? err.message : "Failed to load tasks"
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [filters.project, filters.status, debouncedQuery, sort.key, sort.direction, refreshNonce])

  useEffect(() => {
    if (tasks.length === 0) return
    setProjects((prev) => {
      const existing = new Set(prev.map((project) => project.slug))
      const next = [...prev]
      let changed = false
      for (const task of tasks) {
        if (!existing.has(task.projectSlug)) {
          next.push({ slug: task.projectSlug, name: fallbackProjectName(task.projectSlug) })
          existing.add(task.projectSlug)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [tasks])

  const projectLookup = useMemo(
    () => new Map(projects.map((project) => [project.slug, project.name])),
    [projects],
  )

  const filteredTasks = useMemo(() => {
    if (filters.priority === "all") {
      return tasks
    }
    return tasks.filter((task) => parseTagMetadata(task.tags).priority === filters.priority)
  }, [tasks, filters.priority])

  const taskViews = useMemo(() => {
    return filteredTasks.map((task) => {
      const projectName = projectLookup.get(task.projectSlug) ?? fallbackProjectName(task.projectSlug)
      return buildTaskView(task, projectName)
    })
  }, [filteredTasks, projectLookup])

  const projectGroups = useMemo(
    () => computeProjectGroups(taskViews, projects),
    [taskViews, projects],
  )

  const activeTask = useMemo(
    () => (activeTaskId ? tasks.find((task) => task.id === activeTaskId) ?? null : null),
    [activeTaskId, tasks],
  )

  const activeTaskView = useMemo(() => {
    if (!activeTask) return null
    const projectName = projectLookup.get(activeTask.projectSlug) ?? fallbackProjectName(activeTask.projectSlug)
    return buildTaskView(activeTask, projectName)
  }, [activeTask, projectLookup])

  const ensureMembers = useCallback(
    async (slug: string) => {
      if (!slug) return
      if (projectMembers[slug] || projectMembersLoading[slug]) {
        return
      }
      setProjectMembersLoading((prev) => ({ ...prev, [slug]: true }))
      try {
        const members = await fetchProjectMembers(slug)
        setProjectMembers((prev) => ({ ...prev, [slug]: members }))
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to load project members"
        toast.error(message)
      } finally {
        setProjectMembersLoading((prev) => {
          const next = { ...prev }
          delete next[slug]
          return next
        })
      }
    },
    [projectMembers, projectMembersLoading],
  )

  useEffect(() => {
    for (const group of projectGroups) {
      void ensureMembers(group.slug)
    }
  }, [projectGroups, ensureMembers])

  const handleToggleProject = useCallback((slug: string) => {
    setCollapsedProjects((prev) => {
      const next = new Set(prev)
      if (next.has(slug)) {
        next.delete(slug)
      } else {
        next.add(slug)
      }
      return next
    })
  }, [])

  const handleSort = useCallback((key: TaskSortKey) => {
    setSort((prev) => {
      if (prev.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" }
      }
      return { key, direction: key === "title" ? "asc" : "desc" }
    })
  }, [])

  const handleOpenView = useCallback(
    (task: ApiTask) => {
      setActiveTaskId(task.id)
      setSheetMode("view")
      void ensureMembers(task.projectSlug)
    },
    [ensureMembers],
  )

  const handleOpenEdit = useCallback(
    (task: ApiTask) => {
      setActiveTaskId(task.id)
      setSheetMode("edit")
      void ensureMembers(task.projectSlug)
    },
    [ensureMembers],
  )

  const handleCloseSheet = useCallback(() => setActiveTaskId(null), [])

  const handleCreateTask = useCallback(
    async (values: TaskFormState) => {
      try {
        const payload = {
          title: values.title.trim(),
          description: values.description.trim(),
          projectSlug: values.projectSlug,
          state: values.state,
          progress: Math.round(values.progress),
          tags: composeTags(values.label, values.priority, values.otherTags),
          assignees: values.assignees,
        }
        const created = await createTask(payload)
        toast.success("Task created")
        setIsCreateOpen(false)
        setRefreshNonce((nonce) => nonce + 1)
        void ensureMembers(created.projectSlug)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to create task"
        toast.error(message)
      }
    },
    [ensureMembers],
  )

  const handleSaveTask = useCallback(
    async (task: ApiTask, values: TaskFormState) => {
      setMutatingTasks((prev) => ({ ...prev, [task.id]: true }))
      try {
        const payload = {
          title: values.title.trim(),
          description: values.description,
          state: values.state,
          progress: Math.round(values.progress),
          tags: composeTags(values.label, values.priority, values.otherTags),
          assignees: values.assignees,
        }
        const updated = await updateTask(task.projectSlug, task.number, payload)
        setTasks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        setSheetMode("view")
        setActiveTaskId(updated.id)
        toast.success("Task updated")
        setRefreshNonce((nonce) => nonce + 1)
        void ensureMembers(updated.projectSlug)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to update task"
        toast.error(message)
      } finally {
        setMutatingTasks((prev) => {
          const next = { ...prev }
          delete next[task.id]
          return next
        })
      }
    },
    [ensureMembers],
  )

  const handleDeleteTask = useCallback(
    async (task: ApiTask, displayId: string) => {
      if (!window.confirm(`Delete ${displayId}? This action cannot be undone.`)) {
        return
      }
      setMutatingTasks((prev) => ({ ...prev, [task.id]: true }))
      try {
        await deleteTask(task.projectSlug, task.number)
        setTasks((prev) => prev.filter((item) => item.id !== task.id))
        if (activeTaskId === task.id) {
          setActiveTaskId(null)
        }
        toast.success("Task deleted")
        setRefreshNonce((nonce) => nonce + 1)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to delete task"
        toast.error(message)
      } finally {
        setMutatingTasks((prev) => {
          const next = { ...prev }
          delete next[task.id]
          return next
        })
      }
    },
    [activeTaskId],
  )

  const handleDuplicateTask = useCallback(
    async (task: ApiTask) => {
      setMutatingTasks((prev) => ({ ...prev, [task.id]: true }))
      try {
        const meta = parseTagMetadata(task.tags)
        const payload = {
          title: `${task.title} (copy)`,
          description: task.description ?? "",
          projectSlug: task.projectSlug,
          state: task.state,
          progress: task.progress,
          tags: composeTags(meta.label, meta.priority, meta.otherTags),
          assignees: (task.assignees ?? []).map((assignee) => assignee.userId),
        }
        const created = await createTask(payload)
        toast.success("Task duplicated")
        setTasks((prev) => [created, ...prev])
        setRefreshNonce((nonce) => nonce + 1)
        void ensureMembers(created.projectSlug)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to duplicate task"
        toast.error(message)
      } finally {
        setMutatingTasks((prev) => {
          const next = { ...prev }
          delete next[task.id]
          return next
        })
      }
    },
    [ensureMembers],
  )

  const handleToggleAssignee = useCallback(
    async (task: ApiTask, userId: string, checked: boolean) => {
      setMutatingTasks((prev) => ({ ...prev, [task.id]: true }))
      try {
        const current = new Set((task.assignees ?? []).map((assignee) => assignee.userId))
        if (checked) {
          current.add(userId)
        } else {
          current.delete(userId)
        }
        const updated = await updateTask(task.projectSlug, task.number, {
          assignees: Array.from(current),
        })
        setTasks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        if (activeTaskId === task.id) {
          setActiveTaskId(updated.id)
        }
        toast.success("Assignees updated")
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to update assignees"
        toast.error(message)
      } finally {
        setMutatingTasks((prev) => {
          const next = { ...prev }
          delete next[task.id]
          return next
        })
      }
    },
    [activeTaskId],
  )

  return (
    <div className="flex flex-1 flex-col gap-5 p-6">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-xl font-semibold tracking-tight">Design &amp; Development</h2>
          <p className="text-xs text-muted-foreground">Active initiatives grouped by workspace project.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="h-8 gap-1"
            onClick={() => {
              if (projects[0]) {
                void ensureMembers(projects[0].slug)
              }
              setIsCreateOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            New task
          </Button>
          <Button variant="outline" size="icon" className="h-8 w-8" disabled>
            <Filter className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Card className="border-muted-foreground/20">
        <CardHeader className="flex flex-col gap-3 border-b border-border/60 px-4 py-3">
          <div className="flex w-full flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] flex-1 md:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search tasks or IDs"
                className="h-8 pl-8 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Select
              value={filters.project}
              onValueChange={(value) => setFilters((prev) => ({ ...prev, project: value }))}
            >
              <SelectTrigger className="h-8 w-[180px] text-sm">
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {projects.map((project) => (
                  <SelectItem key={project.slug} value={project.slug}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FilterButton
              label="Status"
              value={filters.status}
              options={STATUS_FILTER_OPTIONS}
              onValueChange={(value) => {
                setFilters((prev) => ({ ...prev, status: value }))
              }}
              icon={<CircleDot className="h-3 w-3" />}
            />
            <FilterButton
              label="Priority"
              value={filters.priority}
              options={PRIORITY_FILTER_OPTIONS}
              onValueChange={(value) => {
                setFilters((prev) => ({ ...prev, priority: value }))
              }}
              icon={<Flag className="h-3 w-3" />}
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b bg-muted/30 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="w-28 px-3 py-2 text-left">
                    <button
                      type="button"
                      className="flex items-center gap-1"
                      onClick={() => handleSort("number")}
                    >
                      ID
                      <SortIndicator active={sort.key === "number"} direction={sort.direction} />
                    </button>
                  </th>
                  <th className="px-3 py-2 text-left">
                    <button
                      type="button"
                      className="flex items-center gap-1"
                      onClick={() => handleSort("title")}
                    >
                      Task
                      <SortIndicator active={sort.key === "title"} direction={sort.direction} />
                    </button>
                  </th>
                  <th className="w-32 px-3 py-2 text-left">
                    <button
                      type="button"
                      className="flex items-center gap-1"
                      onClick={() => handleSort("state")}
                    >
                      Status
                      <SortIndicator active={sort.key === "state"} direction={sort.direction} />
                    </button>
                  </th>
                  <th className="w-40 px-3 py-2 text-left">
                    <button
                      type="button"
                      className="flex items-center gap-1"
                      onClick={() => handleSort("progress")}
                    >
                      Progress
                      <SortIndicator active={sort.key === "progress"} direction={sort.direction} />
                    </button>
                  </th>
                  <th className="w-36 px-3 py-2 text-left">Assignees</th>
                  <th className="w-32 px-3 py-2 text-left">
                    <button
                      type="button"
                      className="flex items-center gap-1"
                      onClick={() => handleSort("updatedAt")}
                    >
                      Updated
                      <SortIndicator active={sort.key === "updatedAt"} direction={sort.direction} />
                    </button>
                  </th>
                  <th className="w-12 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {projectGroups.map((group) => (
                  <ProjectSection
                    key={group.slug}
                    group={group}
                    isCollapsed={collapsedProjects.has(group.slug)}
                    onToggleProject={handleToggleProject}
                    onView={(task) => handleOpenView(task.raw)}
                    onEdit={(task) => handleOpenEdit(task.raw)}
                    onDuplicate={(task) => handleDuplicateTask(task.raw)}
                    onDelete={(task) => handleDeleteTask(task.raw, task.displayId)}
                    onToggleAssignee={(task, userId, checked) =>
                      handleToggleAssignee(task.raw, userId, checked)
                    }
                    members={projectMembers[group.slug] ?? []}
                    membersLoading={Boolean(projectMembersLoading[group.slug])}
                    isTaskMutating={(task) => Boolean(mutatingTasks[task.raw.id])}
                  />
                ))}
                {loading && taskViews.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      <div className="flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading tasks…
                      </div>
                    </td>
                  </tr>
                ) : null}
                {!loading && taskViews.length === 0 && !error ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      No tasks match the current filters.
                    </td>
                  </tr>
                ) : null}
                {error ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-rose-600">
                      <div className="flex items-center justify-center gap-2">
                        <AlertTriangle className="h-4 w-4" />
                        {error}
                      </div>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-border/60 px-4 py-3 text-[11px] text-muted-foreground">
            <span>
              {taskViews.length} task{taskViews.length === 1 ? "" : "s"}
            </span>
            <span>
              Sorted by {sort.key} · {sort.direction.toUpperCase()}
            </span>
          </div>
        </CardContent>
      </Card>

      <TaskDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onSubmit={handleCreateTask}
        projectOptions={projects}
        membersByProject={projectMembers}
        membersLoading={projectMembersLoading}
        ensureMembers={ensureMembers}
      />

      <TaskSheet
        open={Boolean(activeTaskView)}
        mode={sheetMode}
        task={activeTaskView}
        onClose={handleCloseSheet}
        onEdit={() => setSheetMode("edit")}
        onDelete={() => {
          if (activeTaskView) {
            void handleDeleteTask(activeTaskView.raw, activeTaskView.displayId)
          }
        }}
        onSubmit={(values) => {
          if (activeTaskView) {
            void handleSaveTask(activeTaskView.raw, values)
          }
        }}
        onCancelEdit={() => setSheetMode("view")}
        onToggleAssignee={(userId, checked) => {
          if (activeTaskView) {
            void handleToggleAssignee(activeTaskView.raw, userId, checked)
          }
        }}
        members={activeTaskView ? projectMembers[activeTaskView.projectSlug] ?? [] : []}
        membersLoading={activeTaskView ? Boolean(projectMembersLoading[activeTaskView.projectSlug]) : false}
        mutating={activeTaskView ? Boolean(mutatingTasks[activeTaskView.raw.id]) : false}
        projectOptions={projects}
        ensureMembers={ensureMembers}
      />
    </div>
  )
}
function SortIndicator({ active, direction }: { active: boolean; direction: TaskSortDirection }) {
  if (!active) {
    return <ArrowUpDown className="h-3 w-3 text-muted-foreground/70" />
  }
  return direction === "asc" ? (
    <ArrowUp className="h-3 w-3 text-foreground" />
  ) : (
    <ArrowDown className="h-3 w-3 text-foreground" />
  )
}
function FilterButton({
  label,
  value,
  options,
  onValueChange,
  icon,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onValueChange: (value: string) => void
  icon?: ReactNode
}) {
  const selected = options.find((option) => option.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-8 gap-1 text-sm">
          {icon}
          <span>{label}:</span>
          <span className="font-medium text-foreground/90">
            {selected ? selected.label : value}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-40">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((option) => {
          const isActive = option.value === value
          return (
            <DropdownMenuItem
              key={option.value}
              className="flex items-center justify-between gap-2 text-sm"
              onSelect={(event) => {
                event.preventDefault()
                if (!isActive) {
                  onValueChange(option.value)
                }
              }}
            >
              <span>{option.label}</span>
              {isActive ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function formatUpdatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return "Unknown"
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}
const STATUS_BADGE_STYLES: Record<string, string> = {
  backlog: "bg-slate-500/10 text-slate-600",
  todo: "bg-sky-500/10 text-sky-600",
  "in-progress": "bg-amber-500/10 text-amber-600",
  review: "bg-indigo-500/10 text-indigo-600",
  blocked: "bg-rose-500/10 text-rose-600",
  done: "bg-emerald-500/10 text-emerald-600",
  canceled: "bg-muted text-muted-foreground",
}

const PRIORITY_BADGE_STYLES: Record<string, string> = {
  high: "bg-rose-500/10 text-rose-600",
  medium: "bg-amber-500/10 text-amber-600",
  low: "bg-slate-500/10 text-slate-600",
}

const LABEL_BADGE_STYLES: Record<string, string> = {
  feature: "bg-sky-500/10 text-sky-600",
  bug: "bg-rose-500/10 text-rose-600",
  documentation: "bg-emerald-500/10 text-emerald-600",
  improvement: "bg-indigo-500/10 text-indigo-600",
  ui: "bg-purple-500/10 text-purple-600",
  research: "bg-cyan-500/10 text-cyan-600",
  design: "bg-pink-500/10 text-pink-600",
  maintenance: "bg-amber-500/10 text-amber-600",
  cleanup: "bg-slate-500/10 text-slate-600",
}
function ProjectSection({
  group,
  isCollapsed,
  onToggleProject,
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleAssignee,
  members,
  membersLoading,
  isTaskMutating,
}: {
  group: ProjectGroup
  isCollapsed: boolean
  onToggleProject: (slug: string) => void
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onToggleAssignee: (task: TaskView, userId: string, checked: boolean) => void
  members: ProjectMember[]
  membersLoading: boolean
  isTaskMutating: (task: TaskView) => boolean
}) {
  return (
    <>
      <tr className="bg-muted/40">
        <td colSpan={7} className="px-3 py-2">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3"
            onClick={() => onToggleProject(group.slug)}
          >
            <div className="flex items-center gap-3 text-left">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                <FolderKanban className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-foreground">{group.name}</span>
                <span className="text-xs text-muted-foreground">
                  {group.total} total · {group.active} active · {group.completed} done · {group.blocked} blocked
                </span>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <div className="hidden items-center gap-2 md:flex">
                <Progress value={group.averageProgress} className="h-2 w-28" />
                <span>{Math.round(group.averageProgress)}%</span>
              </div>
              <ChevronDown
                className={cn("h-4 w-4 transition-transform", isCollapsed ? "rotate-180" : "rotate-0")}
              />
            </div>
          </button>
        </td>
      </tr>
      {!isCollapsed
        ? group.tasks.map((task) => (
            <TaskRow
              key={task.key}
              task={task}
              onView={onView}
              onEdit={onEdit}
              onDuplicate={onDuplicate}
              onDelete={onDelete}
              onToggleAssignee={onToggleAssignee}
              members={members}
              membersLoading={membersLoading}
              isMutating={isTaskMutating(task)}
            />
          ))
        : null}
    </>
  )
}
function TaskRow({
  task,
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleAssignee,
  members,
  membersLoading,
  isMutating,
}: {
  task: TaskView
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onToggleAssignee: (task: TaskView, userId: string, checked: boolean) => void
  members: ProjectMember[]
  membersLoading: boolean
  isMutating: boolean
}) {
  const stateTone = STATUS_BADGE_STYLES[task.stateSlug] ?? "bg-muted text-muted-foreground"
  const priorityTone = PRIORITY_BADGE_STYLES[task.priority] ?? "bg-muted text-muted-foreground"
  const labelTone = LABEL_BADGE_STYLES[task.label] ?? "bg-muted text-muted-foreground"

  return (
    <tr className="border-b">
      <td className="px-3 py-3 align-top">
        <Badge variant="secondary" className="rounded-sm bg-muted text-[11px] font-mono">
          {task.displayId}
        </Badge>
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            className="line-clamp-1 text-left text-sm font-medium hover:underline"
            onClick={() => onView(task)}
          >
            {task.title}
          </button>
          {task.description ? (
            <p className="line-clamp-2 text-xs text-muted-foreground">{task.description}</p>
          ) : null}
          <div className="flex flex-wrap gap-1 pt-1">
            <Badge variant="secondary" className={cn("text-[10px] capitalize", labelTone)}>
              {task.label}
            </Badge>
            <Badge variant="secondary" className={cn("text-[10px] capitalize", priorityTone)}>
              {task.priority} priority
            </Badge>
            {task.otherTags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-[10px]">
                #{tag}
              </Badge>
            ))}
          </div>
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <Badge variant="secondary" className={cn("text-[11px] capitalize", stateTone)}>
          {task.state}
        </Badge>
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex flex-col gap-1">
          <Progress value={task.progress} className="h-2" />
          <span className="text-xs text-muted-foreground">{task.progress}%</span>
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <AssigneeCell
          task={task}
          members={members}
          membersLoading={membersLoading}
          onToggleAssignee={onToggleAssignee}
          disabled={isMutating}
        />
      </td>
      <td className="px-3 py-3 align-top text-xs text-muted-foreground">
        {formatUpdatedAt(task.updatedAt)}
      </td>
      <td className="px-3 py-3 align-top">
        <TaskActions
          task={task}
          onView={onView}
          onEdit={onEdit}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          disabled={isMutating}
        />
      </td>
    </tr>
  )
}
function AssigneeCell({
  task,
  members,
  membersLoading,
  onToggleAssignee,
  disabled,
}: {
  task: TaskView
  members: ProjectMember[]
  membersLoading: boolean
  onToggleAssignee: (task: TaskView, userId: string, checked: boolean) => void
  disabled: boolean
}) {
  const assignedIds = new Set(task.assigneeIds)
  const hasAssignees = task.assignees.length > 0

  return (
    <div className="flex items-center gap-2">
      <div className={cn("flex -space-x-2", hasAssignees ? "" : "text-xs text-muted-foreground")}
      >
        {hasAssignees ? (
          task.assignees.map((assignee) => (
            <Avatar key={assignee.id} className="h-7 w-7 border">
              <AvatarImage src={assignee.avatarUrl} alt={assignee.name} />
              <AvatarFallback>{assignee.initials}</AvatarFallback>
            </Avatar>
          ))
        ) : (
          <Badge variant="outline" className="text-[10px] uppercase text-muted-foreground">
            Unassigned
          </Badge>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="h-7 w-7"
            disabled={disabled}
          >
            {membersLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Assignees</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {membersLoading ? (
            <div className="flex items-center gap-2 px-2 py-4 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading members…
            </div>
          ) : members.length === 0 ? (
            <div className="px-2 py-4 text-xs text-muted-foreground">
              No team members available.
            </div>
          ) : (
            members.map((member) => (
              <DropdownMenuCheckboxItem
                key={member.userId}
                checked={assignedIds.has(member.userId)}
                disabled={disabled}
                onCheckedChange={(checked) => onToggleAssignee(task, member.userId, Boolean(checked))}
              >
                <div className="flex items-center gap-2">
                  <Avatar className="h-6 w-6 border">
                    <AvatarImage src={gravatarUrl(member.userEmail || member.userId)} alt={member.userName} />
                    <AvatarFallback>{initialsFromName(member.userName || member.userId)}</AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium leading-tight">
                      {member.userName || member.userEmail || member.userId}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{member.userEmail}</span>
                  </div>
                </div>
              </DropdownMenuCheckboxItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
function TaskActions({
  task,
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  disabled,
}: {
  task: TaskView
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  disabled: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7" disabled={disabled}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            onView(task)
          }}
        >
          <Eye className="mr-2 h-3.5 w-3.5" /> View details
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            onEdit(task)
          }}
        >
          <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            onDuplicate(task)
          }}
        >
          <Copy className="mr-2 h-3.5 w-3.5" /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-rose-600 focus:text-rose-600"
          onSelect={(event) => {
            event.preventDefault()
            onDelete(task)
          }}
        >
          <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function parseOtherTagsInput(input: string) {
  return input
    .split(/[,#]/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function defaultTaskForm(projectSlug?: string): TaskFormState {
  return {
    projectSlug: projectSlug || "",
    title: "",
    description: "",
    state: DEFAULT_STATUS,
    priority: PRIORITY_FALLBACK,
    label: LABEL_FALLBACK,
    progress: 0,
    assignees: [],
    otherTags: [],
  }
}
function TaskDialog({
  open,
  onOpenChange,
  onSubmit,
  projectOptions,
  membersByProject,
  membersLoading,
  ensureMembers,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: TaskFormState) => Promise<void>
  projectOptions: ProjectOption[]
  membersByProject: MembersMap
  membersLoading: MembersLoadingMap
  ensureMembers: (slug: string) => Promise<void> | void
}) {
  const initialProjectSlug = projectOptions[0]?.slug ?? ""
  const [form, setForm] = useState<TaskFormState>(() => defaultTaskForm(initialProjectSlug))
  const [tagsInput, setTagsInput] = useState("")
  const activeMembers = form.projectSlug ? membersByProject[form.projectSlug] ?? [] : []
  const activeMembersLoading = form.projectSlug ? Boolean(membersLoading[form.projectSlug]) : false

  useEffect(() => {
    if (open) {
      const slug = form.projectSlug || initialProjectSlug
      setForm(defaultTaskForm(slug))
      setTagsInput("")
      if (slug) {
        void ensureMembers(slug)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    if (!form.projectSlug && initialProjectSlug) {
      setForm((prev) => ({ ...prev, projectSlug: initialProjectSlug }))
      void ensureMembers(initialProjectSlug)
    }
  }, [open, initialProjectSlug, ensureMembers, form.projectSlug])

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!form.projectSlug) {
        toast.error("Select a project")
        return
      }
      if (!form.title.trim()) {
        toast.error("Add a task title")
        return
      }
      const payload: TaskFormState = {
        ...form,
        title: form.title.trim(),
        description: form.description,
        otherTags: parseOtherTagsInput(tagsInput),
      }
      await onSubmit(payload)
      setForm(defaultTaskForm(initialProjectSlug))
      setTagsInput("")
    },
    [form, onSubmit, tagsInput, initialProjectSlug],
  )

  const handleToggleAssignee = useCallback(
    (userId: string, checked: boolean) => {
      setForm((prev) => {
        const next = new Set(prev.assignees)
        if (checked) {
          next.add(userId)
        } else {
          next.delete(userId)
        }
        return { ...prev, assignees: Array.from(next) }
      })
    },
    [],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create task</DialogTitle>
          <DialogDescription>Log a new work item scoped to a workspace project.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3">
            <div className="grid gap-1">
              <Label htmlFor="task-project">Project</Label>
              <Select
                value={form.projectSlug}
                onValueChange={(value) => {
                  setForm((prev) => ({ ...prev, projectSlug: value, assignees: [] }))
                  setTagsInput("")
                  void ensureMembers(value)
                }}
              >
                <SelectTrigger id="task-project">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent>
                  {projectOptions.map((project) => (
                    <SelectItem key={project.slug} value={project.slug}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-title">Title</Label>
              <Input
                id="task-title"
                value={form.title}
                onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                placeholder="Summarise the task"
                required
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-description">Description</Label>
              <Textarea
                id="task-description"
                value={form.description}
                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                placeholder="Describe the problem and the desired outcome"
                rows={4}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="grid gap-1">
                <Label>Status</Label>
                <Select
                  value={form.state}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, state: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_PRESETS.map((state) => (
                      <SelectItem key={state} value={state}>
                        {state}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1">
                <Label>Priority</Label>
                <Select
                  value={form.priority}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, priority: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1">
              <Label>Label</Label>
              <Select
                value={form.label}
                onValueChange={(value) => setForm((prev) => ({ ...prev, label: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LABEL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-progress">Progress (%)</Label>
              <Input
                id="task-progress"
                type="number"
                min={0}
                max={100}
                value={form.progress}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, progress: Number(event.target.value) || 0 }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-tags">Tags</Label>
              <Input
                id="task-tags"
                placeholder="Comma separated tags"
                value={tagsInput}
                onChange={(event) => setTagsInput(event.target.value)}
              />
            </div>
            <div className="grid gap-1">
              <Label>Assignees</Label>
              <AssigneePicker
                selected={form.assignees}
                members={activeMembers}
                membersLoading={activeMembersLoading}
                onToggle={handleToggleAssignee}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Create task</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
function taskToForm(task: TaskView): TaskFormState {
  return {
    projectSlug: task.projectSlug,
    title: task.title,
    description: task.description,
    state: task.state,
    priority: task.priority,
    label: task.label,
    progress: task.progress,
    assignees: [...task.assigneeIds],
    otherTags: [...task.otherTags],
  }
}
function AssigneePicker({
  selected,
  members,
  membersLoading,
  onToggle,
  disabled,
}: {
  selected: string[]
  members: ProjectMember[]
  membersLoading: boolean
  onToggle: (userId: string, checked: boolean) => void
  disabled?: boolean
}) {
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const selectedMembers = members.filter((member) => selectedSet.has(member.userId))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {selectedMembers.length > 0 ? (
          selectedMembers.map((member) => (
            <Badge key={member.userId} variant="secondary" className="gap-2">
              <Avatar className="h-5 w-5 border">
                <AvatarImage src={gravatarUrl(member.userEmail || member.userId)} alt={member.userName} />
                <AvatarFallback>{initialsFromName(member.userName || member.userId)}</AvatarFallback>
              </Avatar>
              <span className="text-xs font-medium">
                {member.userName || member.userEmail || member.userId}
              </span>
            </Badge>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">No assignees</span>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-8 w-fit gap-2" disabled={disabled}>
            {membersLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            Manage assignees
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Team members</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {membersLoading ? (
            <div className="flex items-center gap-2 px-2 py-4 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading members…
            </div>
          ) : members.length === 0 ? (
            <div className="px-2 py-4 text-xs text-muted-foreground">
              No team members found.
            </div>
          ) : (
            members.map((member) => (
              <DropdownMenuCheckboxItem
                key={member.userId}
                checked={selectedSet.has(member.userId)}
                disabled={disabled}
                onCheckedChange={(checked) => onToggle(member.userId, Boolean(checked))}
              >
                <div className="flex items-center gap-2">
                  <Avatar className="h-6 w-6 border">
                    <AvatarImage src={gravatarUrl(member.userEmail || member.userId)} alt={member.userName} />
                    <AvatarFallback>{initialsFromName(member.userName || member.userId)}</AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium leading-tight">
                      {member.userName || member.userEmail || member.userId}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{member.userEmail}</span>
                  </div>
                </div>
              </DropdownMenuCheckboxItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
function TaskSheet({
  open,
  mode,
  task,
  onClose,
  onEdit,
  onDelete,
  onSubmit,
  onCancelEdit,
  onToggleAssignee,
  members,
  membersLoading,
  mutating,
  projectOptions,
  ensureMembers,
}: {
  open: boolean
  mode: SheetMode
  task: TaskView | null
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onSubmit: (values: TaskFormState) => Promise<void> | void
  onCancelEdit: () => void
  onToggleAssignee: (userId: string, checked: boolean) => void
  members: ProjectMember[]
  membersLoading: boolean
  mutating: boolean
  projectOptions: ProjectOption[]
  ensureMembers: (slug: string) => Promise<void> | void
}) {
  const [form, setForm] = useState<TaskFormState | null>(null)
  const [tagsInput, setTagsInput] = useState("")

  useEffect(() => {
    if (open && task) {
      void ensureMembers(task.projectSlug)
    }
  }, [open, task, ensureMembers])

  useEffect(() => {
    if (mode === "edit" && task) {
      const nextForm = taskToForm(task)
      setForm(nextForm)
      setTagsInput(task.otherTags.join(", "))
    } else {
      setForm(null)
      setTagsInput("")
    }
  }, [mode, task])

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!form) return
      const payload: TaskFormState = {
        ...form,
        otherTags: parseOtherTagsInput(tagsInput),
      }
      await onSubmit(payload)
    },
    [form, onSubmit, tagsInput],
  )

  const handleToggleLocalAssignee = useCallback(
    (userId: string, checked: boolean) => {
      if (mode === "edit") {
        setForm((prev) => {
          if (!prev) return prev
          const next = new Set(prev.assignees)
          if (checked) {
            next.add(userId)
          } else {
            next.delete(userId)
          }
          return { ...prev, assignees: Array.from(next) }
        })
        return
      }
      onToggleAssignee(userId, checked)
    },
    [mode, onToggleAssignee],
  )

  const projectName = task?.projectName ?? ""
  const projectSlug = mode === "edit" ? form?.projectSlug ?? task?.projectSlug ?? "" : task?.projectSlug ?? ""

  const projectSelect = (
    <Select
      value={form?.projectSlug ?? task?.projectSlug ?? ""}
      onValueChange={(value) => {
        if (mode !== "edit") return
        setForm((prev) => (prev ? { ...prev, projectSlug: value, assignees: [] } : prev))
        setTagsInput("")
        void ensureMembers(value)
      }}
      disabled={mode !== "edit"}
    >
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {projectOptions.map((project) => (
          <SelectItem key={project.slug} value={project.slug}>
            {project.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? void 0 : onClose())}>
      <SheetContent side="right" className="w-full max-w-2xl overflow-y-auto">
        {task ? (
          <div className="flex h-full flex-col gap-6">
            <SheetHeader className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <SheetTitle className="text-left text-xl font-semibold">
                    {mode === "edit" && form ? form.title || task.title : task.title}
                  </SheetTitle>
                  <SheetDescription className="text-left text-xs">
                    {projectName} · ID {task.displayId}
                  </SheetDescription>
                </div>
                <div className="flex items-center gap-2">
                  {mode === "view" ? (
                    <>
                      <Button variant="outline" size="sm" onClick={onEdit} disabled={mutating}>
                        <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button variant="outline" size="sm" onClick={onDelete} disabled={mutating}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="outline" size="sm" onClick={onCancelEdit} disabled={mutating}>
                        Cancel
                      </Button>
                      <Button type="submit" form="task-sheet-form" size="sm" disabled={mutating}>
                        Save changes
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary" className="bg-muted text-xs font-mono">
                  {task.displayId}
                </Badge>
                <Badge
                  variant="secondary"
                  className={cn("text-xs capitalize", STATUS_BADGE_STYLES[task.stateSlug] ?? "bg-muted text-muted-foreground")}
                >
                  {mode === "edit" && form ? form.state : task.state}
                </Badge>
                <Badge
                  variant="secondary"
                  className={cn("text-xs capitalize", PRIORITY_BADGE_STYLES[task.priority] ?? "bg-muted text-muted-foreground")}
                >
                  Priority {mode === "edit" && form ? form.priority : task.priority}
                </Badge>
              </div>
            </SheetHeader>

            {mode === "edit" && form ? (
              <form id="task-sheet-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
                <div className="grid gap-3">
                  <div className="grid gap-1">
                    <Label>Project</Label>
                    {projectSelect}
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="sheet-title">Title</Label>
                    <Input
                      id="sheet-title"
                      value={form.title}
                      onChange={(event) => setForm((prev) => (prev ? { ...prev, title: event.target.value } : prev))}
                      required
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="sheet-description">Description</Label>
                    <Textarea
                      id="sheet-description"
                      rows={5}
                      value={form.description}
                      onChange={(event) =>
                        setForm((prev) => (prev ? { ...prev, description: event.target.value } : prev))
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="grid gap-1">
                      <Label>Status</Label>
                      <Select
                        value={form.state}
                        onValueChange={(value) => setForm((prev) => (prev ? { ...prev, state: value } : prev))}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUS_PRESETS.map((state) => (
                            <SelectItem key={state} value={state}>
                              {state}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-1">
                      <Label>Priority</Label>
                      <Select
                        value={form.priority}
                        onValueChange={(value) =>
                          setForm((prev) => (prev ? { ...prev, priority: value } : prev))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PRIORITY_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid gap-1">
                    <Label>Label</Label>
                    <Select
                      value={form.label}
                      onValueChange={(value) => setForm((prev) => (prev ? { ...prev, label: value } : prev))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LABEL_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="sheet-progress">Progress (%)</Label>
                    <Input
                      id="sheet-progress"
                      type="number"
                      min={0}
                      max={100}
                      value={form.progress}
                      onChange={(event) =>
                        setForm((prev) => (prev ? { ...prev, progress: Number(event.target.value) || 0 } : prev))
                      }
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="sheet-tags">Tags</Label>
                    <Input
                      id="sheet-tags"
                      value={tagsInput}
                      onChange={(event) => setTagsInput(event.target.value)}
                      placeholder="Comma separated"
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label>Assignees</Label>
                    <AssigneePicker
                      selected={form.assignees}
                      members={members}
                      membersLoading={membersLoading}
                      onToggle={handleToggleLocalAssignee}
                      disabled={mutating}
                    />
                  </div>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground">Project</span>
                    <span>{projectOptions.find((project) => project.slug === projectSlug)?.name ?? projectName}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground">Progress</span>
                    <span>{task.progress}%</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground">Status</span>
                    <span>{task.state}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground">Priority</span>
                    <span>{task.priority}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium">Description</span>
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                    {task.description || "No description"}
                  </p>
                </div>
                <div className="grid gap-2">
                  <span className="text-sm font-medium">Assignees</span>
                  <AssigneePicker
                    selected={task.assigneeIds}
                    members={members}
                    membersLoading={membersLoading}
                    onToggle={handleToggleLocalAssignee}
                    disabled={mutating}
                  />
                </div>
                {task.otherTags.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium">Tags</span>
                    <div className="flex flex-wrap gap-2">
                      {task.otherTags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="text-[11px]">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                  <span>Last updated {formatUpdatedAt(task.updatedAt)}</span>
                  <span>Task ID is read-only.</span>
                </div>
              </div>
            )}

            <SheetFooter className="mt-auto">
              <Button type="button" variant="outline" onClick={onClose} disabled={mutating}>
                Close
              </Button>
            </SheetFooter>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            No task selected.
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
