import { eq } from "drizzle-orm";
import { authorizeLoadedRow } from "../../clients/lib/authorize";
import type { PermissionAction } from "../../types/rbac";
import { getDatabase } from "../../database/connection";
import { rateCardTable } from "../../database/schema";
import { NotFoundError } from "../../utils/errors";
import type { RateCard } from "./rate-card-dto";

/** Load a card, then authorize against the workspace the card belongs to. */
export async function loadAuthorizedRateCard(
  userEmail: string | undefined,
  id: string,
  permission: PermissionAction,
): Promise<RateCard> {
  const [card] = await getDatabase()
    .select()
    .from(rateCardTable)
    .where(eq(rateCardTable.id, id))
    .limit(1);
  if (!card) throw new NotFoundError("Rate card");
  await authorizeLoadedRow(
    userEmail,
    card.workspaceId,
    permission,
    "Rate card",
  );
  return card;
}
