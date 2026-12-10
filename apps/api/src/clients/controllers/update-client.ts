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
  // Compared against the stored row, never a value the request supplied.
  if (patch.currency !== undefined) {
    await assertCurrencyChangeAllowed({
      clientId: existing.id,
      from: existing.currency,
      to: patch.currency,
    });
  }
  const [row] = await namingDuplicate(patch.name ?? existing.name, () =>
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
