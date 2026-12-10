import type { CreateEngagementInput } from "@/fetchers/clients/types";
import { createEngagement } from "@/fetchers/engagements/engagements";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterEngagementChange } from "./invalidate";

function useCreateEngagement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      workspaceId,
      input,
    }: {
      workspaceId: string;
      input: CreateEngagementInput;
    }) => createEngagement(workspaceId, input),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId }) =>
      invalidateAfterEngagementChange(queryClient, workspaceId),
  });
}

export default useCreateEngagement;
