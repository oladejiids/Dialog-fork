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
  blocker: string;
  blockerDescription?: string;
  waitingOnMemberId?: string;
  meetingLink?: string;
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
  sessionNumber: number;
  localDate: string;
  tasks?: SessionTask[];
  updates?: SessionUpdate[];
  reflection?: SessionReflection;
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
      stats: DayStats;
      sessions: Session[];
      pendingReflections: Session[];
    }>(`/me/day-stats?date=${date}`),

  startSession: (data: {
    localDate: string;
    locationName?: string;
    lat?: number;
    lng?: number;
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

  getTeamActivity: (
    teamId: string,
    period: "day" | "week" | "month" = "day",
    date: string,
  ) =>
    apiRequest<any>(`/teams/${teamId}/activity?period=${period}&date=${date}`),

  getUserActivity: (userId: string, date: string) =>
    apiRequest<Session[]>(`/users/${userId}/activity?date=${date}`),

  wipeDayActivity: (date: string) =>
    apiRequest<void>(`/me/day-activity?date=${date}`, {
      method: "DELETE",
    }),

  getTeamTrackingLatest: () =>
    apiRequest<{
      year: number;
      month: number;
      users: {
        userId: string;
        name: string;
        avatarUrl: string;
        status: "active" | "paused" | "offline";
        lastActiveAt?: string;
        monthlyStats: Record<
          number,
          {
            totalWorkedSec: number;
            sessions: number;
            uploads: number;
            views: number;
            gmTime?: string;
            endOfDayAt?: string;
          }
        >;
      }[];
    }>("/me/team-tracking"),
};
