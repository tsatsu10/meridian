import { confirmEntry } from "@/fetchers/time-entry/time-entry";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterTimeChange } from "./invalidate";

function useConfirmEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entryId }: { entryId: string }) => confirmEntry(entryId),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: () => invalidateAfterTimeChange(queryClient),
  });
}

export default useConfirmEntry;
