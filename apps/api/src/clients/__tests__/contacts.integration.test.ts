/**
 * Client contacts - real app, real session cookies, real Postgres. The
 * primary-contact rule is a partial unique index, and tenant scoping is a SQL
 * clause; neither is observable through the shared mock database.
 */
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDatabase } from "../../database/connection";
import {
  clientContactTable,
  clientTable,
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

type Who = "manager" | "member" | "otherOwner";

describe.skipIf(!dbAvailable)("client contacts (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Who, string>;
  const userIds = {} as Record<Who, string>;
  let workspaceId = "";
  let otherWorkspaceId = "";
  let clientA = "";
  let clientB = "";
  let foreignClient = "";
  let foreignContact = "";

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

  const add = (as: Who, clientId: string, body: Record<string, unknown>) =>
    call(as, `/api/clients/${clientId}/contacts`, { method: "POST", body });

  const listContacts = async (clientId: string) =>
    (await (
      await call("manager", `/api/clients/${clientId}/contacts`)
    ).json()) as {
      id: string;
      name: string;
      isPrimary: boolean;
      userId: string | null;
    }[];

  const rowFor = async (contactId: string) =>
    (
      await getDatabase()
        .select()
        .from(clientContactTable)
        .where(eq(clientContactTable.id, contactId))
    )[0];

  const newClient = async (wsId: string, name: string) => {
    const [row] = await getDatabase()
      .insert(clientTable)
      .values({ workspaceId: wsId, name, currency: "GBP" })
      .returning();
    if (!row) throw new Error("fixture client not created");
    return row.id;
  };

  beforeAll(async () => {
    app = await bootApp();
    for (const who of ["manager", "member", "otherOwner"] as Who[]) {
      const u = await createUser(`contacts-${who}`, RUN);
      userIds[who] = u.id;
      tokens[who] = u.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `Contacts WS ${RUN}`);
    otherWorkspaceId = await createWorkspace(
      userIds.otherOwner,
      `Contacts Other WS ${RUN}`,
    );
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await assignRole(userIds.otherOwner, "workspace-manager", otherWorkspaceId);
    clientA = await newClient(workspaceId, "Contacts A");
    clientB = await newClient(workspaceId, "Contacts B");
    foreignClient = await newClient(otherWorkspaceId, "Foreign Co");
    const [fc] = await getDatabase()
      .insert(clientContactTable)
      .values({
        clientId: foreignClient,
        name: "Foreign Person",
        email: "f@x.com",
      })
      .returning();
    if (!fc) throw new Error("fixture contact not created");
    foreignContact = fc.id;
  }, 120_000);

  afterAll(async () => {
    if (!workspaceId) return;
    const db = getDatabase();
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [workspaceId, otherWorkspaceId]));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(userIds)));
  });

  it("adds a contact (201) and returns it in the client's contacts", async () => {
    const res = await add("manager", clientA, {
      name: "Ada",
      email: "ada@x.com",
      roleTitle: "CFO",
      phone: "123",
    });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({
      name: "Ada",
      email: "ada@x.com",
      roleTitle: "CFO",
      phone: "123",
      isPrimary: false,
      userId: null,
    });
    const contacts = await listContacts(clientA);
    expect(contacts.map((c) => c.id)).toContain(created.id);
  });

  it("leaves user_id null", async () => {
    for (const c of await listContacts(clientA)) expect(c.userId).toBeNull();
    const ada = (await listContacts(clientA))[0];
    expect((await rowFor(ada.id))?.userId).toBeNull();
  });

  it("does not let a caller set user_id", async () => {
    const res = await add("manager", clientA, {
      name: "Sneaky",
      email: "s@x.com",
      userId: userIds.member,
    });
    expect(res.status).toBe(201);
    expect((await res.json()).userId).toBeNull();
  });

  it("moves primary rather than refusing when a second is added as primary", async () => {
    await add("manager", clientB, {
      name: "First",
      email: "a@x.com",
      isPrimary: true,
    });
    const second = await add("manager", clientB, {
      name: "Second",
      email: "b@x.com",
      isPrimary: true,
    });
    expect(second.status).toBe(201);
    const contacts = await listContacts(clientB);
    expect(contacts.filter((c) => c.isPrimary).map((c) => c.name)).toEqual([
      "Second",
    ]);
    expect(contacts).toHaveLength(2);
  });

  it("moves primary when PATCH marks an existing contact primary", async () => {
    const first = (await listContacts(clientB)).find((c) => c.name === "First");
    const res = await call(
      "manager",
      `/api/clients/${clientB}/contacts/${first?.id}`,
      { method: "PATCH", body: { isPrimary: true } },
    );
    expect(res.status).toBe(200);
    const contacts = await listContacts(clientB);
    expect(contacts.filter((c) => c.isPrimary).map((c) => c.name)).toEqual([
      "First",
    ]);
  });

  it("demotes only within the same client", async () => {
    await add("manager", clientA, {
      name: "A primary",
      email: "ap@x.com",
      isPrimary: true,
    });
    const b = await listContacts(clientB);
    expect(b.filter((c) => c.isPrimary)).toHaveLength(1);
  });

  it("updates fields and rejects an empty patch", async () => {
    const ada = (await listContacts(clientA)).find((c) => c.name === "Ada");
    const ok = await call(
      "manager",
      `/api/clients/${clientA}/contacts/${ada?.id}`,
      { method: "PATCH", body: { phone: "999", name: "Ada L" } },
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ phone: "999", name: "Ada L" });
    const empty = await call(
      "manager",
      `/api/clients/${clientA}/contacts/${ada?.id}`,
      { method: "PATCH", body: {} },
    );
    expect(empty.status).toBe(400);
  });

  it("validates input", async () => {
    for (const body of [
      { email: "a@x.com" },
      { name: "  ", email: "a@x.com" },
      { name: "X", email: "not-an-email" },
      { name: "X", email: "a@x.com", isPrimary: "yes" },
    ]) {
      expect((await add("manager", clientA, body)).status).toBe(400);
    }
  });

  it("returns 404, not 403, for a client in another workspace (all verbs)", async () => {
    expect(
      (await add("manager", foreignClient, { name: "X", email: "x@x.com" }))
        .status,
    ).toBe(404);
    expect(
      (await call("manager", `/api/clients/${foreignClient}/contacts`)).status,
    ).toBe(404);
    expect(
      (
        await call(
          "manager",
          `/api/clients/${foreignClient}/contacts/${foreignContact}`,
          { method: "PATCH", body: { name: "Hijacked" } },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await call(
          "manager",
          `/api/clients/${foreignClient}/contacts/${foreignContact}`,
          { method: "DELETE" },
        )
      ).status,
    ).toBe(404);
    expect((await rowFor(foreignContact))?.name).toBe("Foreign Person");
  });

  it("404s a contactId that belongs to another client, and leaves it unchanged", async () => {
    const inB = (await listContacts(clientB))[0];
    const viaA = `/api/clients/${clientA}/contacts/${inB.id}`;
    const patch = await call("manager", viaA, {
      method: "PATCH",
      body: { name: "Moved" },
    });
    expect(patch.status).toBe(404);
    expect((await call("manager", viaA, { method: "DELETE" })).status).toBe(
      404,
    );
    // A contact in another workspace, through this workspace's client URL.
    const viaForeign = `/api/clients/${clientA}/contacts/${foreignContact}`;
    expect(
      (
        await call("manager", viaForeign, {
          method: "PATCH",
          body: { name: "H" },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call("manager", viaForeign, { method: "DELETE" })).status,
    ).toBe(404);

    const row = await rowFor(inB.id);
    expect(row?.name).toBe(inB.name);
    expect(row?.clientId).toBe(clientB);
    expect((await rowFor(foreignContact))?.name).toBe("Foreign Person");
  });

  it("lets a member read contacts but not write them", async () => {
    const list = await call("member", `/api/clients/${clientA}/contacts`);
    expect(list.status).toBe(200);
    const target = (await listContacts(clientA))[0];
    expect(
      (await add("member", clientA, { name: "M", email: "m@x.com" })).status,
    ).toBe(403);
    expect(
      (
        await call("member", `/api/clients/${clientA}/contacts/${target.id}`, {
          method: "PATCH",
          body: { name: "nope" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("member", `/api/clients/${clientA}/contacts/${target.id}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(403);
    expect(await rowFor(target.id)).toBeDefined();
  });

  it("rejects an unauthenticated request", async () => {
    const res = await app.request(`/api/clients/${clientA}/contacts`);
    expect(res.status).toBe(401);
  });

  it("deletes a contact", async () => {
    const created = await (
      await add("manager", clientA, { name: "Temp", email: "t@x.com" })
    ).json();
    const res = await call(
      "manager",
      `/api/clients/${clientA}/contacts/${created.id}`,
      { method: "DELETE" },
    );
    expect(res.status).toBe(200);
    expect(await rowFor(created.id)).toBeUndefined();
    expect((await listContacts(clientA)).map((c) => c.id)).not.toContain(
      created.id,
    );
    const again = await call(
      "manager",
      `/api/clients/${clientA}/contacts/${created.id}`,
      { method: "DELETE" },
    );
    expect(again.status).toBe(404);
  });

  it("keeps exactly one primary under concurrent primary adds (409 allowed, never a raw error)", async () => {
    const c = await newClient(workspaceId, "Race Co");
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        add("manager", c, {
          name: `R${i}`,
          email: `r${i}@x.com`,
          isPrimary: true,
        }),
      ),
    );
    for (const r of results) {
      expect([201, 409]).toContain(r.status);
      if (r.status === 409) {
        expect((await r.json()).error.message).toMatch(/primary/i);
      }
    }
    const primaries = await getDatabase()
      .select()
      .from(clientContactTable)
      .where(
        and(
          eq(clientContactTable.clientId, c),
          eq(clientContactTable.isPrimary, true),
        ),
      );
    expect(primaries).toHaveLength(1);
  });

  describe("PATCH isPrimary on a contact that is not under this client", () => {
    let urlClient = "";
    let currentPrimary = "";
    let otherClientContact = "";

    beforeAll(async () => {
      urlClient = await newClient(workspaceId, "Rollback URL Co");
      const otherClient = await newClient(workspaceId, "Rollback Other Co");
      currentPrimary = (
        await (
          await add("manager", urlClient, {
            name: "Keeper",
            email: "k@x.com",
            isPrimary: true,
          })
        ).json()
      ).id;
      otherClientContact = (
        await (
          await add("manager", otherClient, {
            name: "Elsewhere",
            email: "e@x.com",
          })
        ).json()
      ).id;
    });

    const primariesOf = async () =>
      (await listContacts(urlClient))
        .filter((c) => c.isPrimary)
        .map((c) => c.id);

    it("404s another client's real contactId and keeps the current primary", async () => {
      const res = await call(
        "manager",
        `/api/clients/${urlClient}/contacts/${otherClientContact}`,
        { method: "PATCH", body: { isPrimary: true } },
      );
      expect(res.status).toBe(404);
      expect(await primariesOf()).toEqual([currentPrimary]);
      expect((await rowFor(otherClientContact))?.isPrimary).toBe(false);
    });

    it("404s a nonexistent contactId and keeps the current primary", async () => {
      const res = await call(
        "manager",
        `/api/clients/${urlClient}/contacts/no-such-contact`,
        { method: "PATCH", body: { isPrimary: true } },
      );
      expect(res.status).toBe(404);
      expect(await primariesOf()).toEqual([currentPrimary]);
    });
  });
});
