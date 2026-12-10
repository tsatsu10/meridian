import { getClient } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useQuery } from "@tanstack/react-query";

function useGetClient(
  workspaceId: string | undefined,
  clientId: string | undefined,
) {
  return useQuery({
    queryKey: clientKeys.detail(workspaceId ?? "", clientId ?? ""),
    queryFn: () => getClient(clientId as string),
    enabled: Boolean(workspaceId && clientId),
  });
}

export default useGetClient;
