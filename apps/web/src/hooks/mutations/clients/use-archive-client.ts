import { archiveClient } from "@/fetchers/clients/clients";
import { clientKeys, engagementKeys } from "@/fetchers/clients/keys";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useArchiveClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId }: { workspaceId: string; clientId: string }) =>
      archiveClient(clientId),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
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

export default useArchiveClient;
