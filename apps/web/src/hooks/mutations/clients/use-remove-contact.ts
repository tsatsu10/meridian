import { removeContact } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useRemoveContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      clientId,
      contactId,
    }: {
      workspaceId: string;
      clientId: string;
      contactId: string;
    }) => removeContact(clientId, contactId),
    onSuccess: (_data, { workspaceId, clientId }) =>
      queryClient.invalidateQueries({
        queryKey: clientKeys.contacts(workspaceId, clientId),
      }),
  });
}

export default useRemoveContact;
