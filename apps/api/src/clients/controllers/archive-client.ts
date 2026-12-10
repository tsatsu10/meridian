import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";

/** Archive, never delete: invoices reference clients permanently. */
async function archiveClient(clientId: string): Promise<ClientDto> {
  const [row] = await getDatabase()
    .update(clientTable)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(eq(clientTable.id, clientId))
    .returning();
  if (!row) throw new Error("Client archive returned no row");
  return toClientDto(row);
}

export default archiveClient;
