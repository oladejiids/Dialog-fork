"use client"

import {
    BadgeCheck,
    ChevronsUpDown,
    CreditCard,
    LogOut,
    Plug,
    Sparkles,
    ShieldCheck
} from "lucide-react"

import { useAuth } from '@/context/AuthContext'
import {
    Avatar,
    AvatarFallback,
    AvatarImage,
} from "@/components/ui/avatar"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "@/components/ui/sidebar"
import { Link } from 'react-router-dom'

function getInitials(name?: string, email?: string) {
    const source = name || email || 'U';
    const parts = source.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return source.substring(0, 2).toUpperCase();
}

export function NavUser({
    user,
}: {
    user?: {
        name: string
        email: string
        avatar: string
    }
}) {
    const { isMobile } = useSidebar()
    const { profile, isAuthenticated, signOut } = useAuth()
    const name = profile?.displayName || profile?.name || user?.name || 'User'
    const email = profile?.email || user?.email || ''
    const avatar = profile?.avatarUrl || profile?.picture || user?.avatar || ''

    // If not signed in, show a login button styled like the sidebar items
    if (!isAuthenticated || !profile) {
        return (
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton asChild size="lg">
                        <Link to="/login">
                            <Avatar className="h-8 w-8 rounded-lg">
                                <AvatarImage src="" alt="Login" />
                                <AvatarFallback className="rounded-lg">IN</AvatarFallback>
                            </Avatar>
                            <div className="grid flex-1 text-left text-sm leading-tight">
                                <span className="truncate font-medium">Log in</span>
                                <span className="truncate text-xs">Continue to Ascents</span>
                            </div>
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        )
    }

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton
                            size="lg"
                            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                        >
                            <Avatar className="h-8 w-8 rounded-lg">
                                <AvatarImage src={avatar} alt={name} />
                                <AvatarFallback className="rounded-lg">{getInitials(name, email)}</AvatarFallback>
                            </Avatar>
                            <div className="grid flex-1 text-left text-sm leading-tight">
                                <span className="truncate font-medium">{name}</span>
                                <span className="truncate text-xs">{email}</span>
                            </div>
                            <ChevronsUpDown className="ml-auto size-4" />
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
                        side={isMobile ? "bottom" : "right"}
                        align="end"
                        sideOffset={4}
                    >
                        <DropdownMenuLabel className="p-0 font-normal">
                            <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                                <Avatar className="h-8 w-8 rounded-lg">
                                    <AvatarImage src={avatar} alt={name} />
                                    <AvatarFallback className="rounded-lg">{getInitials(name, email)}</AvatarFallback>
                                </Avatar>
                                <div className="grid flex-1 text-left text-sm leading-tight">
                                    <span className="truncate font-medium">{name}</span>
                                    <span className="truncate text-xs">{email}</span>
                                </div>
                            </div>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                               <DropdownMenuItem asChild>
                                   <Link to="/pricing">
                                       <Sparkles />
                                       Upgrade to Pro
                                   </Link>
                               </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                               <DropdownMenuItem asChild>
                                   <Link to="/settings/account">
                                       <BadgeCheck />
                                       Account
                                   </Link>
                               </DropdownMenuItem>
                               {/* <DropdownMenuItem asChild>
                                   <Link to="/teams">
                                       <Users />
                                       Teams
                                   </Link>
                               </DropdownMenuItem> */}
                               <DropdownMenuItem asChild>
                                <Link to="/settings/security">
                                    <ShieldCheck />
                                    Security
                                </Link>
                            </DropdownMenuItem>
                               <DropdownMenuItem asChild>
                                   <Link to="/settings/integrations">
                                       <Plug />
                                       Integrations
                                   </Link>
                               </DropdownMenuItem>
                               <DropdownMenuItem asChild>
                                   <Link to="/settings/billing">
                                       <CreditCard />
                                       Billing
                                   </Link>
                               </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={signOut}>
                            <LogOut />
                            Log out
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    )
}
