import { getClients } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useQuery } from "@tanstack/react-query";

function useGetClients(
  workspaceId: string | undefined,
  options: { includeArchived?: boolean } = {},
) {
  return useQuery({
    queryKey: clientKeys.list(workspaceId ?? "", options.includeArchived),
    queryFn: () => getClients(workspaceId as string, options),
    enabled: Boolean(workspaceId),
  });
}

export default useGetClients;
