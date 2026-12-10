import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { type Engagement, engagementTable } from "../../database/schema";
import {
  type EngagementClientRef,
  type EngagementDto,
  toEngagementDto,
} from "../lib/engagement-dto";
import type { UpdateEngagementInput } from "../lib/validation";
import { assertValidEngagement } from "../lib/validate-engagement";

/** Retainer-only columns and the values a non-retainer must hold. */
const RETAINER_ONLY_DEFAULTS = {
  period: "none",
  rollover: "expire",
  rolloverCapSeconds: null,
  budgetSeconds: null,
} as const;

/**
 * On a type change the old terms are reset before the patch is applied, and
 * the MERGED row is validated:
 *  - leaving "retainer" resets the retainer-only terms to their defaults;
 *  - any type change clears budgetAmount unless the same patch re-sends it,
 *    because it means something different per type (a per-period budget, the
 *    total fee, a not-to-exceed cap) and money must never be silently
 *    reinterpreted. defaultBillRate keeps its meaning and is kept.
 * A field the patch explicitly sends that is foreign to the resulting type
 * still fails; one merely left behind cannot.
 */
async function updateEngagement(
  existing: Engagement,
  client: EngagementClientRef,
  patch: UpdateEngagementInput,
): Promise<EngagementDto> {
  const typeChanged = patch.type !== undefined && patch.type !== existing.type;
  const resets = {
    ...(typeChanged && existing.type === "retainer"
      ? RETAINER_ONLY_DEFAULTS
      : {}),
    ...(typeChanged ? { budgetAmount: null } : {}),
  };

  assertValidEngagement({ ...existing, ...resets, ...patch });

  const [row] = await getDatabase()
    .update(engagementTable)
    .set({
      ...resets,
      ...patch,
      updatedAt: new Date(),
    })
    .where(eq(engagementTable.id, existing.id))
    .returning();
  if (!row) throw new Error("Engagement update returned no row");
  return toEngagementDto(row, client);
}

export default updateEngagement;
