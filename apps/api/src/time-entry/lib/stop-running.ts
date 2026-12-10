import { and, eq } from "drizzle-orm";
import type { getDatabase } from "../../database/connection";
import {
  projectTable,
  timeEntryTable,
  workspaceTable,
} from "../../database/schema";

export type TimeEntry = typeof timeEntryTable.$inferSelect;

type Db = ReturnType<typeof getDatabase>;
/** The handle a `db.transaction` callback receives. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Whole seconds from start to end, computed here and never by a client. */
export function wholeSecondsBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
}

/**
 * Stop the user's running entry, if any, at `now`. Shared by stopTimer and by
 * startTimer (which stops the previous timer in the same transaction).
 *
 * A duration longer than the workspace's plausible day is flagged for review
 * and held out of billable value. It is not capped: the entry is real and
 * only its length is suspect, so a person decides what it should be.
 */
export async function stopRunningEntry(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<TimeEntry | null> {
  const [running] = await tx
    .select({
      entry: timeEntryTable,
      plausibleDaySeconds: workspaceTable.plausibleDaySeconds,
    })
    .from(timeEntryTable)
    .innerJoin(projectTable, eq(projectTable.id, timeEntryTable.projectId))
    .innerJoin(workspaceTable, eq(workspaceTable.id, projectTable.workspaceId))
    .where(
      and(eq(timeEntryTable.userId, userId), eq(timeEntryTable.isActive, true)),
    )
    .limit(1)
    .for("update", { of: timeEntryTable });
  if (!running) return null;

  const { entry, plausibleDaySeconds } = running;
  const endTime = now > entry.startTime ? now : entry.startTime;
  const durationSeconds = wholeSecondsBetween(entry.startTime, endTime);
  const implausible = durationSeconds > plausibleDaySeconds;

  const [stopped] = await tx
    .update(timeEntryTable)
    .set({
      endTime,
      durationSeconds,
      isActive: false,
      ...(implausible ? { needsReview: true, isBillable: false } : {}),
      updatedAt: new Date(),
    })
    .where(eq(timeEntryTable.id, entry.id))
    .returning();
  return stopped ?? null;
}
