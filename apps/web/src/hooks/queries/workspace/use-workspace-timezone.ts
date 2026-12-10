import { useQuery } from "@tanstack/react-query";
import { timeEntryKeys } from "@/fetchers/time-entry/keys";
import { getTimeEntryContext } from "@/fetchers/time-entry/time-entry";
import useWorkspaceStore from "@/store/workspace";

/**
 * The workspace's IANA timezone, from the time-entry context endpoint (open to
 * every role that can track time; the settings endpoint is not).
 *
 * `timezone` is null until it is known. There is deliberately no fallback:
 * the workspace day is a billing field, so callers must wait (or show the
 * error) rather than guess UTC or the browser's zone.
 */
function useWorkspaceTimezone(): {
  timezone: string | null;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
} {
  const workspaceId = useWorkspaceStore((s) => s.workspace?.id);
  const query = useQuery({
    queryKey: timeEntryKeys.context(workspaceId ?? ""),
    queryFn: () => getTimeEntryContext(workspaceId ?? ""),
    enabled: !!workspaceId,
    staleTime: 5 * 60_000,
  });
  return {
    timezone: query.data?.timezone ?? null,
    isLoading: !!workspaceId && query.isPending,
    isError: query.isError,
    error: query.error,
  };
}

export default useWorkspaceTimezone;
