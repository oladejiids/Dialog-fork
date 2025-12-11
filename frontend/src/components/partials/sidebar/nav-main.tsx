"use client"

import { ChevronRight, type LucideIcon } from "lucide-react"
import { Link, useLocation } from 'react-router-dom'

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
    i.title === 'Video Calls' || i.url === '/calls'
  )
  const insightItems = items.filter((i) => !(
    i.title === 'Home' || i.url === '/' ||
    i.title === 'My Videos' || i.url === '/my' ||
    i.title === 'Projects' || i.url === '/projects' ||
    i.title === 'Calendar' || i.url === '/calendar' ||
    i.title === 'Tasks' || i.url === '/tasks' ||
    i.title === 'Users' || i.url === '/users' || i.title === 'Video Calls' || i.url === '/calls'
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
