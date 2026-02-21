import type {
  TeamMember,
  Meeting,
  OrgPulseStats,
  ReflectionDay,
  BroadcastMessage,
  TaskItem,
  LiveActivity,
} from "./types";

// Helper to create dates relative to now
function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
}
function minutesAgo(m: number): string {
  return new Date(Date.now() - m * 60 * 1000).toISOString();
}
function hoursFromNow(h: number): string {
  return new Date(Date.now() + h * 60 * 60 * 1000).toISOString();
}
function minutesFromNow(m: number): string {
  return new Date(Date.now() + m * 60 * 1000).toISOString();
}
function daysAgo(d: number): string {
  return new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();
}
function daysFromNow(d: number): string {
  return new Date(Date.now() + d * 24 * 60 * 60 * 1000).toISOString();
}

export const mockMembers: TeamMember[] = [
  {
    id: "1",
    name: "Gaurav",
    avatarUrl: "",
    location: "Nagpur, India",
    localTime: "4:58 PM",
    isOnline: true,
    latitude: 21.15,
    longitude: 79.09,
    sessionName: "7h 15m / 3",
    totalWorkedSec: 26100,
    sessions: 3,
  },
  {
    id: "2",
    name: "Luigi",
    avatarUrl: "",
    location: "Milan, Italy",
    localTime: "12:28 PM",
    isOnline: true,
    latitude: 45.46,
    longitude: 9.19,
    totalWorkedSec: 14400,
    sessions: 2,
  },
  {
    id: "3",
    name: "Francis",
    avatarUrl: "",
    location: "Lisbon, Portugal",
    localTime: "11:28 AM",
    isOnline: true,
    latitude: 38.72,
    longitude: -9.14,
    totalWorkedSec: 10800,
    sessions: 1,
  },
  {
    id: "4",
    name: "David",
    avatarUrl: "",
    location: "New York, USA",
    localTime: "6:28 AM",
    isOnline: true,
    latitude: 40.71,
    longitude: -74.01,
    totalWorkedSec: 3600,
    sessions: 1,
  },
  {
    id: "5",
    name: "Ella",
    avatarUrl: "",
    location: "London, UK",
    localTime: "11:28 AM",
    isOnline: true,
    latitude: 51.51,
    longitude: -0.13,
    totalWorkedSec: 18000,
    sessions: 2,
  },
  {
    id: "6",
    name: "Mike",
    avatarUrl: "",
    location: "San Francisco, USA",
    localTime: "3:28 AM",
    isOnline: false,
    latitude: 37.77,
    longitude: -122.42,
    totalWorkedSec: 0,
    sessions: 0,
  },
  {
    id: "7",
    name: "Sejal",
    avatarUrl: "",
    location: "Mumbai, India",
    localTime: "4:58 PM",
    isOnline: true,
    latitude: 19.08,
    longitude: 72.88,
    totalWorkedSec: 21600,
    sessions: 3,
  },
  {
    id: "8",
    name: "Leo",
    avatarUrl: "",
    location: "Berlin, Germany",
    localTime: "12:28 PM",
    isOnline: true,
    latitude: 52.52,
    longitude: 13.41,
    totalWorkedSec: 16200,
    sessions: 2,
  },
  {
    id: "9",
    name: "Nina",
    avatarUrl: "",
    location: "Tokyo, Japan",
    localTime: "8:58 PM",
    isOnline: true,
    latitude: 35.68,
    longitude: 139.69,
    totalWorkedSec: 28800,
    sessions: 4,
  },
  {
    id: "10",
    name: "Lucas",
    avatarUrl: "",
    location: "São Paulo, Brazil",
    localTime: "8:28 AM",
    isOnline: true,
    latitude: -23.55,
    longitude: -46.63,
    totalWorkedSec: 7200,
    sessions: 1,
  },
  {
    id: "11",
    name: "Arjun",
    avatarUrl: "",
    location: "Nagpur, India",
    localTime: "4:58 PM",
    isOnline: true,
    latitude: 21.15,
    longitude: 79.09,
    totalWorkedSec: 19800,
    sessions: 2,
  },
  {
    id: "12",
    name: "Maria",
    avatarUrl: "",
    location: "Madrid, Spain",
    localTime: "12:28 PM",
    isOnline: true,
    latitude: 40.42,
    longitude: -3.7,
    totalWorkedSec: 12600,
    sessions: 2,
  },
];

export const mockMeetings: Meeting[] = [
  {
    id: "m1",
    title: "Design Sync",
    scheduledAt: minutesAgo(18),
    endTime: hoursFromNow(1),
    participants: [
      { id: "1", name: "Gaurav" },
      { id: "3", name: "Francis" },
      { id: "5", name: "Ella" },
      { id: "8", name: "Leo" },
      { id: "12", name: "Maria" },
      { id: "9", name: "Nina" },
    ],
    isActive: true,
    meetingCode: "design-sync-001",
  },
  {
    id: "m2",
    title: "Sync with dialog team",
    scheduledAt: daysFromNow(1),
    endTime: new Date(
      new Date(daysFromNow(1)).getTime() + 60 * 60 * 1000,
    ).toISOString(),
    timezone: "UTC+2",
    participants: [
      { id: "2", name: "Luigi" },
      { id: "4", name: "David" },
      { id: "8", name: "Leo" },
      { id: "1", name: "Gaurav" },
    ],
    isActive: false,
    meetingCode: "dialog-sync-002",
  },
  {
    id: "m3",
    title: "Product review",
    scheduledAt: daysFromNow(2),
    participants: [
      { id: "1", name: "Gaurav" },
      { id: "2", name: "Luigi" },
      { id: "3", name: "Francis" },
      { id: "4", name: "David" },
      { id: "5", name: "Ella" },
      { id: "8", name: "Leo" },
    ],
    isActive: true,
    meetingCode: "product-review-003",
  },
  {
    id: "m4",
    title: "Sprint planning",
    scheduledAt: daysFromNow(3),
    participants: [
      { id: "1", name: "Gaurav" },
      { id: "7", name: "Sejal" },
    ],
    isActive: false,
    meetingCode: "sprint-plan-004",
  },
  {
    id: "m5",
    title: "Engineering standup",
    scheduledAt: daysFromNow(4),
    participants: [
      { id: "4", name: "David" },
      { id: "6", name: "Mike" },
      { id: "10", name: "Lucas" },
    ],
    isActive: false,
    meetingCode: "standup-005",
  },
  {
    id: "m6",
    title: "Weekly all-hands",
    scheduledAt: daysFromNow(5),
    participants: [
      { id: "1", name: "Gaurav" },
      { id: "2", name: "Luigi" },
      { id: "3", name: "Francis" },
      { id: "4", name: "David" },
      { id: "5", name: "Ella" },
      { id: "6", name: "Mike" },
      { id: "7", name: "Sejal" },
      { id: "8", name: "Leo" },
    ],
    isActive: false,
    meetingCode: "all-hands-006",
  },
];

export const mockPulseStats: OrgPulseStats = {
  tasksCreated: 8,
  tasksCompleted: 2,
  activeMeetings: 1,
};

// Generate reflection days for the past 28 days
function generateReflectionDays(): ReflectionDay[] {
  const days: ReflectionDay[] = [];
  const people = [
    { id: "1", name: "Gaurav" },
    { id: "2", name: "Luigi" },
    { id: "3", name: "Francis" },
    { id: "6", name: "Mike" },
    { id: "7", name: "Sejal" },
    { id: "8", name: "Leo" },
    { id: "9", name: "Nina" },
  ];

  for (let i = 27; i >= 0; i--) {
    const date = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const dateStr = date.toISOString().split("T")[0];
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;

    // Random reflections (fewer on weekends, none on some days)
    const rand = Math.random();
    let count: number;
    if (isWeekend) {
      count = rand < 0.6 ? 0 : rand < 0.9 ? 1 : 2;
    } else {
      count = rand < 0.15 ? 0 : rand < 0.4 ? 2 : rand < 0.7 ? 3 : 4;
    }

    const shuffled = [...people].sort(() => Math.random() - 0.5);
    const reflections = shuffled.slice(0, count).map((p) => ({
      id: `ref-${dateStr}-${p.id}`,
      userId: p.id,
      userName: p.name,
      date: dateStr,
    }));

    days.push({ date: dateStr, reflections });
  }

  return days;
}

export const mockReflectionDays: ReflectionDay[] = generateReflectionDays();

export const mockMessages: BroadcastMessage[] = [
  {
    id: "msg1",
    authorId: "2",
    authorName: "Luigi",
    content: "We'll ship onboarding v2 on Friday.",
    type: "Decision",
    createdAt: minutesAgo(12),
    relatedItem: "GW- update 14th",
    relatedItemIcon: "\uD83C\uDFA5",
    replyCount: 0,
  },
  {
    id: "msg2",
    authorId: "1",
    authorName: "Gaurav",
    content:
      "This sounds interesting, can you elaborate on the specifications.",
    type: "Idea",
    createdAt: hoursAgo(1),
    relatedItem: "API Migration",
    relatedItemIcon: "\u21A9\uFE0F",
    replyCount: 0,
  },
  {
    id: "msg3",
    authorId: "3",
    authorName: "Francis",
    content:
      "This sounds interesting, can you elaborate on the specifications.",
    type: "Request",
    createdAt: hoursAgo(1),
    relatedItem: "Broadcast",
    relatedItemIcon: "\uD83D\uDCE2",
    replyCount: 2,
    replies: [
      {
        id: "reply1",
        authorId: "2",
        authorName: "Luigi",
        content:
          "The calendar feature is designed with user-friendliness in mind! It includes customizable views reminders, and integration with other apps. Its standout feature is the ability to sync across devices, ensuring you never miss an important date.",
        createdAt: minutesAgo(34),
        isOnline: true,
      },
      {
        id: "reply2",
        authorId: "3",
        authorName: "Francis",
        content:
          "Enjoy a user-friendly calendar that syncs across devices and keeps you organized with customizable views and reminders!",
        createdAt: minutesAgo(24),
      },
    ],
  },
  {
    id: "msg4",
    authorId: "3",
    authorName: "Francis",
    content:
      "The calendar feature sounds interesting! I'd love to know more about its standout features. Could you dive into the specifications, dimensions, and what makes it unique?",
    type: "Question",
    createdAt: hoursAgo(1),
    relatedItem: "Design Syn- 2026-01-14",
    relatedItemIcon: "\uD83D\uDCC5",
    replyCount: 2,
    replies: [
      {
        id: "reply3",
        authorId: "2",
        authorName: "Luigi",
        content:
          "The calendar feature is designed with user-friendliness in mind! It includes customizable views reminders, and integration with other apps. Its standout feature is the ability to sync across devices, ensuring you never miss an important date.",
        createdAt: minutesAgo(34),
        isOnline: true,
      },
      {
        id: "reply4",
        authorId: "3",
        authorName: "Francis",
        content:
          "Enjoy a user-friendly calendar that syncs across devices and keeps you organized with customizable views and reminders!",
        createdAt: minutesAgo(24),
      },
    ],
  },
  {
    id: "msg5",
    authorId: "3",
    authorName: "Francis",
    content:
      "This sounds interesting, can you elaborate on the specifications.",
    type: "Decision",
    createdAt: hoursAgo(1),
    relatedItem: "Broadcast",
    relatedItemIcon: "\uD83D\uDCE2",
    replyCount: 2,
    isClosed: true,
  },
];

export const mockTasks: TaskItem[] = [
  {
    id: "t1",
    title: "Build a Targeted LP Relationship Pipeline",
    description:
      "Access to LP databases, event curation, or intro brokers from the Ascents network.",
    dueDate: daysFromNow(1),
    projectSlug: "compass",
    projectName: "Compass",
    taskNumber: 42,
  },
  {
    id: "t2",
    title: "Review API migration document",
    description: "Review and provide feedback on the API migration strategy.",
    dueDate: daysFromNow(3),
    projectSlug: "compass",
    projectName: "Compass",
    taskNumber: 43,
  },
  {
    id: "t3",
    title: "Update onboarding flow wireframes",
    dueDate: daysFromNow(5),
    projectSlug: "booking",
    projectName: "Booking",
    taskNumber: 15,
  },
];

export const mockActivities: LiveActivity[] = [
  {
    id: "a1",
    userId: "1",
    userName: "Gaurav",
    action: "uploaded task flow-",
    detail: "GW 2 Jan",
    createdAt: minutesAgo(2),
  },
  {
    id: "a2",
    userId: "4",
    userName: "David",
    action: "scheduled call with leo",
    createdAt: minutesAgo(24),
  },
  {
    id: "a3",
    userId: "2",
    userName: "Luigi",
    action: "had a meeting with Mike",
    createdAt: hoursAgo(1),
  },
  {
    id: "a4",
    userId: "5",
    userName: "Ella",
    action: 'joined new company "Aviato"',
    createdAt: hoursAgo(3),
  },
  {
    id: "a5",
    userId: "10",
    userName: "Lucas",
    action: "intended to work on Authentication flows",
    createdAt: hoursAgo(5),
  },
  {
    id: "a6",
    userId: "9",
    userName: "Nina",
    action: "reviewed safeSAFE terms",
    createdAt: hoursAgo(6),
  },
  {
    id: "a7",
    userId: "8",
    userName: "Leo",
    action: "created a new task",
    detail: "API v2 migration plan",
    createdAt: hoursAgo(8),
  },
  {
    id: "a8",
    userId: "7",
    userName: "Sejal",
    action: "completed standup recording",
    createdAt: hoursAgo(10),
  },
  {
    id: "a9",
    userId: "12",
    userName: "Maria",
    action: "uploaded design assets for",
    detail: "Onboarding v2",
    createdAt: hoursAgo(11),
  },
  {
    id: "a10",
    userId: "11",
    userName: "Arjun",
    action: "started a new session",
    createdAt: hoursAgo(12),
  },
  {
    id: "a11",
    userId: "3",
    userName: "Francis",
    action: "shared a recording with the team",
    detail: "Sprint Retro",
    createdAt: hoursAgo(14),
  },
  {
    id: "a12",
    userId: "1",
    userName: "Gaurav",
    action: "closed task",
    detail: "Fix sidebar layout bug",
    createdAt: hoursAgo(16),
  },
  {
    id: "a13",
    userId: "5",
    userName: "Ella",
    action: "commented on",
    detail: "Q1 Roadmap doc",
    createdAt: hoursAgo(18),
  },
  {
    id: "a14",
    userId: "4",
    userName: "David",
    action: "ended his day after 6h 45m",
    createdAt: hoursAgo(20),
  },
  {
    id: "a15",
    userId: "9",
    userName: "Nina",
    action: "scheduled a meeting",
    detail: "Design Review - Friday",
    createdAt: hoursAgo(22),
  },
  {
    id: "a16",
    userId: "2",
    userName: "Luigi",
    action: "uploaded a video update",
    detail: "Weekly check-in",
    createdAt: hoursAgo(23),
  },
];

export const mockProjects = [
  { slug: "compass", name: "Compass" },
  { slug: "booking", name: "Booking" },
  { slug: "crypto", name: "Crypto" },
  { slug: "daily-updates", name: "Daily Updates" },
];
