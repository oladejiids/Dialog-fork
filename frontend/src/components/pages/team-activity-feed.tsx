import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Slot } from "@radix-ui/react-slot";
import { addDays, addWeeks, format, startOfWeek, subWeeks, parseISO, differenceInCalendarDays } from "date-fns";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  MessageSquare,
  Pencil,
  Plus,
  Check,
  Download,
  FileText,
  ArrowLeft,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  timeTrackingApi,
  type ReflectionReviewQueueItem,
  type SessionReviewStatus,
  type TeamCompensationSettings,
  type TeamInvoiceItem,
  type TeamMember,
  type TeamProjectDeliverable,
  type TeamServiceTier,
  type TeamWeeklyCompensation,
  type TeamWeeklyReportResponse,
} from "@/lib/api/time-tracking";
import { cn } from "@/lib/utils";
import { STANDARD_TIMEZONES, formatTimezoneDisplay } from "@/lib/timezones";

// ========== constants ==========
const REVIEW_PAGE_SIZE = 20;
const tierValues: TeamServiceTier[] = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "PROJECT"];
const getWeekStart = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
const normalizeSearch = (value: string) => value.trim().toLowerCase();

type DecisionDraft = { amount: string; reason: string };
type ReviewFilter = "needs" | "all" | "approved" | "changes";

// ========== utilities ==========
function avatarGradient(seed: string): string {
  let hash = 0;
  const text = seed || "?";
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  const hue = Math.abs(hash) % 360;
  return `linear-gradient(135deg, oklch(0.72 0.14 ${hue}), oklch(0.62 0.18 ${(hue + 40) % 360}))`;
}

function initialsFor(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name || "?").slice(0, 2).toUpperCase();
}

function fmtMoney(n: number, ccy = "USD"): string {
  const sign = n < 0 ? "−" : "";
  const abs = Math.abs(n);
  return `${sign}${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  void ccy;
}

function fmtMinutes(seconds: number): string {
  return `${Math.round((seconds || 0) / 60)}m`;
}

const TIER_CHIP: Record<string, string> = {
  T1: "bg-[oklch(0.72_0.13_245/0.14)] text-[oklch(0.84_0.12_245)]",
  T2: "bg-[oklch(0.72_0.13_245/0.14)] text-[oklch(0.84_0.12_245)]",
  T3: "bg-[oklch(0.72_0.14_200/0.14)] text-[oklch(0.84_0.12_200)]",
  T4: "bg-[oklch(0.72_0.14_200/0.14)] text-[oklch(0.84_0.12_200)]",
  T5: "bg-[oklch(0.74_0.14_150/0.14)] text-[oklch(0.84_0.12_150)]",
  T6: "bg-[oklch(0.74_0.14_150/0.14)] text-[oklch(0.84_0.12_150)]",
  T7: "bg-[oklch(0.82_0.14_80/0.14)] text-[oklch(0.88_0.12_80)]",
  T8: "bg-[oklch(0.82_0.14_80/0.14)] text-[oklch(0.88_0.12_80)]",
  PROJECT: "bg-[#1b1b20] text-[#9a9aa3]",
};

// ========== reusable presentational primitives ==========
function Avatar({ seed, size = 32, label }: { seed: string; size?: number; label?: string }) {
  return (
    <div
      className="grid place-items-center rounded-full font-semibold text-white shrink-0"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.34)),
        background: avatarGradient(seed),
      }}
    >
      {(label ?? initialsFor(seed))}
    </div>
  );
}

function TierChip({ tier }: { tier?: string | null }) {
  const t = tier || "";
  const klass = TIER_CHIP[t] ?? "bg-[#1b1b20] text-[#9a9aa3] border border-[#222228]";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-[5px] px-1.5 py-[2px] text-[11px] font-semibold font-mono leading-none", klass)}>
      {t || "unset"}
    </span>
  );
}

function Pill({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: "default" | "ok" | "warn" | "err" | "info" | "accent" | "muted";
  className?: string;
}) {
  const styles: Record<string, string> = {
    default: "bg-[#1b1b20] text-[#9a9aa3] border border-[#222228]",
    muted: "bg-[#17171b] text-[#9a9aa3] border border-[#222228]",
    ok: "bg-[oklch(0.74_0.14_150/0.16)] text-[oklch(0.82_0.12_150)] border border-transparent",
    warn: "bg-[oklch(0.82_0.14_80/0.16)] text-[oklch(0.88_0.12_80)] border border-transparent",
    err: "bg-[oklch(0.66_0.19_25/0.14)] text-[oklch(0.82_0.14_25)] border border-transparent",
    info: "bg-[oklch(0.72_0.13_245/0.16)] text-[oklch(0.84_0.12_245)] border border-transparent",
    accent: "bg-[oklch(0.84_0.14_82/0.14)] text-[oklch(0.92_0.08_82)] border border-transparent",
  };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11.5px] font-medium whitespace-nowrap leading-none", styles[variant], className)}>
      {children}
    </span>
  );
}

function StatusDot({ className }: { className?: string }) {
  return <span className={cn("inline-block w-[5px] h-[5px] rounded-full bg-current", className)} />;
}

function Btn({
  children,
  variant = "default",
  size = "md",
  className,
  asChild = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "accent" | "ghost" | "success" | "danger" | "warn";
  size?: "md" | "sm" | "icon";
  asChild?: boolean;
}) {
  const variants: Record<string, string> = {
    default: "bg-[#17171b] text-[#ececee] border border-[#2c2c34] hover:bg-[#1f1f25]",
    primary: "bg-white text-[#111] border border-white font-semibold hover:bg-[#eaeaea]",
    accent: "bg-[oklch(0.84_0.14_82)] text-[#0a0a0c] border border-[oklch(0.84_0.14_82)] font-semibold hover:brightness-105",
    ghost: "bg-transparent text-[#9a9aa3] border border-transparent hover:text-[#ececee] hover:bg-[#1f1f25]",
    success: "bg-[oklch(0.74_0.14_150/0.16)] text-[oklch(0.82_0.12_150)] border border-transparent hover:brightness-110",
    warn: "bg-[oklch(0.82_0.14_80/0.16)] text-[oklch(0.88_0.12_80)] border border-transparent hover:brightness-110",
    danger: "bg-[oklch(0.66_0.19_25/0.14)] text-[oklch(0.82_0.14_25)] border border-transparent hover:brightness-110",
  };
  const sizes: Record<string, string> = {
    md: "px-3 py-[7px] text-[12.5px] gap-1.5",
    sm: "px-2.5 py-[5px] text-[12px] gap-1",
    icon: "w-[30px] h-[30px] p-0 grid place-items-center",
  };
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      {...(props as React.HTMLAttributes<HTMLElement>)}
      className={cn(
        "inline-flex items-center rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {children}
    </Comp>
  );
}

function FilterChip({
  active,
  onClick,
  children,
  count,
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  count?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] border transition-colors",
        active
          ? "bg-[#1f1f25] text-[#ececee] border-[#2c2c34]"
          : "bg-[#17171b] text-[#9a9aa3] border-[#222228] hover:text-[#ececee]",
      )}
    >
      {children}
      {typeof count === "number" && (
        <span className={cn("text-[10.5px]", active ? "text-[oklch(0.92_0.08_82)]" : "text-[#65656d]")}>
          {count}
        </span>
      )}
    </button>
  );
}

function SearchInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn("relative flex-1 max-w-[340px]", className)}>
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#65656d]" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-[#17171b] border border-[#222228] rounded-lg pl-8 pr-3 py-[7px] text-[12.5px] text-[#ececee] placeholder:text-[#65656d] outline-none focus:border-[#2c2c34]"
      />
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-[11.5px] font-medium uppercase tracking-[0.04em] text-[#9a9aa3] flex items-center gap-1.5">
      {children}
    </label>
  );
}

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement> & { mono?: boolean }) {
  const { mono, className, ...rest } = props;
  return (
    <input
      {...rest}
      className={cn(
        "bg-[#17171b] border border-[#2c2c34] text-[#ececee] rounded-lg px-2.5 py-2 text-[13px] outline-none transition-colors",
        "focus:border-[oklch(0.84_0.14_82)] focus:shadow-[0_0_0_3px_oklch(0.84_0.14_82/0.14)]",
        mono && "font-mono tabular-nums",
        className,
      )}
    />
  );
}

function CurrencyInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props;
  return (
    <div className="relative flex items-center">
      <span className="absolute left-2.5 text-[12px] text-[#65656d] font-mono pointer-events-none">$</span>
      <input
        {...rest}
        className={cn(
          "w-full bg-[#17171b] border border-[#2c2c34] text-[#ececee] rounded-lg pl-9 pr-2.5 py-2 text-[13px] outline-none font-mono tabular-nums transition-colors",
          "focus:border-[oklch(0.84_0.14_82)] focus:shadow-[0_0_0_3px_oklch(0.84_0.14_82/0.14)]",
          className,
        )}
      />
    </div>
  );
}

function NativeSelect({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, ...rest } = props;
  return (
    <select
      {...rest}
      className={cn(
        "appearance-none bg-[#17171b] border border-[#2c2c34] text-[#ececee] rounded-lg pl-2.5 pr-8 py-2 text-[13px] outline-none transition-colors",
        "focus:border-[oklch(0.84_0.14_82)] focus:shadow-[0_0_0_3px_oklch(0.84_0.14_82/0.14)]",
        "bg-[url('data:image/svg+xml;utf8,<svg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2212%22%20height=%2212%22%20viewBox=%220%200%2024%2024%22%20fill=%22none%22%20stroke=%22%239a9aa3%22%20stroke-width=%222%22><path%20d=%22m6%209%206%206%206-6%22/></svg>')] bg-no-repeat bg-[right_0.625rem_center]",
        className,
      )}
    >
      {children}
    </select>
  );
}

function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className, ...rest } = props;
  return (
    <textarea
      {...rest}
      className={cn(
        "bg-[#17171b] border border-[#2c2c34] text-[#ececee] rounded-lg px-2.5 py-2 text-[13px] outline-none transition-colors resize-y",
        "focus:border-[oklch(0.84_0.14_82)] focus:shadow-[0_0_0_3px_oklch(0.84_0.14_82/0.14)]",
        className,
      )}
    />
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("bg-[#111114] border border-[#222228] rounded-[12px] overflow-hidden", className)}>
      {children}
    </div>
  );
}

function CardHead({
  title,
  sub,
  right,
  noBorder,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  noBorder?: boolean;
}) {
  return (
    <div className={cn("px-4 sm:px-[18px] py-4 flex gap-3.5 items-center", !noBorder && "border-b border-[#222228]")}>
      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-semibold flex items-center gap-2.5">{title}</div>
        {sub && <div className="text-[12.5px] text-[#9a9aa3] mt-0.5">{sub}</div>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  );
}

function Subsection({
  title,
  meta,
  children,
  noTopBorder,
  className,
}: {
  title?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
  noTopBorder?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("px-4 sm:px-[18px] py-4", !noTopBorder && "border-t border-[#222228] first:border-t-0", className)}>
      {(title || meta) && (
        <div className="flex items-center justify-between gap-3 mb-3">
          {title && <div className="text-[13px] font-semibold flex items-center gap-1.5">{title}</div>}
          {meta && <div className="text-[12px] text-[#9a9aa3]">{meta}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

// ========== compound display widgets ==========
function StatCard({
  label,
  value,
  unit,
  tone = "default",
  sub,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  tone?: "default" | "ok" | "warn" | "err";
  sub?: React.ReactNode;
}) {
  const toneColor: Record<string, string> = {
    default: "text-[#ececee]",
    ok: "text-[oklch(0.82_0.12_150)]",
    warn: "text-[oklch(0.88_0.12_80)]",
    err: "text-[oklch(0.82_0.14_25)]",
  };
  return (
    <div className="bg-[#111114] border border-[#222228] rounded-[10px] px-4 py-3.5">
      <div className="text-[11px] uppercase tracking-[0.06em] text-[#65656d] font-semibold">{label}</div>
      <div className={cn("mt-1.5 text-[26px] font-bold font-mono tabular-nums tracking-[-0.02em] flex items-baseline gap-1.5", toneColor[tone])}>
        {unit && <span className="text-[13px] text-[#9a9aa3] font-medium">{unit}</span>}
        {value}
      </div>
      {sub && <div className="text-[11.5px] text-[#65656d] mt-1 flex items-center gap-1">{sub}</div>}
    </div>
  );
}

function MoneyRow({
  cells,
}: {
  cells: { label: string; value: string; ccy?: string; final?: boolean; toneClass?: string }[];
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#222228] rounded-[10px] overflow-hidden border border-[#222228]">
      {cells.map((c, i) => (
        <div
          key={i}
          className={cn(
            "px-3 py-2.5 flex flex-col gap-0.5",
            c.final ? "bg-[oklch(0.84_0.14_82/0.14)]" : "bg-[#17171b]",
          )}
        >
          <span
            className={cn(
              "text-[10.5px] uppercase tracking-[0.06em] font-semibold",
              c.final ? "text-[oklch(0.92_0.08_82)]" : "text-[#65656d]",
            )}
          >
            {c.label}
          </span>
          <span
            className={cn(
              "font-mono tabular-nums font-semibold tracking-[-0.01em]",
              c.final ? "text-[16px] text-[oklch(0.92_0.08_82)]" : "text-[14px]",
              c.toneClass,
            )}
          >
            {c.ccy && (
              <span className={cn("font-medium text-[11.5px] mr-1", c.final ? "text-[oklch(0.92_0.08_82)] opacity-75" : "text-[#65656d]")}>
                {c.ccy}
              </span>
            )}
            {c.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// ========== group key for review queue ==========
function reviewGroupKey(localDate: string, today: Date): { key: string; label: string; rangeMeta: string } {
  const d = parseISO(localDate);
  const thisWeekStart = startOfWeek(today, { weekStartsOn: 1 });
  const lastWeekStart = subWeeks(thisWeekStart, 1);
  const diff = differenceInCalendarDays(thisWeekStart, d);
  if (diff <= 0 && diff >= -6) {
    return {
      key: "this-week",
      label: "This week",
      rangeMeta: `${format(thisWeekStart, "MMM d")} – ${format(addDays(thisWeekStart, 6), "MMM d")}`,
    };
  }
  if (d >= lastWeekStart && d < thisWeekStart) {
    return {
      key: "last-week",
      label: "Last week",
      rangeMeta: `${format(lastWeekStart, "MMM d")} – ${format(addDays(lastWeekStart, 6), "MMM d")}`,
    };
  }
  // Older
  const monthLabel = format(d, "MMM yyyy");
  return {
    key: `m-${format(d, "yyyy-MM")}`,
    label: "Earlier",
    rangeMeta: monthLabel,
  };
}

// ========== main component ==========
export default function TeamActivityFeed() {
  const { teamId } = useParams<{ teamId: string }>();
  const { profile } = useAuth();
  const targetId = teamId || profile?.team?.id;

  const [tab, setTab] = useState<"review" | "engagements" | "cycle" | "reports">("review");
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [engagementSearch, setEngagementSearch] = useState("");
  const [memberDrafts, setMemberDrafts] = useState<Record<string, { tier: string; paySchedule: string }>>({});
  const [memberSaving, setMemberSaving] = useState<string | null>(null);

  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [reviewOffset, setReviewOffset] = useState(0);
  const [reviewItems, setReviewItems] = useState<ReflectionReviewQueueItem[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewActioning, setReviewActioning] = useState<string | null>(null);
  const [reviewSearch, setReviewSearch] = useState("");

  const [cycleStart, setCycleStart] = useState(getWeekStart(new Date()));
  const [cycleSearch, setCycleSearch] = useState("");
  const [comp, setComp] = useState<TeamWeeklyCompensation | null>(null);
  const [compLoading, setCompLoading] = useState(false);
  const [decisionDrafts, setDecisionDrafts] = useState<Record<string, DecisionDraft>>({});
  const [decisionSaving, setDecisionSaving] = useState<string | null>(null);
  const [approvingCycle, setApprovingCycle] = useState(false);

  const [settings, setSettings] = useState<TeamCompensationSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({});
  const [timezoneSearch, setTimezoneSearch] = useState("");

  const [invoices, setInvoices] = useState<TeamInvoiceItem[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [acceptingInvoiceId, setAcceptingInvoiceId] = useState<string | null>(null);

  const [deliverables, setDeliverables] = useState<TeamProjectDeliverable[]>([]);
  const [deliverablesLoading, setDeliverablesLoading] = useState(false);
  const [deliverableSaving, setDeliverableSaving] = useState(false);
  const [newDeliverable, setNewDeliverable] = useState({ userId: "", title: "", fixedFee: "", status: "pending" });

  const [reportWeek, setReportWeek] = useState(getWeekStart(new Date()));
  const [report, setReport] = useState<TeamWeeklyReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportTrendPoints, setReportTrendPoints] = useState<Array<{ weekStart: string; total: number }>>([]);
  const [reportTrendLoading, setReportTrendLoading] = useState(false);
  const [reportTrendError, setReportTrendError] = useState<string | null>(null);

  const myRole = useMemo(() => {
    const me = members.find((m) => m.userId === profile?.id);
    return (me?.role || "").toLowerCase();
  }, [members, profile?.id]);
  const canManage = useMemo(
    () => Boolean(profile?.isSuperAdmin || myRole === "owner" || myRole === "admin"),
    [profile?.isSuperAdmin, myRole],
  );

  // ========== data loaders (unchanged) ==========
  const reviewScope = reviewFilter === "needs" ? "needs_review" : "all";

  const loadMembers = useCallback(async () => {
    if (!targetId) return;
    setMembersLoading(true);
    try {
      const data = await timeTrackingApi.getTeamMembers(targetId, engagementSearch);
      setMembers(data || []);
      const drafts: Record<string, { tier: string; paySchedule: string }> = {};
      (data || []).forEach((m) => {
        drafts[m.userId] = {
          tier: m.serviceTier || "",
          paySchedule: m.paySchedule || "biweekly",
        };
      });
      setMemberDrafts(drafts);
      if (!newDeliverable.userId && data?.[0]?.userId) {
        setNewDeliverable((prev) => ({ ...prev, userId: data[0].userId }));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load members");
      setMembers([]);
    } finally {
      setMembersLoading(false);
    }
  }, [targetId, newDeliverable.userId, engagementSearch]);

  const loadReviewQueue = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReviewLoading(true);
    try {
      const data = await timeTrackingApi.getReflectionReviewQueue(targetId, {
        scope: reviewScope,
        limit: REVIEW_PAGE_SIZE,
        offset: reviewOffset,
      });
      setReviewItems(data.items || []);
      setReviewTotal(data.total || 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load review queue");
      setReviewItems([]);
      setReviewTotal(0);
    } finally {
      setReviewLoading(false);
    }
  }, [targetId, canManage, reviewScope, reviewOffset]);

  const loadComp = useCallback(async () => {
    if (!targetId || !canManage) return;
    setCompLoading(true);
    try {
      const data = await timeTrackingApi.getWeeklyCompensation(targetId, cycleStart, cycleSearch);
      setComp(data);
      const drafts: Record<string, DecisionDraft> = {};
      (data.members || []).forEach((m) => {
        drafts[m.userId] = {
          amount: typeof m.managerFinalAmount === "number" ? String(m.managerFinalAmount) : String(m.managerDefaultAmount),
          reason: m.decisionReason || "",
        };
      });
      setDecisionDrafts(drafts);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load cycle compensation");
      setComp(null);
    } finally {
      setCompLoading(false);
    }
  }, [targetId, cycleStart, canManage, cycleSearch]);

  const loadSettings = useCallback(async () => {
    if (!targetId || !canManage) return;
    setSettingsLoading(true);
    try {
      const data = await timeTrackingApi.getCompensationSettings(targetId);
      setSettings(data);
      setSettingsDraft({
        teamTimezone: data.teamTimezone,
        cycleAmountMode: data.cycleAmountMode,
        cycleAnchorDate: data.cycleAnchorDate,
        currencyCode: data.currencyCode,
        videoBonusCapSeconds: String(data.videoBonusCapSeconds),
        partTimeTargetHours: String(data.partTimeTargetHours),
        fullTimeTargetHours: String(data.fullTimeTargetHours),
        t1MonthlyRate: String(data.t1MonthlyRate),
        t2MonthlyRate: String(data.t2MonthlyRate),
        t3MonthlyRate: String(data.t3MonthlyRate),
        t4MonthlyRate: String(data.t4MonthlyRate),
        t5MonthlyRate: String(data.t5MonthlyRate),
        t6MonthlyRate: String(data.t6MonthlyRate),
        t7MonthlyRate: String(data.t7MonthlyRate),
        t8MonthlyRate: String(data.t8MonthlyRate),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setSettingsLoading(false);
    }
  }, [targetId, canManage]);

  const loadInvoices = useCallback(async () => {
    if (!targetId) return;
    setInvoicesLoading(true);
    try {
      const data = await timeTrackingApi.listCompensationInvoices(targetId, cycleStart, cycleSearch);
      setInvoices(data.items || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load invoices");
      setInvoices([]);
    } finally {
      setInvoicesLoading(false);
    }
  }, [targetId, cycleStart, cycleSearch]);

  const loadDeliverables = useCallback(async () => {
    if (!targetId || !canManage) return;
    setDeliverablesLoading(true);
    try {
      const data = await timeTrackingApi.listProjectTierDeliverables(targetId, cycleStart);
      setDeliverables(data.items || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load project deliverables");
      setDeliverables([]);
    } finally {
      setDeliverablesLoading(false);
    }
  }, [targetId, canManage, cycleStart]);

  const loadReport = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReportLoading(true);
    try {
      setReport(await timeTrackingApi.getWeeklyReport(targetId, reportWeek));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load report");
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  }, [targetId, canManage, reportWeek]);

  const loadReportTrend = useCallback(async () => {
    if (!targetId || !canManage) return;
    setReportTrendLoading(true);
    setReportTrendError(null);
    try {
      const history = await timeTrackingApi.getWeeklyReportHistory(targetId, 20);
      const availableWeeks = new Set<string>([reportWeek]);
      (history.items || []).forEach((item) => availableWeeks.add(item.weekStart));
      const sortedWeeks = Array.from(availableWeeks).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const anchorIndex = Math.max(
        0,
        sortedWeeks.findIndex((week) => week === reportWeek),
      );
      const trendWeeks = sortedWeeks.slice(Math.max(0, anchorIndex - 7), anchorIndex + 1);
      if (trendWeeks.length === 0) {
        setReportTrendPoints([]);
        return;
      }
      const reports = await Promise.all(
        trendWeeks.map((weekStart) => timeTrackingApi.getWeeklyReport(targetId, weekStart)),
      );
      setReportTrendPoints(
        reports.map((weekly, idx) => ({
          weekStart: trendWeeks[idx],
          total: Number.isFinite(weekly.summary.totalProbablePayout) ? weekly.summary.totalProbablePayout : 0,
        })),
      );
    } catch (e) {
      setReportTrendPoints([]);
      setReportTrendError(e instanceof Error ? e.message : "Failed to load trend data");
    } finally {
      setReportTrendLoading(false);
    }
  }, [targetId, canManage, reportWeek]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);
  useEffect(() => {
    void loadReviewQueue();
  }, [loadReviewQueue]);
  useEffect(() => {
    void loadComp();
    void loadInvoices();
    void loadDeliverables();
  }, [loadComp, loadInvoices, loadDeliverables]);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);
  useEffect(() => {
    void loadReport();
  }, [loadReport]);
  useEffect(() => {
    void loadReportTrend();
  }, [loadReportTrend]);

  // ========== derived data ==========
  const memberLookup = useMemo(() => {
    const map = new Map<string, TeamMember>();
    members.forEach((member) => map.set(member.userId, member));
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const query = normalizeSearch(engagementSearch);
    if (!query) return members;
    return members.filter((member) =>
      [member.name, member.email, member.userId].some((value) => normalizeSearch(value || "").includes(query)),
    );
  }, [members, engagementSearch]);

  const timezoneOptions = useMemo(() => {
    const selected = settingsDraft.teamTimezone || settings?.teamTimezone || "";
    const query = normalizeSearch(timezoneSearch);
    const base = query
      ? STANDARD_TIMEZONES.filter((tz) =>
          [tz.value, tz.label, tz.offset, ...(tz.cities || [])]
            .join(" ")
            .toLowerCase()
            .includes(query),
        )
      : STANDARD_TIMEZONES;
    if (selected && !base.some((tz) => tz.value === selected)) {
      return [
        {
          value: selected,
          label: selected,
          offset: "",
          cities: [],
        },
        ...base,
      ];
    }
    return base;
  }, [settingsDraft.teamTimezone, settings?.teamTimezone, timezoneSearch]);

  const filteredCompMembers = useMemo(() => {
    if (!comp) return [];
    const query = normalizeSearch(cycleSearch);
    if (!query) return comp.members || [];
    return (comp.members || []).filter((member) =>
      [member.name, member.email, member.userId].some((value) => normalizeSearch(value || "").includes(query)),
    );
  }, [comp, cycleSearch]);

  const filteredInvoices = useMemo(() => {
    const query = normalizeSearch(cycleSearch);
    if (!query) return invoices;
    return invoices.filter((item) => {
      const invoice = item.invoice;
      const member = memberLookup.get(invoice.userId);
      return [invoice.id, invoice.userId, member?.name || "", member?.email || ""]
        .map((v) => normalizeSearch(v))
        .some((v) => v.includes(query));
    });
  }, [invoices, cycleSearch, memberLookup]);

  // Filter review items locally for status tabs (server still returns based on scope)
  const visibleReviewItems = useMemo(() => {
    const q = normalizeSearch(reviewSearch);
    return reviewItems.filter((it) => {
      if (q && !`${it.userName || ""} ${it.localDate}`.toLowerCase().includes(q)) return false;
      if (reviewFilter === "approved") return it.reviewStatus === "approved";
      if (reviewFilter === "changes") return it.reviewStatus === "changes_requested" || it.reviewStatus === "discussion_required";
      if (reviewFilter === "needs") return it.reviewStatus === "pending";
      return true;
    });
  }, [reviewItems, reviewFilter, reviewSearch]);

  const reviewCounts = useMemo(() => {
    const counts = { needs: 0, all: reviewItems.length, approved: 0, changes: 0 };
    reviewItems.forEach((it) => {
      if (it.reviewStatus === "pending") counts.needs += 1;
      else if (it.reviewStatus === "approved") counts.approved += 1;
      else counts.changes += 1;
    });
    return counts;
  }, [reviewItems]);

  // group review items by week bucket
  const reviewGroups = useMemo(() => {
    const today = new Date();
    const groups = new Map<string, { label: string; rangeMeta: string; items: ReflectionReviewQueueItem[] }>();
    visibleReviewItems.forEach((it) => {
      const g = reviewGroupKey(it.localDate, today);
      if (!groups.has(g.key)) groups.set(g.key, { label: g.label, rangeMeta: g.rangeMeta, items: [] });
      groups.get(g.key)!.items.push(it);
    });
    return Array.from(groups.entries()).map(([key, v]) => ({ key, ...v }));
  }, [visibleReviewItems]);

  // ========== mutators ==========
  const handleReview = async (sessionId: string, status: SessionReviewStatus) => {
    setReviewActioning(sessionId);
    try {
      await timeTrackingApi.reviewSession(sessionId, { status });
      toast.success("Review updated");
      await Promise.all([loadReviewQueue(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update review");
    } finally {
      setReviewActioning(null);
    }
  };

  const saveMember = async (m: TeamMember) => {
    if (!targetId) return;
    const draft = memberDrafts[m.userId];
    setMemberSaving(m.userId);
    try {
      await timeTrackingApi.updateTeamMemberCompensation(targetId, m.userId, {
        serviceTier: draft?.tier ? (draft.tier as TeamServiceTier) : null,
        paySchedule: (draft?.paySchedule || "biweekly") as "biweekly" | "monthly",
        rescopeReason: "Manager update from engagement controls",
        basePayoutOverride: m.basePayoutOverride ?? null,
      });
      toast.success("Member engagement updated");
      await Promise.all([loadMembers(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update member");
    } finally {
      setMemberSaving(null);
    }
  };

  const saveSettings = async () => {
    if (!targetId || !canManage || !settings) return;
    const parseMoney = (key: string) => Number(settingsDraft[key] || "0");
    const parsePositive = (key: string, fallback: number) => {
      const v = Number(settingsDraft[key]);
      return Number.isFinite(v) && v > 0 ? v : fallback;
    };
    const parseVideoCap = (key: string, fallback: number) => {
      const v = Number(settingsDraft[key]);
      return Number.isFinite(v) && (v === -1 || v >= 0) ? v : fallback;
    };
    setSettingsSaving(true);
    try {
      await timeTrackingApi.updateCompensationSettings(targetId, {
        teamTimezone: settingsDraft.teamTimezone || settings.teamTimezone,
        cycleAmountMode:
          (settingsDraft.cycleAmountMode as TeamCompensationSettings["cycleAmountMode"]) || settings.cycleAmountMode,
        cycleAnchorDate: settingsDraft.cycleAnchorDate || settings.cycleAnchorDate,
        currencyCode: (settingsDraft.currencyCode || settings.currencyCode).toUpperCase(),
        videoBonusCapSeconds: parseVideoCap("videoBonusCapSeconds", settings.videoBonusCapSeconds),
        partTimeTargetHours: parsePositive("partTimeTargetHours", settings.partTimeTargetHours),
        fullTimeTargetHours: parsePositive("fullTimeTargetHours", settings.fullTimeTargetHours),
        t1MonthlyRate: parseMoney("t1MonthlyRate"),
        t2MonthlyRate: parseMoney("t2MonthlyRate"),
        t3MonthlyRate: parseMoney("t3MonthlyRate"),
        t4MonthlyRate: parseMoney("t4MonthlyRate"),
        t5MonthlyRate: parseMoney("t5MonthlyRate"),
        t6MonthlyRate: parseMoney("t6MonthlyRate"),
        t7MonthlyRate: parseMoney("t7MonthlyRate"),
        t8MonthlyRate: parseMoney("t8MonthlyRate"),
      });
      toast.success("Compensation settings updated");
      await Promise.all([loadSettings(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveDecision = async (userId: string) => {
    if (!targetId || !canManage) return;
    const draft = decisionDrafts[userId];
    if (!draft) return;
    const amount = draft.amount.trim() === "" ? null : Number(draft.amount);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      toast.error("Final amount must be non-negative");
      return;
    }
    setDecisionSaving(userId);
    try {
      await timeTrackingApi.patchCompensationCycleDecision(targetId, {
        cycleStart,
        userId,
        managerFinalAmount: amount,
        decisionReason: draft.reason || "",
      });
      toast.success("Decision saved");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save decision");
    } finally {
      setDecisionSaving(null);
    }
  };

  const approveCycle = async () => {
    if (!targetId || !canManage) return;
    setApprovingCycle(true);
    try {
      await timeTrackingApi.approveCompensationCycle(targetId, cycleStart);
      toast.success("Cycle approved and invoice drafts generated");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to approve cycle");
    } finally {
      setApprovingCycle(false);
    }
  };

  const acceptInvoice = async (invoiceId: string) => {
    if (!targetId) return;
    setAcceptingInvoiceId(invoiceId);
    try {
      await timeTrackingApi.acceptCompensationInvoice(targetId, invoiceId);
      toast.success("Invoice accepted");
      await Promise.all([loadComp(), loadInvoices()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to accept invoice");
    } finally {
      setAcceptingInvoiceId(null);
    }
  };

  const addDeliverable = async () => {
    if (!targetId || !canManage) return;
    const fee = Number(newDeliverable.fixedFee);
    if (!newDeliverable.userId || !newDeliverable.title || !Number.isFinite(fee) || fee < 0) {
      toast.error("User, title, and non-negative fee are required");
      return;
    }
    setDeliverableSaving(true);
    try {
      await timeTrackingApi.upsertProjectTierDeliverable(targetId, {
        userId: newDeliverable.userId,
        cycleStart,
        title: newDeliverable.title,
        fixedFee: fee,
        status: newDeliverable.status as "pending" | "accepted" | "rejected",
      });
      setNewDeliverable((prev) => ({ ...prev, title: "", fixedFee: "" }));
      toast.success("Project deliverable saved");
      await Promise.all([loadDeliverables(), loadComp()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save deliverable");
    } finally {
      setDeliverableSaving(false);
    }
  };

  if (!targetId) return <div className="p-6 text-[#ececee]">No team selected.</div>;

  // ========== render ==========
  const cycleEnd = format(addDays(parseISO(cycleStart), 13), "yyyy-MM-dd");

  return (
    <div className="bg-[#0a0a0c] text-[#ececee] min-h-full font-[Inter,ui-sans-serif,system-ui,sans-serif] text-[14px]">
      <main className="mx-auto w-full max-w-[1200px] px-4 sm:px-7 pt-6 pb-20">
        {/* Page head */}
        <div className="flex items-end justify-between gap-5 mb-[18px] flex-wrap">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.01em] m-0">Review &amp; Compensation</h1>
            <p className="text-[#9a9aa3] mt-1 text-[13.5px]">Tiered cycles, manager decisions, invoice acceptance.</p>
          </div>
          <Btn asChild>
            <Link to="/activity">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Activity Overview
            </Link>
          </Btn>
        </div>

        {/* Sub-tabs (chip style) */}
        <nav className="inline-flex bg-[#111114] border border-[#222228] p-[3px] rounded-[10px] gap-0.5 mb-5" role="tablist">
          {(
            [
              {
                id: "review",
                label: "Review Queue",
                count: reviewCounts.needs > 0 ? reviewCounts.needs : reviewItems.length,
                dangerDot: reviewCounts.needs > 0,
              },
              { id: "engagements", label: "Engagements", count: undefined, dangerDot: false },
              {
                id: "cycle",
                label: "Cycle & Invoices",
                count: invoices.length || undefined,
                dangerDot: invoices.some((i) => i.invoice.status === "manager_approved"),
              },
              { id: "reports", label: "Reports", count: undefined, dangerDot: false },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={cn(
                  "px-3.5 py-[7px] rounded-[7px] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors",
                  active ? "bg-[#1f1f25] text-[#ececee] shadow-[inset_0_0_0_1px_#2c2c34]" : "text-[#9a9aa3] hover:text-[#ececee]",
                )}
              >
                {t.label}
                {typeof t.count === "number" && t.count > 0 && (
                  <span
                    className={cn(
                      "text-[10.5px] px-1.5 py-px rounded-full",
                      active ? "bg-[oklch(0.84_0.14_82/0.14)] text-[oklch(0.92_0.08_82)]" : "bg-[#1f1f25] text-[#9a9aa3]",
                    )}
                  >
                    {t.count}
                  </span>
                )}
                {t.dangerDot && <span className="w-1.5 h-1.5 rounded-full bg-[oklch(0.82_0.14_80)]" />}
              </button>
            );
          })}
        </nav>

        {/* ═══════════════ REVIEW QUEUE ═══════════════ */}
        {tab === "review" && (
          <section>
            {!canManage ? (
              <Card>
                <CardHead title="Access restricted" />
              </Card>
            ) : (
              <Card>
                <CardHead
                  noBorder
                  title="Reflection Review Queue"
                  sub="Approve or request changes on tracked reflection sessions."
                />
                <div className="px-4 sm:px-[18px] py-3 border-t border-[#222228]">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FilterChip active={reviewFilter === "needs"} onClick={() => { setReviewFilter("needs"); setReviewOffset(0); }} count={reviewCounts.needs}>
                        Needs review
                      </FilterChip>
                      <FilterChip active={reviewFilter === "all"} onClick={() => { setReviewFilter("all"); setReviewOffset(0); }} count={reviewCounts.all}>
                        All
                      </FilterChip>
                      <FilterChip active={reviewFilter === "approved"} onClick={() => setReviewFilter("approved")} count={reviewCounts.approved}>
                        Approved
                      </FilterChip>
                      <FilterChip active={reviewFilter === "changes"} onClick={() => setReviewFilter("changes")} count={reviewCounts.changes}>
                        Changes requested
                      </FilterChip>
                    </div>
                    <div className="flex-1" />
                    <SearchInput value={reviewSearch} onChange={setReviewSearch} placeholder="Search by member or date" />
                  </div>
                </div>

                {/* Grouped review rows */}
                <div className="flex flex-col">
                  {reviewLoading && (
                    <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3] flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading queue…
                    </div>
                  )}
                  {!reviewLoading && reviewGroups.length === 0 && (
                    <div className="px-[18px] py-8 text-[13px] text-[#9a9aa3]">No matching review items.</div>
                  )}
                  {reviewGroups.map((group) => {
                    const totalSeconds = group.items.reduce((s, it) => s + (it.totalDurationSeconds || 0), 0);
                    return (
                      <div key={group.key}>
                        <div className="px-4 sm:px-[18px] py-2.5 bg-[#17171b] border-t border-[#222228] flex justify-between items-center text-[11px] uppercase tracking-[0.06em] text-[#65656d] font-semibold">
                          <span>
                            {group.label} · {group.rangeMeta}
                          </span>
                          <span className="font-mono normal-case tracking-normal text-[#9a9aa3] text-[11.5px] font-medium">
                            {group.items.length} session{group.items.length === 1 ? "" : "s"} · {fmtMinutes(totalSeconds)} tracked
                          </span>
                        </div>
                        {group.items.map((it) => {
                          const memberRecord = memberLookup.get(it.userId);
                          const tier = memberRecord?.serviceTier || undefined;
                          const isApproved = it.reviewStatus === "approved";
                          const isChanges = it.reviewStatus === "changes_requested";
                          const isDiscussion = it.reviewStatus === "discussion_required";
                          const isPending = it.reviewStatus === "pending";
                          return (
                            <div
                              key={it.sessionId}
                              className="grid items-center gap-3.5 px-4 sm:px-[18px] py-3 border-t border-[#222228] hover:bg-[#17171b] transition-colors"
                              style={{ gridTemplateColumns: "32px 1fr auto auto auto" }}
                            >
                              <Avatar seed={it.userName || it.userId} />
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-2 flex-wrap">
                                  <span className="text-[13.5px] font-medium text-[#ececee]">{it.userName || it.userId}</span>
                                  {tier && <TierChip tier={tier} />}
                                </div>
                                <div className="text-[12px] text-[#65656d] flex items-center gap-2 flex-wrap mt-[3px]">
                                  <span className="font-mono">{it.localDate}</span>
                                  <span>·</span>
                                  <span>
                                    Session{" "}
                                    <span className="font-mono text-[oklch(0.92_0.08_82)]">{it.sessionNumber}</span>
                                  </span>
                                  <span>·</span>
                                  <span
                                    className={cn(
                                      "font-mono font-medium",
                                      it.totalDurationSeconds > 0 ? "text-[#9a9aa3]" : "text-[#65656d]",
                                    )}
                                  >
                                    {fmtMinutes(it.totalDurationSeconds)} tracked
                                  </span>
                                </div>
                              </div>
                              {isApproved && (
                                <Pill variant="ok">
                                  <StatusDot />
                                  Approved
                                </Pill>
                              )}
                              {isChanges && (
                                <Pill variant="warn">
                                  <StatusDot />
                                  Changes requested
                                </Pill>
                              )}
                              {isDiscussion && (
                                <Pill variant="info">
                                  <StatusDot />
                                  Discussion
                                </Pill>
                              )}
                              {isPending && (
                                <Pill variant="muted">
                                  <StatusDot />
                                  Pending
                                </Pill>
                              )}
                              <div className="flex gap-1">
                                <Btn
                                  size="sm"
                                  variant={isApproved ? "success" : "ghost"}
                                  disabled={reviewActioning === it.sessionId}
                                  onClick={() => handleReview(it.sessionId, "approved")}
                                  title="Approve"
                                >
                                  <Check className="w-3 h-3" /> Approve
                                </Btn>
                                <Btn
                                  size="sm"
                                  variant="ghost"
                                  disabled={reviewActioning === it.sessionId}
                                  onClick={() => handleReview(it.sessionId, "changes_requested")}
                                  title="Request changes"
                                >
                                  <Pencil className="w-3 h-3" />
                                </Btn>
                                <Btn
                                  size="sm"
                                  variant="ghost"
                                  disabled={reviewActioning === it.sessionId}
                                  onClick={() => handleReview(it.sessionId, "discussion_required")}
                                  title="Open discussion"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                </Btn>
                              </div>
                              <Btn asChild variant="ghost" size="icon" title="Open day activity">
                                <Link to={`/activity/${it.userId}?date=${encodeURIComponent(it.localDate)}`}>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </Link>
                              </Btn>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Pagination footer */}
                {reviewTotal > REVIEW_PAGE_SIZE && (
                  <div className="px-4 sm:px-[18px] py-3 border-t border-[#222228] flex items-center justify-between text-[12.5px]">
                    <span className="text-[#65656d]">
                      Showing {reviewTotal === 0 ? 0 : reviewOffset + 1}–{Math.min(reviewOffset + REVIEW_PAGE_SIZE, reviewTotal)} of {reviewTotal}
                    </span>
                    <div className="flex gap-2">
                      <Btn size="sm" disabled={reviewOffset === 0} onClick={() => setReviewOffset((v) => Math.max(0, v - REVIEW_PAGE_SIZE))}>
                        <ChevronLeft className="w-3 h-3" /> Previous
                      </Btn>
                      <Btn
                        size="sm"
                        disabled={reviewOffset + REVIEW_PAGE_SIZE >= reviewTotal}
                        onClick={() => setReviewOffset((v) => v + REVIEW_PAGE_SIZE)}
                      >
                        Next <ChevronRight className="w-3 h-3" />
                      </Btn>
                    </div>
                  </div>
                )}
              </Card>
            )}
          </section>
        )}

        {/* ═══════════════ ENGAGEMENTS ═══════════════ */}
        {tab === "engagements" && (
          <section className="space-y-3.5">
            {!canManage ? (
              <Card>
                <CardHead title="Access restricted" />
              </Card>
            ) : (
              <>
                <Card>
                  <CardHead
                    title="Cycle defaults"
                    sub="Timezone, anchor date, targets, and amount-mode applied org-wide."
                    right={
                      <Btn variant="primary" onClick={saveSettings} disabled={settingsSaving}>
                        {settingsSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                        {settingsSaving ? "Saving…" : "Save settings"}
                      </Btn>
                    }
                  />

                  {settingsLoading && (
                    <Subsection>
                      <div className="text-[13px] text-[#9a9aa3] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading settings…
                      </div>
                    </Subsection>
                  )}

                  {!settingsLoading && (
                    <>
                      <Subsection title="Scheduling" meta="Controls when cycles start and how amounts are computed.">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Timezone</FieldLabel>
                            <SearchInput
                              value={timezoneSearch}
                              onChange={setTimezoneSearch}
                              placeholder="Search timezone"
                              className="max-w-full"
                            />
                            <NativeSelect
                              value={settingsDraft.teamTimezone || settings?.teamTimezone || "UTC"}
                              onChange={(e) => setSettingsDraft((p) => ({ ...p, teamTimezone: e.target.value }))}
                            >
                              {timezoneOptions.map((tz) => (
                                <option key={tz.value} value={tz.value}>
                                  {tz.offset ? formatTimezoneDisplay(tz) : tz.value}
                                </option>
                              ))}
                            </NativeSelect>
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Cycle amount mode</FieldLabel>
                            <NativeSelect
                              value={settingsDraft.cycleAmountMode || "monthly_div_2"}
                              onChange={(e) => setSettingsDraft((p) => ({ ...p, cycleAmountMode: e.target.value }))}
                            >
                              <option value="monthly_div_2">monthly_div_2</option>
                              <option value="day_prorata">day_prorata</option>
                            </NativeSelect>
                            <span className="text-[11.5px] text-[#65656d]">How a monthly rate is split per cycle.</span>
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Currency</FieldLabel>
                            <TextInput
                              value={settingsDraft.currencyCode || ""}
                              onChange={(e) => setSettingsDraft((p) => ({ ...p, currencyCode: e.target.value.toUpperCase() }))}
                              placeholder="USD"
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Cycle anchor date</FieldLabel>
                            <TextInput
                              mono
                              value={settingsDraft.cycleAnchorDate || ""}
                              onChange={(e) => setSettingsDraft((p) => ({ ...p, cycleAnchorDate: e.target.value }))}
                              placeholder="YYYY-MM-DD"
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Video bonus cap (sec)</FieldLabel>
                            <TextInput
                              mono
                              value={settingsDraft.videoBonusCapSeconds || "-1"}
                              onChange={(e) => setSettingsDraft((p) => ({ ...p, videoBonusCapSeconds: e.target.value }))}
                            />
                            <span className="text-[11.5px] text-[#65656d]">
                              Use <span className="font-mono">-1</span> for Infinite (default).
                            </span>
                          </div>
                          <div />
                        </div>
                      </Subsection>

                      <Subsection title="Targets" meta="Hours-only targets used by proration recommendations.">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Part-time target hours</FieldLabel>
                            <TextInput mono value={settingsDraft.partTimeTargetHours || ""} onChange={(e) => setSettingsDraft((p) => ({ ...p, partTimeTargetHours: e.target.value }))} />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <FieldLabel>Full-time target hours</FieldLabel>
                            <TextInput mono value={settingsDraft.fullTimeTargetHours || ""} onChange={(e) => setSettingsDraft((p) => ({ ...p, fullTimeTargetHours: e.target.value }))} />
                          </div>
                        </div>
                      </Subsection>

                      <Subsection
                        title={
                          <>
                            Tier rates <Pill variant="muted" className="ml-1.5 font-mono">{(settingsDraft.currencyCode || "USD")} / month</Pill>
                          </>
                        }
                        meta="Monthly rates per service tier T1 – T8."
                      >
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {(["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"] as const).map((tier) => {
                            const key = `${tier.toLowerCase()}MonthlyRate`;
                            return (
                              <div className="flex flex-col gap-1.5" key={tier}>
                                <FieldLabel>
                                  <TierChip tier={tier} />
                                </FieldLabel>
                                <CurrencyInput
                                  value={settingsDraft[key] || ""}
                                  onChange={(e) => setSettingsDraft((p) => ({ ...p, [key]: e.target.value }))}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </Subsection>
                    </>
                  )}
                </Card>

                {/* Team engagement table */}
                <Card>
                  <CardHead
                    title="Team engagement tiers"
                    sub="Assign service tier and pay schedule per member."
                    right={
                      <SearchInput
                        value={engagementSearch}
                        onChange={setEngagementSearch}
                        placeholder="Search by name, email, or user ID"
                        className="max-w-[280px]"
                      />
                    }
                  />
                  <div className="flex flex-col">
                    {/* Header row */}
                    <div
                      className="grid items-center gap-3 px-4 sm:px-[18px] py-2.5 bg-[#17171b]"
                      style={{ gridTemplateColumns: "minmax(220px,1.4fr) 160px 180px auto" }}
                    >
                      {["Member", "Tier", "Pay schedule", ""].map((h, i) => (
                        <div key={i} className="text-[11px] uppercase tracking-[0.06em] text-[#65656d] font-semibold">
                          {h}
                        </div>
                      ))}
                    </div>

                    {membersLoading && (
                      <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading members…
                      </div>
                    )}

                    {!membersLoading &&
                      filteredMembers.map((m) => {
                        const draft = memberDrafts[m.userId] || { tier: "", paySchedule: "biweekly" };
                        const isSaving = memberSaving === m.userId;
                        return (
                          <div
                            key={m.userId}
                            className="grid items-center gap-3 px-4 sm:px-[18px] py-3 border-t border-[#222228]"
                            style={{ gridTemplateColumns: "minmax(220px,1.4fr) 160px 180px auto" }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar seed={m.name || m.email || m.userId} />
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-medium">{m.name}</div>
                                <div className="text-[11.5px] text-[#65656d] truncate">{m.email}</div>
                              </div>
                            </div>
                            <div>
                              <NativeSelect
                                value={draft.tier || "unset"}
                                onChange={(e) =>
                                  setMemberDrafts((prev) => ({
                                    ...prev,
                                    [m.userId]: { ...draft, tier: e.target.value === "unset" ? "" : e.target.value },
                                  }))
                                }
                              >
                                <option value="unset">unset</option>
                                {tierValues.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </NativeSelect>
                            </div>
                            <div>
                              <NativeSelect
                                value={draft.paySchedule || "biweekly"}
                                onChange={(e) =>
                                  setMemberDrafts((prev) => ({
                                    ...prev,
                                    [m.userId]: { ...draft, paySchedule: e.target.value },
                                  }))
                                }
                              >
                                <option value="biweekly">biweekly</option>
                                <option value="monthly">monthly (2 cycles)</option>
                              </NativeSelect>
                            </div>
                            <div>
                              <Btn variant="primary" size="sm" disabled={isSaving} onClick={() => saveMember(m)}>
                                {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                                {isSaving ? "Saving…" : "Save"}
                              </Btn>
                            </div>
                          </div>
                        );
                      })}

                    {!membersLoading && filteredMembers.length === 0 && (
                      <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3]">No matching members.</div>
                    )}
                  </div>
                </Card>
              </>
            )}
          </section>
        )}

        {/* ═══════════════ CYCLE & INVOICES ═══════════════ */}
        {tab === "cycle" && (
          <section className="space-y-3.5">
            <Card>
              <CardHead
                noBorder
                title="Cycle compensation"
                sub="Managers can override suggested proration and approve invoices."
                right={
                  canManage && (
                    <>
                      <Btn size="sm" asChild>
                        <a
                          href={timeTrackingApi.cycleFinancialReportExportUrl(targetId, cycleStart, "pdf", cycleSearch)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Cycle PDF
                        </a>
                      </Btn>
                      <Btn size="sm" asChild>
                        <a
                          href={timeTrackingApi.cycleFinancialReportExportUrl(targetId, cycleStart, "csv", cycleSearch)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Cycle CSV
                        </a>
                      </Btn>
                    </>
                  )
                }
              />

              {/* Cycle navigator */}
              <div className="flex items-center gap-2.5 px-4 sm:px-[18px] py-3 bg-[#17171b] border-b border-[#222228] flex-wrap">
                <Btn
                  variant="default"
                  size="icon"
                  onClick={() => setCycleStart(getWeekStart(subWeeks(parseISO(cycleStart), 1)))}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Btn>
                <div>
                  <div className="text-[13px] font-semibold font-mono">
                    {cycleStart} → {cycleEnd}
                  </div>
                  <div className="text-[12px] text-[#9a9aa3]">
                    Bi-weekly cycle{comp ? ` · ${comp.summary.assignedUsers} member${comp.summary.assignedUsers === 1 ? "" : "s"} assigned` : ""}
                  </div>
                </div>
                <Btn
                  variant="default"
                  size="icon"
                  onClick={() => setCycleStart(getWeekStart(addWeeks(parseISO(cycleStart), 1)))}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </Btn>
                <div className="flex-1" />
                <SearchInput value={cycleSearch} onChange={setCycleSearch} placeholder="Search members or invoices" className="max-w-[300px]" />
              </div>

              {/* Cycle totals strip */}
              {comp && (
                <div className="px-4 sm:px-[18px] pt-4 pb-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <StatCard label="Assigned" value={comp.summary.assignedUsers} sub="members in cycle" />
                    <StatCard
                      label="Full total"
                      value={fmtMoney(comp.summary.totalFullTierAmount)}
                      unit={comp.summary.currencyCode}
                      sub="if targets met"
                    />
                    <StatCard
                      label="Suggested total"
                      value={fmtMoney(comp.summary.totalSuggestedProratedAmount)}
                      unit={comp.summary.currencyCode}
                      tone="warn"
                      sub="proration applied"
                    />
                    <StatCard
                      label="Variance"
                      value={fmtMoney(comp.summary.totalVarianceAmount)}
                      unit={comp.summary.currencyCode}
                      tone={comp.summary.totalVarianceAmount < 0 ? "err" : "ok"}
                      sub={
                        <>
                          <span
                            className={cn(
                              "font-mono",
                              comp.summary.totalVarianceAmount < 0 ? "text-[oklch(0.82_0.14_25)]" : "text-[oklch(0.82_0.12_150)]",
                            )}
                          >
                            {comp.summary.totalFullTierAmount > 0
                              ? `${comp.summary.totalVarianceAmount < 0 ? "−" : "+"}${Math.abs(
                                  (comp.summary.totalVarianceAmount / comp.summary.totalFullTierAmount) * 100,
                                ).toFixed(1)}%`
                              : "—"}
                          </span>{" "}
                          vs full
                        </>
                      }
                    />
                  </div>
                </div>
              )}

              {compLoading && (
                <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading cycle…
                </div>
              )}

              {!canManage && (
                <div className="px-[18px] py-4 text-[12.5px] text-[#9a9aa3]">
                  Manager cycle controls are hidden for member view. Use Cycle PDF/CSV for your own cycle section.
                </div>
              )}

              {!compLoading && canManage && comp && filteredCompMembers.length === 0 && (
                <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3]">No matching cycle members.</div>
              )}

              {!compLoading &&
                comp &&
                filteredCompMembers.map((m) => {
                  const draft = decisionDrafts[m.userId] || { amount: "", reason: "" };
                  const finalAmount =
                    typeof m.managerFinalAmount === "number" ? m.managerFinalAmount : m.managerDefaultAmount;
                  const ratio = m.hoursRatio || 0;
                  const ratioColor =
                    ratio >= 1
                      ? "text-[oklch(0.82_0.12_150)]"
                      : ratio >= 0.6
                      ? "text-[oklch(0.88_0.12_80)]"
                      : "text-[oklch(0.88_0.12_80)]";
                  const ratioBarColor = ratio >= 1 ? "bg-[oklch(0.74_0.14_150)]" : "bg-[oklch(0.84_0.14_82)]";
                  return (
                    <div key={m.userId} className="px-4 sm:px-[18px] py-4 border-t border-[#222228]">
                      <div className="grid grid-cols-1 gap-3.5">
                        <div className="flex items-start gap-3 min-w-0">
                          <Avatar seed={m.name || m.email} />
                          <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-semibold flex items-center gap-2 flex-wrap">
                              {m.name}
                              <TierChip tier={m.serviceTier} />
                              <Pill variant="muted">{m.paySchedule || "biweekly"}</Pill>
                            </div>
                            <div className="text-[12px] text-[#65656d] font-mono">{m.email}</div>
                            <div className="flex gap-2.5 text-[11.5px] text-[#9a9aa3] mt-1.5 flex-wrap">
                              <span>
                                Output:{" "}
                                <span className="font-mono text-[#9a9aa3]">
                                  {(m.compensatedHours || 0).toFixed(2)} / {(m.targetHours || 0).toFixed(2)}h
                                </span>
                              </span>
                              <span className="text-[#65656d]">·</span>
                              <span>
                                Hours:{" "}
                                <span className="font-mono text-[#9a9aa3]">
                                  {(m.approvedSessionSeconds / 3600).toFixed(2)} session +{" "}
                                  {(m.approvedVideoBonusSeconds / 3600).toFixed(2)} video ={" "}
                                  {(m.compensatedHours || 0).toFixed(2)}h
                                </span>
                              </span>
                              <span className="text-[#65656d]">·</span>
                              <span>
                                Video bonus cap accounted in compensated hours.
                              </span>
                              <span className="text-[#65656d]">·</span>
                              <span>
                                Ratio: <span className={cn("font-mono", ratioColor)}>{(m.hoursRatio || 0).toFixed(2)}</span>
                              </span>
                            </div>
                            <div className="w-full h-1 bg-[#1b1b20] rounded-full overflow-hidden mt-2">
                              <span
                                className={cn("block h-full", ratioBarColor)}
                                style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
                              />
                            </div>
                            {m.paySchedule === "monthly" && !m.invoiceGenerationEligible && (
                              <div className="text-[11.5px] text-[oklch(0.88_0.12_80)] mt-2">
                                Monthly schedule accrual cycle: invoice will be generated on the second cycle of the pair.
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Money row */}
                        <MoneyRow
                          cells={[
                            { label: "Full", value: fmtMoney(m.fullTierAmount), ccy: m.currencyCode },
                            { label: "Suggested", value: fmtMoney(m.suggestedProratedAmount), ccy: m.currencyCode },
                            { label: "Default", value: fmtMoney(m.managerDefaultAmount), ccy: m.currencyCode },
                            { label: "Final", value: fmtMoney(finalAmount), ccy: m.currencyCode, final: true },
                          ]}
                        />

                        {/* Decision form */}
                        {canManage && (
                          <div className="grid gap-3.5 items-end" style={{ gridTemplateColumns: "minmax(180px,220px) 1fr auto" }}>
                            <div className="flex flex-col gap-1.5">
                              <FieldLabel>Manager final amount</FieldLabel>
                              <CurrencyInput
                                value={draft.amount}
                                onChange={(e) =>
                                  setDecisionDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, amount: e.target.value } }))
                                }
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <FieldLabel>Decision reason</FieldLabel>
                              <TextArea
                                rows={2}
                                value={draft.reason}
                                onChange={(e) =>
                                  setDecisionDrafts((prev) => ({ ...prev, [m.userId]: { ...draft, reason: e.target.value } }))
                                }
                                placeholder="Note any override rationale (visible to the member)…"
                              />
                            </div>
                            <div>
                              <Btn variant="primary" disabled={decisionSaving === m.userId} onClick={() => saveDecision(m.userId)}>
                                {decisionSaving === m.userId ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                                {decisionSaving === m.userId ? "Saving…" : "Save decision"}
                              </Btn>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

              {canManage && comp && filteredCompMembers.length > 0 && (
                <div className="px-4 sm:px-[18px] py-3.5 flex justify-end gap-2 border-t border-[#222228]">
                  <Btn variant="accent" onClick={approveCycle} disabled={approvingCycle}>
                    {approvingCycle ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    {approvingCycle ? "Approving…" : "Approve cycle & generate invoices"}
                  </Btn>
                </div>
              )}
            </Card>

            {/* Project tier deliverables */}
            {canManage && (
              <Card>
                <CardHead
                  title="Project tier deliverables"
                  sub="Fixed-fee deliverables attached to a user, outside regular cycles."
                />
                <Subsection>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="flex flex-col gap-1.5">
                      <FieldLabel>User</FieldLabel>
                      <NativeSelect
                        value={newDeliverable.userId}
                        onChange={(e) => setNewDeliverable((prev) => ({ ...prev, userId: e.target.value }))}
                      >
                        {members.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <FieldLabel>Title</FieldLabel>
                      <TextInput
                        value={newDeliverable.title}
                        onChange={(e) => setNewDeliverable((prev) => ({ ...prev, title: e.target.value }))}
                        placeholder="e.g. Video edit — April"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <FieldLabel>Fixed fee</FieldLabel>
                      <CurrencyInput
                        value={newDeliverable.fixedFee}
                        onChange={(e) => setNewDeliverable((prev) => ({ ...prev, fixedFee: e.target.value }))}
                        placeholder="0.00"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <FieldLabel>Status</FieldLabel>
                      <NativeSelect
                        value={newDeliverable.status}
                        onChange={(e) => setNewDeliverable((prev) => ({ ...prev, status: e.target.value }))}
                      >
                        <option value="pending">pending</option>
                        <option value="accepted">accepted</option>
                        <option value="rejected">rejected</option>
                      </NativeSelect>
                    </div>
                  </div>
                  <div className="flex items-center mt-3">
                    <Btn variant="primary" onClick={addDeliverable} disabled={deliverableSaving}>
                      {deliverableSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      {deliverableSaving ? "Saving…" : "Add deliverable"}
                    </Btn>
                  </div>

                  {deliverablesLoading && (
                    <div className="text-[13px] text-[#9a9aa3] mt-3 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading deliverables…
                    </div>
                  )}
                  {!deliverablesLoading && deliverables.length === 0 && (
                    <div className="text-[13px] text-[#9a9aa3] mt-3">No deliverables for this cycle.</div>
                  )}
                  {deliverables.map((d) => (
                    <div
                      key={d.id}
                      className="grid grid-cols-[1fr_auto] gap-3 items-center px-3.5 py-2.5 bg-[#17171b] border border-[#222228] rounded-lg mt-2"
                    >
                      <div className="flex items-center gap-2.5 text-[13px] flex-wrap">
                        <span className="font-medium">{d.title}</span>
                        <span className="font-mono text-[11px] text-[#65656d]">{d.userId}</span>
                        <span className="text-[#65656d]">·</span>
                        <span className="font-mono text-[#9a9aa3]">
                          {d.currencyCode} {d.fixedFee.toFixed(2)}
                        </span>
                        <Pill variant={d.status === "accepted" ? "ok" : d.status === "rejected" ? "err" : "warn"} className="ml-1">
                          <StatusDot />
                          {d.status}
                        </Pill>
                      </div>
                      <div className="text-[11.5px] text-[#65656d]">Manage via add/update form</div>
                    </div>
                  ))}
                </Subsection>
              </Card>
            )}

            {/* Invoice drafts */}
            <Card>
              <CardHead
                title="Invoice drafts"
                sub="Generated invoices for this cycle. Share PDF/CSV or accept on behalf of member."
                right={
                  filteredInvoices.length > 0 ? (
                    <Pill variant="accent" className="font-mono">
                      {filteredInvoices.length} draft{filteredInvoices.length === 1 ? "" : "s"}
                    </Pill>
                  ) : undefined
                }
              />

              {invoicesLoading && (
                <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading invoices…
                </div>
              )}
              {!invoicesLoading && filteredInvoices.length === 0 && (
                <div className="px-[18px] py-6 text-[13px] text-[#9a9aa3]">No invoices for this cycle yet.</div>
              )}
              {filteredInvoices.map((item) => {
                const inv = item.invoice;
                const member = memberLookup.get(inv.userId);
                const canAccept = inv.userId === profile?.id && inv.status === "manager_approved";
                const canExport = canManage || inv.userId === profile?.id;
                const statusVariant: "warn" | "ok" | "muted" =
                  inv.status === "manager_approved" ? "warn" : inv.status === "contractor_accepted" ? "ok" : "muted";
                const firstLine = item.lines[0];
                return (
                  <div
                    key={inv.id}
                    className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3.5 items-center px-4 sm:px-[18px] py-3.5 border-t border-[#222228] first:border-t-0"
                  >
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <Avatar seed={member?.name || inv.userId} size={24} />
                        <span className="text-[14px] font-semibold">{member?.name || inv.userId}</span>
                        <span className="text-[#65656d]">·</span>
                        <span className="font-mono text-[14px] font-semibold">
                          {inv.currencyCode} {inv.totalAmount.toFixed(2)}
                        </span>
                        <Pill variant={statusVariant}>
                          <StatusDot />
                          {inv.status.replace(/_/g, " ")}
                        </Pill>
                      </div>
                      <div className="text-[12px] text-[#65656d] mt-1 flex gap-2.5 flex-wrap">
                        <span className="font-mono">
                          {inv.cycleStart} → {inv.cycleEnd}
                        </span>
                        <span>·</span>
                        <span>{inv.paySchedule}</span>
                        {firstLine && (
                          <>
                            <span>·</span>
                            <span>
                              {firstLine.description} · tier {firstLine.serviceTier || "—"}
                            </span>
                            <span>·</span>
                            <span className="font-mono text-[#9a9aa3]">
                              hours {firstLine.compensatedHours.toFixed(2)} / target {firstLine.targetHours.toFixed(2)} · total{" "}
                              {inv.currencyCode} {firstLine.totalAmount.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {canExport && (
                        <>
                          <Btn size="sm" asChild>
                            <a
                              href={timeTrackingApi.compensationInvoiceExportUrl(targetId, inv.id, "pdf")}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              PDF
                            </a>
                          </Btn>
                          <Btn size="sm" asChild>
                            <a
                              href={timeTrackingApi.compensationInvoiceExportUrl(targetId, inv.id, "csv")}
                              target="_blank"
                              rel="noreferrer"
                            >
                              CSV
                            </a>
                          </Btn>
                        </>
                      )}
                      {canAccept && (
                        <Btn size="sm" variant="accent" disabled={acceptingInvoiceId === inv.id} onClick={() => acceptInvoice(inv.id)}>
                          {acceptingInvoiceId === inv.id ? "Accepting…" : "Accept invoice"}
                        </Btn>
                      )}
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>
        )}

        {/* ═══════════════ REPORTS ═══════════════ */}
        {tab === "reports" && (
          <section className="space-y-3.5">
            {!canManage ? (
              <Card>
                <CardHead title="Access restricted" />
              </Card>
            ) : (
              <>
                <Card>
                  <CardHead
                    title="Weekly reports"
                    sub="Snapshot of compensation activity, members, and tracked hours."
                    right={
                      <div className="flex items-center gap-2">
                        <Btn variant="default" size="icon" onClick={() => setReportWeek(getWeekStart(subWeeks(parseISO(reportWeek), 1)))}>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </Btn>
                        <span className="text-[13px] font-semibold font-mono px-2.5">Week {reportWeek}</span>
                        <Btn variant="default" size="icon" onClick={() => setReportWeek(getWeekStart(addWeeks(parseISO(reportWeek), 1)))}>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </Btn>
                      </div>
                    }
                  />

                  <Subsection>
                    {reportLoading && (
                      <div className="text-[13px] text-[#9a9aa3] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading report…
                      </div>
                    )}
                    {!reportLoading && !report && <div className="text-[13px] text-[#9a9aa3]">No report data.</div>}
                    {report && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <StatCard label="Members" value={report.summary.memberCount} sub="active this week" />
                          <StatCard
                            label="Compensated hours"
                            value={report.summary.totalCompensatedHours.toFixed(2)}
                            unit="h"
                            sub="approved sessions + video bonus"
                          />
                          <StatCard
                            label="Suggested total"
                            value={fmtMoney(report.summary.totalProbablePayout)}
                            unit={report.summary.currencyCode}
                            sub="proration applied"
                          />
                          <StatCard
                            label="External meetings"
                            value={report.summary.externalMeetings}
                            sub={report.summary.externalMeetings === 0 ? "no off-platform time" : "off-platform calls"}
                          />
                        </div>

                        <div className="mt-4">
                          <div className="flex items-center justify-between mb-2">
                            <div className="text-[13px] font-semibold">Trend · 8 weeks</div>
                            <div className="text-[12px] text-[#9a9aa3]">Suggested total per week</div>
                          </div>
                          {reportTrendLoading ? (
                            <div className="text-[12px] text-[#9a9aa3] flex items-center gap-2">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading trend…
                            </div>
                          ) : reportTrendError ? (
                            <div className="text-[12px] text-[oklch(0.82_0.14_25)]">
                              Failed to load trend data: {reportTrendError}
                            </div>
                          ) : reportTrendPoints.length === 0 ? (
                            <div className="text-[12px] text-[#9a9aa3]">No weekly history available for trend yet.</div>
                          ) : (
                            <>
                              <div className="flex items-end gap-[3px] h-12">
                                {reportTrendPoints.map((point, idx) => {
                                  const maxTotal = Math.max(...reportTrendPoints.map((entry) => entry.total), 1);
                                  const pct = Math.max(8, Math.round((point.total / maxTotal) * 100));
                                  const isLast = idx === reportTrendPoints.length - 1;
                                  return (
                                    <div
                                      key={point.weekStart}
                                      className={cn("flex-1 rounded-sm", isLast ? "bg-[oklch(0.84_0.14_82)]" : "bg-[#1f1f25]")}
                                      style={{ height: `${pct}%` }}
                                      title={`${point.weekStart}: ${report.summary.currencyCode} ${point.total.toFixed(2)}`}
                                    />
                                  );
                                })}
                              </div>
                              <div className="flex justify-between mt-1.5 text-[11px] text-[#65656d] font-mono">
                                <span>{reportTrendPoints[0].weekStart}</span>
                                <span>{reportTrendPoints[reportTrendPoints.length - 1].weekStart}</span>
                              </div>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </Subsection>

                  <div className="px-4 sm:px-[18px] py-3 border-t border-[#222228] flex justify-end gap-2">
                    <Btn asChild>
                      <a href={timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "csv")} target="_blank" rel="noreferrer">
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                      </a>
                    </Btn>
                    <Btn variant="primary" asChild>
                      <a href={timeTrackingApi.weeklyReportExportUrl(targetId, reportWeek, "pdf")} target="_blank" rel="noreferrer">
                        <FileText className="w-3.5 h-3.5" />
                        Export PDF
                      </a>
                    </Btn>
                  </div>
                </Card>

                {/* Per-member breakdown */}
                {report && report.members.length > 0 && (
                  <Card>
                    <CardHead title="Per-member breakdown" sub="Hours, videos, and computed amount for this week." />
                    <div className="flex flex-col">
                      <div
                        className="grid items-center gap-3 px-4 sm:px-[18px] py-2.5 bg-[#17171b]"
                        style={{ gridTemplateColumns: "minmax(220px,1.3fr) 110px 110px 110px auto" }}
                      >
                        {["Member", "Hours", "Sessions", "Ratio", "Suggested"].map((h, i) => (
                          <div
                            key={i}
                            className={cn(
                              "text-[11px] uppercase tracking-[0.06em] text-[#65656d] font-semibold",
                              i === 4 && "text-right",
                            )}
                          >
                            {h}
                          </div>
                        ))}
                      </div>
                      {report.members.map((m) => {
                        const ratio = m.payoutRatio || 0;
                        const ratioColor =
                          ratio >= 1
                            ? "text-[oklch(0.82_0.12_150)]"
                            : "text-[oklch(0.88_0.12_80)]";
                        return (
                          <div
                            key={m.userId}
                            className="grid items-center gap-3 px-4 sm:px-[18px] py-3 border-t border-[#222228]"
                            style={{ gridTemplateColumns: "minmax(220px,1.3fr) 110px 110px 110px auto" }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar seed={m.name || m.email || m.userId} />
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-medium">{m.name}</div>
                                <div className="text-[11.5px] text-[#65656d] truncate">{m.email}</div>
                              </div>
                            </div>
                            <div className="font-mono tabular-nums">{m.compensatedHours.toFixed(2)}</div>
                            <div className="font-mono tabular-nums">{m.sessionsApproved}</div>
                            <div className={cn("font-mono tabular-nums", ratioColor)}>{ratio.toFixed(2)}</div>
                            <div className="font-mono tabular-nums text-right font-semibold">
                              {m.currencyCode} {(m.probablePayout || 0).toFixed(2)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                )}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
