"use client"

import * as React from "react"
import {
  Command,
  LifeBuoy,
  Send,
  AudioWaveform,
  GalleryVerticalEnd,
  Home as HomeIcon,
  Activity,
  // Activity as ActivityIcon,
  // BarChart3 as BarChartIcon,
  VideoIcon,
  Folder,
  // Target,
  Bot,
  Users,
  Calendar,
  ListTree,
  Phone,
  FileText,
  Clock3,
  LayoutDashboard,
} from "lucide-react"

import { NavMain } from "@/components/partials/sidebar/nav-main"
import { NavProjects } from "@/components/partials/sidebar/nav-projects"
import { NavSecondary } from "@/components/partials/sidebar/nav-secondary"
import { NavUser } from "@/components/partials/sidebar/nav-user"
import { NavQuota } from "@/components/partials/sidebar/nav-quota"
import { TeamSwitcher } from "@/components/partials/sidebar/team-switcher"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"

const data = {
  teams: [
    {
      name: "Acme Inc",
      logo: GalleryVerticalEnd,
      plan: "Enterprise",
    },
    {
      name: "Acme Corp.",
      logo: AudioWaveform,
      plan: "Startup",
    },
    {
      name: "Evil Corp.",
      logo: Command,
      plan: "Free",
    },
  ],
  navMain: [
    {
      title: "Home",
      url: "/",
      icon: HomeIcon,
    },
    {
      title: "My Videos",
      url: "/my",
      icon: VideoIcon,
    },
    {
      title: "Projects",
      url: "/projects",
      icon: Folder,
    },
    {
      title: "Calendar",
      url: "/calendar",
      icon: Calendar,
    },
    {
      title: "Tasks",
      url: "/tasks",
      icon: ListTree,
    },
    {
      title: "Users",
      url: "/users",
      icon: Users,
    },
    {
      title: "Video Calls",
      url: "/calls/active",
      icon: Phone,
    },
    {
      title: "Files",
      url: "/files",
      icon: FileText,
    },
    {
      title: "Time Converter",
      url: "/time-converter",
      icon: Clock3,
    },
    {
      title: "Dashboard",
      url: "/dashboard",
      icon: LayoutDashboard,
    },
    // COMMENTED OUT FOR NOW - TO BE ADDED LATER
    // TODO: Re-enable when features are ready
    // {
    //   title: "Activity",
    //   url: "/activity",
    //   icon: ActivityIcon,
    //   items: [
    //     { title: "Users", url: "/activity/users" },
    //     { title: "Projects", url: "/activity/projects" },
    //   ],
    // },
    // {
    //   title: "Summaries",
    //   url: "/summaries",
    //   icon: BarChartIcon,
    //   items: [
    //     { title: "Users", url: "/summaries/users" },
    //     { title: "Projects", url: "/summaries/projects" },
    //   ]
    // },
    // {
    //   title: "Goals",
    //   url: "/goals",
    //   icon: Target,
    //   items: [
    //     { title: "Users", url: "/goals/users" },
    //     { title: "Projects", url: "/goals/projects" },
    //   ],
    // },
    {
      title: "Activity",
      url: "/activity",
      icon: Activity,
    },
    {
      title: "Qi",
      url: "/qi",
      icon: Bot,
    },
  ],
  navSecondary: [
    {
      title: "Support",
      url: "/support",
      icon: LifeBuoy,
    },
    {
      title: "Feedback",
      url: "/feedback",
      icon: Send,
    },
  ],
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar variant="inset" {...props}>
      <SidebarHeader>
        <TeamSwitcher teams={data.teams} />
      </SidebarHeader>
      <SidebarContent>
        {/* Ungrouped: Home, My Videos, Projects (button) */}
        <NavMain items={data.navMain} mode="home-only" />
        {/* Projects group */}
        <NavProjects />
        {/* Insights below */}
        <NavMain items={data.navMain} mode="insights-only" />
        <NavSecondary items={data.navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavQuota />
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  )
}
