import { getContacts } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useQuery } from "@tanstack/react-query";

function useGetClientContacts(
  workspaceId: string | undefined,
  clientId: string | undefined,
) {
  return useQuery({
    queryKey: clientKeys.contacts(workspaceId ?? "", clientId ?? ""),
    queryFn: () => getContacts(clientId as string),
    enabled: Boolean(workspaceId && clientId),
  });
}

export default useGetClientContacts;
