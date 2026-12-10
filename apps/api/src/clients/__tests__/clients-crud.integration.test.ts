/**
 * Clients CRUD — through the real app, a real session cookie, real role
 * assignments and real Postgres.
 *
 * Not a mock-backed test on purpose: the shared mock in
 * tests/helpers/test-database.ts discards every `where()` predicate, so it
 * cannot tell a workspace-scoped query from an unscoped one, and it cannot
 * observe the unique index at all. Every assertion here that matters
 * (tenant isolation, duplicate names, archive filtering, the computed list
 * columns) is a SQL clause.
 *
 * Authentication is the production path: a row in `sessions` whose id is the
 * sha256 of the cookie token, sent as `Cookie: session=<token>` to the real
 * `app` from src/index.ts. Authorisation is real too: each user holds a real
 * `role_assignment` in a real workspace.
 *
 * Gated with describe.skipIf(!dbAvailable) using the repo's connect() helper
 * (pinned test DB, fall back to .env), so a missing database is visible as a
 * skip rather than a silent pass-through.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDatabase } from "../../database/connection";
import {
  clientTable,
  engagementTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import {
  assignRole,
  bootApp,
  connect,
  cookie,
  createUser,
  createWorkspace,
  type TestApp,
} from "./harness";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const emails = { manager: "", member: "", otherOwner: "" };

describe.skipIf(!dbAvailable)("clients CRUD (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<keyof typeof emails, string>;
  const userIds = {} as Record<keyof typeof emails, string>;
  let workspaceId = "";
  let otherWorkspaceId = "";
  let otherClientId = "";

  function call(
    as: keyof typeof emails,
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

  const create = (as: keyof typeof emails, body: Record<string, unknown>) =>
    call(as, "/api/clients", { method: "POST", body });

  const list = async (as: keyof typeof emails, query = "") => {
    const res = await call(
      as,
      `/api/clients?workspaceId=${workspaceId}${query}`,
    );
    return { res, body: res.ok ? await res.json() : null };
  };

  beforeAll(async () => {
    app = await bootApp();

    for (const key of Object.keys(emails) as (keyof typeof emails)[]) {
      const user = await createUser(`clients-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `Clients WS ${RUN}`);
    otherWorkspaceId = await createWorkspace(
      userIds.otherOwner,
      `Clients Other WS ${RUN}`,
    );
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await assignRole(userIds.otherOwner, "workspace-manager", otherWorkspaceId);

    const db = getDatabase();
    const [otherClient] = await db
      .insert(clientTable)
      .values({
        workspaceId: otherWorkspaceId,
        name: "Other Workspace Client",
        currency: "USD",
      })
      .returning();
    if (!otherClient) throw new Error("fixture client not created");
    otherClientId = otherClient.id;
    // Importing the whole app is slow when the full suite runs in parallel.
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    // clients/engagements cascade from the workspace; sessions and role
    // assignments cascade from the user.
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [workspaceId, otherWorkspaceId]));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(userIds)));
  });

  it("creates a client scoped to the caller's workspace", async () => {
    const res = await create("manager", {
      workspaceId,
      name: "Acme Ltd",
      currency: "GBP",
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.currency).toBe("GBP");
    expect(body.name).toBe("Acme Ltd");
    expect(body.isArchived).toBe(false);

    const [row] = await getDatabase()
      .select()
      .from(clientTable)
      .where(eq(clientTable.id, body.id));
    expect(row?.workspaceId).toBe(workspaceId);
  });

  it("hides clients belonging to another workspace", async () => {
    const { body } = await list("manager");
    const names = body.map((c: { name: string }) => c.name);
    expect(names).toContain("Acme Ltd");
    expect(names).not.toContain("Other Workspace Client");
  });

  it("returns 404, not 403, for a client in a workspace the caller is not in", async () => {
    const res = await call("manager", `/api/clients/${otherClientId}`);
    expect(res.status).toBe(404);
  });

  it("refuses to write another workspace's client, and says 404", async () => {
    const patch = await call("manager", `/api/clients/${otherClientId}`, {
      method: "PATCH",
      body: { name: "Hijacked" },
    });
    expect(patch.status).toBe(404);
    const archive = await call(
      "manager",
      `/api/clients/${otherClientId}/archive`,
      { method: "POST" },
    );
    expect(archive.status).toBe(404);

    const [row] = await getDatabase()
      .select()
      .from(clientTable)
      .where(eq(clientTable.id, otherClientId));
    expect(row?.name).toBe("Other Workspace Client");
    expect(row?.isArchived).toBe(false);
  });

  it("refuses to list another workspace's clients", async () => {
    const res = await call(
      "manager",
      `/api/clients?workspaceId=${otherWorkspaceId}`,
    );
    expect([403, 404]).toContain(res.status);
    expect(await res.text()).not.toContain("Other Workspace Client");
  });

  it("refuses creating into a workspace the caller is not in", async () => {
    const res = await create("manager", {
      workspaceId: otherWorkspaceId,
      name: "Smuggled",
      currency: "GBP",
    });
    expect(res.status).toBe(403);
  });

  it("returns 404 for a client id that does not exist", async () => {
    const res = await call("manager", "/api/clients/no-such-client");
    expect(res.status).toBe(404);
  });

  it("refuses a duplicate name case-insensitively with a usable message", async () => {
    const res = await create("manager", {
      workspaceId,
      name: "ACME LTD",
      currency: "GBP",
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.message).toBe(
      "There is already a client called ACME LTD in this workspace.",
    );
  });

  it("refuses renaming onto an existing name the same way", async () => {
    const other = await (
      await create("manager", { workspaceId, name: "Globex", currency: "EUR" })
    ).json();
    const res = await call("manager", `/api/clients/${other.id}`, {
      method: "PATCH",
      body: { name: "acme ltd" },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(
      /already a client called/i,
    );
  });

  it("allows the same name in a different workspace", async () => {
    const res = await call("otherOwner", "/api/clients", {
      method: "POST",
      body: {
        workspaceId: otherWorkspaceId,
        name: "Acme Ltd",
        currency: "GBP",
      },
    });
    expect(res.status).toBe(201);
  });

  it("rejects a currency that is not a real ISO-4217 code", async () => {
    for (const currency of ["gbp", "GB", "GBPP", "ZZZ", "QQQ"]) {
      const res = await create("manager", {
        workspaceId,
        name: `Bad currency ${currency}`,
        currency,
      });
      expect(res.status, currency).toBe(400);
    }
  });

  it("rejects a blank name", async () => {
    const res = await create("manager", {
      workspaceId,
      name: "   ",
      currency: "GBP",
    });
    expect(res.status).toBe(400);
  });

  it("returns shape errors per field, in the same envelope as the engagement validator", async () => {
    const res = await create("manager", {
      workspaceId,
      name: "Bad email Co",
      currency: "GBP",
      billingEmail: "accounts at example",
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VAL_001");
    expect(body.error.errors).toEqual([
      {
        field: "billingEmail",
        message: "Enter an email address such as accounts@example.com.",
      },
    ]);
  });

  it("requires workspaceId to list", async () => {
    const res = await call("manager", "/api/clients");
    expect(res.status).toBe(400);
  });

  it("lets a member read the list and a single client", async () => {
    const { res, body } = await list("member");
    expect(res.status).toBe(200);
    const acme = body.find((c: { name: string }) => c.name === "Acme Ltd");
    expect(acme).toBeDefined();
    expect((await call("member", `/api/clients/${acme.id}`)).status).toBe(200);
  });

  it("refuses creation by a member", async () => {
    const res = await create("member", {
      workspaceId,
      name: "Sneaky",
      currency: "GBP",
    });
    expect(res.status).toBe(403);
  });

  it("refuses update and archive by a member (403, since they can see it)", async () => {
    const { body } = await list("member");
    const acme = body.find((c: { name: string }) => c.name === "Acme Ltd");
    const patch = await call("member", `/api/clients/${acme.id}`, {
      method: "PATCH",
      body: { notes: "nope" },
    });
    expect(patch.status).toBe(403);
    const archive = await call("member", `/api/clients/${acme.id}/archive`, {
      method: "POST",
    });
    expect(archive.status).toBe(403);
  });

  it("rejects an unauthenticated request", async () => {
    const res = await app.request(`/api/clients?workspaceId=${workspaceId}`);
    expect(res.status).toBe(401);
  });

  it("updates editable fields", async () => {
    const { body } = await list("manager");
    const acme = body.find((c: { name: string }) => c.name === "Acme Ltd");
    const res = await call("manager", `/api/clients/${acme.id}`, {
      method: "PATCH",
      body: {
        legalName: "Acme Limited",
        billingEmail: "ap@acme.example",
        taxReference: "GB123",
      },
    });
    expect(res.status).toBe(200);
    const updated = await res.json();
    expect(updated.legalName).toBe("Acme Limited");
    expect(updated.billingEmail).toBe("ap@acme.example");
    expect(updated.name).toBe("Acme Ltd");
  });

  it("omits archived clients unless asked", async () => {
    const created = await (
      await create("manager", {
        workspaceId,
        name: "To Archive",
        currency: "USD",
      })
    ).json();
    const archived = await call(
      "manager",
      `/api/clients/${created.id}/archive`,
      {
        method: "POST",
      },
    );
    expect(archived.status).toBe(200);
    expect((await archived.json()).isArchived).toBe(true);

    const hidden = (await list("manager")).body;
    expect(hidden.map((c: { id: string }) => c.id)).not.toContain(created.id);

    const shown = (await list("manager", "&includeArchived=true")).body;
    expect(shown.map((c: { id: string }) => c.id)).toContain(created.id);
  });

  describe("restore", () => {
    const archiveNew = async (name: string) => {
      const created = await (
        await create("manager", { workspaceId, name, currency: "USD" })
      ).json();
      const res = await call("manager", `/api/clients/${created.id}/archive`, {
        method: "POST",
      });
      expect(res.status).toBe(200);
      return created.id as string;
    };

    it("restores an archived client, which lists again", async () => {
      const id = await archiveNew("Comes Back");
      const res = await call("manager", `/api/clients/${id}/restore`, {
        method: "POST",
      });
      expect(res.status).toBe(200);
      expect((await res.json()).isArchived).toBe(false);
      const listed = (await list("manager")).body;
      expect(listed.map((c: { id: string }) => c.id)).toContain(id);
    });

    it("restoring a client that is not archived is a harmless no-op", async () => {
      const { body } = await list("manager");
      const acme = body.find((c: { name: string }) => c.name === "Acme Ltd");
      const res = await call("manager", `/api/clients/${acme.id}/restore`, {
        method: "POST",
      });
      expect(res.status).toBe(200);
      expect((await res.json()).isArchived).toBe(false);
    });

    it("refuses restore by a member (403) and a non-member (404); nothing changes", async () => {
      const id = await archiveNew("Stays Archived");
      const member = await call("member", `/api/clients/${id}/restore`, {
        method: "POST",
      });
      expect(member.status).toBe(403);
      const outsider = await call("otherOwner", `/api/clients/${id}/restore`, {
        method: "POST",
      });
      expect(outsider.status).toBe(404);
      const [row] = await getDatabase()
        .select()
        .from(clientTable)
        .where(eq(clientTable.id, id));
      expect(row?.isArchived).toBe(true);
    });

    it("says a name taken by an ARCHIVED client can be restored instead", async () => {
      await archiveNew("Returning Customer");
      const res = await create("manager", {
        workspaceId,
        name: "returning customer",
        currency: "USD",
      });
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toBe(
        "There is already an archived client called returning customer in this workspace. Turn on Show archived in the client list and restore it instead.",
      );
    });
  });

  it("exposes no delete route", async () => {
    const { body } = await list("manager");
    const res = await call("manager", `/api/clients/${body[0].id}`, {
      method: "DELETE",
    });
    expect([404, 405]).toContain(res.status);
    const still = await call("manager", `/api/clients/${body[0].id}`);
    expect(still.status).toBe(200);
  });

  describe("computed list columns", () => {
    let clientId = "";
    const eng = (
      over: Partial<typeof engagementTable.$inferInsert>,
    ): typeof engagementTable.$inferInsert => ({
      workspaceId,
      clientId,
      name: "E",
      type: "fixed_fee",
      ...over,
    });

    beforeAll(async () => {
      const created = await (
        await create("manager", {
          workspaceId,
          name: "Computed Co",
          currency: "USD",
        })
      ).json();
      clientId = created.id;
      const old = new Date("2020-01-01T00:00:00Z");
      const newest = new Date("2031-05-06T07:08:09Z");
      await getDatabase()
        .insert(engagementTable)
        .values([
          eng({
            name: "draft",
            status: "draft",
            budgetAmount: 100_000,
            updatedAt: old,
          }),
          eng({
            name: "active",
            status: "active",
            budgetAmount: 250_050,
            updatedAt: newest,
          }),
          eng({
            name: "paused",
            status: "paused",
            budgetAmount: null,
            updatedAt: old,
          }),
          // Closed: counts as an engagement but is not open value.
          eng({
            name: "closed",
            status: "closed",
            budgetAmount: 9_000_000,
            updatedAt: old,
          }),
          // Archived: excluded from both, whatever its status.
          eng({
            name: "archived",
            status: "active",
            budgetAmount: 7_000_000,
            isArchived: true,
            updatedAt: new Date("2040-01-01T00:00:00Z"),
          }),
        ]);
    });

    it("derives engagementCount, openValueMinor and lastActivityAt in the list", async () => {
      const { body } = await list("manager");
      const row = body.find((c: { id: string }) => c.id === clientId);
      // draft + active + paused + closed; the archived one is excluded.
      expect(row.engagementCount).toBe(4);
      // 100000 + 250050 + 0 (null budget); closed and archived excluded.
      expect(row.openValueMinor).toBe(350_050);
      // Greatest non-archived engagement updated_at; the archived 2040 row
      // must not count.
      expect(new Date(row.lastActivityAt).toISOString()).toBe(
        "2031-05-06T07:08:09.000Z",
      );
    });

    it("reports zero and the client's own activity when there are no engagements", async () => {
      const { body } = await list("manager");
      const acme = body.find((c: { name: string }) => c.name === "Acme Ltd");
      expect(acme.engagementCount).toBe(0);
      expect(acme.openValueMinor).toBe(0);
      expect(new Date(acme.lastActivityAt).getTime()).toBeGreaterThan(0);
    });

    it("does not add the computed fields to a single-client read", async () => {
      const res = await call("manager", `/api/clients/${clientId}`);
      const body = await res.json();
      expect(body).not.toHaveProperty("engagementCount");
      expect(body).not.toHaveProperty("openValueMinor");
    });
  });
});
