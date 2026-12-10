import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import {
  engagementTable,
  rateCardTable,
  roleAssignmentTable,
} from "../../database/schema";
import { NotFoundError } from "../../utils/errors";
import { type RateCardDto, toRateCardDto } from "../lib/rate-card-dto";
import { isCurrentInScope } from "../lib/scope-current";
import {
  assertValidRateCard,
  type CreateRateCardInput,
} from "../lib/validation";

/**
 * The caller has already been authorized for input.workspaceId. The engagement
 * and the user are looked up IN that workspace, so an id from anywhere else is
 * a plain 404 and never confirms that it exists.
 */
async function createRateCard(
  input: CreateRateCardInput,
  options: { includeCost?: boolean } = {},
): Promise<RateCardDto> {
  assertValidRateCard(input);
  const db = getDatabase();

  if (input.engagementId) {
    const [engagement] = await db
      .select({ id: engagementTable.id })
      .from(engagementTable)
      .where(
        and(
          eq(engagementTable.id, input.engagementId),
          eq(engagementTable.workspaceId, input.workspaceId),
        ),
      )
      .limit(1);
    if (!engagement) throw new NotFoundError("Engagement");
  }
  if (input.userId) {
    const [member] = await db
      .select({ id: roleAssignmentTable.id })
      .from(roleAssignmentTable)
      .where(
        and(
          eq(roleAssignmentTable.userId, input.userId),
          eq(roleAssignmentTable.workspaceId, input.workspaceId),
          eq(roleAssignmentTable.isActive, true),
        ),
      )
      .limit(1);
    if (!member) throw new NotFoundError("User");
  }

  const [row] = await db
    .insert(rateCardTable)
    .values({
      workspaceId: input.workspaceId,
      engagementId: input.engagementId ?? null,
      userId: input.userId ?? null,
      role: input.role ?? null,
      billRate: input.billRate ?? null,
      costRate: input.costRate ?? null,
      effectiveFrom: input.effectiveFrom
        ? new Date(input.effectiveFrom)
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

export default createRateCard;
