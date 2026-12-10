import type { rateCardTable } from "../../database/schema";

export type RateCard = typeof rateCardTable.$inferSelect;

export type RateCardDto = {
  id: string;
  workspaceId: string;
  engagementId: string | null;
  userId: string | null;
  role: string | null;
  billRate: number | null;
  /** Absent (not null) unless the caller may see payroll cost. */
  costRate?: number | null;
  effectiveFrom: Date;
  createdAt: Date;
  /** The latest already-effective card for this exact scope. */
  isCurrent: boolean;
};

export function toRateCardDto(
  card: RateCard,
  isCurrent: boolean,
  includeCost: boolean,
): RateCardDto {
  const dto: RateCardDto = {
    id: card.id,
    workspaceId: card.workspaceId,
    engagementId: card.engagementId,
    userId: card.userId,
    role: card.role,
    billRate: card.billRate,
    effectiveFrom: card.effectiveFrom,
    createdAt: card.createdAt,
    isCurrent,
  };
  if (includeCost) dto.costRate = card.costRate;
  return dto;
}

const scopeKey = (c: RateCard) =>
  JSON.stringify([c.engagementId, c.userId, c.role]);

const newestFirst = (a: RateCard, b: RateCard) =>
  b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
  b.createdAt.getTime() - a.createdAt.getTime();

/**
 * Ids of the card in force for each exact scope at `now`: the latest card
 * whose effectiveFrom has passed. Same ordering as resolveRate.
 */
export function currentCardIds(cards: RateCard[], now: Date): Set<string> {
  const winners = new Map<string, RateCard>();
  for (const c of [...cards].sort(newestFirst)) {
    if (c.effectiveFrom > now) continue;
    const key = scopeKey(c);
    if (!winners.has(key)) winners.set(key, c);
  }
  return new Set([...winners.values()].map((c) => c.id));
}

export { newestFirst };
