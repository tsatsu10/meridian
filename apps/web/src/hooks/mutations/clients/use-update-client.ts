import { updateClient } from "@/fetchers/clients/clients";
import { clientKeys, engagementKeys } from "@/fetchers/clients/keys";
import type { UpdateClientInput } from "@/fetchers/clients/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useUpdateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      clientId,
      patch,
    }: {
      workspaceId: string;
      clientId: string;
      patch: UpdateClientInput;
    }) => updateClient(clientId, patch),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId }) =>
      Promise.all([
        // Prefix match: covers the list (both includeArchived variants) and
        // this client's detail. Only mounted queries refetch.
        queryClient.invalidateQueries({
          queryKey: clientKeys.list(workspaceId),
        }),
        // Engagement rows carry clientName.
        queryClient.invalidateQueries({
          queryKey: engagementKeys.all(workspaceId),
        }),
      ]),
  });
}

export default useUpdateClient;
