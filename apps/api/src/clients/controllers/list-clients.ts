import { and, asc, eq, sql } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, engagementTable } from "../../database/schema";
import type { ClientListItemDto } from "../lib/client-dto";

/**
 * One scoped query, no N+1: the three derived columns are correlated
 * subqueries over the client's non-archived engagements. Workspace scope and
 * the archive filter share a single WHERE.
 */
async function listClients(
  workspaceId: string,
  includeArchived: boolean,
): Promise<ClientListItemDto[]> {
  const liveEngagement = sql`${engagementTable.clientId} = ${clientTable.id} and not ${engagementTable.isArchived}`;

  const rows = await getDatabase()
    .select({
      id: clientTable.id,
      name: clientTable.name,
      legalName: clientTable.legalName,
      currency: clientTable.currency,
      billingEmail: clientTable.billingEmail,
      billingAddress: clientTable.billingAddress,
      taxReference: clientTable.taxReference,
      notes: clientTable.notes,
      isArchived: clientTable.isArchived,
      createdAt: clientTable.createdAt,
      engagementCount: sql<number>`(
        select count(*) from ${engagementTable} where ${liveEngagement}
      )`.mapWith(Number),
      openValueMinor: sql<number>`(
        select coalesce(sum(${engagementTable.budgetAmount}), 0)
        from ${engagementTable}
        where ${liveEngagement}
          and ${engagementTable.status} in ('draft', 'active', 'paused')
      )`.mapWith(Number),
      lastActivityAt: sql<Date>`greatest(
        coalesce(${clientTable.updatedAt}, ${clientTable.createdAt}),
        (select max(${engagementTable.updatedAt})
         from ${engagementTable} where ${liveEngagement})
      )`.mapWith((v: string | Date) => new Date(v)),
    })
    .from(clientTable)
    .where(
      and(
        eq(clientTable.workspaceId, workspaceId),
        includeArchived ? undefined : eq(clientTable.isArchived, false),
      ),
    )
    .orderBy(asc(sql`lower(${clientTable.name})`));

  return rows;
}

export default listClients;
