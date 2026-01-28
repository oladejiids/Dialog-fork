import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export function FilterSelect({
  value,
  options,
  onValueChange,
  icon,
}: {
  value: string;
  options: any[];
  onValueChange: (v: string) => void;
  icon?: ReactNode;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="h-9 flex items-center justify-between sm:justify-start gap-2 px-3 rounded-[10px] border border-[#27272a] bg-[#212121] text-[13px] font-medium text-[#e5e5e5] hover:bg-[#171717] transition-colors whitespace-nowrap min-w-[120px] sm:min-w-0 flex-1 sm:flex-initial">
          <div className="flex items-center gap-2 truncate">
            {icon && <span className="text-[#a1a1aa] shrink-0">{icon}</span>}
            <span className="truncate">{selected?.label || value}</span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 text-[#71717a] shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((o) => (
          <DropdownMenuItem
            key={o.value}
            onSelect={() => onValueChange(o.value)}
          >
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
