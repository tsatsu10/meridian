import type { EngagementListOptions } from "./types";

/** Every key starts with the entity and the workspace, so one workspace's cache never bleeds into another's. */
export const clientKeys = {
  list: (ws: string, includeArchived?: boolean) =>
    includeArchived
      ? (["clients", ws, { includeArchived: true }] as const)
      : (["clients", ws] as const),
  detail: (ws: string, clientId: string) => ["clients", ws, clientId] as const,
  contacts: (ws: string, clientId: string) =>
    ["clients", ws, clientId, "contacts"] as const,
  projects: (ws: string, clientId: string) =>
    ["clients", ws, clientId, "projects"] as const,
};

export const engagementKeys = {
  all: (ws: string) => ["engagements", ws] as const,
  list: (ws: string, options: EngagementListOptions = {}) =>
    [
      "engagements",
      ws,
      { clientId: options.clientId, includeArchived: options.includeArchived },
    ] as const,
  detail: (ws: string, engagementId: string) =>
    ["engagements", ws, engagementId] as const,
};
