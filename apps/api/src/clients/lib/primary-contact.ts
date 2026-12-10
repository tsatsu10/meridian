import { and, eq, ne } from "drizzle-orm";
import type { getDatabase } from "../../database/connection";
import { clientContactTable } from "../../database/schema";
import { ConflictError } from "../../utils/errors";
import { isUniqueViolation } from "./duplicate-name";

/** The transaction handle drizzle passes to db.transaction callbacks. */
export type Tx = Parameters<
  Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]
>[0];

/**
 * Clear isPrimary on a client's other contacts. Run inside the same
 * transaction as the insert/update that sets the new primary, so the partial
 * unique index never sees two.
 */
export async function demoteOtherPrimaries(
  tx: Tx,
  clientId: string,
  exceptContactId?: string,
): Promise<void> {
  await tx
    .update(clientContactTable)
    .set({ isPrimary: false })
    .where(
      and(
        eq(clientContactTable.clientId, clientId),
        eq(clientContactTable.isPrimary, true),
        exceptContactId
          ? ne(clientContactTable.id, exceptContactId)
          : undefined,
      ),
    );
}

/**
 * Two concurrent "make me primary" requests can both demote nothing and then
 * both write; the loser trips uniq_client_primary_contact. Say so readably.
 */
export async function withPrimaryConflict<T>(
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        "Someone else just changed this client's primary contact. Reload and try again.",
      );
    }
    throw err;
  }
}
