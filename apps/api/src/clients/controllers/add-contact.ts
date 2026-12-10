import { getDatabase } from "../../database/connection";
import { clientContactTable } from "../../database/schema";
import { toContactDto, type ContactDto } from "../lib/contact-dto";
import {
  demoteOtherPrimaries,
  withPrimaryConflict,
} from "../lib/primary-contact";
import type { AddContactInput } from "../lib/validation";

/**
 * Marking a contact primary moves the flag rather than failing the partial
 * unique index: demote the others and insert in one transaction.
 */
async function addContact(
  clientId: string,
  input: AddContactInput,
): Promise<ContactDto> {
  const row = await withPrimaryConflict(() =>
    getDatabase().transaction(async (tx) => {
      if (input.isPrimary) await demoteOtherPrimaries(tx, clientId);
      const [created] = await tx
        .insert(clientContactTable)
        .values({ ...input, clientId })
        .returning();
      return created;
    }),
  );
  if (!row) throw new Error("Contact insert returned no row");
  return toContactDto(row);
}

export default addContact;
