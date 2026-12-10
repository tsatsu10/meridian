import { getClientProjects } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useQuery } from "@tanstack/react-query";

function useGetClientProjects(
  workspaceId: string | undefined,
  clientId: string | undefined,
) {
  return useQuery({
    queryKey: clientKeys.projects(workspaceId ?? "", clientId ?? ""),
    queryFn: () => getClientProjects(clientId as string),
    enabled: Boolean(workspaceId && clientId),
  });
}

export default useGetClientProjects;
