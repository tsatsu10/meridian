import { timeEntryKeys } from "@/fetchers/time-entry/keys";
import { getTimeEntries } from "@/fetchers/time-entry/time-entry";
import { useQuery } from "@tanstack/react-query";

/** `from` and `to` are ISO timestamps. */
function useTimeEntries(from: string, to: string) {
  return useQuery({
    queryKey: timeEntryKeys.entries(from, to),
    queryFn: () => getTimeEntries(from, to),
    enabled: Boolean(from) && Boolean(to),
  });
}

export default useTimeEntries;
