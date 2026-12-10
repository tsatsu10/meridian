import { restoreEngagement } from "@/fetchers/engagements/engagements";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterEngagementChange } from "./invalidate";

/** Undo an archive. Invalidates exactly what useArchiveEngagement does. */
function useRestoreEngagement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      engagementId,
    }: { workspaceId: string; engagementId: string }) =>
      restoreEngagement(engagementId),
    retry: false,
    onSuccess: (_data, { workspaceId }) =>
      invalidateAfterEngagementChange(queryClient, workspaceId),
  });
}

export default useRestoreEngagement;
