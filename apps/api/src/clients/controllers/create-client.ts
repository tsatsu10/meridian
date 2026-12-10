import { getDatabase } from "../../database/connection";
import { clientTable } from "../../database/schema";
import { toClientDto, type ClientDto } from "../lib/client-dto";
import { namingDuplicate } from "../lib/duplicate-name";

export type CreateClientInput = {
  workspaceId: string;
  name: string;
  currency: string;
  legalName: string | null;
  billingEmail: string | null;
  billingAddress: string | null;
  taxReference: string | null;
  notes: string | null;
};

async function createClient(input: CreateClientInput): Promise<ClientDto> {
  const [row] = await namingDuplicate(input.workspaceId, input.name, () =>
    getDatabase().insert(clientTable).values(input).returning(),
  );
  if (!row) throw new Error("Client insert returned no row");
  return toClientDto(row);
}

export default createClient;
