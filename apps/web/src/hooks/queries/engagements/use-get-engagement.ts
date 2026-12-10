import { engagementKeys } from "@/fetchers/clients/keys";
import { getEngagement } from "@/fetchers/engagements/engagements";
import { useQuery } from "@tanstack/react-query";

function useGetEngagement(
  workspaceId: string | undefined,
  engagementId: string | undefined,
) {
  return useQuery({
    queryKey: engagementKeys.detail(workspaceId ?? "", engagementId ?? ""),
    queryFn: () => getEngagement(engagementId as string),
    enabled: Boolean(workspaceId && engagementId),
  });
}

export default useGetEngagement;
