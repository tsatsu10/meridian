/**
 * Manual entry, confirming a flagged entry, and the caller's own entry list,
 * against a real database and the real app (the shared mock DB discards
 * where() predicates, so it cannot prove scoping or restriction).
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
  clientTable,
  engagementTable,
  projectTable,
  rateCardTable,
  roleAssignmentTable,
  taskTable,
  timeEntryTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import confirmEntry from "../controllers/confirm-entry";
import logTime from "../controllers/log-time";
import { workspaceDay } from "../lib/workspace-day";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const TZ = "Pacific/Auckland";
const roles = ["member", "peer", "manager", "outsider", "contractor"] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("manual time entry (integration)", () => {
  let app: TestApp;
  const users = {} as Record<Who, { id: string; token: string; email: string }>;
  let workspaceId = "";
  let foreignWorkspaceId = "";
  let projectId = "";
  let internalProjectId = "";
  let secondProjectId = "";
  let taskId = "";
  let internalTaskId = "";
  const userId = () => users.member.id;

  function call(
    as: Who,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ) {
    return app.request(path, {
      method: init.method ?? "GET",
      headers: {
        ...cookie(users[as].token),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  }

  async function insertProject(
    ws: string,
    ownerId: string,
    name: string,
    engagementId: string | null,
  ) {
    const [row] = await getDatabase()
      .insert(projectTable)
      .values({ name, workspaceId: ws, ownerId, engagementId })
      .returning();
    if (!row) throw new Error("fixture project not created");
    return row.id;
  }

  async function insertTask(project: string, title: string) {
    const [row] = await getDatabase()
      .insert(taskTable)
      .values({ projectId: project, title })
      .returning();
    if (!row) throw new Error("fixture task not created");
    return row.id;
  }

  async function insertFlagged(owner: string, project: string) {
    const start = new Date("2026-03-01T00:00:00Z");
    const [row] = await getDatabase()
      .insert(timeEntryTable)
      .values({
        projectId: project,
        userId: owner,
        startTime: start,
        endTime: new Date(start.getTime() + 30 * 3_600_000),
        durationSeconds: 30 * 3600,
        needsReview: true,
        isBillable: false,
        source: "timer",
        costRate: 4000,
      })
      .returning();
    if (!row) throw new Error("fixture entry not created");
    return row;
  }

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`log-${key}`, RUN);
      users[key] = { id: user.id, token: user.token, email: user.email };
    }
    workspaceId = await createWorkspace(users.manager.id, `Log WS ${RUN}`);
    foreignWorkspaceId = await createWorkspace(
      users.outsider.id,
      `Log Foreign ${RUN}`,
    );
    const db = getDatabase();
    await db
      .update(workspaceTable)
      .set({ timezone: TZ })
      .where(eq(workspaceTable.id, workspaceId));
    await assignRole(users.manager.id, "workspace-manager", workspaceId);
    await assignRole(users.member.id, "member", workspaceId);
    await assignRole(users.peer.id, "member", workspaceId);
    await assignRole(
      users.outsider.id,
      "workspace-manager",
      foreignWorkspaceId,
    );

    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId, name: `Log Co ${RUN}`, currency: "GBP" })
      .returning();
    if (!client) throw new Error("fixture client not created");
    const [engagement] = await db
      .insert(engagementTable)
      .values({
        workspaceId,
        clientId: client.id,
        name: "Log engagement",
        type: "time_and_materials",
      })
      .returning();
    if (!engagement) throw new Error("fixture engagement not created");

    projectId = await insertProject(
      workspaceId,
      users.manager.id,
      "Client project",
      engagement.id,
    );
    secondProjectId = await insertProject(
      workspaceId,
      users.manager.id,
      "Second client project",
      engagement.id,
    );
    internalProjectId = await insertProject(
      workspaceId,
      users.manager.id,
      "Internal project",
      null,
    );
    taskId = await insertTask(projectId, "Client task");
    internalTaskId = await insertTask(internalProjectId, "Internal task");

    await db.insert(roleAssignmentTable).values({
      userId: users.contractor.id,
      role: "contractor",
      workspaceId,
      projectIds: [projectId],
    });
    await db.insert(rateCardTable).values({
      workspaceId,
      billRate: 15000,
      costRate: 6000,
      effectiveFrom: new Date("2020-01-01T00:00:00Z"),
    });
  }, 120_000);

  beforeEach(async () => {
    await getDatabase()
      .delete(timeEntryTable)
      .where(
        inArray(
          timeEntryTable.userId,
          Object.values(users).map((u) => u.id),
        ),
      );
  });

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [workspaceId, foreignWorkspaceId]));
    await db.delete(userTable).where(
      inArray(
        userTable.id,
        Object.values(users).map((u) => u.id),
      ),
    );
  });

  describe("logTime", () => {
    it("logs time against a project with no task", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 3600,
        on: "2026-03-01",
        description: "Workshop",
      });
      expect(e.taskId).toBeNull();
      expect(e.durationSeconds).toBe(3600);
      expect(e.isActive).toBe(false);
      expect(e.needsReview).toBe(false);
      expect(e.description).toBe("Workshop");
      expect(e.endTime?.getTime()).toBe(e.startTime.getTime() + 3_600_000);
      expect(e.billRate).toBe(15000);
      expect(e.costRate).toBe(6000);
    });

    it("records the source as manual", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 9000,
        on: "2026-03-01",
      });
      expect(e.source).toBe("manual");
    });

    it("accepts a task that belongs to the project", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        taskId,
        durationSeconds: 60,
        on: "2026-03-01",
      });
      expect(e.taskId).toBe(taskId);
    });

    it("rejects a task from another project", async () => {
      await expect(
        logTime({
          userId: userId(),
          projectId,
          taskId: internalTaskId,
          durationSeconds: 60,
          on: "2026-03-01",
        }),
      ).rejects.toThrow(/not in this project/i);
      await expect(
        logTime({
          userId: userId(),
          projectId,
          taskId: "no-such-task",
          durationSeconds: 60,
          on: "2026-03-01",
        }),
      ).rejects.toThrow(/not in this project/i);
    });

    it("defaults billable from the project's engagement", async () => {
      const billable = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 3600,
        on: "2026-03-01",
      });
      expect(billable.isBillable).toBe(true);
      const internal = await logTime({
        userId: userId(),
        projectId: internalProjectId,
        durationSeconds: 3600,
        on: "2026-03-01",
      });
      expect(internal.isBillable).toBe(false);
    });

    it("allows explicitly non-billable time on an engagement project", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 3600,
        on: "2026-03-01",
        isBillable: false,
      });
      expect(e.isBillable).toBe(false);
    });

    it("cannot mark internal work billable", async () => {
      await expect(
        logTime({
          userId: userId(),
          projectId: internalProjectId,
          durationSeconds: 3600,
          on: "2026-03-01",
          isBillable: true,
        }),
      ).rejects.toThrow(/no engagement/i);
    });

    it("rejects a duration that is zero, negative, fractional, or over 24 hours", async () => {
      for (const bad of [0, -60, 24 * 3600 + 1, 1.5]) {
        await expect(
          logTime({
            userId: userId(),
            projectId,
            durationSeconds: bad,
            on: "2026-03-01",
          }),
        ).rejects.toThrow();
      }
      const ok = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 24 * 3600,
        on: "2026-03-01",
      });
      expect(ok.durationSeconds).toBe(86400);
    });

    it("rejects a day that does not exist", async () => {
      for (const bad of ["2026-02-31", "2026-13-01", "03/01/2026", "x"]) {
        await expect(
          logTime({
            userId: userId(),
            projectId,
            durationSeconds: 60,
            on: bad,
          }),
        ).rejects.toThrow();
      }
    });

    it("places the entry on the workspace's day", async () => {
      for (const day of ["2026-03-01", "2026-09-27", "2026-04-05"]) {
        const e = await logTime({
          userId: userId(),
          projectId,
          durationSeconds: 3600,
          on: day,
        });
        expect(workspaceDay(e.startTime, TZ)).toBe(day);
      }
    });
  });

  describe("POST /api/time-entry/log", () => {
    it("creates an entry and answers 201 without costRate for a member", async () => {
      const res = await call("member", "/api/time-entry/log", {
        method: "POST",
        body: { projectId, durationSeconds: 1800, on: "2026-03-02" },
      });
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.source).toBe("manual");
      expect(body.costRate).toBeUndefined();
    });

    it("answers 400 for a bad day, a bad duration, and internal billable", async () => {
      const cases = [
        { projectId, durationSeconds: 60, on: "2026-02-31" },
        { projectId, durationSeconds: 0, on: "2026-03-01" },
        { projectId, durationSeconds: 86401, on: "2026-03-01" },
        {
          projectId: internalProjectId,
          durationSeconds: 60,
          on: "2026-03-01",
          isBillable: true,
        },
        {
          projectId,
          taskId: internalTaskId,
          durationSeconds: 60,
          on: "2026-03-01",
        },
      ];
      for (const body of cases) {
        const res = await call("member", "/api/time-entry/log", {
          method: "POST",
          body,
        });
        expect(res.status, JSON.stringify(body)).toBe(400);
      }
    });

    it("404s a project in another workspace and a project outside a restricted assignment", async () => {
      const foreign = await insertProject(
        foreignWorkspaceId,
        users.outsider.id,
        "Foreign",
        null,
      );
      const a = await call("member", "/api/time-entry/log", {
        method: "POST",
        body: { projectId: foreign, durationSeconds: 60, on: "2026-03-01" },
      });
      expect(a.status).toBe(404);
      const b = await call("contractor", "/api/time-entry/log", {
        method: "POST",
        body: {
          projectId: internalProjectId,
          durationSeconds: 60,
          on: "2026-03-01",
        },
      });
      expect(b.status).toBe(404);
    });
  });

  describe("confirm", () => {
    it("lets the owner confirm: clears the flag and sets billable from the engagement", async () => {
      const flagged = await insertFlagged(users.member.id, projectId);
      const res = await call(
        "member",
        `/api/time-entry/${flagged.id}/confirm`,
        {
          method: "POST",
        },
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.needsReview).toBe(false);
      expect(body.isBillable).toBe(true);
      expect(body.costRate).toBeUndefined();
    });

    it("keeps an internal-project entry non-billable on confirm", async () => {
      const flagged = await insertFlagged(users.member.id, internalProjectId);
      const e = await confirmEntry({
        entryId: flagged.id,
        userEmail: users.member.email,
      });
      expect(e.needsReview).toBe(false);
      expect(e.isBillable).toBe(false);
    });

    it("lets a client manager confirm someone else's entry, and sees costRate", async () => {
      const flagged = await insertFlagged(users.member.id, projectId);
      const res = await call(
        "manager",
        `/api/time-entry/${flagged.id}/confirm`,
        {
          method: "POST",
        },
      );
      expect(res.status).toBe(200);
      expect((await res.json()).costRate).toBe(4000);
    });

    it("403s a non-owner without canManageClients", async () => {
      const flagged = await insertFlagged(users.member.id, projectId);
      const res = await call("peer", `/api/time-entry/${flagged.id}/confirm`, {
        method: "POST",
      });
      expect(res.status).toBe(403);
    });

    it("404s a caller from another workspace", async () => {
      const flagged = await insertFlagged(users.member.id, projectId);
      const res = await call(
        "outsider",
        `/api/time-entry/${flagged.id}/confirm`,
        { method: "POST" },
      );
      expect(res.status).toBe(404);
    });

    it("409s an entry that is not flagged, and a second confirm", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 60,
        on: "2026-03-01",
      });
      const first = await call("member", `/api/time-entry/${e.id}/confirm`, {
        method: "POST",
      });
      expect(first.status).toBe(409);

      const flagged = await insertFlagged(users.member.id, projectId);
      expect(
        (
          await call("member", `/api/time-entry/${flagged.id}/confirm`, {
            method: "POST",
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await call("member", `/api/time-entry/${flagged.id}/confirm`, {
            method: "POST",
          })
        ).status,
      ).toBe(409);
    });
  });

  describe("GET /api/time-entry", () => {
    const range = "from=2026-03-01T00:00:00Z&to=2026-03-10T00:00:00Z";

    it("lists only the caller's entries in [from, to), newest first, with the project", async () => {
      const mine1 = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 60,
        on: "2026-03-02",
      });
      const mine2 = await logTime({
        userId: userId(),
        projectId: secondProjectId,
        durationSeconds: 60,
        on: "2026-03-04",
      });
      await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 60,
        on: "2026-03-20",
      });
      await logTime({
        userId: users.peer.id,
        projectId,
        durationSeconds: 60,
        on: "2026-03-03",
      });

      const res = await call("member", `/api/time-entry?${range}`);
      expect(res.status).toBe(200);
      const rows = await res.json();
      expect(rows.map((r: { id: string }) => r.id)).toEqual([
        mine2.id,
        mine1.id,
      ]);
      expect(rows[0].project).toEqual({
        id: secondProjectId,
        name: "Second client project",
      });
      expect(rows[0].costRate).toBeUndefined();
    });

    it("treats from as inclusive and to as exclusive", async () => {
      const e = await logTime({
        userId: userId(),
        projectId,
        durationSeconds: 60,
        on: "2026-03-02",
      });
      const at = e.startTime.toISOString();
      const inc = await (
        await call(
          "member",
          `/api/time-entry?from=${at}&to=2026-03-10T00:00:00Z`,
        )
      ).json();
      expect(inc).toHaveLength(1);
      const exc = await (
        await call(
          "member",
          `/api/time-entry?from=2026-03-01T00:00:00Z&to=${at}`,
        )
      ).json();
      expect(exc).toHaveLength(0);
    });

    it("includes a running entry", async () => {
      await getDatabase()
        .insert(timeEntryTable)
        .values({
          projectId,
          userId: userId(),
          startTime: new Date("2026-03-05T01:00:00Z"),
          isActive: true,
          source: "timer",
        });
      const rows = await (
        await call("member", `/api/time-entry?${range}`)
      ).json();
      expect(rows).toHaveLength(1);
      expect(rows[0].isActive).toBe(true);
    });

    it("drops entries on projects the caller can no longer reach (R21)", async () => {
      const visible = await logTime({
        userId: users.contractor.id,
        projectId,
        durationSeconds: 60,
        on: "2026-03-02",
      }).catch(() => null);
      expect(visible).not.toBeNull();
      // Inserted directly: the assignment now excludes this project.
      await getDatabase()
        .insert(timeEntryTable)
        .values({
          projectId: internalProjectId,
          userId: users.contractor.id,
          startTime: new Date("2026-03-03T01:00:00Z"),
          endTime: new Date("2026-03-03T02:00:00Z"),
          durationSeconds: 3600,
        });
      const rows = await (
        await call("contractor", `/api/time-entry?${range}`)
      ).json();
      expect(rows.map((r: { projectId: string }) => r.projectId)).toEqual([
        projectId,
      ]);
    });

    it("shows costRate to a client manager listing their own entries", async () => {
      await logTime({
        userId: users.manager.id,
        projectId,
        durationSeconds: 60,
        on: "2026-03-02",
      });
      const rows = await (
        await call("manager", `/api/time-entry?${range}`)
      ).json();
      expect(rows[0].costRate).toBe(6000);
    });

    it("400s a missing bound, an inverted range, and more than 92 days", async () => {
      for (const q of [
        "from=2026-03-01T00:00:00Z",
        "to=2026-03-01T00:00:00Z",
        "from=2026-03-10T00:00:00Z&to=2026-03-01T00:00:00Z",
        "from=2026-03-01T00:00:00Z&to=2026-03-01T00:00:00Z",
        "from=2026-01-01T00:00:00Z&to=2026-04-05T00:00:00Z",
        "from=nonsense&to=2026-03-01T00:00:00Z",
      ]) {
        const res = await call("member", `/api/time-entry?${q}`);
        expect(res.status, q).toBe(400);
      }
      const ok = await call(
        "member",
        "/api/time-entry?from=2026-01-01T00:00:00Z&to=2026-04-03T00:00:00Z",
      );
      expect(ok.status).toBe(200);
    });
  });
});
