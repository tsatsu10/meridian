/**
 * Who may read whose time entries (ruling R30): another person's entry, and
 * the task's entry list, are visible only to canViewClients holders. Everyone
 * else sees their own and gets a 404 on a colleague's, so existence does not
 * leak. Real DB and real app: the mock DB discards where() predicates.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assignRole,
  bootApp,
  connect,
  cookie,
  createUser,
  createWorkspace,
  type TestApp,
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
const roles = ["contractor", "manager", "member", "viewer", "client"] as const;
type Who = (typeof roles)[number];
const ROLE_OF: Record<Who, string> = {
  contractor: "contractor",
  manager: "workspace-manager",
  member: "member",
  viewer: "project-viewer",
  client: "client",
};

describe.skipIf(!dbAvailable)("time entry visibility (integration)", () => {
  let app: TestApp;
  const users = {} as Record<Who, { id: string; token: string }>;
  let workspaceId = "";
  let taskId = "";
  const entryOf = {} as Record<Who, string>;

  const get = (as: Who, path: string) =>
    app.request(path, { headers: cookie(users[as].token) });

  async function taskList(as: Who): Promise<string[]> {
    const res = await get(as, `/api/time-entry/task/${taskId}`);
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string }[];
    return rows.map((r) => r.id).sort();
  }

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const u = await createUser(`vis-${key}`, RUN);
      users[key] = { id: u.id, token: u.token };
    }
    workspaceId = await createWorkspace(users.manager.id, `Vis WS ${RUN}`);
    for (const key of roles) {
      await assignRole(users[key].id, ROLE_OF[key], workspaceId);
    }
    const db = getDatabase();
    const [project] = await db
      .insert(projectTable)
      .values({ name: "P", workspaceId, ownerId: users.manager.id })
      .returning();
    if (!project) throw new Error("fixture project not created");
    const [task] = await db
      .insert(taskTable)
      .values({ projectId: project.id, title: "T" })
      .returning();
    if (!task) throw new Error("fixture task not created");
    taskId = task.id;
    const start = new Date("2026-03-01T00:00:00Z");
    for (const key of roles) {
      const [entry] = await db
        .insert(timeEntryTable)
        .values({
          projectId: project.id,
          taskId,
          userId: users[key].id,
          startTime: start,
          endTime: new Date(start.getTime() + 3_600_000),
          durationSeconds: 3600,
          isBillable: true,
          billRate: 15000,
          costRate: 6000,
        })
        .returning();
      if (!entry) throw new Error("fixture entry not created");
      entryOf[key] = entry.id;
    }
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db.delete(userTable).where(
      inArray(
        userTable.id,
        Object.values(users).map((u) => u.id),
      ),
    );
  });

  describe("GET /api/time-entry/:id", () => {
    it.each(["viewer", "client", "contractor"] as const)(
      "%s gets 404 on a colleague's entry",
      async (who) => {
        const res = await get(who, `/api/time-entry/${entryOf.manager}`);
        expect(res.status).toBe(404);
        expect(JSON.stringify(await res.json())).not.toContain("15000");
      },
    );

    it("the caller's own entry is always readable", async () => {
      const res = await get(
        "contractor",
        `/api/time-entry/${entryOf.contractor}`,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { id: string };
      expect(body.id).toBe(entryOf.contractor);
    });

    it.each(["manager", "member"] as const)(
      "%s (canViewClients) reads a colleague's entry",
      async (who) => {
        const res = await get(who, `/api/time-entry/${entryOf.contractor}`);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { billRate: number };
        expect(body.billRate).toBe(15000);
      },
    );
  });

  describe("GET /api/time-entry/task/:taskId", () => {
    it.each(["viewer", "client", "contractor"] as const)(
      "%s sees only their own entries",
      async (who) => {
        expect(await taskList(who)).toEqual([entryOf[who]]);
      },
    );

    it.each(["manager", "member"] as const)(
      "%s (canViewClients) sees every entry on the task",
      async (who) => {
        expect(await taskList(who)).toEqual(Object.values(entryOf).sort());
      },
    );
  });
});
