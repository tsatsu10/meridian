import { isUniqueViolation } from "../../clients/lib/duplicate-name";
import { getDatabase } from "../../database/connection";
import { timeEntryTable } from "../../database/schema";
import { ConflictError } from "../../utils/errors";
import { loadEntryContext } from "../lib/entry-context";
import { resolveRate } from "../lib/resolve-rate";
import { stopRunningEntry, type TimeEntry } from "../lib/stop-running";

export type StartTimerInput = {
  userId: string;
  projectId: string;
  taskId?: string;
  description?: string;
};

/**
 * Start a timer for `userId` on `projectId`, stopping any timer they already
 * have running. Stop-then-start is one transaction, so a crash between the two
 * cannot leave two running; uniq_running_timer is the backstop, and a
 * concurrent start that trips it is a 409, never a second running timer.
 *
 * The rate is resolved once, here, and stamped on the entry. Nothing reads a
 * rate card again for this entry, so a later rate change leaves it alone.
 *
 * `options.now` is a test seam (an injectable clock). The HTTP route never
 * passes it: a client cannot choose when its timer started.
 */
async function startTimer(
  input: StartTimerInput,
  options: { now?: Date } = {},
): Promise<TimeEntry> {
  const now = options.now ?? new Date();
  const db = getDatabase();

  // Authorization and pricing read the same governing assignment, so the
  // role that allowed this timer is the role it is priced under.
  const { project, role } = await loadEntryContext(input);

  try {
    return await db.transaction(async (tx) => {
      await stopRunningEntry(tx, input.userId, now);

      const rate = await resolveRate(
        {
          workspaceId: project.workspaceId,
          engagementId: project.engagementId,
          userId: input.userId,
          role,
          at: now,
        },
        tx,
      );

      const [entry] = await tx
        .insert(timeEntryTable)
        .values({
          projectId: project.id,
          taskId: input.taskId ?? null,
          userId: input.userId,
          description: input.description ?? null,
          startTime: now,
          isActive: true,
          // Internal projects (no engagement) are never billable.
          isBillable: project.engagementId !== null,
          billRate: rate.billRate,
          costRate: rate.costRate,
          source: "timer",
        })
        .returning();
      if (!entry) throw new Error("time entry insert returned no row");
      return entry;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        "Another timer was started at the same moment. Refresh to see the one that is running.",
      );
    }
    throw err;
  }
}

export default startTimer;
