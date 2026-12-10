import { engagementKeys } from "@/fetchers/clients/keys";
import type { EngagementListOptions } from "@/fetchers/clients/types";
import { getEngagements } from "@/fetchers/engagements/engagements";
import { useQuery } from "@tanstack/react-query";

function useGetEngagements(
  workspaceId: string | undefined,
  options: EngagementListOptions = {},
) {
  return useQuery({
    queryKey: engagementKeys.list(workspaceId ?? "", options),
    queryFn: () => getEngagements(workspaceId as string, options),
    enabled: Boolean(workspaceId),
  });
}

export default useGetEngagements;
