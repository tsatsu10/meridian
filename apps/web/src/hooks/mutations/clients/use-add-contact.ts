import { addContact } from "@/fetchers/clients/clients";
import { clientKeys } from "@/fetchers/clients/keys";
import type { ContactInput } from "@/fetchers/clients/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

function useAddContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      clientId,
      input,
    }: {
      workspaceId: string;
      clientId: string;
      input: ContactInput;
    }) => addContact(clientId, input),
    onSuccess: (_data, { workspaceId, clientId }) =>
      queryClient.invalidateQueries({
        queryKey: clientKeys.contacts(workspaceId, clientId),
      }),
  });
}

export default useAddContact;
