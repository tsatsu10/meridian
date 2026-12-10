import { and, eq, sql } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { clientTable } from "../../database/schema";
import { ConflictError } from "../../utils/errors";

/**
 * Postgres unique_violation. Drizzle wraps the driver error, leaving the
 * SQLSTATE on `.cause`; an unwrapped driver error carries it directly.
 */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return (e?.cause?.code ?? e?.code) === "23505";
}

/** Is the client holding this name (case-insensitively) archived? */
async function holderIsArchived(
  workspaceId: string,
  name: string,
): Promise<boolean> {
  const [holder] = await getDatabase()
    .select({ isArchived: clientTable.isArchived })
    .from(clientTable)
    .where(
      and(
        eq(clientTable.workspaceId, workspaceId),
        sql`lower(${clientTable.name}) = lower(${name})`,
      ),
    )
    .limit(1);
  return holder?.isArchived ?? false;
}

/**
 * Run a write that may collide on uniq_client_workspace_name and turn the
 * constraint error into a message a person can act on. An archived client
 * still holds its name, so that message says it can be restored instead.
 * Any other error passes through untouched.
 */
export async function namingDuplicate<T>(
  workspaceId: string,
  name: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) {
      if (await holderIsArchived(workspaceId, name)) {
        throw new ConflictError(
          `There is already an archived client called ${name} in this workspace. Turn on Show archived in the client list and restore it instead.`,
        );
      }
      throw new ConflictError(
        `There is already a client called ${name} in this workspace.`,
      );
    }
    throw err;
  }
}
