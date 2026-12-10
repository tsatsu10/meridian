import { updateContact } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import type { UpdateContactInput } from "@/fetchers/clients/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useUpdateContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      clientId,
      contactId,
      patch,
    }: {
      workspaceId: string;
      clientId: string;
      contactId: string;
      patch: UpdateContactInput;
    }) => updateContact(clientId, contactId, patch),
    // Setting a primary demotes the others, so refetch the whole list.
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent and leave a duplicate (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: (_data, { workspaceId, clientId }) =>
      queryClient.invalidateQueries({
        queryKey: clientKeys.contacts(workspaceId, clientId),
      }),
  });
}

export default useUpdateContact;
