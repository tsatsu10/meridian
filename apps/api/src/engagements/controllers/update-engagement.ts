import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { type Engagement, engagementTable } from "../../database/schema";
import { toEngagementDto } from "../lib/engagement-dto";
import type { UpdateEngagementInput } from "../lib/validation";
import { validateEngagement } from "../lib/validate-engagement";
import type { EngagementResult } from "./create-engagement";

/** Retainer-only columns and the values a non-retainer must hold. */
const RETAINER_ONLY_DEFAULTS = {
  period: "none",
  rollover: "expire",
  rolloverCapSeconds: null,
  budgetSeconds: null,
} as const;

/**
 * Leaving "retainer" first resets the retainer-only terms to their defaults, so
 * nothing stale survives; the patch is then applied and the MERGED row is
 * validated. A field the patch explicitly sends that is foreign to the
 * resulting type therefore still fails, but one merely left behind does not.
 */
async function updateEngagement(
  existing: Engagement,
  clientName: string,
  patch: UpdateEngagementInput,
): Promise<EngagementResult> {
  const leavingRetainer =
    patch.type !== undefined &&
    patch.type !== existing.type &&
    existing.type === "retainer";

  const merged = {
    ...existing,
    ...(leavingRetainer ? RETAINER_ONLY_DEFAULTS : {}),
    ...patch,
  };
  const checked = validateEngagement(merged);
  if (!checked.ok) return checked;

  const [row] = await getDatabase()
    .update(engagementTable)
    .set({
      ...(leavingRetainer ? RETAINER_ONLY_DEFAULTS : {}),
      ...patch,
      updatedAt: new Date(),
    })
    .where(eq(engagementTable.id, existing.id))
    .returning();
  if (!row) throw new Error("Engagement update returned no row");
  return { ok: true, engagement: toEngagementDto(row, clientName) };
}

export default updateEngagement;
