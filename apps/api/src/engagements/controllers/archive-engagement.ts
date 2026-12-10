import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { engagementTable } from "../../database/schema";
import { type EngagementDto, toEngagementDto } from "../lib/engagement-dto";

/** Archive, never delete: invoices and time reference engagements permanently. */
async function archiveEngagement(
  engagementId: string,
  clientName: string,
): Promise<EngagementDto> {
  const [row] = await getDatabase()
    .update(engagementTable)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(eq(engagementTable.id, engagementId))
    .returning();
  if (!row) throw new Error("Engagement archive returned no row");
  return toEngagementDto(row, clientName);
}

export default archiveEngagement;
