import type { Engagement } from "../../database/schema";
import {
  type EngagementClientRef,
  type EngagementDto,
  toEngagementDto,
} from "../lib/engagement-dto";

/** The row was loaded and authorized by loadAuthorizedEngagement. */
function getEngagement(loaded: {
  engagement: Engagement;
  client: EngagementClientRef;
}): EngagementDto {
  return toEngagementDto(loaded.engagement, loaded.client);
}

export default getEngagement;
