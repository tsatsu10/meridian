import { and, eq } from "drizzle-orm";
import { authorizeWorkspace, CLIENT_READ } from "../../clients/lib/authorize";
import { getDatabase } from "../../database/connection";
import { clientTable, engagementTable } from "../../database/schema";
import { NotFoundError, ValidationError } from "../../utils/errors";

/**
 * The one guard for pointing a project at an engagement, shared by project
 * create and update.
 *
 * - `null` / `undefined` is not attaching anything: nothing to check (detaching
 *   needs only the caller's existing project permission).
 * - a non-null id requires canViewClients in the project's workspace, so the
 *   project form cannot be used to probe engagement ids (403).
 * - the engagement must belong to that same workspace, looked up in the WHERE
 *   clause; anything else is a 404, never confirming another tenant's row.
 * - an archived or closed engagement is finished: new work attached to it
 *   would silently become unbillable (400).
 * - so is any engagement of an archived client: archiving a client means "we
 *   no longer work for them" (400, same field error).
 */
export async function assertEngagementAttachable(
  userEmail: string | undefined,
  workspaceId: string,
  engagementId: string | null | undefined,
): Promise<void> {
  if (engagementId === null || engagementId === undefined) return;

  await authorizeWorkspace(userEmail, workspaceId, CLIENT_READ);

  const [engagement] = await getDatabase()
    .select({
      status: engagementTable.status,
      isArchived: engagementTable.isArchived,
      clientIsArchived: clientTable.isArchived,
    })
    .from(engagementTable)
    .innerJoin(
      clientTable,
      and(
        eq(clientTable.id, engagementTable.clientId),
        eq(clientTable.workspaceId, workspaceId),
      ),
    )
    .where(
      and(
        eq(engagementTable.id, engagementId),
        eq(engagementTable.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!engagement) throw new NotFoundError("Engagement");

  if (engagement.clientIsArchived) {
    const message =
      "This engagement's client is archived, so new work can't be attached to it.";
    throw new ValidationError(message, undefined, [
      { field: "engagementId", message },
    ]);
  }

  if (engagement.isArchived || engagement.status === "closed") {
    const message =
      "This engagement has ended, so new work can't be attached to it.";
    throw new ValidationError(message, undefined, [
      { field: "engagementId", message },
    ]);
  }
}
