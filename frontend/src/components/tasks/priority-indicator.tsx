import { cn } from "@/lib/utils";

export function PriorityIndicator({ priority }: { priority: string }) {
  const getLevel = (p: string) => {
    switch (p.toLowerCase()) {
      case "high":
        return 3;
      case "medium":
        return 2;
      case "low":
        return 1;
      default:
        return 0;
    }
  };
  const level = getLevel(priority);
  const colors = {
    high: "bg-[#E17F7F] shadow-[0_0_8px_rgba(225,127,127,0.4)]",
    medium: "bg-[#D3C984] shadow-[0_0_8px_rgba(211,201,132,0.3)]",
    low: "bg-[#84B4D3] shadow-[0_0_8px_rgba(132,188,211,0.3)]",
    inactive: "bg-[#A3A3A380]",
  };

  const activeColor =
    priority.toLowerCase() === "high"
      ? colors.high
      : priority.toLowerCase() === "medium"
      ? colors.medium
      : colors.low;

  return (
    <div className="flex gap-1 items-center">
      {[1, 2, 3].map((b) => (
        <div
          key={b}
          className={cn(
            "w-[3px] h-[17px] rounded-full transition-all duration-300",
            b <= level ? activeColor : colors.inactive
          )}
        />
      ))}
    </div>
  );
}
