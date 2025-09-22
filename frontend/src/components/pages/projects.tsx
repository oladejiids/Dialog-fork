"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  MoreHorizontal,
  Users,
  Share,
  Trash2,
  Plus,
  X,
  UserMinus,
  Check,
  Folder,
  Compass,
  CalendarDays,
  Coins,
  Target,
  Briefcase,
  Video,
  Book,
  BarChart3,
  Clock,
  Bug,
  Flame,
  GitBranch,
  Globe,
  Key,
  Lightbulb,
  Map,
  Megaphone,
  MessageSquare as MsgIcon,
  Monitor,
  Music,
  Package,
  PenTool,
  PieChart,
  Rocket,
  Server,
  Shield,
  ShoppingCart,
  Star,
  Sun,
  Terminal,
  ThumbsUp,
  Wrench,
  Trophy,
  Truck,
  User,
  UsersRound,
  Wand2,
  Cpu,
  Database,
  Camera,
  Code2,
  Cloud,
  Coffee,
  Brain,
  Bell,
  Beaker,
  Building2,
  Calculator,
} from "lucide-react"
import { Link, useLocation, useNavigate, useParams } from "react-router-dom"
import { useAuth } from "@/context/AuthContext"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import ShareLinksModal from "@/components/partials/share-links-modal"

type Project = {
  name: string
  slug: string
  startedAt: string // ISO date
  updatedAt: string // ISO date
  videoDurations: string[] // e.g., ["03:21", "1:02:03"]
  thumbnailUrl?: string
  iconKey?: string
  description?: string
  ownerId?: string
  ownerName?: string
}

function parseDurationToSeconds(s: string): number {
  const parts = s.split(":").map(Number)
  if (parts.length === 3) {
    const [h, m, sec] = parts
    return h * 3600 + m * 60 + sec
  }
  if (parts.length === 2) {
    const [m, sec] = parts
    return m * 60 + sec
  }
  return Number(s) || 0
}

function formatSeconds(total: number): string {
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  return `${m}:${String(s).padStart(2, "0")}`
}

export default function ProjectsIndexPage() {
  const navigate = useNavigate()
  const { pathname, state } = useLocation() as { pathname: string; state?: { from?: string } }
  const params = useParams()
  const { profile } = useAuth()
  const [deleteFor, setDeleteFor] = useState<Project | null>(null)
  const [confirmText, setConfirmText] = useState("")
  const [membersFor, setMembersFor] = useState<Project | null>(null)
  const [removeConfirm, setRemoveConfirm] = useState<{
    project: Project
    member: { id: string; name: string; avatar: string; role: string }
  } | null>(null)
  const [members, setMembers] = useState<Record<string, {id:string; name:string; avatar:string; role:string}[]>>({})
  const [teamMembers, setTeamMembers] = useState<Array<{id:string; name:string; avatar:string; email:string}>>([])
  const [projectList, setProjectList] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [editFor, setEditFor] = useState<Project | null>(null)
  const [shareFor, setShareFor] = useState<Project | null>(null)
  const [newName, setNewName] = useState("")
  const [newDesc, setNewDesc] = useState("")
  const [saving, setSaving] = useState(false)

  // Fetch project members
  const fetchProjectMembers = async (projectSlug: string) => {
    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
      const response = await fetch(`${apiBase}projects/${projectSlug}/members`, { credentials: 'include' })
      if (response.ok) {
        const data = await response.json()
        const transformedMembers = data.map((m: any) => ({
          id: m.userId,
          name: m.name,
          avatar: `https://i.pravatar.cc/48?u=${m.email}`, // Generate avatar from email
          role: m.role || 'member' // Default to 'member' if no role specified
        }))
        setMembers(prev => ({
          ...prev,
          [projectSlug]: transformedMembers
        }))
      }
    } catch (error) {
      console.error('Failed to fetch project members:', error)
    }
  }

  // Fetch team members
  const fetchTeamMembers = async () => {
    if (!profile?.team?.id) return
    try {
      const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
      const response = await fetch(`${apiBase}teams/${profile.team.id}/members`, { credentials: 'include' })
      if (response.ok) {
        const data = await response.json()
        const transformedMembers = data.map((m: any) => ({
          id: m.userId,
          name: m.name,
          avatar: `https://i.pravatar.cc/48?u=${m.email}`,
          email: m.email
        }))
        setTeamMembers(transformedMembers)
      }
    } catch (error) {
      console.error('Failed to fetch team members:', error)
    }
  }

  // Fetch projects on mount
  useEffect(() => {
    const fetchProjects = async () => {
      setLoading(true)
      setError(null)
      try {
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const response = await fetch(`${apiBase}projects`, { credentials: 'include' })
        if (!response.ok) {
          throw new Error('Failed to fetch projects')
        }
        const projectsData = await response.json()
        
        // Fetch videos for each project to populate videoDurations
        const projectsWithVideos = await Promise.all(
          projectsData.map(async (p: any) => {
            let videoDurations: string[] = []
            try {
              const videosResponse = await fetch(`${apiBase}projects/${p.slug}/videos`, { credentials: 'include' })
              if (videosResponse.ok) {
                const videosData = await videosResponse.json()
                // Extract durations from videos, filter out empty ones
                videoDurations = videosData
                  .map((v: any) => v.duration)
                  .filter((d: string) => d && d.trim() !== '')
              } else {
                console.warn(`Failed to fetch videos for project ${p.slug}`)
              }
            } catch (error) {
              console.warn(`Error fetching videos for project ${p.slug}:`, error)
            }
            return {
              name: p.name,
              slug: p.slug,
              startedAt: p.createdAt || new Date().toISOString(),
              updatedAt: p.updatedAt || new Date().toISOString(),
              videoDurations,
              thumbnailUrl: p.thumbnailUrl,
              iconKey: p.icon,
              description: p.description,
              ownerId: p.ownerId,
              ownerName: p.ownerName,
            }
          })
        )
        
        setProjectList(projectsWithVideos)
      } catch (err: any) {
        setError(err.message || 'Failed to load projects')
      } finally {
        setLoading(false)
      }
    }
    
    // Fetch team members for user selection
    fetchTeamMembers()
    fetchProjects()
  }, [])

  // Fetch team members when profile changes
  useEffect(() => {
    if (profile?.team?.id) {
      fetchTeamMembers()
    }
  }, [profile?.team?.id])
  const iconOptions = useMemo(() => ([
    { key: 'folder', label: 'Folder', icon: Folder },
    { key: 'compass', label: 'Compass', icon: Compass },
    { key: 'calendar', label: 'Calendar', icon: CalendarDays },
    { key: 'coins', label: 'Coins', icon: Coins },
    { key: 'target', label: 'Target', icon: Target },
    { key: 'briefcase', label: 'Briefcase', icon: Briefcase },
    { key: 'video', label: 'Video', icon: Video },
    { key: 'book', label: 'Book', icon: Book },
    { key: 'bar-chart', label: 'Bar Chart', icon: BarChart3 },
    { key: 'clock', label: 'Clock', icon: Clock },
    { key: 'bug', label: 'Bug', icon: Bug },
    { key: 'flame', label: 'Flame', icon: Flame },
    { key: 'git-branch', label: 'Git Branch', icon: GitBranch },
    { key: 'globe', label: 'Globe', icon: Globe },
    { key: 'key', label: 'Key', icon: Key },
    { key: 'lightbulb', label: 'Lightbulb', icon: Lightbulb },
    { key: 'map', label: 'Map', icon: Map },
    { key: 'megaphone', label: 'Megaphone', icon: Megaphone },
    { key: 'message', label: 'Message', icon: MsgIcon },
    { key: 'monitor', label: 'Monitor', icon: Monitor },
    { key: 'music', label: 'Music', icon: Music },
    { key: 'package', label: 'Package', icon: Package },
    { key: 'pen-tool', label: 'Pen Tool', icon: PenTool },
    { key: 'pie-chart', label: 'Pie Chart', icon: PieChart },
    { key: 'rocket', label: 'Rocket', icon: Rocket },
    { key: 'server', label: 'Server', icon: Server },
    { key: 'shield', label: 'Shield', icon: Shield },
    { key: 'cart', label: 'Cart', icon: ShoppingCart },
    { key: 'star', label: 'Star', icon: Star },
    { key: 'sun', label: 'Sun', icon: Sun },
    { key: 'terminal', label: 'Terminal', icon: Terminal },
    { key: 'thumbs-up', label: 'Thumbs Up', icon: ThumbsUp },
    { key: 'wrench', label: 'Wrench', icon: Wrench },
    { key: 'trophy', label: 'Trophy', icon: Trophy },
    { key: 'truck', label: 'Truck', icon: Truck },
    { key: 'user', label: 'User', icon: User },
    { key: 'users', label: 'Users', icon: UsersRound },
    { key: 'wand', label: 'Wand', icon: Wand2 },
    { key: 'cpu', label: 'CPU', icon: Cpu },
    { key: 'database', label: 'Database', icon: Database },
    { key: 'camera', label: 'Camera', icon: Camera },
    { key: 'code', label: 'Code', icon: Code2 },
    { key: 'cloud', label: 'Cloud', icon: Cloud },
    { key: 'coffee', label: 'Coffee', icon: Coffee },
    { key: 'brain', label: 'Brain', icon: Brain },
    { key: 'bell', label: 'Bell', icon: Bell },
    { key: 'beaker', label: 'Beaker', icon: Beaker },
    { key: 'building', label: 'Building', icon: Building2 },
    { key: 'calculator', label: 'Calculator', icon: Calculator },
  ] as const), [])
  const [newIcon, setNewIcon] = useState<typeof iconOptions[number]['key']>('folder')
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
  const [iconQuery, setIconQuery] = useState("")
  const [newThumbUrl, setNewThumbUrl] = useState<string | undefined>(undefined)
  const [newThumbFile, setNewThumbFile] = useState<File | undefined>(undefined)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const potentialUsers = useMemo(() => {
    const me = profile ? [{ id: profile.id || 'me', name: String(profile.name || 'You'), avatar: String(profile.picture || 'https://i.pravatar.cc/48?u=me'), email: profile.email || '' }] : []
    // Filter out current user from team members to avoid duplicates
    const otherTeamMembers = teamMembers.filter(member => member.id !== profile?.id)
    return [...me, ...otherTeamMembers]
  }, [profile, teamMembers])
  const [selectedUserId, setSelectedUserId] = useState<string | undefined>(undefined)

  const isMembersRoute = pathname.endsWith('/members') && typeof params.slug === 'string' && params.slug.length > 0

  // Available users to add to the current project (excluding existing members)
  const availableUsersToAdd = useMemo(() => {
    if (!membersFor) return potentialUsers
    const currentMembers = members[membersFor.slug] || []
    const memberIds = new Set(currentMembers.map(m => m.id))
    return potentialUsers.filter(user => !memberIds.has(user.id))
  }, [membersFor, members, potentialUsers])

  // Open/close the members modal based on the URL (/projects/:slug/members)
  useMemo(() => {
    if (isMembersRoute) {
      const proj = projectList.find(p => p.slug === params.slug)
      if (proj) {
        setMembersFor(proj)
        // Fetch members when opening the modal
        fetchProjectMembers(proj.slug)
      }
    } else {
      // Only auto-close if the URL is not the members route
      // Keep manual control otherwise
      if (membersFor) setMembersFor(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMembersRoute, params.slug, projectList])

  // Default selected user to first available user when opening the modal
  useEffect(() => {
    if (membersFor) {
      const defaultId = availableUsersToAdd[0]?.id
      setSelectedUserId(defaultId)
    }
  }, [membersFor, availableUsersToAdd])

  // Check if current user is owner of a project
  const isProjectOwner = useMemo(() => (project: Project) => {
    return project.ownerId === profile?.id
  }, [profile?.id])

  // Close edit modal if user doesn't have permission
  useEffect(() => {
    if (editFor && !isProjectOwner(editFor)) {
      setNewOpen(false)
      setEditFor(null)
    }
  }, [editFor, isProjectOwner])

  // Upload project thumbnail
  const uploadProjectThumbnail = async (projectSlug: string, file: File) => {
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
    return result.thumbnailUrl
  }

  const SelectedIcon = useMemo(() => iconOptions.find(i => i.key === newIcon)?.icon || Folder, [newIcon, iconOptions])

  const closeMembersModal = () => {
    setMembersFor(null)
    if (isMembersRoute) {
      const slug = params.slug as string
      if (state?.from === '/projects') navigate('/projects', { replace: true })
      else navigate(`/projects/${slug}`, { replace: true })
    }
  }
  return (
    <>
  <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
  <div className="text-base font-medium">Projects <span className="text-muted-foreground">({projectList.length})</span></div>
  <Button onClick={() => { setEditFor(null); setNewName(""); setNewDesc(""); setNewIcon('folder'); setIconQuery(""); setNewThumbUrl(undefined); setNewThumbFile(undefined); setNewOpen(true) }}>
          <Plus className="mr-2 size-4" /> New Project
        </Button>
      </div>
      {loading && (
        <div className="flex items-center justify-center py-8">
          <div className="text-muted-foreground">Loading projects...</div>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-center py-8">
          <div className="text-destructive">Error: {error}</div>
        </div>
      )}
      {!loading && !error && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {/* Project cards */}
          {projectList.map((p) => {
          const totalSeconds = p.videoDurations.reduce((acc, d) => acc + parseDurationToSeconds(d), 0)
          const videoCount = p.videoDurations.length
          return (
            <li key={p.slug}>
              <Card className="overflow-hidden">
                <div className="relative">
                  <Link to={`/projects/${p.slug}`} className="block">
                    <div className="aspect-video w-full bg-muted flex items-center justify-center overflow-hidden">
                      {p.thumbnailUrl ? (
                        <img src={p.thumbnailUrl} alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-sm font-medium">{p.name}</span>
                      )}
                    </div>
                  </Link>
                  <div className="absolute right-2 top-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="secondary" className="h-7 w-7">
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => setShareFor(p)}>
                          <Share className="size-4 text-muted-foreground" />
                          <span>Share</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setMembersFor(p); navigate(`/projects/${p.slug}/members`, { state: { from: '/projects' } }) }}>
                          <Users className="size-4 text-muted-foreground" />
                          <span>Members</span>
                        </DropdownMenuItem>
                        {isProjectOwner(p) && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => {
                              setEditFor(p)
                              setNewOpen(true)
                              setNewName(p.name)
                              setNewDesc(p.description || "")
                              setNewIcon((p.iconKey as typeof iconOptions[number]['key']) || 'folder')
                              setNewThumbUrl(p.thumbnailUrl)
                            }}>
                              <PenTool className="size-4 text-muted-foreground" />
                              <span>Edit</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onClick={() => { setDeleteFor(p); setConfirmText("") }}>
                              <Trash2 className="size-4" />
                              <span>Delete</span>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <CardContent className="px-3 py-2">
                  <h3 className="mb-2 font-medium text-sm">{p.name}</h3>
                  {p.description ? (
                    <p className="mb-2 line-clamp-2 text-xs text-muted-foreground">{p.description}</p>
                  ) : null}
                  <dl className="grid grid-cols-1 gap-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Videos</dt>
                      <dd className="font-medium">{videoCount}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Total length</dt>
                      <dd className="font-medium">{formatSeconds(totalSeconds)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Started</dt>
                      <dd className="font-medium">{new Date(p.startedAt).toLocaleDateString()}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Last updated</dt>
                      <dd className="font-medium">{new Date(p.updatedAt).toLocaleDateString()}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            </li>
          )
        })}
    {/* New/Edit Project modal */}
          {newOpen && (!editFor || isProjectOwner(editFor)) && (
            <div className="fixed inset-0 z-50 flex items-center justify-center">
              <div className="absolute inset-0 bg-black/50" onClick={() => { setNewOpen(false); setEditFor(null) }} />
              <div className="relative z-10 w-full max-w-lg rounded-lg border bg-background p-4 shadow-lg">
                <div className="mb-3 flex items-center justify-between">
      <div className="text-base font-medium">{editFor ? 'Edit project' : 'Create new project'}</div>
                  <button onClick={() => setNewOpen(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="size-4" />
                  </button>
                </div>
                <div className="space-y-3">
                  <div className="grid gap-1">
                    <label className="text-xs text-muted-foreground">Project name</label>
                    <input
                      className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                      placeholder="Project name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-1">
                    <label className="text-xs text-muted-foreground">Icon</label>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" className="w-full justify-start gap-2">
                          <SelectedIcon className="size-4" />
                          <span className="text-sm">{iconOptions.find(i => i.key === newIcon)?.label}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-[280px]">
                        <div className="p-2 border-b">
                          <input
                            className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                            placeholder="Search icons..."
                            value={iconQuery}
                            onChange={(e) => setIconQuery(e.target.value)}
                          />
                        </div>
                        <div className="max-h-64 overflow-auto">
                          <div className="grid grid-cols-2 gap-1 p-1">
                            {iconOptions
                              .filter(opt => opt.label.toLowerCase().includes(iconQuery.toLowerCase()) || opt.key.includes(iconQuery.toLowerCase()))
                              .map(opt => (
                                <DropdownMenuItem key={opt.key} className="gap-2" onClick={() => setNewIcon(opt.key)}>
                                  <opt.icon className="size-4" />
                                  <span className="text-sm">{opt.label}</span>
                                  {newIcon === opt.key ? <Check className="ml-auto size-4" /> : null}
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
                      id="proj-thumb"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) {
                          const url = URL.createObjectURL(f)
                          setNewThumbUrl(prev => {
                            if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
                            return url
                          })
                          setNewThumbFile(f)
                        }
                      }}
                    />
                    <div
                      className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-4 text-center"
                      onDragOver={(e) => { e.preventDefault() }}
                      onDrop={(e) => {
                        e.preventDefault()
                        const f = e.dataTransfer.files?.[0]
                        if (f && f.type.startsWith('image/')) {
                          const url = URL.createObjectURL(f)
                          setNewThumbUrl(prev => {
                            if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
                            return url
                          })
                          setNewThumbFile(f)
                        }
                      }}
                    >
                      {newThumbUrl ? (
                        <>
                          <div className="w-full overflow-hidden rounded-md border">
                            <div className="aspect-video bg-muted">
                              <img src={newThumbUrl} alt="Project thumbnail preview" className="h-full w-full object-cover" />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>Change image</Button>
                            <Button variant="ghost" size="sm" onClick={() => { if (newThumbUrl && newThumbUrl.startsWith('blob:')) URL.revokeObjectURL(newThumbUrl); setNewThumbUrl(undefined); setNewThumbFile(undefined) }}>Remove</Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-muted-foreground">Drag and drop an image here, or</p>
                          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>Choose image</Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid gap-1">
                    <label className="text-xs text-muted-foreground">Description</label>
                    <textarea
                      className="min-h-24 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                      placeholder="What is this project about?"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                    />
                  </div>
                  {!editFor && (
                  <div className="grid gap-1">
                    <label className="text-xs text-muted-foreground">Members</label>
                    <div className="w-full rounded-md border bg-background p-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {selectedUserIds.map(id => {
                          const u = potentialUsers.find(x => x.id === id)
                          if (!u) return null
                          return (
                            <span key={id} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                              <Avatar className="h-4 w-4">
                                <AvatarImage src={u.avatar} alt={u.name} />
                                <AvatarFallback className="text-[10px]">{u.name.slice(0,2).toUpperCase()}</AvatarFallback>
                              </Avatar>
                              {u.name}
                              <button className="ml-1 text-muted-foreground hover:text-foreground" onClick={() => setSelectedUserIds(prev => prev.filter(x => x !== id))}>
                                <X className="size-3" />
                              </button>
                            </span>
                          )
                        })}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-7 px-2">
                              + Add
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-64">
                            {potentialUsers.map(u => {
                              const selected = selectedUserIds.includes(u.id)
                              return (
                                <DropdownMenuItem key={u.id} className="gap-2" onClick={() => {
                                  setSelectedUserIds(prev => selected ? prev.filter(x => x !== u.id) : [...prev, u.id])
                                }}>
                                  <Avatar className="h-5 w-5">
                                    <AvatarImage src={u.avatar} alt={u.name} />
                                    <AvatarFallback className="text-[10px]">{u.name.slice(0,2).toUpperCase()}</AvatarFallback>
                                  </Avatar>
                                  <span className="flex-1 text-sm">{u.name}</span>
                                  {selected ? <Check className="ml-auto size-4" /> : null}
                                </DropdownMenuItem>
                              )
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  </div>
                  )}
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => { setNewOpen(false); setEditFor(null) }}>Cancel</Button>
                  <Button
                    disabled={!newName.trim() || saving}
                    onClick={async () => {
                      if (!newName.trim()) return
                      setSaving(true)
                      try {
                        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
                        const payload: any = {
                          name: newName.trim(),
                          description: newDesc,
                          icon: newIcon,
                        }

                        // Handle thumbnail changes
                        const hadThumbnail = editFor?.thumbnailUrl
                        const thumbnailRemoved = hadThumbnail && !newThumbUrl && !newThumbFile
                        if (thumbnailRemoved) {
                          payload.thumbnailUrl = null
                        }

                        if (editFor) {
                          // Update existing project
                          const response = await fetch(`${apiBase}projects/${editFor.slug}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify(payload),
                          })
                          if (!response.ok) {
                            throw new Error('Failed to update project')
                          }
                          const updated = await response.json()
                          setProjectList(prev => prev.map(p => p.slug === editFor.slug ? {
                            ...p,
                            name: updated.name,
                            description: updated.description,
                            iconKey: updated.icon,
                            updatedAt: updated.updatedAt,
                            thumbnailUrl: thumbnailRemoved ? undefined : p.thumbnailUrl,
                          } : p))
                          
                          // Upload thumbnail if one was selected
                          if (newThumbFile) {
                            try {
                              const thumbnailUrl = await uploadProjectThumbnail(editFor.slug, newThumbFile)
                              setProjectList(prev => prev.map(p => p.slug === editFor.slug ? { ...p, thumbnailUrl } : p))
                            } catch (thumbError) {
                              console.warn('Failed to upload thumbnail:', thumbError)
                            }
                          }
                          
                          // Notify other components that projects have changed
                          window.dispatchEvent(new CustomEvent('projects:changed'))
                        } else {
                          // Create new project
                          const response = await fetch(`${apiBase}projects`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify(payload),
                          })
                          if (!response.ok) {
                            throw new Error('Failed to create project')
                          }
                          const created = await response.json()
                          const transformedCreated: Project = {
                            name: created.name,
                            slug: created.slug,
                            startedAt: created.createdAt || new Date().toISOString(),
                            updatedAt: created.updatedAt || new Date().toISOString(),
                            videoDurations: [], // New projects start with no videos
                            thumbnailUrl: created.thumbnailUrl,
                            iconKey: created.icon,
                            description: created.description,
                          }
                          setProjectList(prev => [transformedCreated, ...prev])
                          
                          // Upload thumbnail if one was selected
                          if (newThumbFile) {
                            try {
                              const thumbnailUrl = await uploadProjectThumbnail(created.slug, newThumbFile)
                              setProjectList(prev => prev.map(p => p.slug === created.slug ? { ...p, thumbnailUrl } : p))
                            } catch (thumbError) {
                              console.warn('Failed to upload thumbnail:', thumbError)
                            }
                          }
                          
                          // Add creator as project member
                          try {
                            await fetch(`${apiBase}projects/${created.slug}/members`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              credentials: 'include',
                              body: JSON.stringify({ emails: [profile?.email], role: 'owner' }),
                            })
                          } catch (memberError) {
                            console.warn('Failed to add creator as project member:', memberError)
                          }
                          
                          // Notify other components that projects have changed
                          window.dispatchEvent(new CustomEvent('projects:changed'))
                        }

                        setNewOpen(false)
                        setEditFor(null)
                        setNewName("")
                        setNewDesc("")
                        setNewIcon('folder')
                        setIconQuery("")
                        setNewThumbUrl(undefined)
                        setNewThumbFile(undefined)
                      } catch (err: any) {
                        alert(err.message || 'Failed to save project')
                      } finally {
                        setSaving(false)
                      }
                    }}
                  >
                    {saving ? 'Saving...' : (editFor ? 'Save changes' : 'Create project')}
                  </Button>
                </div>
              </div>
            </div>
          )}

      </ul>
      )}
    </div>
      {/* Delete confirmation modal */}
      {deleteFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDeleteFor(null)} />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Delete project</div>
              <button onClick={() => setDeleteFor(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">This action is irreversible. To confirm, type:</p>
              <p><code className="rounded bg-muted px-1.5 py-0.5">DELETE {deleteFor!.name}</code></p>
              <input
                autoFocus
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={`DELETE ${deleteFor!.name}`}
                className="w-full rounded-md border bg-background px-2 py-1 text-sm"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleteFor(null)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={confirmText !== `DELETE ${deleteFor!.name}`}
                onClick={async () => {
                  if (!deleteFor) return
                  try {
                    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
                    const response = await fetch(`${apiBase}projects/${deleteFor.slug}`, {
                      method: 'DELETE',
                      credentials: 'include',
                    })
                    if (!response.ok) {
                      throw new Error('Failed to delete project')
                    }
                    setProjectList(prev => prev.filter(p => p.slug !== deleteFor.slug))
                    // Notify other components that projects have changed
                    window.dispatchEvent(new CustomEvent('projects:changed'))
                    setDeleteFor(null)
                  } catch (err: any) {
                    alert(err.message || 'Failed to delete project')
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Members modal */}
      {membersFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={closeMembersModal} />
          <div className="relative z-10 w-full max-w-lg rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Members — {membersFor!.name}</div>
              <button onClick={closeMembersModal} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <div className="max-h-[50vh] overflow-auto">
              <ul className="divide-y">
                {(members[membersFor!.slug] || []).map((m) => {
                  const isOwner = m.role === 'owner'
                  const canRemove = !isOwner // Only allow removing non-owners
                  
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="flex items-center gap-2">
                        <img src={m.avatar} alt={m.name} className="h-6 w-6 rounded-full" />
                        <div className="flex flex-col">
                          <span className="text-sm">{m.name}</span>
                          <span className="text-xs text-muted-foreground capitalize">{m.role}</span>
                        </div>
                      </div>
                      {canRemove && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setRemoveConfirm({ project: membersFor!, member: m })}
                        >
                          <UserMinus className="mr-1 size-3" /> Remove
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              {availableUsersToAdd.length > 0 && (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-8">
                        {(() => {
                          const u = availableUsersToAdd.find(x => x.id === selectedUserId)
                          return (
                            <>
                              <Avatar className="mr-2 h-5 w-5">
                                <AvatarImage src={u?.avatar} alt={u?.name || "User"} />
                                <AvatarFallback className="text-[10px]">{(u?.name || 'U').slice(0,2).toUpperCase()}</AvatarFallback>
                              </Avatar>
                              <span className="text-xs">{u?.name || 'Select user'}</span>
                            </>
                          )
                        })()}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      {availableUsersToAdd.map(u => (
                        <DropdownMenuItem key={u.id} className="gap-2" onClick={() => setSelectedUserId(u.id)}>
                          <Avatar className="h-5 w-5">
                            <AvatarImage src={u.avatar} alt={u.name} />
                            <AvatarFallback className="text-[10px]">{u.name.slice(0,2).toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <span className="flex-1 text-sm">{u.name}</span>
                          {selectedUserId === u.id ? <Check className="ml-auto size-4" /> : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    disabled={!selectedUserId}
                    onClick={async () => {
                      if (!selectedUserId || !membersFor) return
                      
                      const user = availableUsersToAdd.find(u => u.id === selectedUserId)
                      if (!user) return
                      
                      try {
                        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
                        const response = await fetch(`${apiBase}projects/${membersFor.slug}/members`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          credentials: 'include',
                          body: JSON.stringify({ userIds: [selectedUserId], role: 'member' }),
                        })
                        
                        if (response.ok) {
                          // Refresh members list
                          await fetchProjectMembers(membersFor.slug)
                        } else {
                          console.error('Failed to add member')
                        }
                      } catch (error) {
                        console.error('Failed to add member:', error)
                      }
                    }}
                  >
                    Add
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Share links modal for project */}
      {shareFor && (
        <ShareLinksModal
          open={!!shareFor}
          onClose={() => setShareFor(null)}
          resourceKey={`project:${shareFor.slug}`}
          resourceTitle={shareFor.name}
          currentUrl={window.location.origin + `/projects/${encodeURIComponent(shareFor.slug)}`}
          currentUserName={String(profile?.name || 'You')}
        />
      )}

      {/* Confirm remove member modal */}
      {removeConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setRemoveConfirm(null)} />
          <div className="relative z-10 w-full max-w-md rounded-lg border bg-background p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-base font-medium">Remove member</div>
              <button onClick={() => setRemoveConfirm(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <p>Are you sure you want to remove <span className="font-medium">{removeConfirm.member.name}</span> from <span className="font-medium">{removeConfirm.project.name}</span>?</p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoveConfirm(null)}>Cancel</Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  if (!removeConfirm) return
                  
                  try {
                    const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
                    const response = await fetch(`${apiBase}projects/${removeConfirm.project.slug}/members/${removeConfirm.member.id}`, {
                      method: 'DELETE',
                      credentials: 'include',
                    })
                    
                    if (response.ok) {
                      // Refresh members list
                      await fetchProjectMembers(removeConfirm.project.slug)
                      setRemoveConfirm(null)
                    } else {
                      console.error('Failed to remove member')
                    }
                  } catch (error) {
                    console.error('Failed to remove member:', error)
                  }
                }}
              >
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
