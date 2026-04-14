import type { LinkPreview } from "@/types/link-previews";

export type TeamMember = {
  id: string;
  name: string;
  avatarUrl?: string;
  location?: string;
  localTime?: string;
  isOnline?: boolean;
  latitude?: number;
  longitude?: number;
  sessionName?: string;
  totalWorkedSec?: number;
  sessions?: number;
};

export type MeetingParticipant = {
  id: string;
  name: string;
  avatarUrl?: string;
  location?: string;
};

export type Meeting = {
  id: string;
  title: string;
  scheduledAt: string;
  endTime?: string;
  timezone?: string;
  participants: MeetingParticipant[];
  isActive?: boolean;
  meetingCode?: string;
};

export type OrgPulseStats = {
  tasksCreated: number;
  tasksCompleted: number;
  activeMeetings: number;
};

export type Reflection = {
  id: string;
  userId: string;
  userName: string;
  avatarUrl?: string;
  date: string;
};

export type ReflectionDay = {
  date: string;
  reflections: Reflection[];
};

export type BroadcastMessageType = "Decision" | "Request" | "Idea" | "Question";

export type BroadcastReply = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
  linkPreviews?: LinkPreview[];
  createdAt: string;
  isOnline?: boolean;
};

export type BroadcastMessage = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
  linkPreviews?: LinkPreview[];
  type: BroadcastMessageType;
  createdAt: string;
  relatedItem?: string;
  relatedItemIcon?: string;
  replyCount: number;
  isClosed?: boolean;
  replies?: BroadcastReply[];
};

export type TaskItem = {
  id: string;
  title: string;
  description?: string;
  dueDate?: string;
  projectSlug?: string;
  projectName?: string;
  assigneeId?: string;
  assigneeIds?: string[];
  assigneeName?: string;
  assigneeAvatarUrl?: string;
  status?: string;
  taskNumber?: number;
};

export type LiveActivity = {
  id: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string;
  action: string;
  detail?: string;
  createdAt: string;
  relatedItemUrl?: string;
};
