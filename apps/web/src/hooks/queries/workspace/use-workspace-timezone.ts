import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api-request";
import useWorkspaceStore from "@/store/workspace";

/**
 * The workspace's IANA timezone. Shares the settings page's query key, so both
 * read one cached response. Falls back to UTC until it loads (the workspace
 * default), never to the browser's zone.
 */
function useWorkspaceTimezone(): { timezone: string; isLoading: boolean } {
  const workspaceId = useWorkspaceStore((s) => s.workspace?.id);
  const query = useQuery({
    queryKey: ["workspace-settings", workspaceId],
    queryFn: () =>
      apiRequest<{ timezone?: string }>(`/workspaces/${workspaceId}/settings`),
    enabled: !!workspaceId,
    staleTime: 5 * 60_000,
  });
  return {
    timezone: query.data?.timezone || "UTC",
    isLoading: !!workspaceId && query.isPending,
  };
}

export default useWorkspaceTimezone;
