import { type FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  pointerWithin,
} from "@dnd-kit/core"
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
  GripVertical,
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
import { TagInput } from "@/components/ui/tag-input"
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

// Maximum nesting depth for subtasks (configurable)
const MAX_SUBTASK_DEPTH = 1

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

/**
 * Compute smart state based on progress change.
 * Returns the new state value (display name) based on progress.
 */
function getSmartStateFromProgress(currentState: string, newProgress: number): string {
  const stateSlug = toStateSlug(currentState)
  if (newProgress === 100) {
    return "Done"
  }
  if (newProgress > 0 && (stateSlug === "backlog" || stateSlug === "todo")) {
    return "In Progress"
  }
  return currentState
}

/** States that should disable the progress slider */
const PROGRESS_DISABLED_STATES = new Set(["done", "blocked", "canceled"])

function isProgressDisabled(state: string): boolean {
  return PROGRESS_DISABLED_STATES.has(toStateSlug(state))
}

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
  // Hierarchy fields
  parentTaskId: number | null
  children: TaskView[]
  hasChildren: boolean
  depth: number
  childCount: number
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
  parentTaskNumber: number | null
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

const STATUS_ORDER_LOOKUP = new Map(STATUS_PRESETS.map((status, index) => [toStateSlug(status), index]))

function getStatusSortWeight(stateSlug: string) {
  return STATUS_ORDER_LOOKUP.get(stateSlug) ?? STATUS_PRESETS.length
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

function buildTaskView(task: ApiTask, projectName: string, membersMap: MembersMap, depth: number = 0): TaskView {
  const { priority, label, otherTags } = parseTagMetadata(task.tags)
  const projectMembers = membersMap[task.projectSlug] ?? []
  const memberLookup = projectMembers.length
    ? new Map(projectMembers.map((member) => [member.userId, member]))
    : undefined
  const assignees: TaskAssigneeView[] = (task.assignees ?? []).map((assignee) => {
    const member = memberLookup?.get(assignee.userId)
    const email = member?.email || member?.userEmail || assignee.userEmail || ""
    const name =
      member?.name || member?.userName || assignee.userName || assignee.userEmail || assignee.userId
    const avatarUrl = member?.avatarUrl || gravatarUrl(email || assignee.userId)
    return {
      id: assignee.userId,
      name,
      email,
      avatarUrl,
      initials: initialsFromName(name || assignee.userId),
    }
  })
  const stateSlug = toStateSlug(task.state)
  
  // Recursively process children up to MAX_SUBTASK_DEPTH
  const children: TaskView[] = []
  if (task.children && task.children.length > 0 && depth < MAX_SUBTASK_DEPTH) {
    for (const child of task.children) {
      children.push(buildTaskView(child, projectName, membersMap, depth + 1))
    }
  }
  
  // Calculate total descendant count
  const childCount = children.reduce((sum, child) => sum + 1 + child.childCount, 0)
  
  // Calculate progress: if has children, use average of children's progress
  // Otherwise use the task's own progress
  let effectiveProgress = task.progress
  if (children.length > 0) {
    const totalProgress = children.reduce((sum, child) => sum + child.progress, 0)
    effectiveProgress = Math.round(totalProgress / children.length)
  }
  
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
    progress: effectiveProgress,
    priority,
    label,
    otherTags,
    assigneeIds: assignees.map((item) => item.id),
    assignees,
    updatedAt: task.updatedAt,
    raw: task,
    parentTaskId: task.parentTaskId ?? null,
    children,
    hasChildren: children.length > 0,
    depth,
    childCount,
  }
}

function computeProjectGroups(tasks: TaskView[], projectOptions: ProjectOption[]): ProjectGroup[] {
  const groups = new Map<string, { name: string; tasks: TaskView[] }>()
  const order = new Map(projectOptions.map((project, index) => [project.slug, index]))
  // Only include root-level tasks (depth 0) - children will be nested
  for (const task of tasks) {
    if (task.depth !== 0) continue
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
    key: "state",
    direction: "asc",
  })
  const [tasks, setTasks] = useState<ApiTask[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set())
  const [collapsedTasks, setCollapsedTasks] = useState<Set<number>>(new Set())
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
        includeChildren: true,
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
      return buildTaskView(task, projectName, projectMembers)
    })
  }, [filteredTasks, projectLookup, projectMembers])

  const flatTaskViews = useMemo(() => {
    const list: TaskView[] = []
    const walk = (task: TaskView) => {
      list.push(task)
      for (const child of task.children) {
        walk(child)
      }
    }
    for (const root of taskViews) {
      walk(root)
    }
    return list
  }, [taskViews])

  const sortedTaskViews = useMemo(() => {
    if (sort.key !== "state") {
      return taskViews
    }
    const directionMultiplier = sort.direction === "asc" ? 1 : -1
    return [...taskViews].sort((a, b) => {
      const stateWeightDiff = (getStatusSortWeight(a.stateSlug) - getStatusSortWeight(b.stateSlug)) * directionMultiplier
      if (stateWeightDiff !== 0) {
        return stateWeightDiff
      }
      if (a.stateSlug !== b.stateSlug) {
        return directionMultiplier * a.state.localeCompare(b.state)
      }
      if (a.progress !== b.progress) {
        const progressDiff = a.progress - b.progress
        return sort.direction === "asc" ? progressDiff : -progressDiff
      }
      return sort.direction === "asc" ? a.number - b.number : b.number - a.number
    })
  }, [taskViews, sort])

  const projectGroups = useMemo(
    () => computeProjectGroups(sortedTaskViews, projects),
    [sortedTaskViews, projects],
  )

  const activeTask = useMemo(() => {
    if (!activeTaskId) return null
    // Recursively search for task including in children
    const findTask = (taskList: ApiTask[]): ApiTask | null => {
      for (const task of taskList) {
        if (task.id === activeTaskId) return task
        if (task.children && task.children.length > 0) {
          const found = findTask(task.children)
          if (found) return found
        }
      }
      return null
    }
    return findTask(tasks)
  }, [activeTaskId, tasks])

  const activeTaskView = useMemo(() => {
    if (!activeTask) return null
    const projectName = projectLookup.get(activeTask.projectSlug) ?? fallbackProjectName(activeTask.projectSlug)
    return buildTaskView(activeTask, projectName, projectMembers)
  }, [activeTask, projectLookup, projectMembers])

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

  const handleToggleTask = useCallback((taskId: number) => {
    setCollapsedTasks((prev) => {
      const next = new Set(prev)
      if (next.has(taskId)) {
        next.delete(taskId)
      } else {
        next.add(taskId)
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

  const handleCreateSubtask = useCallback(
    (parentTask: TaskView) => {
      // Store parent task info in a way that TaskDialog can access it
      // We'll use the dialog's internal state management
      setIsCreateOpen(true)
      // Store the parent task number in localStorage temporarily
      sessionStorage.setItem("_pending_parent_task", JSON.stringify({
        projectSlug: parentTask.raw.projectSlug,
        parentTaskNumber: parentTask.raw.number,
      }))
    },
    [],
  )

  const handleCreateTaskInProject = useCallback(
    (projectSlug: string) => {
      // Store the project slug so TaskDialog opens with this project pre-selected
      sessionStorage.setItem("_pending_project", projectSlug)
      setIsCreateOpen(true)
    },
    [],
  )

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
          parentTaskNumber: values.parentTaskNumber,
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
          parentTaskNumber: values.parentTaskNumber,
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

  const [activeDragId, setActiveDragId] = useState<number | null>(null)
  
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8, // Require 8px movement before starting drag
      },
    }),
    useSensor(KeyboardSensor),
  )

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragId(event.active.id as number)
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveDragId(null)
  }, [])

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event
      
      // Early return if no drop target (reset state after)
      if (!over || active.id === over.id) {
        setActiveDragId(null)
        return
      }

      const sourceTaskId = active.id as number
      const overId = over.id

      // Check if dropping on a project header (to unparent)
      if (typeof overId === "string" && overId.startsWith("project:")) {
        const targetProjectSlug = overId.replace("project:", "")
        const sourceView = flatTaskViews.find((t) => t.raw.id === sourceTaskId)
        
        if (!sourceView) {
          toast.error("Could not find task")
          setActiveDragId(null)
          return
        }

        const sourceTask = sourceView.raw

        // Must be in the same project
        if (sourceTask.projectSlug !== targetProjectSlug) {
          toast.error("Cannot move tasks between projects")
          setActiveDragId(null)
          return
        }

        // Must already have a parent to unparent
        if (!sourceTask.parentTaskId) {
          setActiveDragId(null)
          return
        }

        // Reset drag state before mutation
        setActiveDragId(null)

        try {
          setMutatingTasks((prev) => ({ ...prev, [sourceTaskId]: true }))
          await updateTask(sourceTask.projectSlug, sourceTask.number, {
            parentTaskNumber: null,
          })
          toast.success(`"${sourceTask.title}" moved to project root`)
          setRefreshNonce((nonce) => nonce + 1)
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to move task"
          toast.error(message)
        } finally {
          setMutatingTasks((prev) => {
            const next = { ...prev }
            delete next[sourceTaskId]
            return next
          })
        }
        return
      }

      // Handle dropping on another task (to make subtask)
      const targetTaskId = overId as number

      // Find tasks using flatTaskViews which includes nested children
      const sourceView = flatTaskViews.find((t) => t.raw.id === sourceTaskId)
      const targetView = flatTaskViews.find((t) => t.raw.id === targetTaskId)

      if (!sourceView || !targetView) {
        toast.error("Could not find task")
        setActiveDragId(null)
        return
      }

      const sourceTask = sourceView.raw
      const targetTask = targetView.raw

      // Prevent dropping onto itself or its descendants
      const isTargetDescendant = (sourceView.children || []).some((child) => {
        const stack: TaskView[] = [child]
        while (stack.length) {
          const current = stack.pop()!
          if (current.raw.id === targetTaskId) {
            return true
          }
          stack.push(...current.children)
        }
        return false
      })
      if (isTargetDescendant) {
        toast.error("Cannot move a task into one of its own subtasks")
        setActiveDragId(null)
        return
      }

      // Check depth limit - target's depth + 1 (for the new child) must be <= MAX_SUBTASK_DEPTH
      if (targetView.depth + 1 > MAX_SUBTASK_DEPTH) {
        toast.error(`Cannot add subtask: maximum depth is ${MAX_SUBTASK_DEPTH}`)
        setActiveDragId(null)
        return
      }

      // Same project check
      if (sourceTask.projectSlug !== targetTask.projectSlug) {
        toast.error("Cannot move tasks between projects")
        setActiveDragId(null)
        return
      }

      // Don't allow dropping if already a child of target
      if (sourceTask.parentTaskId === targetTask.id) {
        setActiveDragId(null)
        return
      }

      // Reset drag state before mutation
      setActiveDragId(null)

      try {
        setMutatingTasks((prev) => ({ ...prev, [sourceTaskId]: true }))
        await updateTask(sourceTask.projectSlug, sourceTask.number, {
          parentTaskNumber: targetTask.number,
        })
        toast.success(`"${sourceTask.title}" is now a subtask of "${targetTask.title}"`)
        // Auto-expand the target task so the dropped subtask is visible
        setCollapsedTasks((prev) => {
          const next = new Set(prev)
          next.delete(targetTaskId)
          return next
        })
        setRefreshNonce((nonce) => nonce + 1)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to move task"
        toast.error(message)
      } finally {
        setMutatingTasks((prev) => {
          const next = { ...prev }
          delete next[sourceTaskId]
          return next
        })
      }
    },
    [flatTaskViews],
  )

  const activeDragTask = useMemo(() => {
    if (!activeDragId) return null
    return flatTaskViews.find((t) => t.raw.id === activeDragId) ?? null
  }, [activeDragId, flatTaskViews])

  return (
    <div className="flex flex-1 flex-col gap-6 p-6 sm:p-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-bold tracking-tight">Welcome back!</h2>
          <p className="text-sm text-muted-foreground">Here&apos;s a list of your tasks for this month.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="default"
            className="h-9 gap-2"
            onClick={() => {
              if (projects[0]) {
                void ensureMembers(projects[0].slug)
              }
              setIsCreateOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Add task
          </Button>
          <Button variant="outline" size="icon" className="h-9 w-9" disabled>
            <Filter className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Card className="border-border/70 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b border-border/80 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex w-full flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] flex-1 md:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search tasks or IDs"
                className="h-9 pl-9 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Select
              value={filters.project}
              onValueChange={(value) => setFilters((prev) => ({ ...prev, project: value }))}
            >
              <SelectTrigger className="h-9 w-[200px] text-sm">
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
          <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="w-6 px-0 py-2 text-center" />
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
                  <th className="w-24 px-3 py-2 text-left">
                    <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      Category
                    </span>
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
                  <th className="w-20 px-3 py-2 text-left">
                    <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      Priority
                    </span>
                  </th>
                  <th className="px-3 py-2 text-left">Tags</th>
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
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {projectGroups.map((group) => (
                  <ProjectSection
                    key={group.slug}
                    group={group}
                    isCollapsed={collapsedProjects.has(group.slug)}
                    onToggleProject={handleToggleProject}
                    collapsedTasks={collapsedTasks}
                    onToggleTask={handleToggleTask}
                    onView={(task) => handleOpenView(task.raw)}
                    onEdit={(task) => handleOpenEdit(task.raw)}
                    onDuplicate={(task) => handleDuplicateTask(task.raw)}
                    onDelete={(task) => handleDeleteTask(task.raw, task.displayId)}
                    onToggleAssignee={(task, userId, checked) =>
                      handleToggleAssignee(task.raw, userId, checked)
                    }
                    onCreateSubtask={handleCreateSubtask}
                    onCreateTaskInProject={handleCreateTaskInProject}
                    members={projectMembers[group.slug] ?? []}
                    membersLoading={Boolean(projectMembersLoading[group.slug])}
                    isTaskMutating={(task) => Boolean(mutatingTasks[task.raw.id])}
                    activeDragId={activeDragId}
                  />
                ))}
                {loading && taskViews.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      <div className="flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading tasks…
                      </div>
                    </td>
                  </tr>
                ) : null}
                {!loading && taskViews.length === 0 && !error ? (
                  <tr>
                    <td colSpan={12} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      No tasks match the current filters.
                    </td>
                  </tr>
                ) : null}
                {error ? (
                  <tr>
                    <td colSpan={12} className="px-3 py-10 text-center text-sm text-rose-600">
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
            <DragOverlay>
              {activeDragTask ? (
                <div className="rounded border bg-background px-3 py-2 shadow-lg">
                  <span className="text-sm font-medium">{activeDragTask.title}</span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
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
        tasks={tasks}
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
  backlog: "bg-slate-500/15 text-slate-700 ring-1 ring-slate-500/30",
  todo: "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/40",
  "in-progress": "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40",
  review: "bg-purple-500/15 text-purple-700 ring-1 ring-purple-500/40",
  blocked: "bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/40",
  done: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/40",
  canceled: "bg-slate-500/15 text-slate-600 ring-1 ring-slate-400/30",
}

const PRIORITY_BADGE_STYLES: Record<string, string> = {
  high: "bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/30",
  medium: "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/30",
  low: "bg-slate-500/15 text-slate-600 ring-1 ring-slate-400/30",
}

const LABEL_BADGE_STYLES: Record<string, string> = {
  feature: "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/30",
  bug: "bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/30",
  documentation: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/30",
  improvement: "bg-indigo-500/15 text-indigo-700 ring-1 ring-indigo-500/30",
  ui: "bg-purple-500/15 text-purple-700 ring-1 ring-purple-500/30",
  research: "bg-cyan-500/15 text-cyan-700 ring-1 ring-cyan-500/30",
  design: "bg-pink-500/15 text-pink-700 ring-1 ring-pink-500/30",
  maintenance: "bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/30",
  cleanup: "bg-slate-500/15 text-slate-600 ring-1 ring-slate-400/30",
}
function ProjectSection({
  group,
  isCollapsed,
  onToggleProject,
  collapsedTasks,
  onToggleTask,
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleAssignee,
  onCreateSubtask,
  onCreateTaskInProject,
  members,
  membersLoading,
  isTaskMutating,
  activeDragId,
}: {
  group: ProjectGroup
  isCollapsed: boolean
  onToggleProject: (slug: string) => void
  collapsedTasks: Set<number>
  onToggleTask: (taskId: number) => void
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onToggleAssignee: (task: TaskView, userId: string, checked: boolean) => void
  onCreateSubtask: (task: TaskView) => void
  onCreateTaskInProject: (projectSlug: string) => void
  members: ProjectMember[]
  membersLoading: boolean
  activeDragId: number | null
  isTaskMutating: (task: TaskView) => boolean
}) {
  // Allow dropping subtasks on project header to unparent them
  const canBeDropTarget = activeDragId !== null
  const {
    setNodeRef: setDropRef,
    isOver,
  } = useDroppable({
    id: `project:${group.slug}`,
    // Don't disable - let project headers be potential drop targets
    // The validation happens in handleDragEnd
  })

  const renderTaskWithChildren = (task: TaskView): React.ReactNode[] => {
    const rows: React.ReactNode[] = [
      <DraggableDroppableTaskRow
        key={task.key}
        task={task}
        onView={onView}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onToggleAssignee={onToggleAssignee}
        onCreateSubtask={onCreateSubtask}
        collapsedTasks={collapsedTasks}
        onToggleTask={onToggleTask}
        members={members}
        membersLoading={membersLoading}
        isMutating={isTaskMutating(task)}
        activeDragId={activeDragId}
      />,
    ]
    
    // Render children if not collapsed
    if (task.hasChildren && !collapsedTasks.has(task.raw.id)) {
      for (const child of task.children) {
        rows.push(...renderTaskWithChildren(child))
      }
    }
    
    return rows
  }

  return (
    <>
      <tr 
        ref={setDropRef}
        className={cn(
          "group bg-muted/40",
          isOver && canBeDropTarget && "ring-2 ring-inset ring-white/80 bg-white/5"
        )}
      >
        <td colSpan={12} className="px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              className="flex flex-1 items-center gap-3 text-left"
              onClick={() => onToggleProject(group.slug)}
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                <FolderKanban className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-semibold text-foreground">{group.name}</span>
                <span className="text-xs text-muted-foreground">
                  {group.total} total · {group.active} active · {group.completed} done · {group.blocked} blocked
                </span>
              </div>
            </button>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="hidden items-center gap-2 md:flex">
                <Progress value={group.averageProgress} className="h-2 w-28" />
                <span>{Math.round(group.averageProgress)}%</span>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded hover:bg-muted"
                onClick={() => onCreateTaskInProject(group.slug)}
                title="Add task to project"
              >
                <Plus className="h-4 w-4 text-muted-foreground" />
              </button>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded hover:bg-muted"
                onClick={() => onToggleProject(group.slug)}
              >
                <ChevronDown
                  className={cn("h-4 w-4 transition-transform", isCollapsed ? "rotate-180" : "rotate-0")}
                />
              </button>
            </div>
          </div>
        </td>
      </tr>
      {!isCollapsed ? group.tasks.flatMap((task) => renderTaskWithChildren(task)) : null}
    </>
  )
}

function TaskProgressIcon({ stateSlug }: { stateSlug: string; progress: number }) {
  const iconClasses = "h-4 w-4"
  
  if (stateSlug === "done") {
    return <CheckCircle2 className={cn(iconClasses, "text-emerald-600")} />
  }
  if (stateSlug === "canceled") {
    return <Trash2 className={cn(iconClasses, "text-slate-500")} />
  }
  if (stateSlug === "blocked") {
    return <AlertTriangle className={cn(iconClasses, "text-rose-600")} />
  }
  if (stateSlug === "review") {
    return <Eye className={cn(iconClasses, "text-purple-600")} />
  }
  if (stateSlug === "in-progress") {
    return <Loader2 className={cn(iconClasses, "animate-spin text-amber-600")} />
  }
  if (stateSlug === "todo") {
    return <CircleDot className={cn(iconClasses, "text-sky-600")} />
  }
  if (stateSlug === "backlog") {
    return <CircleDot className={cn(iconClasses, "text-slate-500")} />
  }
  return <CircleDot className={cn(iconClasses, "text-slate-500")} />
}

function PriorityIndicator({ priority }: { priority: string }) {
  const barCount = priority === "high" ? 3 : priority === "medium" ? 2 : 1
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "h-2 w-0.5 rounded-full",
            i < barCount
              ? priority === "high"
                ? "bg-rose-600"
                : priority === "medium"
                  ? "bg-amber-600"
                  : "bg-slate-500"
              : "bg-muted"
          )}
        />
      ))}
    </div>
  )
}

function DraggableDroppableTaskRow(props: React.ComponentProps<typeof TaskRow> & { activeDragId: number | null }) {
  const taskId = props.task.raw.id
  const canBeDropTarget = props.activeDragId !== null && props.activeDragId !== taskId && props.task.depth < MAX_SUBTASK_DEPTH
  
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: taskId,
  })

  const {
    setNodeRef: setDropRef,
    isOver,
  } = useDroppable({
    id: taskId,
    // Don't disable - let all rows be potential drop targets
    // The validation happens in handleDragEnd
  })

  // Combine refs for the row
  const setNodeRef = useCallback((node: HTMLTableRowElement | null) => {
    setDragRef(node)
    setDropRef(node)
  }, [setDragRef, setDropRef])

  return (
    <TaskRow
      {...props}
      sortableRef={setNodeRef}
      isDragging={isDragging}
      isOver={isOver && canBeDropTarget}
      dragHandleAttributes={attributes as unknown as Record<string, unknown>}
      dragHandleListeners={listeners}
    />
  )
}

function TaskRow({
  task,
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleAssignee,
  collapsedTasks,
  onToggleTask,
  onCreateSubtask,
  members,
  membersLoading,
  isMutating,
  sortableRef,
  isDragging,
  isOver,
  dragHandleAttributes,
  dragHandleListeners,
}: {
  task: TaskView
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onToggleAssignee: (task: TaskView, userId: string, checked: boolean) => void
  collapsedTasks: Set<number>
  onToggleTask: (taskId: number) => void
  onCreateSubtask?: (task: TaskView) => void
  members: ProjectMember[]
  membersLoading: boolean
  isMutating: boolean
  sortableRef?: React.Ref<HTMLTableRowElement>
  isDragging?: boolean
  isOver?: boolean
  dragHandleAttributes?: Record<string, unknown>
  dragHandleListeners?: Record<string, unknown>
}) {
  const stateTone = STATUS_BADGE_STYLES[task.stateSlug] ?? "bg-muted text-muted-foreground"
  const labelTone = LABEL_BADGE_STYLES[task.label] ?? "bg-muted text-muted-foreground"
  const isCollapsed = collapsedTasks.has(task.raw.id)
  const depthPadding = task.depth * 24 // 24px per depth level

  return (
    <tr 
      ref={sortableRef} 
      className={cn(
        "group border-b transition-all hover:bg-muted/30", 
        task.depth > 0 && "bg-muted/10", 
        isDragging && "opacity-50",
        isOver && "ring-2 ring-inset ring-white/80 bg-white/5"
      )}
    >
      <td className="w-6 px-0 py-3 align-top">
        <div className="flex items-center justify-center" {...dragHandleAttributes} {...dragHandleListeners}>
          <GripVertical className="h-4 w-4 text-muted-foreground/50 cursor-grab active:cursor-grabbing hover:text-muted-foreground/70" />
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex items-center gap-2.5" style={{ marginLeft: `${depthPadding}px` }}>
          <TaskProgressIcon stateSlug={task.stateSlug} progress={task.progress} />
          <Badge variant="secondary" className="rounded-sm bg-muted text-[11px] font-mono">
            {task.displayId}
          </Badge>
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <button
          type="button"
          onClick={() => onEdit(task)}
          className="transition-opacity hover:opacity-80"
        >
          <Badge variant="secondary" className={cn("text-[10px] capitalize cursor-pointer", labelTone)}>
            {task.label}
          </Badge>
        </button>
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex min-w-0 max-w-full flex-col gap-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="line-clamp-1 break-words text-left text-sm font-medium hover:underline"
              onClick={() => onView(task)}
            >
              {task.title}
            </button>
            {task.hasChildren && (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                {task.childCount}
              </Badge>
            )}
          </div>
          {task.description ? (
            <p className="line-clamp-2 break-words text-xs text-muted-foreground" style={{ overflowWrap: 'break-word', wordBreak: 'break-word' }}>{task.description}</p>
          ) : null}
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onEdit(task)}
            className="transition-opacity hover:opacity-80"
          >
            <Badge variant="secondary" className={cn("text-[11px] font-medium capitalize cursor-pointer", stateTone)}>
              {task.state}
            </Badge>
          </button>
        </div>
      </td>
      <td className="px-3 py-3 align-top">
        <button
          type="button"
          onClick={() => onEdit(task)}
          className="flex flex-col gap-1 w-full transition-opacity hover:opacity-80"
        >
          <Progress value={task.progress} className="h-2 cursor-pointer" />
          <span className="text-xs text-muted-foreground">{task.progress}%</span>
        </button>
      </td>
      <td className="px-3 py-3 align-top">
        <PriorityIndicator priority={task.priority} />
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex flex-wrap gap-1">
          {task.otherTags.map((tag) => (
            <Badge key={tag} variant="secondary" className="text-[10px]">
              #{tag}
            </Badge>
          ))}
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
          onCreateSubtask={onCreateSubtask}
          disabled={isMutating}
        />
      </td>
      <td className="px-2 py-3 align-top">
        <div className="flex items-center gap-1">
          {task.depth < MAX_SUBTASK_DEPTH && (
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-muted opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={() => onCreateSubtask?.(task)}
              title="Create subtask"
            >
              <Plus className="h-4 w-4 text-muted-foreground" />
            </button>
          )}
          {task.hasChildren ? (
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded hover:bg-muted"
              onClick={() => onToggleTask(task.raw.id)}
            >
              <ChevronDown
                className={cn(
                  "h-4 w-4 transition-transform text-muted-foreground",
                  isCollapsed ? "-rotate-90" : "rotate-0",
                )}
              />
            </button>
          ) : null}
        </div>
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
                    <AvatarImage
                      src={member.avatarUrl || gravatarUrl(member.email || member.userEmail || member.userId)}
                      alt={member.name || member.userName || member.email || member.userEmail || member.userId}
                    />
                    <AvatarFallback>
                      {initialsFromName(member.name || member.userName || member.email || member.userEmail || member.userId)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium leading-tight">
                      {member.name || member.userName || member.email || member.userEmail || member.userId}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{member.email || member.userEmail}</span>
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
  onCreateSubtask,
  disabled,
}: {
  task: TaskView
  onView: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onDuplicate: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onCreateSubtask?: (task: TaskView) => void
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
        {task.depth < MAX_SUBTASK_DEPTH && (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault()
              onCreateSubtask?.(task)
            }}
          >
            <Plus className="mr-2 h-3.5 w-3.5" /> Create subtask
          </DropdownMenuItem>
        )}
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
    parentTaskNumber: null,
  }
}
function TaskDialog({
  open,
  onOpenChange,
  onSubmit,
  projectOptions,
  tasks,
  membersByProject,
  membersLoading,
  ensureMembers,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (values: TaskFormState) => Promise<void>
  projectOptions: ProjectOption[]
  tasks: ApiTask[]
  membersByProject: MembersMap
  membersLoading: MembersLoadingMap
  ensureMembers: (slug: string) => Promise<void> | void
}) {
  const initialProjectSlug = projectOptions[0]?.slug ?? ""
  const [form, setForm] = useState<TaskFormState>(() => defaultTaskForm(initialProjectSlug))
  const titleInputRef = useCallback((node: HTMLInputElement | null) => {
    if (node) {
      // Small delay to ensure dialog animation completes
      setTimeout(() => node.focus(), 100)
    }
  }, [])
  const activeMembers = form.projectSlug ? membersByProject[form.projectSlug] ?? [] : []
  const activeMembersLoading = form.projectSlug ? Boolean(membersLoading[form.projectSlug]) : false

  // Filter tasks for current project that can be parents (max depth not exceeded)
  const availableParentTasks = tasks.filter(
    (task) => task.projectSlug === form.projectSlug && (!task.parentTaskId || task.children?.length === 0)
  )

  useEffect(() => {
    if (open) {
      // Check if there's a pending parent task from subtask creation
      const pendingParent = sessionStorage.getItem("_pending_parent_task")
      // Check if there's a pending project from "add task to project" button
      const pendingProject = sessionStorage.getItem("_pending_project")
      let slug = form.projectSlug || initialProjectSlug
      
      if (pendingParent) {
        try {
          const { projectSlug, parentTaskNumber } = JSON.parse(pendingParent) as {
            projectSlug: string
            parentTaskNumber: number
          }
          setForm(defaultTaskForm(projectSlug))
          setForm((prev) => ({ ...prev, parentTaskNumber }))
          slug = projectSlug
          sessionStorage.removeItem("_pending_parent_task")
        } catch (err) {
          console.error("Failed to parse pending parent task", err)
          setForm(defaultTaskForm(slug))
        }
      } else if (pendingProject) {
        setForm(defaultTaskForm(pendingProject))
        slug = pendingProject
        sessionStorage.removeItem("_pending_project")
      } else {
        setForm(defaultTaskForm(slug))
      }
      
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
      }
      await onSubmit(payload)
      setForm(defaultTaskForm(initialProjectSlug))
    },
    [form, onSubmit, initialProjectSlug],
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
                  setForm((prev) => ({ ...prev, projectSlug: value, assignees: [], parentTaskNumber: null }))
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
              <Label htmlFor="task-parent">Parent Task (Optional)</Label>
              <Select
                value={form.parentTaskNumber?.toString() ?? "none"}
                onValueChange={(value) => {
                  setForm((prev) => ({
                    ...prev,
                    parentTaskNumber: value === "none" ? null : parseInt(value, 10),
                  }))
                }}
              >
                <SelectTrigger id="task-parent">
                  <SelectValue placeholder="No parent (root task)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No parent (root task)</SelectItem>
                  {availableParentTasks.map((task) => (
                    <SelectItem key={task.id} value={task.number.toString()}>
                      #{task.number} - {task.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-title">Title</Label>
              <Input
                id="task-title"
                ref={titleInputRef}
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
                  onValueChange={(value) => {
                    setForm((prev) => {
                      const newState = { ...prev, state: value }
                      if (value === "Done") {
                        newState.progress = 100
                      }
                      return newState
                    })
                  }}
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
            <div className="grid gap-2">
              <Label htmlFor="task-progress">Progress</Label>
              <input
                id="task-progress"
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.progress}
                onChange={(event) => {
                  const newProgress = Number(event.target.value) || 0
                  setForm((prev) => {
                    const newState = getSmartStateFromProgress(prev.state, newProgress)
                    return { ...prev, progress: newProgress, state: newState }
                  })
                }}
                disabled={isProgressDisabled(form.state)}
                className={cn("h-2 w-full cursor-pointer accent-primary", isProgressDisabled(form.state) && "cursor-not-allowed opacity-50")}
              />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>0%</span>
                <span>{form.progress}%</span>
                <span>100%</span>
              </div>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="task-tags">Tags</Label>
              <TagInput
                value={form.otherTags}
                onChange={(tags) => setForm((prev) => ({ ...prev, otherTags: tags }))}
                placeholder="Add tags (comma separated)"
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
    parentTaskNumber: task.raw.parentNumber ?? null,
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
          selectedMembers.map((member) => {
            const email = member.email || member.userEmail || ""
            const displayName =
              member.name || member.userName || member.email || member.userEmail || member.userId
            const avatarSrc = member.avatarUrl || gravatarUrl(email || member.userId)
            return (
              <Badge key={member.userId} variant="secondary" className="gap-2">
                <Avatar className="h-5 w-5 border">
                  <AvatarImage src={avatarSrc} alt={displayName} />
                  <AvatarFallback>{initialsFromName(displayName)}</AvatarFallback>
                </Avatar>
                <span className="text-xs font-medium">
                  {displayName}
                </span>
              </Badge>
            )
          })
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
            members.map((member) => {
              const email = member.email || member.userEmail || ""
              const displayName =
                member.name || member.userName || member.email || member.userEmail || member.userId
              const avatarSrc = member.avatarUrl || gravatarUrl(email || member.userId)
              return (
                <DropdownMenuCheckboxItem
                  key={member.userId}
                  checked={selectedSet.has(member.userId)}
                  disabled={disabled}
                  onCheckedChange={(checked) => onToggle(member.userId, Boolean(checked))}
                >
                  <div className="flex items-center gap-2">
                    <Avatar className="h-6 w-6 border">
                      <AvatarImage src={avatarSrc} alt={displayName} />
                      <AvatarFallback>{initialsFromName(displayName)}</AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="text-sm font-medium leading-tight">{displayName}</span>
                      {email ? (
                        <span className="text-[11px] text-muted-foreground">{email}</span>
                      ) : null}
                    </div>
                  </div>
                </DropdownMenuCheckboxItem>
              )
            })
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

  useEffect(() => {
    if (open && task) {
      void ensureMembers(task.projectSlug)
    }
  }, [open, task, ensureMembers])

  useEffect(() => {
    if (mode === "edit" && task) {
      const nextForm = taskToForm(task)
      setForm(nextForm)
    } else {
      setForm(null)
    }
  }, [mode, task])

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!form) return
      await onSubmit(form)
    },
    [form, onSubmit],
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
      <SheetContent side="right" className="w-full max-w-2xl overflow-y-auto px-6 pb-10 pt-10 sm:px-10">
        {task ? (
          <div className="flex h-full flex-col gap-6">
            <SheetHeader className="space-y-4 p-0">
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <SheetTitle className="break-words text-left text-xl font-semibold">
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
                  ) : null}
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
                        onValueChange={(value) => 
                          setForm((prev) => {
                            if (!prev) return prev
                            const newForm = { ...prev, state: value }
                            if (value === "Done") {
                              newForm.progress = 100
                            }
                            return newForm
                          })
                        }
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
                  <div className="grid gap-2">
                    <Label htmlFor="sheet-progress">Progress</Label>
                    <input
                      id="sheet-progress"
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={form.progress}
                      onChange={(event) => {
                        const newProgress = Number(event.target.value) || 0
                        setForm((prev) => {
                          if (!prev) return prev
                          const newState = getSmartStateFromProgress(prev.state, newProgress)
                          return { ...prev, progress: newProgress, state: newState }
                        })
                      }}
                      disabled={isProgressDisabled(form.state)}
                      className={cn("h-2 w-full cursor-pointer accent-primary", isProgressDisabled(form.state) && "cursor-not-allowed opacity-50")}
                    />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>0%</span>
                      <span>{form.progress}%</span>
                      <span>100%</span>
                    </div>
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="sheet-tags">Tags</Label>
                    <TagInput
                      value={form.otherTags}
                      onChange={(tags) => setForm((prev) => (prev ? { ...prev, otherTags: tags } : prev))}
                      placeholder="Add tags (comma separated)"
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
                  {task.parentTaskId && (
                    <div className="flex flex-col gap-1">
                      <span className="text-muted-foreground">Parent Task</span>
                      <span className="font-mono text-xs">#{task.raw.parentNumber}</span>
                    </div>
                  )}
                  {task.hasChildren && (
                    <div className="flex flex-col gap-1">
                      <span className="text-muted-foreground">Subtasks</span>
                      <span>{task.childCount} subtask{task.childCount !== 1 ? "s" : ""}</span>
                    </div>
                  )}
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
                  <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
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
                {task.hasChildren && task.children.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium">Subtasks ({task.childCount})</span>
                    <div className="flex flex-col gap-1 rounded-md border p-2">
                      {task.children.map((child) => (
                        <div
                          key={child.key}
                          className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted/50"
                        >
                          <TaskProgressIcon stateSlug={child.stateSlug} progress={child.progress} />
                          <Badge variant="secondary" className="rounded-sm bg-muted text-[10px] font-mono">
                            {child.displayId}
                          </Badge>
                          <span className="flex-1 truncate text-sm">{child.title}</span>
                          <Badge
                            variant="secondary"
                            className={cn("text-[10px] capitalize", STATUS_BADGE_STYLES[child.stateSlug] ?? "bg-muted text-muted-foreground")}
                          >
                            {child.state}
                          </Badge>
                          <span className="text-xs text-muted-foreground">{child.progress}%</span>
                        </div>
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

            <SheetFooter className="sm:flex-row sm:justify-end">
              {mode === "edit" ? (
                <>
                  <Button type="button" variant="outline" onClick={onCancelEdit} disabled={mutating}>
                    Cancel
                  </Button>
                  <Button type="submit" form="task-sheet-form" disabled={mutating}>
                    Save changes
                  </Button>
                </>
              ) : (
                <Button type="button" variant="outline" onClick={onClose} disabled={mutating}>
                  Close
                </Button>
              )}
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
