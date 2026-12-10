import { rateCardKeys } from "@/fetchers/rate-cards/keys";
import { createRateCard } from "@/fetchers/rate-cards/rate-cards";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useCreateRateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createRateCard,
    // Not idempotent: a retried POST after a lost response would add a second card.
    retry: false,
    onSuccess: (_card, { workspaceId }) =>
      queryClient.invalidateQueries({
        queryKey: rateCardKeys.all(workspaceId),
      }),
  });
}

export default useCreateRateCard;
