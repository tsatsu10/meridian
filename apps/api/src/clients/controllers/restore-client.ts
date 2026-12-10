import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";

/**
 * Undo an archive. Restoring a client that is not archived is a no-op that
 * returns the row, so a double click or a stale tab cannot fail. Its
 * engagements keep their own archive state.
 */
async function restoreClient(clientId: string): Promise<ClientDto> {
  const [row] = await getDatabase()
    .update(clientTable)
    .set({ isArchived: false, updatedAt: new Date() })
    .where(eq(clientTable.id, clientId))
    .returning();
  if (!row) throw new Error("Client restore returned no row");
  return toClientDto(row);
}

export default restoreClient;
