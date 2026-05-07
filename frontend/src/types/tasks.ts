import type { LinkPreview } from "./link-previews";

export type ApiTaskAssignee = {
  taskId?: number;
  userId: string;
  userName: string;
  userEmail: string;
  assignedAt: string;
};

export type MeetingTaskSource = {
  type: "meeting";
  meetingCode: string;
  meetingTitle: string;
  meetingTimestamp?: string | null;
};

export type ChatTaskSource = {
  type: "chat";
  chatArea: "call_chat" | "broadcast_thread" | "video_comments" | string;
  scope: "thread" | "message";
  contextId: string;
  contextTitle: string;
  itemId?: string;
  preview?: string;
  capturedAt?: string | null;
};

export type TaskSource = MeetingTaskSource | ChatTaskSource;

export type TasksPageCreateFromMeetingState = MeetingTaskSource & {
  projectSlug?: string;
};

export type TasksPageLocationState = {
  createFromMeeting?: TasksPageCreateFromMeetingState;
};

export type ApiTask = {
  id: number;
  teamId: string;
  projectSlug: string;
  subproject?: string | null;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  progress: number;
  tags?: string[];
  dueDate?: string | null;
  dependencies?: number[];
  dependencyTasks?: ApiTask[];
  parentTaskId?: number | null;
  parentNumber?: number | null;
  assignees: ApiTaskAssignee[];
  createdBy: string;
  createdByName: string;
  permalink: string;
  source?: TaskSource | null;
  // Accountability Dashboard scoring (1–5 each, populated when a manager
  // has reviewed the task). Drives the Quality + Impact components of the
  // Staff Scorecards.
  qualityScore?: number | null;
  impactScore?: number | null;
  scoredById?: string | null;
  scoredAt?: string | null;
  createdAt: string;
  updatedAt: string;
  children?: ApiTask[];
};

export type ApiTaskListResponse = {
  items: ApiTask[];
  total: number;
  limit: number;
  offset: number;
};

export type ProjectMember = {
  userId: string;
  name?: string;
  userName?: string;
  email?: string;
  userEmail?: string;
  role: string;
  avatarUrl?: string;
};

export type ProjectOption = {
  slug: string;
  name: string;
};

export interface TaskActivity {
  id: string;
  type:
    | "task_created"
    | "state_changed"
    | "title_updated"
    | "description_updated"
    | "priority_updated"
    | "assignee_added"
    | "assignee_removed"
    | "comment_added"
    | "tag_added"
    | "tag_removed"
    | "due_date_updated"
    | "parent_changed"
    | "dependency_added"
    | "dependency_removed"
    | "progress_updated";
  userId: string;
  userName: string;
  userAvatar?: string;
  oldValue?: string;
  newValue?: string;
  commentBody?: string;
  linkPreviews?: LinkPreview[];
  createdAt: string;
}

export type TaskAssigneeView = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  initials: string;
};

export type TaskView = {
  id: number;
  key: string;
  displayId: string;
  projectSlug: string;
  projectName: string;
  number: number;
  title: string;
  description: string;
  state: string;
  stateSlug: string;
  progress: number;
  priority: string;
  label: string;
  otherTags: string[];
  assigneeIds: string[];
  assignees: TaskAssigneeView[];
  dueDate: string | null;
  dependencies: number[];
  dependencyTasks: TaskView[];
  updatedAt: string;
  source: TaskSource | null;
  raw: ApiTask;
  parentTaskId: number | null;
  children: TaskView[];
  hasChildren: boolean;
  depth: number;
  activities?: TaskActivity[];
};

export type ProjectGroup = {
  slug: string;
  name: string;
  tasks: TaskView[];
  total: number;
  active: number;
  completed: number;
  blocked: number;
  averageProgress: number;
  progressMode?: "milestone" | "average";
  completedRequired?: number;
  totalRequired?: number;
  milestones?: ProjectMilestoneSummary[];
  verticalStates?: ProjectVerticalStateCard[];
};

export type TaskFormState = {
  projectSlug: string;
  subproject: string;
  title: string;
  description: string;
  state: string;
  priority: string;
  label: string;
  progress: number;
  assignees: string[];
  otherTags: string[];
  parentTaskNumber: number | null;
  dueDate: string | null;
  dependencies: number[];
  subTasks: LocalSubTask[];
};

export type LocalSubTask = {
  title: string;
  description: string;
  priority: string;
  label: string;
  assignees: string[];
};

export type MilestoneTask = {
  taskId: number;
  taskNumber: number;
  title: string;
  state: string;
};

export type ProjectMilestoneSummary = {
  id: number;
  name: string;
  description: string;
  orderIndex: number;
  requiredTasks: MilestoneTask[];
  totalRequired: number;
  completedRequired: number;
  isCompleted: boolean;
  progressPercent: number;
};

export type ProjectWorkstream = {
  id: number;
  name: string;
  orderIndex: number;
};

export type ProjectVerticalStateCard = {
  id: number;
  vertical: string;
  effectiveState: "On Track" | "At Risk" | "Blocked" | "Done" | string;
  derivedState: string;
  confirmedState?: string | null;
  nextAction?: string;
  ownerUserId?: string;
  blockerNote?: string;
  lastConfirmedAt?: string | null;
  lastConfirmedBy?: string | null;
  lastDerivedAt?: string | null;
  derivedTaskNumber?: number | null;
  derivedTaskTitle?: string | null;
  derivedOwnerUserId?: string | null;
};

export type ProjectVerticalStateHistoryEntry = {
  id: number;
  projectSlug: string;
  vertical: string;
  source: "auto" | "manual" | string;
  oldState?: string | null;
  newState: string;
  nextTaskNumber?: number | null;
  note?: string | null;
  actorUserId?: string | null;
  createdAt: string;
};

export type ProjectProgressSnapshot = {
  projectSlug: string;
  progressMode: "milestone" | "average";
  overallProgressPercent: number;
  completedRequired: number;
  totalRequired: number;
  milestones: ProjectMilestoneSummary[];
  workstreams?: ProjectWorkstream[];
  verticalStates: ProjectVerticalStateCard[];
};
