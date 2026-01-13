import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "../ui/button";
import { MoreHorizontal } from "lucide-react";

export function TaskActionsDropdown({
  onView,
  onEdit,
  onDuplicate,
  onDelete,
  onCreateSubtask: _,
  canHaveSubtask: __,
}: {
  onView: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCreateSubtask: () => void;
  canHaveSubtask: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 lg:opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-48 bg-[#1C1C1C] border-[#2D2D2D] p-1 shadow-2xl"
      >
        <DropdownMenuItem
          onSelect={onView}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          View details
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onEdit}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Edit task
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onDuplicate}
          className="text-[#E2E2E2] focus:bg-white/5 focus:text-white px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator className="bg-[#2D2D2D] -mx-1 my-1" />
        <DropdownMenuItem
          onSelect={onDelete}
          className="text-[#F87171] focus:bg-white/5 focus:text-[#F87171] px-3 py-2.5 cursor-pointer text-[14px] leading-tight font-medium"
        >
          Delete Task
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
