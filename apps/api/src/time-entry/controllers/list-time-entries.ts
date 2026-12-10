import { and, desc, eq, gte, lt } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { projectTable, timeEntryTable } from "../../database/schema";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { authorizeProject } from "../lib/access";
import type { TimeEntry } from "../lib/stop-running";

const MAX_SPAN_MS = 92 * 86_400_000;

export type ListedEntry = {
  entry: TimeEntry;
  project: { id: string; name: string };
};

/**
 * The caller's OWN entries with from <= startTime < to, newest first, running
 * ones included. Entries on projects the caller can no longer reach (their
 * assignment was restricted or removed, R21) are dropped rather than shown:
 * the same 404 a direct read would give. Each distinct project is checked
 * once.
 */
async function listTimeEntries(input: {
  userId: string;
  userEmail: string;
  from: Date;
  to: Date;
}): Promise<ListedEntry[]> {
  const { from, to } = input;
  const bad = (message: string): never => {
    throw new ValidationError(message, undefined, [{ field: "to", message }]);
  };
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    bad("Give from and to as dates.");
  }
  if (to <= from) bad("The end must be after the start.");
  if (to.getTime() - from.getTime() > MAX_SPAN_MS) {
    bad("Ask for 92 days or fewer at a time.");
  }

  const rows = await getDatabase()
    .select({
      entry: timeEntryTable,
      project: { id: projectTable.id, name: projectTable.name },
    })
    .from(timeEntryTable)
    .innerJoin(projectTable, eq(projectTable.id, timeEntryTable.projectId))
    .where(
      and(
        eq(timeEntryTable.userId, input.userId),
        gte(timeEntryTable.startTime, from),
        lt(timeEntryTable.startTime, to),
      ),
    )
    .orderBy(desc(timeEntryTable.startTime), desc(timeEntryTable.id));

  const reachable = new Map<string, boolean>();
  for (const { project } of rows) {
    if (reachable.has(project.id)) continue;
    try {
      await authorizeProject(input.userEmail, project.id, "Project");
      reachable.set(project.id, true);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
      reachable.set(project.id, false);
    }
  }
  return rows.filter((r) => reachable.get(r.project.id));
}

export default listTimeEntries;
