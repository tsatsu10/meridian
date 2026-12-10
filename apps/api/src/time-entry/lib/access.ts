import { and, desc, eq } from "drizzle-orm";
import { CLIENT_READ, CLIENT_WRITE } from "../../clients/lib/authorize";
import { getDatabase } from "../../database/connection";
import {
  projectTable,
  roleAssignmentTable,
  userTable,
} from "../../database/schema";
import { applyCustomPermissionOverride } from "../../middlewares/custom-permission-override";
import {
  checkProjectAccess,
  checkWorkspacePermission,
} from "../../middlewares/rbac";
import { resolveRolePermissions } from "../../roles/lib/resolve-role-permissions";
import type { PermissionAction } from "../../types/rbac";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors";
import type { TimeEntry } from "./stop-running";

/** Who may start a timer (R5). Contractors yes; clients and viewers no. */
export const TRACK_TIME: PermissionAction = "canTrackTime";

type Assignment = { role: string; projectIds: unknown };

/**
 * The caller's ONE governing assignment in a workspace: the most recent
 * active one. Authorization and the rate ladder's role rung both read this,
 * so a timer is never priced under a different role from the one that
 * allowed it.
 */
export async function currentAssignment(
  userId: string,
  workspaceId: string,
): Promise<Assignment | undefined> {
  const [assignment] = await getDatabase()
    .select({
      role: roleAssignmentTable.role,
      projectIds: roleAssignmentTable.projectIds,
    })
    .from(roleAssignmentTable)
    .where(
      and(
        eq(roleAssignmentTable.userId, userId),
        eq(roleAssignmentTable.workspaceId, workspaceId),
        eq(roleAssignmentTable.isActive, true),
      ),
    )
    .orderBy(desc(roleAssignmentTable.assignedAt), desc(roleAssignmentTable.id))
    .limit(1);
  return assignment;
}

/** A non-empty projectIds array restricts the assignment to those projects. */
function excludesProject(assignment: Assignment, projectId: string): boolean {
  const ids = assignment.projectIds;
  return Array.isArray(ids) && ids.length > 0 && !ids.includes(projectId);
}

export type ProjectGrant = {
  workspaceId: string;
  /** The governing assignment's role; null only under the demo-admin bypass. */
  role: string | null;
};

/**
 * Time-entry authorization for one project:
 *
 * - The caller must hold an active role in the workspace that OWNS the
 *   project (checkProjectAccess). Anyone else gets a 404 naming `entityName`,
 *   never a confirmation that another tenant's row exists.
 * - If the governing assignment is restricted to specific projects
 *   (non-empty projectIds), the project must be one of them; otherwise 404
 *   as well. checkProjectAccess is membership-only and ignores projectIds,
 *   which would let a contractor scoped to one project log billable time on
 *   every project in the workspace. The restriction is applied here, for the
 *   time-entry module only, so the app-wide helper keeps its behaviour.
 * - With `permission`, the governing assignment's role (plus any custom
 *   override scoped to this workspace or project) must grant it; a member
 *   lacking it gets a 403.
 */
export async function authorizeProject(
  userEmail: string | undefined,
  projectId: string,
  entityName: string,
  permission?: PermissionAction,
): Promise<ProjectGrant> {
  const access = await checkProjectAccess(userEmail, projectId);
  if (!access.allowed) {
    if (access.status === 401) throw new UnauthorizedError();
    throw new NotFoundError(entityName);
  }

  const db = getDatabase();
  const [project] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);
  if (!project) throw new NotFoundError(entityName);
  const { workspaceId } = project;

  const [user] = userEmail
    ? await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.email, userEmail))
        .limit(1)
    : [];
  const assignment = user
    ? await currentAssignment(user.id, workspaceId)
    : undefined;
  // checkProjectAccess admitted the caller, so a missing assignment means the
  // demo-mode admin bypass, which skips every check below by design.
  if (!user || !assignment) return { workspaceId, role: null };

  if (excludesProject(assignment, projectId)) {
    throw new NotFoundError(entityName);
  }

  if (permission) {
    const granted =
      (await resolveRolePermissions(assignment.role, workspaceId))[
        permission
      ] === true;
    const allowed = await applyCustomPermissionOverride(
      user.id,
      permission,
      granted,
      { workspaceId, projectId },
    );
    if (!allowed) {
      throw new ForbiddenError(
        "You do not have permission to track time in this workspace.",
      );
    }
  }

  return { workspaceId, role: assignment.role };
}

/**
 * Workspace-level time-tracking gate (no project involved): the caller needs
 * an active assignment in the workspace (else 404, never confirming the
 * workspace exists) whose role, with any workspace-scoped custom override,
 * grants canTrackTime (else 403). Same assignment and override rules as
 * authorizeProject.
 */
export async function authorizeWorkspaceTracking(
  userEmail: string | undefined,
  workspaceId: string,
): Promise<void> {
  if (!userEmail) throw new UnauthorizedError();
  const [user] = await getDatabase()
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, userEmail))
    .limit(1);
  if (!user) throw new UnauthorizedError();
  const assignment = await currentAssignment(user.id, workspaceId);
  if (!assignment) throw new NotFoundError("Workspace");
  const granted =
    (await resolveRolePermissions(assignment.role, workspaceId))[TRACK_TIME] ===
    true;
  const allowed = await applyCustomPermissionOverride(
    user.id,
    TRACK_TIME,
    granted,
    { workspaceId },
  );
  if (!allowed) {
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

/**
 * Whether the caller may see other people's time entries in a workspace
 * (R30): canViewClients, with the workspace custom-permission override
 * applied. Bill rates and descriptions are commercial; everyone else sees
 * only their own entries.
 */
export async function maySeeColleaguesTime(
  userEmail: string | undefined,
  workspaceId: string,
): Promise<boolean> {
  return (await checkWorkspacePermission(userEmail, workspaceId, CLIENT_READ))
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
