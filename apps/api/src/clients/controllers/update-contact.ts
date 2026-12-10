import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientContactTable } from "../../database/schema";
import { NotFoundError } from "../../utils/errors";
import { toContactDto, type ContactDto } from "../lib/contact-dto";
import {
  demoteOtherPrimaries,
  withPrimaryConflict,
} from "../lib/primary-contact";
import type { UpdateContactInput } from "../lib/validation";

/**
 * Both ids are in the WHERE: a contact is only editable through the client
 * it belongs to, so no client's URL can reach another client's contact.
 */
async function updateContact(
  clientId: string,
  contactId: string,
  patch: UpdateContactInput,
): Promise<ContactDto> {
  const row = await withPrimaryConflict(() =>
    getDatabase().transaction(async (tx) => {
      // Confirm the contact is under this client BEFORE demoting anyone, and
      // throw inside the transaction so nothing is committed on a miss.
      const [existing] = await tx
        .select({ id: clientContactTable.id })
        .from(clientContactTable)
        .where(
          and(
            eq(clientContactTable.id, contactId),
            eq(clientContactTable.clientId, clientId),
          ),
        )
        .limit(1);
      if (!existing) throw new NotFoundError("Contact");
      if (patch.isPrimary) await demoteOtherPrimaries(tx, clientId, contactId);
      const [updated] = await tx
        .update(clientContactTable)
        .set(patch)
        .where(
          and(
            eq(clientContactTable.id, contactId),
            eq(clientContactTable.clientId, clientId),
          ),
        )
        .returning();
      return updated;
    }),
  );
  if (!row) throw new NotFoundError("Contact");
  return toContactDto(row);
}

export default updateContact;
