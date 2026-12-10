import { eq } from "drizzle-orm";
import { authorizeLoadedRow } from "../../clients/lib/authorize";
import { getDatabase } from "../../database/connection";
import {
  clientTable,
  type Engagement,
  engagementTable,
} from "../../database/schema";
import type { PermissionAction } from "../../types/rbac";
import { NotFoundError } from "../../utils/errors";

/**
 * Load an engagement (with its client's name) by id, then authorize the caller
 * against the workspace the row belongs to. Engagement counterpart of
 * loadAuthorizedClient; the 404/403/401 decision is authorizeLoadedRow's.
 */
export async function loadAuthorizedEngagement(
  userEmail: string | undefined,
  engagementId: string,
  permission: PermissionAction,
): Promise<{ engagement: Engagement; clientName: string }> {
  const [found] = await getDatabase()
    .select({ engagement: engagementTable, clientName: clientTable.name })
    .from(engagementTable)
    .innerJoin(clientTable, eq(clientTable.id, engagementTable.clientId))
    .where(eq(engagementTable.id, engagementId))
    .limit(1);
  if (!found) throw new NotFoundError("Engagement");

  await authorizeLoadedRow(
    userEmail,
    found.engagement.workspaceId,
    permission,
    "Engagement",
  );
  return found;
}
