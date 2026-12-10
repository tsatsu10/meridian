import { logTime } from "@/fetchers/time-entry/time-entry";
import type { LogTimeInput } from "@/fetchers/time-entry/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterTimeChange } from "./invalidate";

function useLogTime() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LogTimeInput) => logTime(input),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: () => invalidateAfterTimeChange(queryClient),
  });
}

export default useLogTime;
