import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, engagementTable } from "../../database/schema";
import { ValidationError } from "../../utils/errors";
import { type EngagementDto, toEngagementDto } from "../lib/engagement-dto";

/**
 * Undo an archive. Refused while the engagement's client is archived, the same
 * rule as creating an engagement there: restore the client first. Restoring
 * an engagement that is not archived is a no-op that returns the row.
 */
async function restoreEngagement(
  engagementId: string,
  workspaceId: string,
  clientId: string,
  clientName: string,
): Promise<EngagementDto> {
  const [client] = await getDatabase()
    .select({ isArchived: clientTable.isArchived })
    .from(clientTable)
    .where(
      and(eq(clientTable.id, clientId), eq(clientTable.workspaceId, workspaceId)),
    )
    .limit(1);
  if (client?.isArchived) {
    throw new ValidationError(
      "That client is archived. Restore the client first.",
    );
  }

  const [row] = await getDatabase()
    .update(engagementTable)
    .set({ isArchived: false, updatedAt: new Date() })
    .where(eq(engagementTable.id, engagementId))
    .returning();
  if (!row) throw new Error("Engagement restore returned no row");
  return toEngagementDto(row, clientName);
}

export default restoreEngagement;
