export const MAX_SUBTASK_DEPTH = 1;

export const STATUS_PRESETS = [
  "Backlog",
  "Todo",
  "In Progress",
  "Review",
  "Blocked",
  "Done",
  "Canceled",
];

export const TERMINAL_TASK_STATUSES = ["Done", "Canceled"] as const;

export function isTerminalTaskStatus(status?: string | null): boolean {
  if (!status) return false;
  return TERMINAL_TASK_STATUSES.some(
    (terminalStatus) =>
      terminalStatus.toLowerCase() === status.trim().toLowerCase(),
  );
}

export const PRIORITY_OPTIONS = [
  { value: "high", label: "High", color: "text-rose-500" },
  { value: "medium", label: "Medium", color: "text-amber-500" },
  { value: "low", label: "Low", color: "text-slate-400" },
];

export const LABEL_OPTIONS = [
  { value: "feature", label: "Feature" },
  { value: "bug", label: "Bug" },
  { value: "documentation", label: "Documentation" },
  { value: "improvement", label: "Improvement" },
  { value: "ui", label: "UI" },
  { value: "research", label: "Research" },
  { value: "design", label: "Design" },
  { value: "maintenance", label: "Maintenance" },
  { value: "cleanup", label: "Cleanup" },
];

export const PRIORITY_FALLBACK = "medium";
export const LABEL_FALLBACK = "feature";
