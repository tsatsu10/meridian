import type { UpdateEngagementInput } from "@/fetchers/clients/types";
import { updateEngagement } from "@/fetchers/engagements/engagements";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterEngagementChange } from "./invalidate";

function useUpdateEngagement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      engagementId,
      patch,
    }: {
      workspaceId: string;
      engagementId: string;
      patch: UpdateEngagementInput;
    }) => updateEngagement(engagementId, patch),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId }) =>
      invalidateAfterEngagementChange(queryClient, workspaceId),
  });
}

export default useUpdateEngagement;
