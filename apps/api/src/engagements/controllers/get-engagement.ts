import type { Engagement } from "../../database/schema";
import { type EngagementDto, toEngagementDto } from "../lib/engagement-dto";

/** The row was loaded and authorized by loadAuthorizedEngagement. */
function getEngagement(loaded: {
  engagement: Engagement;
  clientName: string;
}): EngagementDto {
  return toEngagementDto(loaded.engagement, loaded.clientName);
}

export default getEngagement;
