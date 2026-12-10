import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable, type Client } from "../../database/schema";
import {
  checkWorkspacePermission,
  type WorkspacePermissionResult,
} from "../../middlewares/rbac";
import type { PermissionAction } from "../../types/rbac";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../utils/errors";

/** The two keys every route in this module gates on. */
export const CLIENT_READ: PermissionAction = "canViewClients";
export const CLIENT_WRITE: PermissionAction = "canManageClients";

/**
 * checkWorkspacePermission answers 403 both for "not a member" and for "a
 * member lacking the key". Only the latter carries `required`.
 */
function isMember(result: WorkspacePermissionResult): boolean {
  return result.body !== undefined && "required" in result.body;
}

function denial(result: WorkspacePermissionResult): Error {
  if (result.status === 401) return new UnauthorizedError();
  if (result.status === 404) return new NotFoundError("User");
  return new ForbiddenError(
    "You do not have permission to do that in this workspace.",
  );
}

/**
 * For routes whose workspace is supplied by the caller (list, create).
 * Throws unless the caller holds `permission` in `workspaceId`.
 */
export async function authorizeWorkspace(
  userEmail: string | undefined,
  workspaceId: string,
  permission: PermissionAction,
): Promise<void> {
  const result = await checkWorkspacePermission(
    userEmail,
    workspaceId,
    permission,
  );
  if (!result.allowed) throw denial(result);
}

/**
 * The one rule that decides what a child-row route may reveal. Call it with
 * the workspace the loaded row belongs to (never one the caller supplied).
 * Contacts and engagements reuse it; only the row fetch differs.
 *
 * - caller is not in the row's workspace -> 404 (never confirm that another
 *   tenant's row exists)
 * - caller is a member lacking `permission` -> 403
 * - unauthenticated -> 401
 */
export async function authorizeLoadedRow(
  userEmail: string | undefined,
  rowWorkspaceId: string,
  permission: PermissionAction,
  entityName: string,
): Promise<void> {
  const result = await checkWorkspacePermission(
    userEmail,
    rowWorkspaceId,
    permission,
  );
  if (result.allowed) return;
  if (result.status === 403 && !isMember(result)) {
    throw new NotFoundError(entityName);
  }
  throw denial(result);
}

/**
 * Load a client by id, then authorize the caller against the workspace the
 * row actually belongs to. A missing row is a 404; see authorizeLoadedRow
 * for the rest.
 */
export async function loadAuthorizedClient(
  userEmail: string | undefined,
  clientId: string,
  permission: PermissionAction,
): Promise<Client> {
  const [client] = await getDatabase()
    .select()
    .from(clientTable)
    .where(eq(clientTable.id, clientId))
    .limit(1);
  if (!client) throw new NotFoundError("Client");

  await authorizeLoadedRow(userEmail, client.workspaceId, permission, "Client");
  return client;
}
