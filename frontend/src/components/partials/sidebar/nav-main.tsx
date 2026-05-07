"use client"

import { ChevronRight, MoreHorizontal, Video as VideoIcon, Activity, type LucideIcon } from "lucide-react"
import { Link, useLocation } from 'react-router-dom'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar"

export function NavMain({
  items,
  mode,
}: {
  items: {
    title: string
    url: string
    icon: LucideIcon
    isActive?: boolean
    items?: {
      title: string
      url: string
    }[]
  }[]
  mode?: 'both' | 'home-only' | 'insights-only'
}) {
  const { pathname } = useLocation()
  const homeItems = items.filter((i) =>
    i.title === 'Home' || i.url === '/' ||
    i.title === 'My Videos' || i.url === '/my' ||
    i.title === 'Projects' || i.url === '/projects' ||
    i.title === 'Calendar' || i.url === '/calendar' ||
    i.title === 'Tasks' || i.url === '/tasks' ||
    i.title === 'Users' || i.url === '/users' ||
    i.title === 'Video Calls' || i.url === '/calls' ||
    i.title === 'Files' || i.url === '/files' ||
    i.title === 'Dashboard' || i.url === '/dashboard' ||
    i.title === 'Time Converter' || i.url === '/time-converter'
  )
  const insightItems = items.filter((i) => !(
    i.title === 'Home' || i.url === '/' ||
    i.title === 'My Videos' || i.url === '/my' ||
    i.title === 'Projects' || i.url === '/projects' ||
    i.title === 'Calendar' || i.url === '/calendar' ||
    i.title === 'Tasks' || i.url === '/tasks' ||
    i.title === 'Users' || i.url === '/users' || i.title === 'Video Calls' || i.url === '/calls'
    || i.title === 'Files' || i.url === '/files' ||
    i.title === 'Dashboard' || i.url === '/dashboard' ||
    i.title === 'Time Converter' || i.url === '/time-converter'
  ))

  const renderItems = (list: typeof items) => (
    list.map((item) => {
      const hasChildren = !!item.items?.length
      const childMatch = item.items?.some((s) => pathname === s.url || pathname.startsWith(s.url + '/'))
      // For Projects, only highlight on exact /projects, not subpaths
      const selfMatch = item.url === '/projects'
        ? pathname === item.url
        : (pathname === item.url || pathname.startsWith(item.url + '/'))
      const isOpen = item.isActive || childMatch || (selfMatch && hasChildren)
      const isActiveTop = selfMatch && !hasChildren // highlight only non-group self exact/section

      // Special handling for Video Calls to add context menu
      if (item.title === "Video Calls") {
        return (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton asChild tooltip={item.title} isActive={isActiveTop}>
              <Link to={item.url}>
                <item.icon />
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuAction showOnHover>
                  <MoreHorizontal />
                  <span className="sr-only">More</span>
                </SidebarMenuAction>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-48" side="right" align="start">
                <DropdownMenuItem asChild>
                  <Link to={item.url}>
                    <VideoIcon className="mr-2 h-4 w-4" />
                    <span>Create & Join</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/calls/active">
                    <Activity className="mr-2 h-4 w-4" />
                    <span>Active Meetings</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        )
      }

      return (
        <Collapsible key={item.title} asChild defaultOpen={isOpen}>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip={item.title} isActive={isActiveTop}>
              <Link to={item.url}>
                <item.icon />
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
            {item.items?.length ? (
              <>
                <CollapsibleTrigger asChild>
                  <SidebarMenuAction className="data-[state=open]:rotate-90">
                    <ChevronRight />
                    <span className="sr-only">Toggle</span>
                  </SidebarMenuAction>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub>
                    {item.items?.map((subItem) => {
                      const subActive = pathname === subItem.url || pathname.startsWith(subItem.url + '/')
                      return (
                        <SidebarMenuSubItem key={subItem.title}>
                          <SidebarMenuSubButton asChild isActive={subActive}>
                            <Link to={subItem.url}>
                              <span>{subItem.title}</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      )
                    })}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </>
            ) : null}
          </SidebarMenuItem>
        </Collapsible>
      )
    })
  )

  const renderHome = homeItems.length > 0 ? (
    <SidebarGroup>
      <SidebarMenu>{renderItems(homeItems)}</SidebarMenu>
    </SidebarGroup>
  ) : null

  const renderInsights = (
    <SidebarGroup>
      <SidebarGroupLabel>Insights</SidebarGroupLabel>
      <SidebarMenu>{renderItems(insightItems)}</SidebarMenu>
    </SidebarGroup>
  )

  if (mode === 'home-only') return renderHome
  if (mode === 'insights-only') return renderInsights
  return (<>{renderHome}{renderInsights}</>)
}
