"use client"

import {
  MoreHorizontal,
  Users,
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
  FileText,
  type LucideIcon,
} from "lucide-react"
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from "@/context/AuthContext"
import { useState, useEffect } from "react"
import { apiUrl } from "@/lib/api"

type ProjectListResponse = {
  name: string;
  slug: string;
  icon?: string;
}

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

const iconMap: Record<string, LucideIcon> = {
  folder: Folder,
  compass: Compass,
  calendar: CalendarDays,
  coins: Coins,
  target: Target,
  briefcase: Briefcase,
  video: Video,
  book: Book,
  'bar-chart': BarChart3,
  clock: Clock,
  bug: Bug,
  flame: Flame,
  'git-branch': GitBranch,
  globe: Globe,
  key: Key,
  lightbulb: Lightbulb,
  map: Map,
  megaphone: Megaphone,
  message: MsgIcon,
  monitor: Monitor,
  music: Music,
  package: Package,
  'pen-tool': PenTool,
  'pie-chart': PieChart,
  rocket: Rocket,
  server: Server,
  shield: Shield,
  cart: ShoppingCart,
  star: Star,
  sun: Sun,
  terminal: Terminal,
  'thumbs-up': ThumbsUp,
  wrench: Wrench,
  trophy: Trophy,
  truck: Truck,
  user: User,
  users: UsersRound,
  wand: Wand2,
  cpu: Cpu,
  database: Database,
  camera: Camera,
  code: Code2,
  cloud: Cloud,
  coffee: Coffee,
  brain: Brain,
  bell: Bell,
  beaker: Beaker,
  building: Building2,
  calculator: Calculator,
}

export function NavProjects() {
  const { isMobile } = useSidebar()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [projects, setProjects] = useState<Array<{
    name: string
    url: string
    icon: LucideIcon
  }>>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchProjects = async () => {
      setLoading(true)
      try {
        const response = await fetch(apiUrl('me/projects'), { credentials: 'include' })
        if (response.ok) {
          const data = await response.json()

          // Handle null/undefined response
          if (!data || !Array.isArray(data)) {
            console.warn('Projects API returned invalid data:', data)
            setProjects([])
            return
          }

          const memberProjects = data.map((project: ProjectListResponse) => ({
            name: project.name,
            url: `/projects/${project.slug}`,
            icon: iconMap[(project.icon || '').toLowerCase()] || Folder,
          }))

          setProjects(memberProjects)
        }
      } catch (error) {
        console.error('Failed to fetch projects:', error)
      } finally {
        setLoading(false)
      }
    }

    if (profile?.team && profile?.id) {
      fetchProjects()
    } else {
      setLoading(false)
    }
  }, [profile?.team, profile?.id])

  // Listen for project changes
  useEffect(() => {
    const handleProjectsChanged = async () => {
      if (!profile?.team || !profile?.id) return

      try {
        const response = await fetch(apiUrl('me/projects'), { credentials: 'include' })
        if (response.ok) {
          const data = await response.json()

          // Handle null/undefined response
          if (!data || !Array.isArray(data)) {
            console.warn('Projects API returned invalid data:', data)
            setProjects([])
            return
          }

          const memberProjects = data.map((project: ProjectListResponse) => ({
            name: project.name,
            url: `/projects/${project.slug}`,
            icon: iconMap[(project.icon || '').toLowerCase()] || Folder,
          }))

          setProjects(memberProjects)
        }
      } catch (error) {
        console.error('Failed to refresh projects:', error)
      }
    }

    window.addEventListener('projects:changed', handleProjectsChanged)
    window.addEventListener('team:switched', handleProjectsChanged)
    return () => {
      window.removeEventListener('projects:changed', handleProjectsChanged)
      window.removeEventListener('team:switched', handleProjectsChanged)
    }
  }, [profile?.team, profile?.id])

  if (loading) {
    return (
      <SidebarGroup className="group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel>Projects</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="px-2 py-1 text-sm text-muted-foreground">Loading...</div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    )
  }

  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Projects</SidebarGroupLabel>
      <div className="max-h-64 overflow-y-auto overflow-x-hidden overscroll-x-none touch-pan-y">
        <SidebarMenu>
          {projects.map((item) => {
            const active = pathname === item.url || pathname.startsWith(item.url + '/')
            return (
              <SidebarMenuItem key={item.name}>
                <SidebarMenuButton asChild isActive={active}>
                  <Link to={item.url}>
                    <item.icon />
                    <span>{item.name}</span>
                  </Link>
                </SidebarMenuButton>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuAction showOnHover>
                      <MoreHorizontal />
                      <span className="sr-only">More</span>
                    </SidebarMenuAction>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    className="w-48"
                    side={isMobile ? "bottom" : "right"}
                    align={isMobile ? "end" : "start"}
                  >
                    <DropdownMenuItem onClick={() => navigate(item.url + '/members')}>
                      <Users className="text-muted-foreground" />
                      <span>Members</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate(item.url + '/spec')}>
                      <FileText className="text-muted-foreground" />
                      <span>Spec workspace</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            )
          })}
          {/* Removed 'More' item by request */}
        </SidebarMenu>
      </div>
    </SidebarGroup>
  )
}
