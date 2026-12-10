import { timeEntryKeys } from "@/fetchers/time-entry/keys";
import { getUnbilledValue } from "@/fetchers/time-entry/time-entry";
import type { UnbilledGroupBy } from "@/fetchers/time-entry/types";
import { useQuery } from "@tanstack/react-query";

function useUnbilledValue(
  workspaceId: string | undefined,
  groupBy: UnbilledGroupBy,
) {
  return useQuery({
    queryKey: timeEntryKeys.unbilled(workspaceId ?? "", groupBy),
    queryFn: () => getUnbilledValue(workspaceId as string, groupBy),
    enabled: Boolean(workspaceId),
  });
}

export default useUnbilledValue;
