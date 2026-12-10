import { getClients } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useQuery } from "@tanstack/react-query";

function useGetClients(
  workspaceId: string | undefined,
  options: { includeArchived?: boolean; enabled?: boolean } = {},
) {
  const { includeArchived, enabled = true } = options;
  return useQuery({
    queryKey: clientKeys.list(workspaceId ?? "", includeArchived),
    queryFn: () => getClients(workspaceId as string, { includeArchived }),
    enabled: Boolean(workspaceId) && enabled,
  });
}

export default useGetClients;
