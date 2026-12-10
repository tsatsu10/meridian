import { timeEntryKeys } from "@/fetchers/time-entry/keys";
import { getRunningTimer } from "@/fetchers/time-entry/time-entry";
import { useQuery } from "@tanstack/react-query";

/** Polled so a timer started or stopped in another tab shows up here. */
export const RUNNING_TIMER_POLL_MS = 30_000;

function useRunningTimer() {
  return useQuery({
    queryKey: timeEntryKeys.running(),
    queryFn: getRunningTimer,
    refetchInterval: RUNNING_TIMER_POLL_MS,
    refetchOnWindowFocus: true,
  });
}

export default useRunningTimer;
