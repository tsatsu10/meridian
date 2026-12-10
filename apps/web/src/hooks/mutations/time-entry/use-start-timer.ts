import { startTimer } from "@/fetchers/time-entry/time-entry";
import type { StartTimerInput } from "@/fetchers/time-entry/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAfterTimeChange } from "./invalidate";

function useStartTimer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: StartTimerInput) => startTimer(input),
    // Not idempotent: a POST whose response is lost after commit would be
    // re-sent (main.tsx defaults mutations.retry to 1).
    retry: false,
    onSuccess: () => invalidateAfterTimeChange(queryClient),
  });
}

export default useStartTimer;
