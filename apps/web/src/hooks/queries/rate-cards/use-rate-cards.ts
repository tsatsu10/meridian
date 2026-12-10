import { rateCardKeys } from "@/fetchers/rate-cards/keys";
import { getRateCards } from "@/fetchers/rate-cards/rate-cards";
import { useQuery } from "@tanstack/react-query";

function useRateCards(workspaceId: string | undefined, engagementId?: string) {
  return useQuery({
    queryKey: rateCardKeys.list(workspaceId ?? "", engagementId),
    queryFn: () => getRateCards(workspaceId as string, engagementId),
    enabled: Boolean(workspaceId),
  });
}

export default useRateCards;
