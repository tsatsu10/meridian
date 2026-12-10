import { clientKeys, engagementKeys } from "@/fetchers/clients/keys";
import type { QueryClient } from "@tanstack/react-query";

/**
 * An engagement change moves the clients list (engagementCount, openValueMinor,
 * lastActivityAt) and the client detail subtree (projects carry the engagement
 * name), so both prefixes are invalidated.
 */
export function invalidateAfterEngagementChange(
  queryClient: QueryClient,
  workspaceId: string,
) {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: engagementKeys.all(workspaceId),
    }),
    queryClient.invalidateQueries({ queryKey: clientKeys.list(workspaceId) }),
  ]);
}
