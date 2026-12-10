import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { rateCardTable } from "../../database/schema";
import { NotFoundError } from "../../utils/errors";
import {
  type RateCard,
  type RateCardDto,
  toRateCardDto,
} from "../lib/rate-card-dto";
import { isCurrentInScope } from "../lib/scope-current";
import {
  assertValidRateCard,
  type UpdateRateCardInput,
} from "../lib/validation";

/**
 * A rate is superseded, never edited: editing would rewrite what every
 * unstamped entry is worth. This INSERTS a new card with the old card's scope,
 * the patched side(s) and the old values for the rest, effective from
 * `effectiveFrom` (default now). The old row is never touched.
 *
 * The caller has already authorized against the card's own workspace; a bare
 * id is accepted for direct callers.
 */
async function updateRateCard(
  cardOrId: RateCard | string,
  patch: UpdateRateCardInput,
  options: { includeCost?: boolean } = {},
): Promise<RateCardDto> {
  const db = getDatabase();
  let old: RateCard | undefined;
  if (typeof cardOrId === "string") {
    [old] = await db
      .select()
      .from(rateCardTable)
      .where(eq(rateCardTable.id, cardOrId))
      .limit(1);
  } else {
    old = cardOrId;
  }
  if (!old) throw new NotFoundError("Rate card");

  const next = {
    workspaceId: old.workspaceId,
    engagementId: old.engagementId,
    userId: old.userId,
    role: old.role,
    billRate: patch.billRate !== undefined ? patch.billRate : old.billRate,
    costRate: patch.costRate !== undefined ? patch.costRate : old.costRate,
  };
  assertValidRateCard(next);

  const [row] = await db
    .insert(rateCardTable)
    .values({
      ...next,
      effectiveFrom: patch.effectiveFrom
        ? new Date(patch.effectiveFrom)
        : undefined,
    })
    .returning();
  if (!row) throw new Error("Rate card insert returned no row");
  return toRateCardDto(
    row,
    await isCurrentInScope(row),
    options.includeCost ?? false,
  );
}

export default updateRateCard;
