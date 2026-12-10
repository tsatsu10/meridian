/**
 * Deleting a task must not destroy the billable time logged against it:
 * project_id is the billing link, task_id only a refinement (migration 0008).
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assignRole,
  connect,
  createUser,
  createWorkspace,
} from "../../clients/__tests__/harness";
import { getDatabase } from "../../database/connection";
import {
  projectTable,
  taskTable,
  timeEntryTable,
  userTable,
  workspaceTable,
} from "../../database/schema";

const dbAvailable = await connect();
const RUN = `${Date.now()}`;

describe.skipIf(!dbAvailable)("task deletion vs time entries", () => {
  let userId = "";
  let workspaceId = "";
  let projectId = "";
  let taskId = "";

  beforeAll(async () => {
    const user = await createUser("taskdel", RUN);
    userId = user.id;
    workspaceId = await createWorkspace(userId, `Task delete WS ${RUN}`);
    await assignRole(userId, "workspace-manager", workspaceId);
    const db = getDatabase();
    const [project] = await db
      .insert(projectTable)
      .values({ name: "P", workspaceId, ownerId: userId })
      .returning();
    if (!project) throw new Error("fixture project not created");
    projectId = project.id;
    const [task] = await db
      .insert(taskTable)
      .values({ projectId, title: "T" })
      .returning();
    if (!task) throw new Error("fixture task not created");
    taskId = task.id;
  }, 60_000);

  afterAll(async () => {
    if (!dbAvailable) return;
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db.delete(userTable).where(inArray(userTable.id, [userId]));
  });

  it("keeps the entry, on the same project with its stamped rates, with task_id null", async () => {
    const db = getDatabase();
    const start = new Date("2026-03-01T00:00:00Z");
    const [entry] = await db
      .insert(timeEntryTable)
      .values({
        projectId,
        taskId,
        userId,
        startTime: start,
        endTime: new Date(start.getTime() + 3_600_000),
        durationSeconds: 3600,
        isBillable: true,
        billRate: 15000,
        costRate: 6000,
      })
      .returning();
    if (!entry) throw new Error("fixture entry not created");

    await db.delete(taskTable).where(eq(taskTable.id, taskId));

    const [after] = await db
      .select()
      .from(timeEntryTable)
      .where(eq(timeEntryTable.id, entry.id));
    expect(after).toBeDefined();
    expect(after?.taskId).toBeNull();
    expect(after?.projectId).toBe(projectId);
    expect(after?.billRate).toBe(15000);
    expect(after?.costRate).toBe(6000);
    expect(after?.durationSeconds).toBe(3600);
  });
});
