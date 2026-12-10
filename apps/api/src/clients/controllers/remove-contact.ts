import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientContactTable } from "../../database/schema";
import { NotFoundError } from "../../utils/errors";

/**
 * Contacts may be deleted (unlike clients): they carry no financial history.
 * Both ids are in the WHERE, so a contact of another client is a 404.
 */
async function removeContact(
  clientId: string,
  contactId: string,
): Promise<void> {
  const deleted = await getDatabase()
    .delete(clientContactTable)
    .where(
      and(
        eq(clientContactTable.id, contactId),
        eq(clientContactTable.clientId, clientId),
      ),
    )
    .returning({ id: clientContactTable.id });
  if (deleted.length === 0) throw new NotFoundError("Contact");
}

export default removeContact;
