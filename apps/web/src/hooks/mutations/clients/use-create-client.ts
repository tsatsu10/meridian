import { createClient } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import type { CreateClientInput } from "@/fetchers/clients/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useCreateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      workspaceId,
      input,
    }: {
      workspaceId: string;
      input: CreateClientInput;
    }) => createClient(workspaceId, input),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId }) =>
      queryClient.invalidateQueries({ queryKey: clientKeys.list(workspaceId) }),
  });
}

export default useCreateClient;
