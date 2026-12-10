import { asc, desc, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientContactTable } from "../../database/schema";
import { toContactDto, type ContactDto } from "../lib/contact-dto";

/** Primary first, then oldest first. Caller has already authorized the client. */
async function listContacts(clientId: string): Promise<ContactDto[]> {
  const rows = await getDatabase()
    .select()
    .from(clientContactTable)
    .where(eq(clientContactTable.clientId, clientId))
    .orderBy(
      desc(clientContactTable.isPrimary),
      asc(clientContactTable.createdAt),
    );
  return rows.map(toContactDto);
}

export default listContacts;
