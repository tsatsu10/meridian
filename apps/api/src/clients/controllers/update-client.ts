import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, type Client } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";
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
