import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { timeEntryTable, workspaceTable } from "../../database/schema";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { loadEntryContext } from "../lib/entry-context";
import { resolveRate } from "../lib/resolve-rate";
import type { TimeEntry } from "../lib/stop-running";
import { localMidnight } from "../lib/workspace-day";

export type LogTimeInput = {
  userId: string;
  projectId: string;
  taskId?: string;
  durationSeconds: number;
  /** `YYYY-MM-DD`, a calendar day in the workspace's timezone. */
  on: string;
  description?: string;
  isBillable?: boolean;
};

const MAX_DURATION_SECONDS = 24 * 3600;
const HALF_DAY_MS = 12 * 3_600_000;

function invalid(field: string, message: string): never {
  throw new ValidationError(message, undefined, [{ field, message }]);
}

/** A real calendar day: round-trips through Date, so 2026-02-31 fails. */
function isRealDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === mo - 1 &&
    t.getUTCDate() === d
  );
}

/**
 * Record time after the fact. The entry sits at local noon of `on` in the
 * workspace's timezone (always inside that day, whatever DST did around
 * midnight) and ends `durationSeconds` later. Rates are stamped at that
 * instant, once, like the timer.
 *
 * Billable defaults to "the project has an engagement". Internal work cannot
 * be marked billable: there is no client to bill.
 */
async function logTime(input: LogTimeInput): Promise<TimeEntry> {
  const { durationSeconds } = input;
  if (
    !Number.isInteger(durationSeconds) ||
    durationSeconds <= 0 ||
    durationSeconds > MAX_DURATION_SECONDS
  ) {
    invalid(
      "durationSeconds",
      "Enter a duration of more than zero and at most 24 hours.",
    );
  }
  if (!isRealDay(input.on)) {
    invalid("on", "Enter a real calendar date as YYYY-MM-DD.");
  }

  const { project, role } = await loadEntryContext(input);

  const hasEngagement = project.engagementId !== null;
  if (input.isBillable === true && !hasEngagement) {
    invalid(
      "isBillable",
      "This project has no engagement, so there is no client to bill. Time on it cannot be billable.",
    );
  }

  const db = getDatabase();
  const [workspace] = await db
    .select({ timezone: workspaceTable.timezone })
    .from(workspaceTable)
    .where(eq(workspaceTable.id, project.workspaceId))
    .limit(1);
  if (!workspace) throw new NotFoundError("Workspace");

  const startTime = new Date(
    localMidnight(input.on, workspace.timezone).getTime() + HALF_DAY_MS,
  );
  const endTime = new Date(startTime.getTime() + durationSeconds * 1000);

  const rate = await resolveRate({
    workspaceId: project.workspaceId,
    engagementId: project.engagementId,
    userId: input.userId,
    role,
    at: startTime,
  });

  const [entry] = await db
    .insert(timeEntryTable)
    .values({
      projectId: project.id,
      taskId: input.taskId ?? null,
      userId: input.userId,
      description: input.description ?? null,
      startTime,
      endTime,
      durationSeconds,
      isActive: false,
      isBillable: input.isBillable ?? hasEngagement,
      billRate: rate.billRate,
      costRate: rate.costRate,
      source: "manual",
    })
    .returning();
  if (!entry) throw new Error("time entry insert returned no row");
  return entry;
}

export default logTime;
