/**
 * The timer, against a real database and the real app.
 *
 * Controller-level cases call startTimer/stopTimer directly with an injected
 * clock (never exposed over HTTP) so "started 14 hours ago" is a fixture, not
 * a wait. HTTP cases go through real sessions and role assignments: the
 * shared mock DB discards where() predicates, so it cannot prove scoping, the
 * running-timer unique index, or the transaction around stop-then-start.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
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
import createRateCard from "../../rate-cards/controllers/create-rate-card";
import getEntry from "../controllers/get-time-entry";
import startTimer from "../controllers/start-timer";
import stopTimer from "../controllers/stop-timer";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const roles = [
  "member",
  "manager",
  "client",
  "outsider",
  "racer",
  "http",
  "contractor",
] as const;
type Who = (typeof roles)[number];

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const secondsAgo = (s: number) => new Date(Date.now() - s * 1000);

describe.skipIf(!dbAvailable)("timer (integration)", () => {
  let app: TestApp;
  const users = {} as Record<Who, { id: string; token: string }>;
  let workspaceId = "";
  let foreignWorkspaceId = "";
  let projectId = "";
  let otherProjectId = "";
  let foreignProjectId = "";
  let taskId = "";
  let otherProjectTaskId = "";

  let userId = "";

  const startTimerAt = (
    now: Date,
    input: { userId: string; projectId: string },
  ) => startTimer(input, { now });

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

  async function insertEngagement(ws: string) {
    const db = getDatabase();
    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId: ws, name: `Timer Co ${RUN}`, currency: "GBP" })
      .returning();
    if (!client) throw new Error("fixture client not created");
    const [row] = await db
      .insert(engagementTable)
      .values({
        workspaceId: ws,
        clientId: client.id,
        name: "Timer engagement",
        type: "time_and_materials",
      })
      .returning();
    if (!row) throw new Error("fixture engagement not created");
    return row.id;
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

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`timer-${key}`, RUN);
      users[key] = { id: user.id, token: user.token };
    }
    userId = users.member.id;

    workspaceId = await createWorkspace(users.manager.id, `Timer WS ${RUN}`);
    foreignWorkspaceId = await createWorkspace(
      users.outsider.id,
      `Timer Foreign ${RUN}`,
    );
    await assignRole(users.manager.id, "workspace-manager", workspaceId);
    await assignRole(users.member.id, "member", workspaceId);
    await assignRole(users.racer.id, "member", workspaceId);
    await assignRole(users.http.id, "member", workspaceId);
    await assignRole(users.client.id, "client", workspaceId);
    await assignRole(
      users.outsider.id,
      "workspace-manager",
      foreignWorkspaceId,
    );

    const engagementId = await insertEngagement(workspaceId);
    projectId = await insertProject(
      workspaceId,
      users.manager.id,
      "Client project",
      engagementId,
    );
    otherProjectId = await insertProject(
      workspaceId,
      users.manager.id,
      "Internal project",
      null,
    );
    foreignProjectId = await insertProject(
      foreignWorkspaceId,
      users.outsider.id,
      "Foreign project",
      null,
    );
    taskId = await insertTask(projectId, "Client task");
    // A contractor restricted to the client project only (R21).
    await getDatabase()
      .insert(roleAssignmentTable)
      .values({
        userId: users.contractor.id,
        role: "contractor",
        workspaceId,
        projectIds: [projectId],
      });
    otherProjectTaskId = await insertTask(otherProjectId, "Internal task");

    // Effective well before every injected start time, so the 14-hours-ago
    // timer resolves the same rate as one started now.
    await getDatabase()
      .insert(rateCardTable)
      .values({
        workspaceId,
        billRate: 15000,
        costRate: 6000,
        effectiveFrom: new Date(Date.now() - 30 * 86_400_000),
      });
  }, 120_000);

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

  describe("controllers", () => {
    it("starts a timer and stamps the rate at write time", async () => {
      const entry = await startTimer({
        userId,
        projectId,
        description: "Client call",
      });
      expect(entry.isActive).toBe(true);
      expect(entry.billRate).toBe(15000); // resolved, not joined
      expect(entry.costRate).toBe(6000);
      expect(entry.source).toBe("timer");
      // A project under an engagement is client work.
      expect(entry.isBillable).toBe(true);
      expect(entry.description).toBe("Client call");
    });

    it("stops the first timer rather than erroring on a second start", async () => {
      // The alternative is a person losing an afternoon to a modal
      // asking which timer they meant. The first is started a few seconds
      // back so its whole-second duration is measurably above zero.
      const first = await startTimer(
        { userId, projectId },
        { now: secondsAgo(5) },
      );
      const second = await startTimer({ userId, projectId: otherProjectId });

      const reloaded = await getEntry(first.id);
      expect(reloaded?.isActive).toBe(false);
      expect(reloaded?.durationSeconds).toBeGreaterThan(0);
      expect(reloaded?.endTime).not.toBeNull();
      expect(second.isActive).toBe(true);

      const running = await getDatabase()
        .select({ id: timeEntryTable.id })
        .from(timeEntryTable)
        .where(
          and(
            eq(timeEntryTable.userId, userId),
            eq(timeEntryTable.isActive, true),
          ),
        );
      expect(running.map((r) => r.id)).toEqual([second.id]);
    });

    it("never makes an internal project's time billable", async () => {
      const entry = await startTimer({ userId, projectId: otherProjectId });
      expect(entry.isBillable).toBe(false);
    });

    it("computes duration from start and stop, not from the client", async () => {
      // A client-supplied duration is a number someone can type.
      await startTimer({ userId, projectId });
      const stopped = await stopTimer({
        userId,
        durationSeconds: 99999,
      } as never);
      expect(stopped.durationSeconds).toBeLessThan(60);
      expect(stopped.isActive).toBe(false);
    });

    it("refuses to start a timer on another workspace's project", async () => {
      await expect(
        startTimer({ userId, projectId: foreignProjectId }),
      ).rejects.toThrow();
      // Never confirm that another tenant's project exists.
      await expect(
        startTimer({ userId, projectId: foreignProjectId }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("refuses a task that belongs to a different project", async () => {
      await expect(
        startTimer({ userId, projectId, taskId: otherProjectTaskId }),
      ).rejects.toMatchObject({ status: 400 });
      const ok = await startTimer({ userId, projectId, taskId });
      expect(ok.taskId).toBe(taskId);
      await stopTimer({ userId });
    });

    it("does not change the stamped rate when a rate card changes later", async () => {
      // The central invariant of this project.
      const entry = await startTimer({ userId, projectId });
      await stopTimer({ userId });
      const card = await createRateCard(
        { workspaceId, billRate: 99999 },
        { includeCost: true },
      );

      try {
        const reloaded = await getEntry(entry.id);
        expect(reloaded?.billRate).toBe(15000);
      } finally {
        await getDatabase()
          .delete(rateCardTable)
          .where(eq(rateCardTable.id, card.id));
      }
    });

    it("flags a timer left running longer than a working day", async () => {
      // The classic time-tracking failure: a timer left on
      // overnight, found next morning claiming 14 hours. Every
      // major tool guards this. Meridian is a web app, so
      // keyboard/mouse idle detection is both unavailable and
      // wrong for this audience - but an implausible entry
      // must not silently become billable value.
      await startTimerAt(hoursAgo(14), { userId, projectId });
      const stopped = await stopTimer({ userId });

      expect(stopped.needsReview).toBe(true);
      expect(stopped.isBillable).toBe(false);
      // Flagged, not capped: the real duration is kept.
      expect(stopped.durationSeconds).toBeGreaterThanOrEqual(14 * 3600 - 5);
    });

    it("leaves a normal day untouched", async () => {
      await startTimerAt(hoursAgo(3), { userId, projectId });
      const stopped = await stopTimer({ userId });
      expect(stopped.needsReview).toBe(false);
      expect(stopped.isBillable).toBe(true);
    });

    it("reads the plausible-day threshold from the workspace", async () => {
      const db = getDatabase();
      await db
        .update(workspaceTable)
        .set({ plausibleDaySeconds: 3600 })
        .where(eq(workspaceTable.id, workspaceId));
      try {
        await startTimerAt(hoursAgo(2), { userId, projectId });
        const stopped = await stopTimer({ userId });
        expect(stopped.needsReview).toBe(true);
        expect(stopped.isBillable).toBe(false);
      } finally {
        await db
          .update(workspaceTable)
          .set({ plausibleDaySeconds: 36000 })
          .where(eq(workspaceTable.id, workspaceId));
      }
    });

    it("stops a timer left running when a new one is started, flagging it too", async () => {
      const first = await startTimerAt(hoursAgo(14), { userId, projectId });
      await startTimer({ userId, projectId });
      const reloaded = await getEntry(first.id);
      expect(reloaded?.isActive).toBe(false);
      expect(reloaded?.needsReview).toBe(true);
      expect(reloaded?.isBillable).toBe(false);
      await stopTimer({ userId });
    });

    it("refuses to stop when nothing is running", async () => {
      await expect(stopTimer({ userId })).rejects.toMatchObject({
        status: 404,
      });
    });

    it("answers 409 rather than creating a second running timer under a race", async () => {
      // Hold an uncommitted running entry for the racer in another
      // transaction. startTimer cannot see it, so it inserts, blocks on
      // uniq_running_timer, and fails once the holder commits.
      const racer = users.racer.id;
      const db = getDatabase();
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let inserted = () => {};
      const insertedSignal = new Promise<void>((resolve) => {
        inserted = resolve;
      });
      const holder = db.transaction(async (tx) => {
        await tx.insert(timeEntryTable).values({
          userId: racer,
          projectId,
          startTime: new Date(),
          isActive: true,
          source: "timer",
        });
        inserted();
        await gate;
      });
      await insertedSignal;

      const attempt = startTimer({ userId: racer, projectId });
      const settled = attempt.then(
        () => "resolved",
        (e: { status?: number }) => e.status,
      );
      // Release only once startTimer's insert is genuinely waiting on the
      // holder's lock; a fixed sleep would be a race of its own under load.
      const deadline = Date.now() + 15_000;
      for (;;) {
        const waiting = await db.execute(
          sql`select 1 from pg_stat_activity
              where wait_event_type = 'Lock'
                and query ilike 'insert into "time_entries"%'`,
        );
        if (waiting.length > 0 || Date.now() > deadline) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      release();
      await holder;

      expect(await settled).toBe(409);
      const running = await db
        .select({ id: timeEntryTable.id })
        .from(timeEntryTable)
        .where(
          and(
            eq(timeEntryTable.userId, racer),
            eq(timeEntryTable.isActive, true),
          ),
        );
      expect(running).toHaveLength(1);
    });
  });

  describe("HTTP", () => {
    it("runs the start / running / get / stop cycle without leaking cost", async () => {
      const idle = await call("http", "/api/time-entry/running");
      expect(idle.status).toBe(200);
      expect(await idle.json()).toBeNull();

      const started = await call("http", "/api/time-entry/start", {
        method: "POST",
        body: { projectId, taskId, description: "Over HTTP" },
      });
      expect(started.status).toBe(201);
      const entry = await started.json();
      expect(entry).toMatchObject({
        isActive: true,
        billRate: 15000,
        source: "timer",
        projectId,
        taskId,
      });
      expect(entry).not.toHaveProperty("costRate");

      const running = await call("http", "/api/time-entry/running");
      expect(running.status).toBe(200);
      const runningBody = await running.json();
      expect(runningBody).toMatchObject({
        id: entry.id,
        project: { id: projectId, name: "Client project" },
      });
      expect(runningBody).not.toHaveProperty("costRate");

      const got = await call("http", `/api/time-entry/${entry.id}`);
      expect(got.status).toBe(200);
      const gotBody = await got.json();
      expect(gotBody.billRate).toBe(15000);
      expect(gotBody).not.toHaveProperty("costRate");

      // Cost is payroll: the workspace manager sees it, the member does not.
      const asManager = await call("manager", `/api/time-entry/${entry.id}`);
      expect(asManager.status).toBe(200);
      expect((await asManager.json()).costRate).toBe(6000);

      const stopped = await call("http", "/api/time-entry/stop", {
        method: "POST",
        body: { durationSeconds: 99999, endTime: "2000-01-01T00:00:00Z" },
      });
      expect(stopped.status).toBe(200);
      const stoppedBody = await stopped.json();
      expect(stoppedBody.isActive).toBe(false);
      expect(stoppedBody.durationSeconds).toBeLessThan(60);
      expect(new Date(stoppedBody.endTime).getFullYear()).toBeGreaterThan(2020);
      expect(stoppedBody).not.toHaveProperty("costRate");

      const byTask = await call("http", `/api/time-entry/task/${taskId}`);
      expect(byTask.status).toBe(200);
      const list = (await byTask.json()) as Record<string, unknown>[];
      expect(list.map((e) => e.id)).toContain(entry.id);
      for (const e of list) expect(e).not.toHaveProperty("costRate");
    });

    it("refuses a client-role member with 403", async () => {
      const res = await call("client", "/api/time-entry/start", {
        method: "POST",
        body: { projectId },
      });
      expect(res.status).toBe(403);
    });

    describe("another workspace's caller gets 404 (security regression)", () => {
      let victimEntryId = "";

      beforeAll(async () => {
        const entry = await startTimer({ userId, projectId, taskId });
        victimEntryId = entry.id;
        await stopTimer({ userId });
      });

      it("cannot start a timer on workspace A's project", async () => {
        const res = await call("outsider", "/api/time-entry/start", {
          method: "POST",
          body: { projectId },
        });
        expect(res.status).toBe(404);
        const created = await getDatabase()
          .select({ id: timeEntryTable.id })
          .from(timeEntryTable)
          .where(eq(timeEntryTable.userId, users.outsider.id));
        expect(created).toHaveLength(0);
      });

      it("cannot read workspace A's entry", async () => {
        const res = await call("outsider", `/api/time-entry/${victimEntryId}`);
        expect(res.status).toBe(404);
      });

      it("cannot list workspace A's task entries", async () => {
        const res = await call("outsider", `/api/time-entry/task/${taskId}`);
        expect(res.status).toBe(404);
      });
    });

    describe("an assignment restricted to some projects (R21)", () => {
      // projectId is P1 (in the contractor's projectIds); otherProjectId is
      // P2, in the same workspace but outside the restriction.
      let p1EntryId = "";
      let p2EntryId = "";

      beforeAll(async () => {
        // The contractor's own entries: R30 hides a colleague's entry from
        // them regardless of project, so own entries isolate the R21 rule.
        const own = users.contractor.id;
        p1EntryId = (await startTimer({ userId: own, projectId })).id;
        await stopTimer({ userId: own });
      });

      it("lets a contractor start a timer on a project in its projectIds", async () => {
        const res = await call("contractor", "/api/time-entry/start", {
          method: "POST",
          body: { projectId },
        });
        expect(res.status).toBe(201);
        await call("contractor", "/api/time-entry/stop", { method: "POST" });
      });

      it("answers 404 when the contractor starts a timer on a project outside them", async () => {
        const res = await call("contractor", "/api/time-entry/start", {
          method: "POST",
          body: { projectId: otherProjectId },
        });
        expect(res.status).toBe(404);
        const running = await getDatabase()
          .select({ id: timeEntryTable.id })
          .from(timeEntryTable)
          .where(
            and(
              eq(timeEntryTable.userId, users.contractor.id),
              eq(timeEntryTable.projectId, otherProjectId),
            ),
          );
        expect(running).toHaveLength(0);
      });

      it("answers 404 for an entry on a project outside them, 200 inside", async () => {
        // Inserted here, not in beforeAll: starting a timer on P2 is itself
        // refused for this contractor and the start test asserts none exists.
        const [p2] = await getDatabase()
          .insert(timeEntryTable)
          .values({
            projectId: otherProjectId,
            userId: users.contractor.id,
            startTime: new Date("2026-03-01T00:00:00Z"),
            endTime: new Date("2026-03-01T01:00:00Z"),
            durationSeconds: 3600,
          })
          .returning();
        p2EntryId = p2?.id ?? "";
        const outside = await call(
          "contractor",
          `/api/time-entry/${p2EntryId}`,
        );
        expect(outside.status).toBe(404);
        const inside = await call("contractor", `/api/time-entry/${p1EntryId}`);
        expect(inside.status).toBe(200);
      });

      it("answers 404 for a task on a project outside them, 200 inside", async () => {
        const outside = await call(
          "contractor",
          `/api/time-entry/task/${otherProjectTaskId}`,
        );
        expect(outside.status).toBe(404);
        const inside = await call(
          "contractor",
          `/api/time-entry/task/${taskId}`,
        );
        expect(inside.status).toBe(200);
      });

      it("leaves a member with no projectIds workspace-wide", async () => {
        const res = await call("http", "/api/time-entry/start", {
          method: "POST",
          body: { projectId: otherProjectId },
        });
        expect(res.status).toBe(201);
        await call("http", "/api/time-entry/stop", { method: "POST" });
      });
    });

    it("no longer serves the legacy create and update routes", async () => {
      const create = await call("member", "/api/time-entry", {
        method: "POST",
        body: { taskId, startTime: new Date().toISOString() },
      });
      expect(create.status).toBe(404);

      const [entry] = await getDatabase()
        .select({ id: timeEntryTable.id })
        .from(timeEntryTable)
        .where(eq(timeEntryTable.userId, userId))
        .limit(1);
      const update = await call("member", `/api/time-entry/${entry?.id}`, {
        method: "PUT",
        body: { endTime: new Date().toISOString(), durationSeconds: 99999 },
      });
      expect(update.status).toBe(404);
    });
  });
});
