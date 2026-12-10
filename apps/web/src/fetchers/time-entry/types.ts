export type TimeEntryDto = {
  id: string;
  taskId: string | null;
  projectId: string;
  userId: string;
  description: string | null;
  startTime: string;
  endTime: string | null;
  durationSeconds: number;
  isActive: boolean;
  isBillable: boolean;
  billRate: number | null;
  /** Only present for callers who can manage clients. */
  costRate?: number | null;
  invoiceId: string | null;
  billedAt: string | null;
  source: string;
  approvalState: string;
  lockedAt: string | null;
  needsReview: boolean;
  createdAt: string;
  updatedAt: string | null;
};

export type TimeEntryWithProject = TimeEntryDto & {
  project: { id: string; name: string };
};

export type StartTimerInput = {
  projectId: string;
  taskId?: string;
  description?: string;
};

export type LogTimeInput = {
  projectId: string;
  taskId?: string;
  durationSeconds: number;
  /** Local calendar day, YYYY-MM-DD. */
  on: string;
  description?: string;
  isBillable?: boolean;
};

export type UnbilledGroupBy = "client" | "engagement" | "person";

export type UnbilledRow = {
  id: string;
  name: string;
  currency: string;
  seconds: number;
  unpricedSeconds: number;
  /** Minor units. */
  amount: number;
};

export type TimeEntryContext = {
  /** IANA zone that decides which calendar day an entry belongs to. */
  timezone: string;
  plausibleDaySeconds: number;
};
