import { ConflictError } from "../../utils/errors";

/**
 * Postgres unique_violation. Drizzle wraps the driver error, leaving the
 * SQLSTATE on `.cause`; an unwrapped driver error carries it directly.
 */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return (e?.cause?.code ?? e?.code) === "23505";
}

/**
 * Run a write that may collide on uniq_client_workspace_name and turn the
 * constraint error into a message a person can act on. Any other error
 * passes through untouched.
 */
export async function namingDuplicate<T>(
  name: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        `There is already a client called ${name} in this workspace.`,
      );
    }
    throw err;
  }
}
