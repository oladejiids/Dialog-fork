"use client"

import {
  MoreHorizontal,
  Share,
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
  type LucideIcon,
} from "lucide-react"
import { Link, useLocation, useNavigate } from 'react-router-dom'
import ShareLinksModal from "@/components/partials/share-links-modal"
import { useAuth } from "@/context/AuthContext"
import { useState, useEffect } from "react"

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
  'calendar-days': CalendarDays,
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
  const [shareFor, setShareFor] = useState<{ name: string; slug: string } | null>(null)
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
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const response = await fetch(`${apiBase}me/projects`, { credentials: 'include' })
        if (response.ok) {
          const data = await response.json()
          
          const memberProjects = data.slice(0, 10).map((project: ProjectListResponse) => ({
            name: project.name,
            url: `/projects/${project.slug}`,
            icon: iconMap[(project.icon || '').toLowerCase()] || Folder,
          }))
          
          setProjects(memberProjects.slice(0, 4)) // Limit to 4 for sidebar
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
        const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/'
        const response = await fetch(`${apiBase}me/projects`, { credentials: 'include' })
        if (response.ok) {
          const data = await response.json()
          
          const memberProjects = data.slice(0, 10).map((project: ProjectListResponse) => ({
            name: project.name,
            url: `/projects/${project.slug}`,
            icon: iconMap[(project.icon || '').toLowerCase()] || Folder,
          }))
          
          setProjects(memberProjects.slice(0, 4))
        }
      } catch (error) {
        console.error('Failed to refresh projects:', error)
      }
    }

    window.addEventListener('projects:changed', handleProjectsChanged)
    return () => window.removeEventListener('projects:changed', handleProjectsChanged)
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
      <SidebarMenu>
        {projects.map((item) => {
          const active = pathname === item.url || pathname.startsWith(item.url + '/')
          const slug = item.url.split('/').filter(Boolean).pop() || ""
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
                <DropdownMenuItem onClick={() => setShareFor({ name: item.name, slug })}>
                  <Share className="text-muted-foreground" />
                  <span>Share project</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        )})}
  {/* Removed 'More' item by request */}
      </SidebarMenu>
      {shareFor && (
        <ShareLinksModal
          open={!!shareFor}
          onClose={() => setShareFor(null)}
          resourceKey={`project:${shareFor.slug}`}
          resourceTitle={shareFor.name}
          currentUrl={typeof window !== 'undefined' ? (window.location.origin + `/projects/${encodeURIComponent(shareFor.slug)}`) : `/projects/${encodeURIComponent(shareFor.slug)}`}
          currentUserName={(profile?.name as string) || 'You'}
        />
      )}
    </SidebarGroup>
  )
}
