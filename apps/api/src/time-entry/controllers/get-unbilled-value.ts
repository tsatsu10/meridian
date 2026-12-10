import { and, eq, isNull, sql } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import {
  clientTable,
  engagementTable,
  projectTable,
  timeEntryTable,
  userTable,
} from "../../database/schema";

export type UnbilledGroupBy = "client" | "engagement" | "person";

export type UnbilledRow = {
  /** Id of the client, engagement or person the row groups by. */
  id: string;
  name: string;
  /** ISO-4217, the client's currency. Amounts in different currencies are never summed. */
  currency: string;
  /** Raw sum of durationSeconds. Time is never rounded here. */
  seconds: number;
  /** Seconds on billable entries that have no stamped rate; not in `amount`. */
  unpricedSeconds: number;
  /** Minor units, rounded half-up once per row. */
  amount: number;
};

/**
 * Billable, not-yet-invoiced, finished, reviewed time on projects in
 * `workspaceId`, valued at the rate stamped on each entry (rate cards are
 * never consulted, so a later rate change cannot move the figure).
 *
 * Money is computed in SQL, never in JS floats. Each product is bigint (the
 * int32 columns are widened before multiplying, so one entry cannot overflow)
 * and SUM(bigint) is numeric, so the total is exact at any size. The total is
 * divided by 3600 and rounded half-up exactly once per row, from the exact
 * sum, never per entry:
 *   floor((2 * sum + 3600) / 7200)
 *
 * Only rows with at least one included entry are returned: a client whose
 * time is all billed simply does not appear. Entries on projects with no
 * engagement have no client and therefore no currency, so they are not
 * reported. Person grouping yields one row per (person, currency).
 *
 * The caller must already be authorized for `workspaceId` (see the route).
 */
async function getUnbilledValue(input: {
  workspaceId: string;
  groupBy: UnbilledGroupBy;
}): Promise<UnbilledRow[]> {
  const { workspaceId, groupBy } = input;

  const key =
    groupBy === "client"
      ? { id: clientTable.id, name: clientTable.name }
      : groupBy === "engagement"
        ? { id: engagementTable.id, name: engagementTable.name }
        : { id: userTable.id, name: userTable.name };

  const seconds = sql<string>`COALESCE(SUM(${timeEntryTable.durationSeconds}::bigint), 0)`;
  const unpriced = sql<string>`COALESCE(SUM(${timeEntryTable.durationSeconds}::bigint) FILTER (WHERE ${timeEntryTable.billRate} IS NULL), 0)`;
  const value = sql<string>`COALESCE(SUM(${timeEntryTable.durationSeconds}::bigint * ${timeEntryTable.billRate}::bigint), 0)`;

  const rows = await getDatabase()
    .select({
      id: key.id,
      name: key.name,
      currency: clientTable.currency,
      seconds,
      unpricedSeconds: unpriced,
      amount: sql<string>`floor((2 * ${value} + 3600) / 7200)`,
    })
    .from(timeEntryTable)
    .innerJoin(projectTable, eq(projectTable.id, timeEntryTable.projectId))
    .innerJoin(
      engagementTable,
      eq(engagementTable.id, projectTable.engagementId),
    )
    .innerJoin(clientTable, eq(clientTable.id, engagementTable.clientId))
    .innerJoin(userTable, eq(userTable.id, timeEntryTable.userId))
    .where(
      and(
        eq(projectTable.workspaceId, workspaceId),
        eq(clientTable.workspaceId, workspaceId),
        eq(timeEntryTable.isBillable, true),
        eq(timeEntryTable.isActive, false),
        eq(timeEntryTable.needsReview, false),
        isNull(timeEntryTable.invoiceId),
      ),
    )
    .groupBy(key.id, key.name, clientTable.currency)
    .orderBy(key.name, key.id);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    currency: r.currency,
    seconds: Number(r.seconds),
    unpricedSeconds: Number(r.unpricedSeconds),
    amount: Number(r.amount),
  }));
}

export default getUnbilledValue;
