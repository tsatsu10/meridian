/**
 * The plausible-day threshold, set through the workspace-settings path against
 * real Postgres. A stopped timer longer than this is flagged needs-review and
 * held out of billable value, so the setting needs validation, a permission
 * gate, and proof that the stop logic reads the stored value.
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
  userTable,
  workspaceMembers,
  workspaceTable,
} from "../../database/schema";
import startTimer from "../../time-entry/controllers/start-timer";
import stopTimer from "../../time-entry/controllers/stop-timer";

const dbAvailable = await connect();
const RUN = `${Date.now()}`;
const keys = ["manager", "member"] as const;
type Key = (typeof keys)[number];

describe.skipIf(!dbAvailable)("plausible-day threshold (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Key, string>;
  const userIds = {} as Record<Key, string>;
  let workspaceId = "";
  let projectId = "";

  const patch = (as: Key, body: unknown) =>
    app.request(`/api/workspaces/${workspaceId}/settings`, {
      method: "PATCH",
      headers: { ...cookie(tokens[as]), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const read = (as: Key) =>
    app.request(`/api/workspaces/${workspaceId}/settings`, {
      headers: cookie(tokens[as]),
    });
  const column = async () => {
    const [row] = await getDatabase()
      .select()
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId));
    return row;
  };

  beforeAll(async () => {
    app = await bootApp();
    for (const key of keys) {
      const user = await createUser(`pd-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `PD WS ${RUN}`);
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await getDatabase()
      .insert(workspaceMembers)
      .values([
        {
          workspaceId,
          userId: userIds.manager,
          userEmail: `pd-manager-${RUN}@example.invalid`,
          role: "workspace-manager",
        },
        {
          workspaceId,
          userId: userIds.member,
          userEmail: `pd-member-${RUN}@example.invalid`,
          role: "member",
        },
      ]);
    const [project] = await getDatabase()
      .insert(projectTable)
      .values({ name: "PD project", workspaceId, ownerId: userIds.manager })
      .returning();
    if (!project) throw new Error("fixture project not created");
    projectId = project.id;
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(userIds)));
  });

  it("defaults to 10 hours and a read returns it", async () => {
    const res = await read("manager");
    expect(res.status).toBe(200);
    expect((await res.json()).plausibleDaySeconds).toBe(36000);
  });

  it("lets a manager set it, and a read returns it", async () => {
    const res = await patch("manager", { plausibleDaySeconds: 28800 });
    expect(res.status).toBe(200);
    expect((await column())?.plausibleDaySeconds).toBe(28800);
    expect((await (await read("manager")).json()).plausibleDaySeconds).toBe(
      28800,
    );
  });

  it("accepts the bounds 3600 and 86400", async () => {
    expect((await patch("manager", { plausibleDaySeconds: 3600 })).status).toBe(
      200,
    );
    expect(
      (await patch("manager", { plausibleDaySeconds: 86400 })).status,
    ).toBe(200);
    expect((await column())?.plausibleDaySeconds).toBe(86400);
  });

  it.each([0, 3599, 86401, 7200.5, -5])(
    "rejects %s with a field error and leaves the value alone",
    async (value) => {
      await patch("manager", { plausibleDaySeconds: 28800 });
      const res = await patch("manager", { plausibleDaySeconds: value });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.errors).toEqual([
        expect.objectContaining({ field: "plausibleDaySeconds" }),
      ]);
      expect((await column())?.plausibleDaySeconds).toBe(28800);
    },
  );

  it("refuses a member without the permission with 403", async () => {
    await patch("manager", { plausibleDaySeconds: 28800 });
    const res = await patch("member", { plausibleDaySeconds: 7200 });
    expect(res.status).toBe(403);
    expect((await column())?.plausibleDaySeconds).toBe(28800);
  });

  it("makes the stop logic use the stored value", async () => {
    expect((await patch("manager", { plausibleDaySeconds: 7200 })).status).toBe(
      200,
    );
    await startTimer(
      { userId: userIds.manager, projectId },
      { now: new Date(Date.now() - 3 * 3_600_000) },
    );
    const stopped = await stopTimer({ userId: userIds.manager });
    expect(stopped.needsReview).toBe(true);

    // With the default-sized day the same 3 hours is plausible.
    expect(
      (await patch("manager", { plausibleDaySeconds: 36000 })).status,
    ).toBe(200);
    await startTimer(
      { userId: userIds.manager, projectId },
      { now: new Date(Date.now() - 3 * 3_600_000) },
    );
    const fine = await stopTimer({ userId: userIds.manager });
    expect(fine.needsReview).toBe(false);
  });
});
