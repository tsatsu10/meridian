import { archiveEngagement } from "@/fetchers/engagements/engagements";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterEngagementChange } from "./invalidate";

function useArchiveEngagement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      engagementId,
    }: { workspaceId: string; engagementId: string }) =>
      archiveEngagement(engagementId),
    onSuccess: (_data, { workspaceId }) =>
      invalidateAfterEngagementChange(queryClient, workspaceId),
  });
}

export default useArchiveEngagement;
