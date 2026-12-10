import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { timeEntryTable, userTable } from "../../database/schema";

/** `onlyUserId` restricts the list to one person's own entries (R30). */
async function getTimeEntriesByTaskId(taskId: string, onlyUserId?: string) {
  const db = getDatabase();
  const timeEntries = await db
    .select({
      id: timeEntryTable.id,
      taskId: timeEntryTable.taskId,
      userEmail: userTable.email,
      userName: userTable.name,
      description: timeEntryTable.description,
      startTime: timeEntryTable.startTime,
      endTime: timeEntryTable.endTime,
      durationSeconds: timeEntryTable.durationSeconds,
      createdAt: timeEntryTable.createdAt,
    })
    .from(timeEntryTable)
    .leftJoin(userTable, eq(timeEntryTable.userId, userTable.id))
    .where(
      onlyUserId
        ? and(
            eq(timeEntryTable.taskId, taskId),
            eq(timeEntryTable.userId, onlyUserId),
          )
        : eq(timeEntryTable.taskId, taskId),
    )
    .orderBy(timeEntryTable.startTime);

  return timeEntries;
}

export default getTimeEntriesByTaskId;
