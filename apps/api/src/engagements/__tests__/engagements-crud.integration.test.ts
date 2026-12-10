/**
 * Engagements CRUD through the real app, real session cookies, real role
 * assignments and real Postgres (same approach and harness as the clients
 * suite: the shared mock DB discards where() predicates, so it cannot prove
 * workspace scoping).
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
  userTable,
  workspaceTable,
} from "../../database/schema";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const roles = ["manager", "member", "outsider", "otherOwner"] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("engagements CRUD (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Who, string>;
  const userIds = {} as Record<Who, string>;
  let workspaceId = "";
  let otherWorkspaceId = "";
  let clientId = "";
  let secondClientId = "";
  let archivedClientId = "";
  let foreignClientId = "";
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
    call(as, "/api/engagements", { method: "POST", body });

  const retainer = (extra: Record<string, unknown> = {}) => ({
    workspaceId,
    clientId,
    name: "Monthly support",
    type: "retainer",
    period: "monthly",
    budgetSeconds: 144000,
    ...extra,
  });

  const rowById = async (id: string) => {
    const [row] = await getDatabase()
      .select()
      .from(engagementTable)
      .where(eq(engagementTable.id, id));
    return row;
  };

  async function insertClient(ws: string, name: string, isArchived = false) {
    const [row] = await getDatabase()
      .insert(clientTable)
      .values({ workspaceId: ws, name, currency: "GBP", isArchived })
      .returning();
    if (!row) throw new Error("fixture client not created");
    return row.id;
  }

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`eng-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `Eng WS ${RUN}`);
    otherWorkspaceId = await createWorkspace(
      userIds.otherOwner,
      `Eng Other WS ${RUN}`,
    );
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await assignRole(userIds.otherOwner, "workspace-manager", otherWorkspaceId);

    clientId = await insertClient(workspaceId, "Acme");
    secondClientId = await insertClient(workspaceId, "Globex");
    archivedClientId = await insertClient(workspaceId, "Old Co", true);
    foreignClientId = await insertClient(otherWorkspaceId, "Foreign Co");
    const [foreign] = await getDatabase()
      .insert(engagementTable)
      .values({
        workspaceId: otherWorkspaceId,
        clientId: foreignClientId,
        name: "Foreign Engagement",
        type: "time_and_materials",
        defaultBillRate: 100,
      })
      .returning();
    if (!foreign) throw new Error("fixture engagement not created");
    foreignEngagementId = foreign.id;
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
    it("creates a retainer", async () => {
      const res = await create("manager", retainer());
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body).toMatchObject({
        clientId,
        clientName: "Acme",
        type: "retainer",
        status: "draft",
        period: "monthly",
        rollover: "expire",
        budgetSeconds: 144000,
        roundingIncrementMinutes: 0,
        isArchived: false,
      });
      expect((await rowById(body.id))?.workspaceId).toBe(workspaceId);
    });

    it("creates a fixed fee", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId,
        name: "Brand refresh",
        type: "fixed_fee",
        budgetAmount: 500000,
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        type: "fixed_fee",
        budgetAmount: 500000,
        period: "none",
      });
    });

    it("creates time and materials", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId: secondClientId,
        name: "Ad hoc work",
        type: "time_and_materials",
        defaultBillRate: 12500,
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        clientName: "Globex",
        defaultBillRate: 12500,
      });
    });

    it("stores and returns contract dates as calendar dates (YYYY-MM-DD), never instants", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId,
        name: "Dated work",
        type: "time_and_materials",
        defaultBillRate: 12500,
        startsOn: "2026-01-15",
        endsOn: "2026-12-31",
      });
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.startsOn).toBe("2026-01-15");
      expect(body.endsOn).toBe("2026-12-31");
      const row = await rowById(body.id);
      expect(row?.startsOn).toBe("2026-01-15");

      const patched = await call("manager", `/api/engagements/${body.id}`, {
        method: "PATCH",
        body: { endsOn: "2027-03-01" },
      });
      expect(patched.status).toBe(200);
      expect((await patched.json()).endsOn).toBe("2027-03-01");
    });

    it("refuses a date that is an instant or not a real calendar day", async () => {
      for (const startsOn of [
        "2026-01-15T10:00:00Z",
        "2026-02-30",
        "15/01/2026",
      ]) {
        const res = await create("manager", {
          workspaceId,
          clientId,
          name: "Bad date",
          type: "time_and_materials",
          defaultBillRate: 100,
          startsOn,
        });
        expect(res.status, startsOn).toBe(400);
      }
    });

    it("returns every field error in the envelope", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId,
        name: "Bad",
        type: "retainer",
        period: "none",
      });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VAL_001");
      expect(
        body.error.errors.map((e: { field: string }) => e.field).sort(),
      ).toEqual(["budget", "period"]);
      expect(body.error.errors[0]).toEqual({
        field: expect.any(String),
        message: expect.any(String),
      });
      expect(body.error.requestId).toBeTruthy();
    });

    it("refuses an engagement whose client is in another workspace", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId: foreignClientId,
        name: "X",
        type: "time_and_materials",
        defaultBillRate: 10000,
      });
      expect(res.status).toBe(404);
      const rows = await getDatabase()
        .select()
        .from(engagementTable)
        .where(eq(engagementTable.name, "X"));
      expect(rows).toHaveLength(0);
    });

    it("refuses an archived client", async () => {
      const res = await create("manager", {
        workspaceId,
        clientId: archivedClientId,
        name: "Y",
        type: "time_and_materials",
        defaultBillRate: 10000,
      });
      expect(res.status).toBe(400);
    });

    it("tells the user to restore an archived client, and that works", async () => {
      const id = await insertClient(workspaceId, "Paused Co", true);
      const body = {
        workspaceId,
        clientId: id,
        name: "Back again",
        type: "time_and_materials",
        defaultBillRate: 10000,
      };
      const refused = await create("manager", body);
      expect(refused.status).toBe(400);
      expect((await refused.json()).error.message).toBe(
        "That client is archived. Restore it before adding engagements.",
      );
      const restored = await call("manager", `/api/clients/${id}/restore`, {
        method: "POST",
      });
      expect(restored.status).toBe(200);
      expect((await create("manager", body)).status).toBe(201);
    });

    it("refuses a member and a foreign workspace", async () => {
      expect((await create("member", retainer())).status).toBe(403);
      const res = await create(
        "manager",
        retainer({ workspaceId: otherWorkspaceId }),
      );
      expect(res.status).toBe(403);
    });
  });

  describe("list", () => {
    it("is scoped to the workspace and carries the client name", async () => {
      const res = await call(
        "manager",
        `/api/engagements?workspaceId=${workspaceId}`,
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      const names = body.map((e: { name: string }) => e.name);
      expect(names).toContain("Monthly support");
      expect(names).not.toContain("Foreign Engagement");
      expect(
        body.find((e: { name: string }) => e.name === "Monthly support")
          .clientName,
      ).toBe("Acme");
    });

    it("refuses a workspace the caller is not in, revealing nothing", async () => {
      const res = await call(
        "manager",
        `/api/engagements?workspaceId=${otherWorkspaceId}`,
      );
      expect([403, 404]).toContain(res.status);
      expect(await res.text()).not.toContain("Foreign Engagement");
    });

    it("requires workspaceId", async () => {
      expect((await call("manager", "/api/engagements")).status).toBe(400);
    });

    it("filters by client", async () => {
      const res = await call(
        "manager",
        `/api/engagements?workspaceId=${workspaceId}&clientId=${secondClientId}`,
      );
      const body = await res.json();
      expect(body.map((e: { name: string }) => e.name)).toEqual([
        "Ad hoc work",
      ]);
    });

    it("lets a member read", async () => {
      const res = await call(
        "member",
        `/api/engagements?workspaceId=${workspaceId}`,
      );
      expect(res.status).toBe(200);
    });

    it("hides archived engagements unless asked", async () => {
      const made = await (
        await create("manager", retainer({ name: "To archive" }))
      ).json();
      expect(
        (
          await call("manager", `/api/engagements/${made.id}/archive`, {
            method: "POST",
          })
        ).status,
      ).toBe(200);

      const names = async (q: string) =>
        (
          (await (
            await call(
              "manager",
              `/api/engagements?workspaceId=${workspaceId}${q}`,
            )
          ).json()) as { name: string }[]
        ).map((e) => e.name);
      expect(await names("")).not.toContain("To archive");
      expect(await names("&includeArchived=true")).toContain("To archive");
    });
  });

  describe("get / archive access", () => {
    it("lets a member GET but not archive", async () => {
      const made = await (
        await create("manager", retainer({ name: "Readable" }))
      ).json();
      expect((await call("member", `/api/engagements/${made.id}`)).status).toBe(
        200,
      );
      expect(
        (
          await call("member", `/api/engagements/${made.id}/archive`, {
            method: "POST",
          })
        ).status,
      ).toBe(403);
      expect((await rowById(made.id))?.isArchived).toBe(false);
    });

    it("returns 404 to a non-member, for read and write", async () => {
      expect(
        (await call("manager", `/api/engagements/${foreignEngagementId}`))
          .status,
      ).toBe(404);
      expect(
        (
          await call("manager", `/api/engagements/${foreignEngagementId}`, {
            method: "PATCH",
            body: { name: "Hijacked" },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await call(
            "manager",
            `/api/engagements/${foreignEngagementId}/archive`,
            {
              method: "POST",
            },
          )
        ).status,
      ).toBe(404);
      const row = await rowById(foreignEngagementId);
      expect(row?.name).toBe("Foreign Engagement");
      expect(row?.isArchived).toBe(false);
    });

    it("returns 404 for an unknown id", async () => {
      expect((await call("manager", "/api/engagements/nope")).status).toBe(404);
    });

    it("restores an archived engagement; a member may not (403)", async () => {
      const made = await (
        await create("manager", retainer({ name: "Restorable" }))
      ).json();
      await call("manager", `/api/engagements/${made.id}/archive`, {
        method: "POST",
      });
      const refused = await call(
        "member",
        `/api/engagements/${made.id}/restore`,
        { method: "POST" },
      );
      expect(refused.status).toBe(403);
      expect((await rowById(made.id))?.isArchived).toBe(true);

      const res = await call("manager", `/api/engagements/${made.id}/restore`, {
        method: "POST",
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        isArchived: false,
        clientName: "Acme",
      });
      expect((await rowById(made.id))?.isArchived).toBe(false);
    });

    it("returns 404 to a non-member restoring", async () => {
      const res = await call(
        "manager",
        `/api/engagements/${foreignEngagementId}/restore`,
        { method: "POST" },
      );
      expect(res.status).toBe(404);
    });

    it("refuses to restore an engagement of an archived client until the client is restored", async () => {
      const [row] = await getDatabase()
        .insert(engagementTable)
        .values({
          workspaceId,
          clientId: archivedClientId,
          name: "Old terms",
          type: "time_and_materials",
          defaultBillRate: 100,
          isArchived: true,
        })
        .returning();
      if (!row) throw new Error("fixture engagement not created");
      const res = await call("manager", `/api/engagements/${row.id}/restore`, {
        method: "POST",
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe(
        "That client is archived. Restore the client first.",
      );
      expect((await rowById(row.id))?.isArchived).toBe(true);
    });

    it("has no DELETE route and the row survives", async () => {
      const made = await (
        await create("manager", retainer({ name: "Undeletable" }))
      ).json();
      const res = await call("manager", `/api/engagements/${made.id}`, {
        method: "DELETE",
      });
      expect([404, 405]).toContain(res.status);
      expect(await rowById(made.id)).toBeDefined();
    });
  });

  describe("update", () => {
    const make = async (body: Record<string, unknown>) =>
      (await (await create("manager", body)).json()) as { id: string };
    const patch = (
      id: string,
      body: Record<string, unknown>,
      as: Who = "manager",
    ) => call(as, `/api/engagements/${id}`, { method: "PATCH", body });

    it("accepts a patch of just the name on a valid retainer", async () => {
      const { id } = await make(retainer({ name: "Before" }));
      const res = await patch(id, { name: "After" });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        name: "After",
        clientName: "Acme",
        period: "monthly",
      });
    });

    it("sets status", async () => {
      const { id } = await make(retainer({ name: "Activate" }));
      const res = await patch(id, { status: "active" });
      expect((await res.json()).status).toBe("active");
    });

    it("clears fields that no longer belong when the type changes", async () => {
      const { id } = await make(
        retainer({
          name: "Becomes fixed",
          rollover: "carry_capped",
          rolloverCapSeconds: 7200,
        }),
      );
      const res = await patch(id, { type: "fixed_fee", budgetAmount: 500000 });
      expect(res.status).toBe(200);
      const row = await rowById(id);
      expect(row).toMatchObject({
        type: "fixed_fee",
        period: "none",
        rollover: "expire",
        rolloverCapSeconds: null,
        budgetSeconds: null,
        budgetAmount: 500000,
      });
    });

    it("clears budgetAmount on a type change unless it is re-sent", async () => {
      const { id } = await make(
        retainer({ name: "Money", budgetAmount: 90000 }),
      );
      const bad = await patch(id, { type: "fixed_fee" });
      expect(bad.status).toBe(400);
      const body = await bad.json();
      expect(body.error.code).toBe("VAL_001");
      expect(body.error.errors[0].field).toBe("budgetAmount");
      expect(await rowById(id)).toMatchObject({
        type: "retainer",
        budgetAmount: 90000,
      });

      const ok = await patch(id, { type: "fixed_fee", budgetAmount: 250000 });
      expect(ok.status).toBe(200);
      expect(await rowById(id)).toMatchObject({
        type: "fixed_fee",
        budgetAmount: 250000,
      });
    });

    it("does not carry a T&M cap into a retainer", async () => {
      const { id } = await make({
        workspaceId,
        clientId,
        name: "Capped",
        type: "time_and_materials",
        defaultBillRate: 12500,
        budgetAmount: 1000000,
      });
      const res = await patch(id, {
        type: "retainer",
        period: "monthly",
        budgetSeconds: 36000,
      });
      expect(res.status).toBe(200);
      expect(await rowById(id)).toMatchObject({
        type: "retainer",
        budgetAmount: null,
        budgetSeconds: 36000,
        defaultBillRate: 12500,
      });
    });

    it("rejects a type change that leaves the new type incomplete", async () => {
      const { id } = await make(retainer({ name: "Needs rate" }));
      const res = await patch(id, { type: "time_and_materials" });
      expect(res.status).toBe(400);
      expect((await rowById(id))?.type).toBe("retainer");
    });

    it("rejects a patch that sends a field foreign to the type", async () => {
      const { id } = await make({
        workspaceId,
        clientId,
        name: "Flat",
        type: "fixed_fee",
        budgetAmount: 1000,
      });
      const res = await patch(id, { period: "monthly" });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.errors[0].field).toBe("period");
      expect((await rowById(id))?.period).toBe("none");
    });

    it("cannot move an engagement to another client or workspace", async () => {
      const { id } = await make(retainer({ name: "Pinned" }));
      const res = await patch(id, {
        name: "Pinned 2",
        clientId: secondClientId,
        workspaceId: otherWorkspaceId,
      });
      expect(res.status).toBe(200);
      expect(await rowById(id)).toMatchObject({ clientId, workspaceId });
    });

    it("refuses a member", async () => {
      const { id } = await make(retainer({ name: "Locked" }));
      expect((await patch(id, { name: "Nope" }, "member")).status).toBe(403);
    });
  });
});
