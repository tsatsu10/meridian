import { z } from "zod";
import { ValidationError } from "../../utils/errors";
import { ROLE_PERMISSIONS } from "../../constants/rbac";

/** Rates are integer minor units (pence/cents) per hour. */
const rate = z.number().nullish();
const effectiveFrom = z
  .string()
  .datetime({ offset: true, message: "Use an ISO date-time." })
  .optional();

export const createRateCardSchema = z.object({
  workspaceId: z.string().min(1),
  engagementId: z.string().min(1).nullish(),
  userId: z.string().min(1).nullish(),
  role: z.string().min(1).nullish(),
  billRate: rate,
  costRate: rate,
  effectiveFrom,
});

// Scope is deliberately absent: z.object strips it, so a card's scope can
// never change. A superseding card always carries the old card's scope.
export const updateRateCardSchema = z
  .object({ billRate: rate, costRate: rate, effectiveFrom })
  .refine(
    (v) => v.billRate !== undefined || v.costRate !== undefined,
    "Send a billRate or a costRate.",
  );

export const listRateCardsQuerySchema = z.object({
  workspaceId: z.string().min(1),
  engagementId: z.string().min(1).optional(),
});

export type CreateRateCardInput = z.infer<typeof createRateCardSchema>;
export type UpdateRateCardInput = z.infer<typeof updateRateCardSchema>;

type Problem = { field: string; message: string };

/**
 * What a card means. Only four shapes are rungs of the ladder:
 *   engagement + user, engagement + role, user alone, nothing (workspace).
 * Anything else would be stored and never applied, so it is refused.
 */
export function assertValidRateCard(card: {
  engagementId?: string | null;
  userId?: string | null;
  role?: string | null;
  billRate?: number | null;
  costRate?: number | null;
}): void {
  const problems: Problem[] = [];
  const { engagementId, userId, role } = card;

  if (userId && role) {
    problems.push({
      field: "role",
      message: "A rate card is for a person or a role, not both.",
    });
  }
  if (role && !engagementId) {
    problems.push({
      field: "role",
      message: "A role rate belongs to an engagement. Choose an engagement.",
    });
  }
  if (role && !Object.hasOwn(ROLE_PERMISSIONS, role)) {
    problems.push({ field: "role", message: "That is not a known role." });
  }
  if (engagementId && !userId && !role) {
    problems.push({
      field: "engagementId",
      message:
        "An engagement's default rate is set on the engagement. Choose a person or a role.",
    });
  }
  if (card.billRate == null && card.costRate == null) {
    problems.push({
      field: "billRate",
      message: "Give a bill rate or a cost rate.",
    });
  }
  for (const field of ["billRate", "costRate"] as const) {
    const v = card[field];
    if (v != null && (!Number.isInteger(v) || v < 0)) {
      problems.push({
        field,
        message: "A rate is a whole number of minor units, zero or more.",
      });
    }
  }

  const first = problems[0];
  if (first) throw new ValidationError(first.message, undefined, problems);
}
