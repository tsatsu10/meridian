import { and, eq, isNull } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { rateCardTable } from "../../database/schema";
import { currentCardIds, type RateCard } from "./rate-card-dto";

const same = <T>(col: Parameters<typeof eq>[0], v: T | null) =>
  v === null ? isNull(col as never) : eq(col, v);

/** Is `card` the card in force for its exact scope right now? */
export async function isCurrentInScope(card: RateCard): Promise<boolean> {
  const siblings = await getDatabase()
    .select()
    .from(rateCardTable)
    .where(
      and(
        eq(rateCardTable.workspaceId, card.workspaceId),
        same(rateCardTable.engagementId, card.engagementId),
        same(rateCardTable.userId, card.userId),
        same(rateCardTable.role, card.role),
      ),
    );
  return currentCardIds(siblings, new Date()).has(card.id);
}
