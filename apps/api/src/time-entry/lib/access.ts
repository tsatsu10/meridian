import { eq } from "drizzle-orm";
import { CLIENT_WRITE } from "../../clients/lib/authorize";
import { getDatabase } from "../../database/connection";
import { projectTable } from "../../database/schema";
import {
  checkProjectAccess,
  checkProjectPermission,
  checkWorkspacePermission,
} from "../../middlewares/rbac";
import type { PermissionAction } from "../../types/rbac";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors";
import type { TimeEntry } from "./stop-running";

/** Who may start a timer (R5). Contractors yes; clients and viewers no. */
export const TRACK_TIME: PermissionAction = "canTrackTime";

/**
 * The caller must hold an active role in the workspace that OWNS the project.
 * Anyone else gets a 404 naming `entityName`, never a confirmation that
 * another tenant's row exists. With `permission`, a member of that workspace
 * lacking it gets a 403.
 */
export async function authorizeProject(
  userEmail: string | undefined,
  projectId: string,
  entityName: string,
  permission?: PermissionAction,
): Promise<void> {
  const access = await checkProjectAccess(userEmail, projectId);
  if (!access.allowed) {
    if (access.status === 401) throw new UnauthorizedError();
    throw new NotFoundError(entityName);
  }
  if (!permission) return;
  const result = await checkProjectPermission(userEmail, projectId, permission);
  if (!result.allowed) {
    throw new ForbiddenError(
      "You do not have permission to track time in this workspace.",
    );
  }
}

/** costRate is payroll: shown only to a caller who can manage clients. */
async function maySeeCost(
  userEmail: string | undefined,
  workspaceId: string,
): Promise<boolean> {
  return (await checkWorkspacePermission(userEmail, workspaceId, CLIENT_WRITE))
    .allowed;
}

export type TimeEntryDto = Omit<TimeEntry, "costRate"> & {
  /** Absent (not null) unless the caller may see payroll cost. */
  costRate?: number | null;
};

/** Strip costRate unless the caller may see it in the entry's workspace (R6). */
export async function presentEntry(
  userEmail: string | undefined,
  entry: TimeEntry,
): Promise<TimeEntryDto> {
  const [project] = await getDatabase()
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, entry.projectId))
    .limit(1);
  if (project && (await maySeeCost(userEmail, project.workspaceId))) {
    return entry;
  }
  const { costRate: _cost, ...rest } = entry;
  return rest;
}
