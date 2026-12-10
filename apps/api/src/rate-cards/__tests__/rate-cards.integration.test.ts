/**
 * Rate cards through the real app, real sessions, real role assignments and
 * real Postgres (the shared mock DB discards where() predicates, so it cannot
 * prove workspace scoping or supersession).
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
  rateCardTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import createRateCard from "../controllers/create-rate-card";
import listRateCards from "../controllers/list-rate-cards";
import updateRateCard from "../controllers/update-rate-card";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const roles = [
  "manager",
  "member",
  "client",
  "outsider",
  "otherOwner",
] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("rate cards (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Who, string>;
  const userIds = {} as Record<Who, string>;
  let workspaceId = "";
  let otherWorkspaceId = "";
  let engagementId = "";
  let foreignEngagementId = "";

  function call(
    as: Who,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ) {
    return app.request(path, {
      method: init.method ?? "GET",
      headers: {
        ...cookie(tokens[as]),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  }
  const create = (as: Who, body: Record<string, unknown>) =>
    call(as, "/api/rate-cards", { method: "POST", body });
  const list = async (as: Who, q = "") =>
    (await (
      await call(as, `/api/rate-cards?workspaceId=${workspaceId}${q}`)
    ).json()) as Record<string, unknown>[];
  const rowsFor = (ws: string) =>
    getDatabase()
      .select()
      .from(rateCardTable)
      .where(eq(rateCardTable.workspaceId, ws));

  async function insertEngagement(ws: string, name: string) {
    const [client] = await getDatabase()
      .insert(clientTable)
      .values({ workspaceId: ws, name: `${name} Co`, currency: "GBP" })
      .returning();
    if (!client) throw new Error("fixture client not created");
    const [row] = await getDatabase()
      .insert(engagementTable)
      .values({
        workspaceId: ws,
        clientId: client.id,
        name,
        type: "time_and_materials",
        defaultBillRate: 100,
      })
      .returning();
    if (!row) throw new Error("fixture engagement not created");
    return row.id;
  }

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`rc-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `RC WS ${RUN}`);
    otherWorkspaceId = await createWorkspace(
      userIds.otherOwner,
      `RC Other ${RUN}`,
    );
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await assignRole(userIds.client, "client", workspaceId);
    await assignRole(userIds.otherOwner, "workspace-manager", otherWorkspaceId);
    engagementId = await insertEngagement(workspaceId, "Own Engagement");
    foreignEngagementId = await insertEngagement(
      otherWorkspaceId,
      "Foreign Engagement",
    );
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [workspaceId, otherWorkspaceId]));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(userIds)));
  });

  describe("create", () => {
    it("creates a workspace default rate", async () => {
      const res = await create("manager", {
        workspaceId,
        billRate: 10000,
        costRate: 4000,
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        workspaceId,
        engagementId: null,
        userId: null,
        role: null,
        billRate: 10000,
        costRate: 4000,
        isCurrent: true,
      });
    });

    it("creates an engagement-scoped rate for a person and for a role", async () => {
      const person = await create("manager", {
        workspaceId,
        engagementId,
        userId: userIds.member,
        billRate: 15000,
      });
      expect(person.status).toBe(201);
      const role = await create("manager", {
        workspaceId,
        engagementId,
        role: "member",
        billRate: 12000,
      });
      expect(role.status).toBe(201);
      expect(await role.json()).toMatchObject({
        engagementId,
        role: "member",
        userId: null,
      });
    });

    it("creates a user-wide rate with no engagement", async () => {
      const res = await create("manager", {
        workspaceId,
        userId: userIds.member,
        costRate: 3000,
      });
      expect(res.status).toBe(201);
    });

    it("accepts a future effectiveFrom, which is not current yet", async () => {
      const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
      const res = await create("manager", {
        workspaceId,
        userId: userIds.manager,
        billRate: 7000,
        effectiveFrom: future,
      });
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(new Date(body.effectiveFrom).toISOString()).toBe(future);
      expect(body.isCurrent).toBe(false);
    });

    it("refuses a rate card for another workspace's engagement", async () => {
      const res = await create("manager", {
        workspaceId,
        engagementId: foreignEngagementId,
        userId: userIds.member,
        billRate: 10000,
      });
      expect(res.status).toBe(404);
      expect(await rowsFor(otherWorkspaceId)).toHaveLength(0);
    });

    it("refuses a user with no active assignment in the workspace (404)", async () => {
      const res = await create("manager", {
        workspaceId,
        userId: userIds.outsider,
        billRate: 100,
      });
      expect(res.status).toBe(404);
    });

    it("refuses a member, a client role, and a foreign workspace", async () => {
      expect(
        (await create("member", { workspaceId, billRate: 99999 })).status,
      ).toBe(403);
      expect([403, 404]).toContain(
        (await create("client", { workspaceId, billRate: 1 })).status,
      );
      expect(
        (
          await create("manager", {
            workspaceId: otherWorkspaceId,
            billRate: 1,
          })
        ).status,
      ).toBe(403);
    });

    it("rejects shapes that are not a rung, with field errors", async () => {
      const bad: [string, Record<string, unknown>, string][] = [
        [
          "engagement with no person or role",
          { engagementId, billRate: 100 },
          "engagementId",
        ],
        ["role without engagement", { role: "member", billRate: 100 }, "role"],
        [
          "user and role together",
          {
            engagementId,
            userId: userIds.member,
            role: "member",
            billRate: 100,
          },
          "role",
        ],
        [
          "unknown role",
          { engagementId, role: "overlord", billRate: 100 },
          "role",
        ],
        ["no rates", { userId: userIds.member }, "billRate"],
        ["both rates null", { billRate: null, costRate: null }, "billRate"],
      ];
      for (const [label, extra, field] of bad) {
        const res = await create("manager", { workspaceId, ...extra });
        expect(res.status, label).toBe(400);
        const body = await res.json();
        expect(body.error.code).toBe("VAL_001");
        expect(
          body.error.errors.map((e: { field: string }) => e.field),
        ).toContain(field);
      }
    });

    it("rejects a negative or fractional rate", async () => {
      for (const billRate of [-1, 100.5]) {
        const res = await create("manager", { workspaceId, billRate });
        expect(res.status, String(billRate)).toBe(400);
      }
      expect(
        (await create("manager", { workspaceId, costRate: -5 })).status,
      ).toBe(400);
    });
  });

  describe("list", () => {
    it("is scoped to the workspace and filters by engagement", async () => {
      const all = await list("manager");
      expect(all.length).toBeGreaterThan(0);
      expect(all.every((c) => c.workspaceId === workspaceId)).toBe(true);
      const scoped = await list("manager", `&engagementId=${engagementId}`);
      expect(scoped.length).toBe(2);
      expect(scoped.every((c) => c.engagementId === engagementId)).toBe(true);
    });

    it("refuses a workspace the caller is not in", async () => {
      const res = await call(
        "manager",
        `/api/rate-cards?workspaceId=${otherWorkspaceId}`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("refuses a client role", async () => {
      const res = await call(
        "client",
        `/api/rate-cards?workspaceId=${workspaceId}`,
      );
      expect([403, 404]).toContain(res.status);
    });

    it("shows a member billRate but no costRate key at all; a manager sees both", async () => {
      const member = await list("member");
      expect(member.length).toBeGreaterThan(0);
      expect(member.some((c) => c.billRate !== null)).toBe(true);
      for (const card of member) expect("costRate" in card).toBe(false);
      expect(
        (await call("member", `/api/rate-cards?workspaceId=${workspaceId}`))
          .status,
      ).toBe(200);
      const manager = await list("manager");
      expect(manager.every((c) => "costRate" in c)).toBe(true);
      expect(manager.some((c) => c.costRate === 4000)).toBe(true);
    });
  });

  describe("supersede", () => {
    it("never edits a card in place - it supersedes (controllers)", async () => {
      const old = await createRateCard({
        workspaceId,
        userId: userIds.member,
        billRate: 5000,
        costRate: 2000,
        effectiveFrom: new Date(Date.now() - 86_400_000).toISOString(),
      });
      const before = (await listRateCards({ workspaceId })).length;
      const next = await updateRateCard(
        old.id,
        { billRate: 20000 },
        { includeCost: true },
      );
      const cards = await listRateCards({ workspaceId }, { includeCost: true });
      expect(cards.length).toBe(before + 1);
      const oldRow = cards.find((c) => c.id === old.id);
      expect(oldRow).toMatchObject({
        billRate: 5000,
        costRate: 2000,
        isCurrent: false,
      });
      expect(next).toMatchObject({
        billRate: 20000,
        costRate: 2000,
        userId: userIds.member,
        isCurrent: true,
      });
      expect(next.id).not.toBe(old.id);
    });

    it("PATCH inserts a new card with the same scope and returns 201", async () => {
      const made = await (
        await create("manager", {
          workspaceId,
          engagementId,
          userId: userIds.manager,
          billRate: 8000,
        })
      ).json();
      const res = await call("manager", `/api/rate-cards/${made.id}`, {
        method: "PATCH",
        body: { costRate: 3500 },
      });
      expect(res.status).toBe(201);
      const next = await res.json();
      expect(next).toMatchObject({
        engagementId,
        userId: userIds.manager,
        role: null,
        billRate: 8000,
        costRate: 3500,
        isCurrent: true,
      });
      expect(next.id).not.toBe(made.id);
      const rows = await rowsFor(workspaceId);
      expect(rows.find((r) => r.id === made.id)).toMatchObject({
        billRate: 8000,
        costRate: null,
      });
    });

    it("does not let a patch change scope, and honours effectiveFrom", async () => {
      const made = await (
        await create("manager", { workspaceId, billRate: 1000 })
      ).json();
      const later = new Date(Date.now() + 7 * 86_400_000).toISOString();
      const res = await call("manager", `/api/rate-cards/${made.id}`, {
        method: "PATCH",
        body: {
          billRate: 2000,
          effectiveFrom: later,
          workspaceId: otherWorkspaceId,
          engagementId,
        },
      });
      expect(res.status).toBe(201);
      const next = await res.json();
      expect(next).toMatchObject({ workspaceId, engagementId: null });
      expect(new Date(next.effectiveFrom).toISOString()).toBe(later);
      expect(next.isCurrent).toBe(false);
    });

    it("refuses a member (403), a client role, and another tenant's card (404)", async () => {
      const made = await (
        await create("manager", { workspaceId, billRate: 1234 })
      ).json();
      const before = (await rowsFor(workspaceId)).length;
      expect(
        (
          await call("member", `/api/rate-cards/${made.id}`, {
            method: "PATCH",
            body: { billRate: 1 },
          })
        ).status,
      ).toBe(403);
      expect([403, 404]).toContain(
        (
          await call("client", `/api/rate-cards/${made.id}`, {
            method: "PATCH",
            body: { billRate: 1 },
          })
        ).status,
      );
      expect(
        (
          await call("otherOwner", `/api/rate-cards/${made.id}`, {
            method: "PATCH",
            body: { billRate: 1 },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await call("manager", "/api/rate-cards/nope", {
            method: "PATCH",
            body: { billRate: 1 },
          })
        ).status,
      ).toBe(404);
      expect((await rowsFor(workspaceId)).length).toBe(before);
    });

    it("rejects a patch that leaves a card with no rate or a bad rate", async () => {
      const made = await (
        await create("manager", { workspaceId, billRate: 4321 })
      ).json();
      for (const body of [{ billRate: null }, { billRate: -1 }, {}]) {
        const res = await call("manager", `/api/rate-cards/${made.id}`, {
          method: "PATCH",
          body,
        });
        expect(res.status, JSON.stringify(body)).toBe(400);
      }
    });

    it("has no archive or delete route", async () => {
      const made = await (
        await create("manager", { workspaceId, billRate: 4322 })
      ).json();
      for (const [method, path] of [
        ["POST", `/api/rate-cards/${made.id}/archive`],
        ["DELETE", `/api/rate-cards/${made.id}`],
      ]) {
        const res = await call("manager", path as string, { method });
        expect([404, 405], `${method} ${path}`).toContain(res.status);
      }
    });
  });
});
