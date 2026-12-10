import { and, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, engagementTable } from "../../database/schema";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { type EngagementDto, toEngagementDto } from "../lib/engagement-dto";
import type { CreateEngagementInput } from "../lib/validation";
import {
  type EngagementFieldError,
  validateEngagement,
} from "../lib/validate-engagement";

export type EngagementResult =
  | { ok: true; engagement: EngagementDto }
  | { ok: false; errors: EngagementFieldError[] };

/**
 * The caller has already been authorized for input.workspaceId. The client is
 * looked up IN that workspace, so an id from anywhere else is a plain 404.
 */
async function createEngagement(
  input: CreateEngagementInput,
): Promise<EngagementResult> {
  const [client] = await getDatabase()
    .select()
    .from(clientTable)
    .where(
      and(
        eq(clientTable.id, input.clientId),
        eq(clientTable.workspaceId, input.workspaceId),
      ),
    )
    .limit(1);
  if (!client) throw new NotFoundError("Client");
  if (client.isArchived) {
    throw new ValidationError(
      "That client is archived. Restore it before adding engagements.",
    );
  }

  const checked = validateEngagement(input);
  if (!checked.ok) return checked;

  // Undefined keys are skipped by drizzle, so column defaults apply.
  const [row] = await getDatabase()
    .insert(engagementTable)
    .values(input)
    .returning();
  if (!row) throw new Error("Engagement insert returned no row");
  return { ok: true, engagement: toEngagementDto(row, client.name) };
}

export default createEngagement;
