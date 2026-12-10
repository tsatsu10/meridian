import { rateCardKeys } from "@/fetchers/rate-cards/keys";
import { supersedeRateCard } from "@/fetchers/rate-cards/rate-cards";
import type { SupersedeRateCardInput } from "@/fetchers/rate-cards/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useSupersedeRateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      rateCardId,
      patch,
    }: {
      workspaceId: string;
      rateCardId: string;
      patch: SupersedeRateCardInput;
    }) => supersedeRateCard(rateCardId, patch),
    // Each PATCH inserts a card, so a retry would insert two.
    retry: false,
    onSuccess: (_card, { workspaceId }) =>
      queryClient.invalidateQueries({
        queryKey: rateCardKeys.all(workspaceId),
      }),
  });
}

export default useSupersedeRateCard;
