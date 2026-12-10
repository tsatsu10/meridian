import type { UnbilledGroupBy } from "./types";

export const timeEntryKeys = {
  running: () => ["time-entry", "running"] as const,
  entriesAll: () => ["time-entry", "entries"] as const,
  entries: (from: string, to: string) =>
    ["time-entry", "entries", from, to] as const,
  context: (workspaceId: string) =>
    ["time-entry", "context", workspaceId] as const,
  unbilledAll: () => ["time-entry", "unbilled"] as const,
  unbilled: (workspaceId: string, groupBy: UnbilledGroupBy) =>
    ["time-entry", "unbilled", workspaceId, groupBy] as const,
};
