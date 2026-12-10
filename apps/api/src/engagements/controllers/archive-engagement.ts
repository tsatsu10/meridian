import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { engagementTable } from "../../database/schema";
import {
  type EngagementClientRef,
  type EngagementDto,
  toEngagementDto,
} from "../lib/engagement-dto";

/** Archive, never delete: invoices and time reference engagements permanently. */
async function archiveEngagement(
  engagementId: string,
  client: EngagementClientRef,
): Promise<EngagementDto> {
  const [row] = await getDatabase()
    .update(engagementTable)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(eq(engagementTable.id, engagementId))
    .returning();
  if (!row) throw new Error("Engagement archive returned no row");
  return toEngagementDto(row, client);
}

export default archiveEngagement;
