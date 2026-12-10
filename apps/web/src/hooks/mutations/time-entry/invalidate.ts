import { timeEntryKeys } from "@/fetchers/time-entry/keys";
import type { QueryClient } from "@tanstack/react-query";

/**
 * Any timer or entry change can move the running timer, the entries list and
 * the unbilled totals, so all three prefixes are invalidated.
 */
export function invalidateAfterTimeChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: timeEntryKeys.running() }),
    queryClient.invalidateQueries({ queryKey: timeEntryKeys.entriesAll() }),
    queryClient.invalidateQueries({ queryKey: timeEntryKeys.unbilledAll() }),
  ]);
}
