import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { projectTable, timeEntryTable } from "../../database/schema";
import type { TimeEntry } from "../lib/stop-running";

/**
 * The user's running entry and the project it is on (the web timer must name
 * the project), or null when nothing is running.
 */
async function getRunningTimer(
  userId: string,
): Promise<{ entry: TimeEntry; project: { id: string; name: string } } | null> {
  const [row] = await getDatabase()
    .select({
      entry: timeEntryTable,
      project: { id: projectTable.id, name: projectTable.name },
    })
    .from(timeEntryTable)
    .innerJoin(projectTable, eq(projectTable.id, timeEntryTable.projectId))
    .where(
      and(eq(timeEntryTable.userId, userId), eq(timeEntryTable.isActive, true)),
    )
    .limit(1);
  return row ?? null;
}

export default getRunningTimer;
