import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { rateCardTable } from "../../database/schema";
import {
  currentCardIds,
  newestFirst,
  type RateCardDto,
  toRateCardDto,
} from "../lib/rate-card-dto";

/**
 * Every card in the workspace, superseded ones included, newest effectiveFrom
 * first. `isCurrent` is computed over the whole workspace so it stays correct
 * under an engagement filter. costRate is payroll: it is only present when the
 * caller asked for it (the route passes canManageClients).
 */
async function listRateCards(
  input: { workspaceId: string; engagementId?: string },
  options: { includeCost?: boolean } = {},
): Promise<RateCardDto[]> {
  const all = await getDatabase()
    .select()
    .from(rateCardTable)
    .where(eq(rateCardTable.workspaceId, input.workspaceId));

  const current = currentCardIds(all, new Date());
  return all
    .filter((c) => !input.engagementId || c.engagementId === input.engagementId)
    .sort(newestFirst)
    .map((c) =>
      toRateCardDto(c, current.has(c.id), options.includeCost ?? false),
    );
}

export default listRateCards;
