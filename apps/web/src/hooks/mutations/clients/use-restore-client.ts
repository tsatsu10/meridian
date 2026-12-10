import { restoreClient } from "@/fetchers/clients/clients";
import { clientKeys, engagementKeys } from "@/fetchers/clients/keys";
import { useMutation, useQueryClient } from "@tanstack/react-query";

/** Undo an archive. Invalidates exactly what useArchiveClient does. */
function useRestoreClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId }: { workspaceId: string; clientId: string }) =>
      restoreClient(clientId),
    retry: false,
    onSuccess: (_data, { workspaceId, clientId }) =>
      Promise.all([
        // Prefix match: the list in both variants plus this client's subtree.
        queryClient.invalidateQueries({
          queryKey: clientKeys.list(workspaceId),
        }),
        queryClient.invalidateQueries({
          queryKey: clientKeys.detail(workspaceId, clientId),
        }),
        queryClient.invalidateQueries({
          queryKey: engagementKeys.all(workspaceId),
        }),
      ]),
  });
}

export default useRestoreClient;
