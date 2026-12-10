import { and, eq } from "drizzle-orm";
import { CLIENT_WRITE } from "../../clients/lib/authorize";
import { getDatabase } from "../../database/connection";
import { projectTable, timeEntryTable, userTable } from "../../database/schema";
import { checkWorkspacePermission } from "../../middlewares/rbac";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors";
import { authorizeProject } from "../lib/access";
import type { TimeEntry } from "../lib/stop-running";

/**
 * Resolve a flagged (needsReview) entry. The owner or a holder of
 * canManageClients in the entry's workspace may confirm it; the entry becomes
 * billable only if its project still has an engagement. Project access
 * (cross-workspace 404, R21) is checked first so a stranger learns nothing.
 */
async function confirmEntry(input: {
  entryId: string;
  userEmail: string | undefined;
}): Promise<TimeEntry> {
  const db = getDatabase();
  if (!input.userEmail) throw new UnauthorizedError();

  const [row] = await db
    .select({
      entry: timeEntryTable,
      engagementId: projectTable.engagementId,
    })
    .from(timeEntryTable)
    .innerJoin(projectTable, eq(projectTable.id, timeEntryTable.projectId))
    .where(eq(timeEntryTable.id, input.entryId))
    .limit(1);
  if (!row) throw new NotFoundError("Time entry");
  const { entry } = row;

  const { workspaceId } = await authorizeProject(
    input.userEmail,
    entry.projectId,
    "Time entry",
  );

  const [caller] = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, input.userEmail))
    .limit(1);
  if (!caller) throw new UnauthorizedError();

  if (
    entry.userId !== caller.id &&
    !(
      await checkWorkspacePermission(input.userEmail, workspaceId, CLIENT_WRITE)
    ).allowed
  ) {
    throw new ForbiddenError(
      "Only the person who logged this time or a client manager can confirm it.",
    );
  }

  // Conditional update: two concurrent confirms cannot both succeed.
  const [confirmed] = await db
    .update(timeEntryTable)
    .set({
      needsReview: false,
      isBillable: row.engagementId !== null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(timeEntryTable.id, entry.id),
        eq(timeEntryTable.needsReview, true),
      ),
    )
    .returning();
  if (!confirmed) {
    throw new ConflictError("This entry is not waiting for review.");
  }
  return confirmed;
}

export default confirmEntry;
