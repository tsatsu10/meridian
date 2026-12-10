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
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId, clientId }) =>
      queryClient.invalidateQueries({
        queryKey: clientKeys.contacts(workspaceId, clientId),
      }),
  });
}

export default useRemoveContact;
