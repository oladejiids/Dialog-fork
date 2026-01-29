import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsFromName } from "./util";
import type { ProjectMember, TaskAssigneeView } from "@/types/tasks";
import { Mail, Shield } from "lucide-react";

interface UserPopoverProps {
  children: React.ReactNode;
  user?:
    | ProjectMember
    | TaskAssigneeView
    | { name: string; avatarUrl?: string; email?: string };
}

export function UserPopover({ children, user }: UserPopoverProps) {
  if (!user) return <>{children}</>;

  const name = "name" in user ? user.name : (user as any).userName || "Unknown";
  const avatarUrl =
    "avatarUrl" in user ? user.avatarUrl : (user as any).userAvatar;
  const email = "email" in user ? user.email : (user as any).userEmail;
  const role = "role" in user ? (user as ProjectMember).role : undefined;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <span className="cursor-help transition-colors hover:text-white">
          {children}
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-4 bg-[#1A1B1E] border-white/10 shadow-xl">
        <div className="flex items-start gap-3">
          <Avatar className="h-10 w-10 border border-white/5">
            <AvatarImage src={avatarUrl} />
            <AvatarFallback className="bg-[#2C2D31] text-[#EEEFFC] text-xs">
              {initialsFromName(name)}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <h4 className="text-sm font-semibold text-[#EEEFFC] truncate">
              {name}
            </h4>
            {email && (
              <div className="flex items-center gap-1.5 mt-1 text-[#858699] text-xs">
                <Mail className="h-3 w-3 shrink-0" />
                <span className="truncate">{email}</span>
              </div>
            )}
            {role && (
              <div className="flex items-center gap-1.5 mt-1 text-[#858699] text-xs capitalize">
                <Shield className="h-3 w-3 shrink-0" />
                <span>{role.replace("_", " ")}</span>
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
