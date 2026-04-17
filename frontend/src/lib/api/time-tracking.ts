import { apiRequest } from "../api";

export interface DayStats {
  id: number;
  userId: string;
  localDate: string;
  goodMorningAt: string;
  endOfDayAt?: string;
  totalSessions: number;
  totalWorkedSeconds: number;
}

export interface SessionTask {
  id: number;
  sessionId: string;
  taskId: number;
  projectSlug: string;
  taskNumber: number;
  taskTitle?: string;
  progress: number;
  state?: string;
  durationSeconds: number;
  userName?: string;
}

export interface SessionUpdate {
  id: number;
  sessionId: string;
  updateType: "text" | "audio" | "video";
  content: string;
  videoId?: string;
  createdAt: string;
}

export interface SessionReflection {
  sessionId: string;
  videoId?: string;
  audioUrl?: string;
  textSummary?: string;
  collaborators?: any;
  collaboratorDetails?: {
    id: string;
    name: string;
    avatarUrl?: string;
  }[];
  waitingOnMemberDetails?: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  blocker: string;
  blockerDescription?: string;
  waitingOnMemberId?: string;
  meetingLink?: string;
  reviewStatus?: SessionReviewStatus;
  reviewedById?: string;
  reviewedAt?: string;
  hardBlock?: boolean;
}

export type SessionReviewStatus =
  | "pending"
  | "approved"
  | "changes_requested"
  | "discussion_required";

export type TeamWorkMode = "part_time" | "full_time";
export type TeamManageRole = "member" | "admin";

export interface TeamMember {
  userId: string;
  email: string;
  name: string;
  role: string;
  avatarUrl?: string;
  videoCount: number;
  lastSeenAt?: string;
  workMode?: TeamWorkMode;
}

export interface ReflectionReviewQueueItem {
  sessionId: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string;
  localDate: string;
  sessionNumber: number;
  startTime: string;
  endTime?: string;
  totalDurationSeconds: number;
  videoId?: string;
  reviewStatus: SessionReviewStatus;
  hardBlock: boolean;
}

export interface ReflectionReviewQueueResponse {
  items: ReflectionReviewQueueItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface TeamCompensationMember {
  userId: string;
  name: string;
  email: string;
  role: string;
  workMode?: TeamWorkMode;
  status: "eligible" | "excluded_work_mode_unset";
  targetHours?: number;
  approvedHours?: number;
  payoutRatio?: number;
}

export interface TeamWeeklyCompensation {
  teamId: string;
  weekStart: string;
  weekEnd: string;
  members: TeamCompensationMember[];
  summary: {
    eligibleUsers: number;
    excludedUsers: number;
    totalTargetHours: number;
    totalApprovedHours: number;
  };
}

export interface Session {
  id: string;
  userId: string;
  teamId: string;
  startTime: string;
  lastActiveAt: string;
  endTime?: string;
  pausedAt?: string;
  totalDurationSeconds: number;
  status: "active" | "paused" | "ended";
  locationName?: string;
  locationLat?: number;
  locationLng?: number;
  timezone?: string;
  sessionNumber: number;
  localDate: string;
  tasks?: SessionTask[];
  updates?: SessionUpdate[];
  reflection?: SessionReflection;
}

// Types for getUserTrackingLatest
export interface UserTrackingMonthlyStats {
  totalWorkedSec: number;
  sessions: number;
  uploads: number;
  views: number;
  gmTime?: string;
  endOfDayAt?: string;
}

export interface UserTrackingUser {
  userId: string;
  name: string;
  avatarUrl: string;
  status: "active" | "paused" | "offline";
  inMeeting: boolean;
  lastActiveAt?: string;
  monthlyStats: Record<number, UserTrackingMonthlyStats>;
}

export interface UserTrackingLatest {
  year: number;
  month: number;
  users: UserTrackingUser[];
}

// Types for getUserStats
export interface UserStatsToday {
  totalSeconds: number;
  sessions: number;
  target: number;
}

export interface UserStatsPeriod {
  totalSeconds: number;
  lastWeekSeconds?: number;
  lastMonthSeconds?: number;
  vsLastWeek?: number;
  vsLastMonth?: number;
}

export interface UserStatsAllTime {
  totalSeconds: number;
}

export interface UserStats {
  today: UserStatsToday;
  thisWeek: {
    totalSeconds: number;
    lastWeekSeconds: number;
    vsLastWeek: number;
  };
  thisMonth: {
    totalSeconds: number;
    lastMonthSeconds: number;
    vsLastMonth: number;
  };
  allTime: UserStatsAllTime;
}

export interface UserReflectionDay {
  localDate: string;
  reflectionCount: number;
  sessionCount: number;
  latestSessionStart?: string;
}

export const timeTrackingApi = {
  startDay: (localDate: string) =>
    apiRequest<DayStats>("/me/start-day", {
      method: "POST",
      body: JSON.stringify({ localDate }),
    }),

  endDay: (localDate: string) =>
    apiRequest<DayStats>("/me/end-day", {
      method: "POST",
      body: JSON.stringify({ localDate }),
    }),

  getDayStats: (date: string) =>
    apiRequest<{
      stats: DayStats | null;
      sessions: Session[];
      pendingReflections: Session[];
    }>(`/me/day-stats?date=${date}`),

  startSession: (data: {
    localDate: string;
    locationName?: string;
    lat?: number;
    lng?: number;
    timezone?: string;
    taskId?: number;
    projectSlug?: string;
    taskNumber?: number;
  }) =>
    apiRequest<Session>("/sessions/start", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  pauseSession: (sessionId: string) =>
    apiRequest<Session>(`/sessions/${sessionId}/pause`, {
      method: "POST",
    }),

  resumeSession: (sessionId: string) =>
    apiRequest<Session>(`/sessions/${sessionId}/resume`, {
      method: "POST",
    }),

  updateSession: (
    sessionId: string,
    data: {
      updateType: string;
      content?: string;
      videoId?: string;
      progress?: number;
      state?: string;
      sessionTaskID?: number;
      newTaskID?: number;
      removeSessionTaskID?: number;
      projectSlug?: string;
      taskNumber?: number;
    },
  ) =>
    apiRequest<void>(`/sessions/${sessionId}/update`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  endSession: (sessionId: string) =>
    apiRequest<Session>(`/sessions/${sessionId}/end`, {
      method: "POST",
    }),

  reflectSession: (sessionId: string, data: Partial<SessionReflection>) =>
    apiRequest<SessionReflection>(`/sessions/${sessionId}/reflect`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  cancelPendingReflection: (sessionId: string) =>
    apiRequest<{ canceled: boolean; sessionId: string }>(
      `/sessions/${sessionId}/cancel-reflection`,
      {
        method: "POST",
      },
    ),

  reviewSession: (
    sessionId: string,
    data: { status: SessionReviewStatus; hardBlock?: boolean },
  ) =>
    apiRequest<SessionReflection>(`/sessions/${sessionId}/review`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateTeamMemberWorkMode: (
    teamId: string,
    userId: string,
    workMode?: TeamWorkMode,
  ) =>
    apiRequest(`/teams/${teamId}/members/${userId}/work-mode`, {
      method: "PATCH",
      body: JSON.stringify({ workMode }),
    }),

  updateTeamMemberRole: (
    teamId: string,
    userId: string,
    role: TeamManageRole,
  ) =>
    apiRequest<TeamMember>(`/teams/${teamId}/members/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  getTeamMembers: (teamId: string) =>
    apiRequest<TeamMember[]>(`/teams/${teamId}/members`),

  getReflectionReviewQueue: (
    teamId: string,
    params?: {
      scope?: "needs_review" | "all";
      limit?: number;
      offset?: number;
    },
  ) => {
    const scope = params?.scope ?? "needs_review";
    const limit = params?.limit ?? 50;
    const offset = params?.offset ?? 0;
    return apiRequest<ReflectionReviewQueueResponse>(
      `/teams/${teamId}/reflections/review-queue?scope=${scope}&limit=${limit}&offset=${offset}`,
    );
  },

  getWeeklyCompensation: (teamId: string, weekStart: string) =>
    apiRequest<TeamWeeklyCompensation>(
      `/teams/${teamId}/compensation/weekly?weekStart=${weekStart}`,
    ),

  getTeamActivity: (
    teamId: string,
    period: "day" | "week" | "month" = "day",
    date: string,
  ) =>
    apiRequest<any>(`/teams/${teamId}/activity?period=${period}&date=${date}`),

  getUserActivity: (userId: string, date: string) =>
    apiRequest<Session[]>(`/users/${userId}/activity?date=${date}`),

  getUserReflectionDays: (userId: string, limit = 180) =>
    apiRequest<{ days: UserReflectionDay[] }>(
      `/users/${userId}/reflection-days?limit=${limit}`,
    ),

  wipeDayActivity: (date: string) =>
    apiRequest<void>(`/me/day-activity?date=${date}`, {
      method: "DELETE",
    }),

  getUserTrackingLatest: () =>
    apiRequest<UserTrackingLatest>("/me/team-tracking"),

  getUserStats: (userId: string, date: string) =>
    apiRequest<UserStats>(`/users/${userId}/stats?date=${date}`),
};
