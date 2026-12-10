import { eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { projectTable, taskTable, userTable } from "../../database/schema";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { authorizeProject, TRACK_TIME } from "./access";

export type EntryContext = {
  project: {
    id: string;
    workspaceId: string;
    engagementId: string | null;
  };
  /** The governing assignment's role, the one that allowed the write. */
  role: string | null;
};

/**
 * Everything a time-entry write needs before it can price the entry:
 * authorization (canTrackTime, cross-workspace 404, R21 restriction), the
 * project's workspace and engagement, and a taskId check. Shared by the timer
 * and manual entry so both authorize and price under the same role. The caller
 * then stamps the rate with resolveRate using this context.
 */
export async function loadEntryContext(input: {
  userId: string;
  projectId: string;
  taskId?: string;
}): Promise<EntryContext> {
  const db = getDatabase();

  const [user] = await db
    .select({ email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, input.userId))
    .limit(1);
  if (!user) throw new NotFoundError("User");

  const grant = await authorizeProject(
    user.email,
    input.projectId,
    "Project",
    TRACK_TIME,
  );

  const [project] = await db
    .select({
      id: projectTable.id,
      workspaceId: projectTable.workspaceId,
      engagementId: projectTable.engagementId,
    })
    .from(projectTable)
    .where(eq(projectTable.id, input.projectId))
    .limit(1);
  if (!project) throw new NotFoundError("Project");

  if (input.taskId) {
    const [task] = await db
      .select({ projectId: taskTable.projectId })
      .from(taskTable)
      .where(eq(taskTable.id, input.taskId))
      .limit(1);
    if (task?.projectId !== project.id) {
      const message = "That task is not in this project.";
      throw new ValidationError(message, undefined, [
        { field: "taskId", message },
      ]);
    }
  }

  return { project, role: grant.role };
}
