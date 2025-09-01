"use client"

import {
  MoreHorizontal,
  Share,
  Users,
  type LucideIcon,
} from "lucide-react"
import { Link, useLocation, useNavigate } from 'react-router-dom'
import ShareLinksModal from "@/components/partials/share-links-modal"
import { useAuth } from "@/context/AuthContext"
import { useState } from "react"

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

export function NavProjects({
  projects,
}: {
  projects: {
    name: string
    url: string
    icon: LucideIcon
  }[]
}) {
  const { isMobile } = useSidebar()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [shareFor, setShareFor] = useState<{ name: string; slug: string } | null>(null)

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
