import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, type Client } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";
import { assertCurrencyChangeAllowed } from "../lib/currency-guard";
import { namingDuplicate } from "../lib/duplicate-name";

export type UpdateClientInput = Partial<{
  name: string;
  currency: string;
  legalName: string | null;
  billingEmail: string | null;
  billingAddress: string | null;
  taxReference: string | null;
  notes: string | null;
}>;

async function updateClient(
  existing: Client,
  patch: UpdateClientInput,
): Promise<ClientDto> {
  // Compared against the stored row, never a value the request supplied. The
  // guard refuses a change once the client is invoiced (Project 3 seam) or
  // while any engagement, archived included, carries an amount in the
  // current currency.
  if (patch.currency !== undefined) {
    await assertCurrencyChangeAllowed({
      clientId: existing.id,
      from: existing.currency,
      to: patch.currency,
    });
  }
  const [row] = await namingDuplicate(
    existing.workspaceId,
    patch.name ?? existing.name,
    () =>
      getDatabase()
        .update(clientTable)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(clientTable.id, existing.id))
        .returning(),
  );
  if (!row) throw new Error("Client update returned no row");
  return toClientDto(row);
}

export default updateClient;
