import { and, asc, desc, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, engagementTable } from "../../database/schema";
import { type EngagementDto, toEngagementDto } from "../lib/engagement-dto";

/** One query: workspace scope, optional client, archive filter and the client-name join. */
async function listEngagements(
  workspaceId: string,
  clientId: string | undefined,
  includeArchived: boolean,
): Promise<EngagementDto[]> {
  const rows = await getDatabase()
    .select({
      engagement: engagementTable,
      client: { name: clientTable.name, isArchived: clientTable.isArchived },
    })
    .from(engagementTable)
    .innerJoin(clientTable, eq(clientTable.id, engagementTable.clientId))
    .where(
      and(
        eq(engagementTable.workspaceId, workspaceId),
        clientId ? eq(engagementTable.clientId, clientId) : undefined,
        includeArchived ? undefined : eq(engagementTable.isArchived, false),
      ),
    )
    .orderBy(asc(clientTable.name), desc(engagementTable.createdAt));

  return rows.map((r) => toEngagementDto(r.engagement, r.client));
}

export default listEngagements;
