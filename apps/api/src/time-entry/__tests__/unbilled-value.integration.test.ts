/**
 * Unbilled value, against a real database. The shared mock DB discards where()
 * predicates, so it cannot prove the exclusions or the workspace scoping.
 *
 * Fixtures insert time entries directly: the report reads only what is
 * stamped on the row, so that is exactly what the tests must control.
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
  clientTable,
  engagementTable,
  projectTable,
  timeEntryTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import createRateCard from "../../rate-cards/controllers/create-rate-card";
import getUnbilledValue from "../controllers/get-unbilled-value";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const roles = ["manager", "member", "client", "outsider"] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("unbilled value (integration)", () => {
  let app: TestApp;
  const users = {} as Record<Who, { id: string; token: string }>;
  let workspaceId = "";
  let foreignWorkspaceId = "";
  let clientId = "";
  let engagementId = "";
  let projectId = "";
  let secondClientId = "";
  let secondEngagementId = "";
  let secondProjectId = "";
  let foreignClientId = "";

  let seq = 0;
  async function entry(
    over: Partial<typeof timeEntryTable.$inferInsert> & { projectId: string },
  ) {
    seq += 1;
    const [row] = await getDatabase()
      .insert(timeEntryTable)
      .values({
        userId: users.member.id,
        startTime: new Date(Date.now() - 86_400_000 - seq * 1000),
        durationSeconds: 3600,
        isActive: false,
        isBillable: true,
        billRate: 15000,
        ...over,
      })
      .returning();
    if (!row) throw new Error("fixture entry not created");
    return row;
  }

  async function markBilled(entryId: string, invoiceId: string) {
    await getDatabase()
      .update(timeEntryTable)
      .set({ invoiceId, billedAt: new Date() })
      .where(eq(timeEntryTable.id, entryId));
  }

  async function fixtureTree(ws: string, owner: string, currency: string) {
    const db = getDatabase();
    const [client] = await db
      .insert(clientTable)
      .values({
        workspaceId: ws,
        name: `Unbilled Co ${currency} ${RUN}`,
        currency,
      })
      .returning();
    if (!client) throw new Error("client");
    const [eng] = await db
      .insert(engagementTable)
      .values({
        workspaceId: ws,
        clientId: client.id,
        name: "Unbilled engagement",
        type: "time_and_materials",
      })
      .returning();
    if (!eng) throw new Error("engagement");
    const [project] = await db
      .insert(projectTable)
      .values({
        name: "Unbilled project",
        workspaceId: ws,
        ownerId: owner,
        engagementId: eng.id,
      })
      .returning();
    if (!project) throw new Error("project");
    return { clientId: client.id, engagementId: eng.id, projectId: project.id };
  }

  // Each test builds its own entries on a fresh project so none depends on
  // another; this wipes the shared project's entries between tests.
  async function clearEntries() {
    await getDatabase()
      .delete(timeEntryTable)
      .where(inArray(timeEntryTable.projectId, [projectId, secondProjectId]));
  }

  function http(as: Who, query: string) {
    return app.request(`/api/time-entry/unbilled?${query}`, {
      headers: cookie(users[as].token),
    });
  }

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`unbilled-${key}`, RUN);
      users[key] = { id: user.id, token: user.token };
    }
    workspaceId = await createWorkspace(users.manager.id, `Unbilled WS ${RUN}`);
    foreignWorkspaceId = await createWorkspace(
      users.outsider.id,
      `Unbilled Foreign ${RUN}`,
    );
    await assignRole(users.manager.id, "workspace-manager", workspaceId);
    await assignRole(users.member.id, "member", workspaceId);
    await assignRole(users.client.id, "client", workspaceId);
    await assignRole(
      users.outsider.id,
      "workspace-manager",
      foreignWorkspaceId,
    );

    const a = await fixtureTree(workspaceId, users.manager.id, "GBP");
    ({ clientId, engagementId, projectId } = a);
    const b = await fixtureTree(workspaceId, users.manager.id, "USD");
    secondClientId = b.clientId;
    secondEngagementId = b.engagementId;
    secondProjectId = b.projectId;
    const f = await fixtureTree(foreignWorkspaceId, users.outsider.id, "GBP");
    foreignClientId = f.clientId;
    // A foreign entry that would leak if scoping were missing.
    await entry({
      projectId: f.projectId,
      userId: users.outsider.id,
      billRate: 99000,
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

  describe("controller", () => {
    it("sums billable unbilled entries by client", async () => {
      await clearEntries();
      // 3h at 15000 = 45000
      await entry({ projectId, durationSeconds: 3 * 3600 });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      const row = rows.find((r) => r.id === clientId);
      expect(row).toMatchObject({
        name: `Unbilled Co GBP ${RUN}`,
        currency: "GBP",
        seconds: 10800,
        unpricedSeconds: 0,
        amount: 45000,
      });
    });

    it("excludes non-billable, running, needs-review time", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 });
      await entry({ projectId, isBillable: false });
      await entry({ projectId, isActive: true });
      await entry({ projectId, needsReview: true });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)).toMatchObject({
        seconds: 3600,
        amount: 15000,
      });
    });

    it("excludes entries already on an invoice; a fully billed client is omitted", async () => {
      await clearEntries();
      const billed = await entry({ projectId, durationSeconds: 3 * 3600 });
      const open = await entry({ projectId, durationSeconds: 3600 });
      await markBilled(billed.id, "inv-1");
      let rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)?.amount).toBe(15000);
      await markBilled(open.id, "inv-1");
      rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)).toBeUndefined();
    });

    it("uses the stamped rate, not the current one", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3 * 3600 });
      await createRateCard({ workspaceId, billRate: 99999 });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)?.amount).toBe(45000);
    });

    it("does not round time: ten 4-minute entries are 2400 seconds", async () => {
      await clearEntries();
      for (let i = 0; i < 10; i++) {
        await entry({ projectId, durationSeconds: 240 });
      }
      const rows = await getUnbilledValue({
        workspaceId,
        groupBy: "engagement",
      });
      const row = rows.find((r) => r.id === engagementId);
      expect(row?.seconds).toBe(2400);
      expect(row?.name).toBe("Unbilled engagement");
      // 40 minutes at 15000/h = 10000 exactly.
      expect(row?.amount).toBe(10000);
    });

    it("rounds money once per group from the exact sum, half up", async () => {
      await clearEntries();
      // Rounding per entry would lose or gain whole units; the sum is exact:
      // would give 0. Together: 3 * 1799 / 3600 = 1.499 -> 1.
      await entry({ projectId, durationSeconds: 2, billRate: 1800 });
      await entry({ projectId, durationSeconds: 1, billRate: 1800 });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)?.amount).toBe(2);
    });

    it("does not overflow int32 when summing seconds x rate", async () => {
      await clearEntries();
      // 100h at 9,000,000/h = 900,000,000 per entry; three of them exceed 2^31.
      for (let i = 0; i < 3; i++) {
        await entry({
          projectId,
          durationSeconds: 100 * 3600,
          billRate: 9_000_000,
        });
      }
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)?.amount).toBe(2_700_000_000);
    });

    it("reports unpriced seconds without adding them to the amount", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 });
      await entry({ projectId, durationSeconds: 1800, billRate: null });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)).toMatchObject({
        seconds: 5400,
        unpricedSeconds: 1800,
        amount: 15000,
      });
    });

    it("groups by person, one row per person and currency", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 }); // GBP
      await entry({ projectId: secondProjectId, durationSeconds: 3600 }); // USD
      const rows = await getUnbilledValue({ workspaceId, groupBy: "person" });
      const mine = rows.filter((r) => r.id === users.member.id);
      expect(mine.map((r) => r.currency).sort()).toEqual(["GBP", "USD"]);
      for (const r of mine) expect(r.amount).toBe(15000);
    });

    it("keeps clients in different currencies apart", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 });
      await entry({ projectId: secondProjectId, durationSeconds: 7200 });
      const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
      expect(rows.find((r) => r.id === clientId)?.currency).toBe("GBP");
      expect(rows.find((r) => r.id === secondClientId)).toMatchObject({
        currency: "USD",
        amount: 30000,
      });
      expect(rows.find((r) => r.id === secondEngagementId)).toBeUndefined();
    });

    it("is scoped to the given workspace", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 });
      for (const groupBy of ["client", "engagement", "person"] as const) {
        const rows = await getUnbilledValue({ workspaceId, groupBy });
        expect(rows.find((r) => r.id === foreignClientId)).toBeUndefined();
        expect(rows.find((r) => r.id === users.outsider.id)).toBeUndefined();
        expect(rows.some((r) => r.amount === 99000)).toBe(false);
      }
      const foreign = await getUnbilledValue({
        workspaceId: foreignWorkspaceId,
        groupBy: "client",
      });
      expect(foreign.map((r) => r.id)).toEqual([foreignClientId]);
    });
  });

  describe("GET /api/time-entry/unbilled", () => {
    it("lets a workspace manager read every grouping", async () => {
      await clearEntries();
      await entry({ projectId, durationSeconds: 3600 });
      for (const groupBy of ["client", "engagement", "person"]) {
        const res = await http(
          "manager",
          `workspaceId=${workspaceId}&groupBy=${groupBy}`,
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as { amount: number }[];
        expect(body.length).toBeGreaterThan(0);
      }
    });

    it("refuses a client role", async () => {
      const res = await http(
        "client",
        `workspaceId=${workspaceId}&groupBy=client`,
      );
      expect(res.status).toBe(403);
    });

    it("refuses person grouping without canManageClients", async () => {
      const res = await http(
        "member",
        `workspaceId=${workspaceId}&groupBy=person`,
      );
      expect(res.status).toBe(403);
    });

    it("does not let a non-member read another workspace", async () => {
      const res = await http(
        "outsider",
        `workspaceId=${workspaceId}&groupBy=client`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("rejects an unknown groupBy and a missing workspaceId", async () => {
      expect(
        (await http("manager", `workspaceId=${workspaceId}&groupBy=nope`))
          .status,
      ).toBe(400);
      expect((await http("manager", "groupBy=client")).status).toBe(400);
    });
  });
});
