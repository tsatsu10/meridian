import { and, desc, eq, isNull, lte, or } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { engagementTable, rateCardTable } from "../../database/schema";

export type RateSource =
  | "engagement_person"
  | "engagement_role"
  | "engagement"
  | "user"
  | "workspace";

export type ResolvedRate = {
  billRate: number | null;
  costRate: number | null;
  /** The rung that won the bill rate; null when there is none. */
  source: RateSource | null;
  /** The rung that won the cost rate; null when there is none. */
  costSource: RateSource | null;
};

type DbHandle = Pick<ReturnType<typeof getDatabase>, "select">;

/**
 * Resolve the bill and cost rate for one unit of time, once, at write time.
 * The result is stamped onto the time entry; it is never joined at read time.
 *
 * Bill and cost each walk the ladder independently, most specific first, and
 * the first rung holding a value for that side wins:
 *   1. engagement_person  card: this engagement + this user
 *   2. engagement_role    card: this engagement + this role (no user)
 *   3. engagement         engagements.default_bill_rate (bill side only)
 *   4. user               card: no engagement + this user
 *   5. workspace          card: no engagement, user or role
 *
 * Within a rung, only cards already effective at `at` apply and the newest
 * one (latest effectiveFrom, then latest createdAt) is in force for both
 * sides: a blank side on it falls to the next rung, never to an older card. Returns null rather than guessing: a guessed rate is an
 * invoice line nobody can defend.
 */
export async function resolveRate(
  input: {
    workspaceId: string;
    engagementId: string | null;
    userId: string;
    role: string | null;
    at: Date;
  },
  db: DbHandle = getDatabase(),
): Promise<ResolvedRate> {
  const { workspaceId, engagementId, userId, role, at } = input;

  // Newest first, so the first match per rung is the one that wins.
  const cards = await db
    .select()
    .from(rateCardTable)
    .where(
      and(
        eq(rateCardTable.workspaceId, workspaceId),
        lte(rateCardTable.effectiveFrom, at),
        engagementId
          ? or(
              isNull(rateCardTable.engagementId),
              eq(rateCardTable.engagementId, engagementId),
            )
          : isNull(rateCardTable.engagementId),
        or(isNull(rateCardTable.userId), eq(rateCardTable.userId, userId)),
      ),
    )
    .orderBy(desc(rateCardTable.effectiveFrom), desc(rateCardTable.createdAt));

  type Card = (typeof cards)[number];
  const pick = (match: (c: Card) => boolean) => cards.filter(match);

  const personCards = engagementId
    ? pick((c) => c.engagementId === engagementId && c.userId === userId)
    : [];
  const roleCards =
    engagementId && role
      ? pick(
          (c) =>
            c.engagementId === engagementId &&
            c.userId === null &&
            c.role === role,
        )
      : [];
  const userCards = pick((c) => c.engagementId === null && c.userId === userId);
  const workspaceCards = pick(
    (c) => c.engagementId === null && c.userId === null && c.role === null,
  );

  let engagementBill: number | null = null;
  if (engagementId) {
    const [row] = await db
      .select({ defaultBillRate: engagementTable.defaultBillRate })
      .from(engagementTable)
      .where(
        and(
          eq(engagementTable.id, engagementId),
          eq(engagementTable.workspaceId, workspaceId),
        ),
      )
      .limit(1);
    engagementBill = row?.defaultBillRate ?? null;
  }

  // Each list is one exact scope, newest first. The newest card is the one in
  // force; a blank side on it contributes nothing (the ladder falls through)
  // and must not resurrect a superseded card's value.
  const first = (side: "billRate" | "costRate", list: Card[]): number | null =>
    list[0]?.[side] ?? null;

  const billLadder: [RateSource, number | null][] = [
    ["engagement_person", first("billRate", personCards)],
    ["engagement_role", first("billRate", roleCards)],
    ["engagement", engagementBill],
    ["user", first("billRate", userCards)],
    ["workspace", first("billRate", workspaceCards)],
  ];
  const costLadder: [RateSource, number | null][] = [
    ["engagement_person", first("costRate", personCards)],
    ["engagement_role", first("costRate", roleCards)],
    ["user", first("costRate", userCards)],
    ["workspace", first("costRate", workspaceCards)],
  ];

  const bill = billLadder.find(([, v]) => v !== null);
  const cost = costLadder.find(([, v]) => v !== null);
  return {
    billRate: bill?.[1] ?? null,
    costRate: cost?.[1] ?? null,
    source: bill?.[0] ?? null,
    costSource: cost?.[0] ?? null,
  };
}
