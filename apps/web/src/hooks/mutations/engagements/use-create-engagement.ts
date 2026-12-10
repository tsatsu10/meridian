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
    onSuccess: (_data, { workspaceId }) =>
      invalidateAfterEngagementChange(queryClient, workspaceId),
  });
}

export default useCreateEngagement;
