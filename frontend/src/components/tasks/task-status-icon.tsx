import { cn } from "@/lib/utils";
import { CheckCircle2, Circle, CircleDot, AlertTriangle } from "lucide-react";

export function TaskStatusIcon({
  stateSlug,
  className,
}: {
  stateSlug: string;
  className?: string;
}) {
  switch (stateSlug) {
    case "done":
      return <CheckCircle2 className={cn("text-emerald-500", className)} />;
    case "canceled":
      return (
        <Circle className={cn("text-muted-foreground opacity-50", className)} />
      );
    case "blocked":
      return <AlertTriangle className={cn("text-rose-500", className)} />;
    case "in-progress":
      return <CircleDot className={cn("text-amber-500", className)} />;
    default:
      return <Circle className={cn("text-[#E2E2E2]", className)} />;
  }
}
