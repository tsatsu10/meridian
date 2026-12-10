import { createId } from "@paralleldrive/cuid2";
import { HTTPException } from "hono/http-exception";
import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { taskTable, timeEntryTable, userTable } from "../../database/schema";
import { publishEvent } from "../../events";

async function createTimeEntry({
  taskId,
  userEmail,
  description,
  startTime,
  endTime,
  durationSeconds,
}: {
  taskId: string;
  userEmail: string;
  description?: string;
  startTime: Date;
  endTime?: Date;
  durationSeconds?: number;
}) {
  const db = getDatabase();

  // The entry's identity is the user id and its work link is the project;
  // this legacy route still receives an email and a task, so resolve both.
  const [user] = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, userEmail));
  if (!user) {
    throw new HTTPException(404, { message: "User not found" });
  }
  const [task] = await db
    .select({ projectId: taskTable.projectId })
    .from(taskTable)
    .where(eq(taskTable.id, taskId));
  if (!task) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  const [createdTimeEntry] = await db
    .insert(timeEntryTable)
    .values({
      id: createId(),
      taskId,
      projectId: task.projectId,
      userId: user.id,
      description: description || "",
      startTime,
      endTime: endTime || null,
      durationSeconds: durationSeconds || 0,
    })
    .returning();

  if (!createdTimeEntry) {
    throw new HTTPException(500, {
      message: "Failed to create time entry",
    });
  }

  await publishEvent("time-entry.created", {
    timeEntryId: createdTimeEntry.id,
    taskId: createdTimeEntry.taskId,
    userEmail,
    type: "create",
    content: "started time tracking",
  });

  return createdTimeEntry;
}

export default createTimeEntry;
