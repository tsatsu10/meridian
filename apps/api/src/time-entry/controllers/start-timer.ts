import { and, desc, eq } from "drizzle-orm";
import { isUniqueViolation } from "../../clients/lib/duplicate-name";
import { getDatabase } from "../../database/connection";
import {
  projectTable,
  roleAssignmentTable,
  taskTable,
  timeEntryTable,
  userTable,
} from "../../database/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors";
import { authorizeProject, TRACK_TIME } from "../lib/access";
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

  const [user] = await db
    .select({ email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, input.userId))
    .limit(1);
  if (!user) throw new NotFoundError("User");

  await authorizeProject(user.email, input.projectId, "Project", TRACK_TIME);

  const [project] = await db
    .select({
      id: projectTable.id,
      workspaceId: projectTable.workspaceId,
      engagementId: projectTable.engagementId,
    })
    .from(projectTable)
    .where(eq(projectTable.id, input.projectId))
    .limit(1);
  if (!project) throw new NotFoundError("Project");

  if (input.taskId) {
    const [task] = await db
      .select({ projectId: taskTable.projectId })
      .from(taskTable)
      .where(eq(taskTable.id, input.taskId))
      .limit(1);
    if (task?.projectId !== project.id) {
      const message = "That task is not in this project.";
      throw new ValidationError(message, undefined, [
        { field: "taskId", message },
      ]);
    }
  }

  // The rate ladder's role rung reads the caller's role in THIS workspace;
  // the most recent active assignment wins when there are several.
  const [assignment] = await db
    .select({ role: roleAssignmentTable.role })
    .from(roleAssignmentTable)
    .where(
      and(
        eq(roleAssignmentTable.userId, input.userId),
        eq(roleAssignmentTable.workspaceId, project.workspaceId),
        eq(roleAssignmentTable.isActive, true),
      ),
    )
    .orderBy(desc(roleAssignmentTable.assignedAt), desc(roleAssignmentTable.id))
    .limit(1);

  try {
    return await db.transaction(async (tx) => {
      await stopRunningEntry(tx, input.userId, now);

      const rate = await resolveRate(
        {
          workspaceId: project.workspaceId,
          engagementId: project.engagementId,
          userId: input.userId,
          role: assignment?.role ?? null,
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
