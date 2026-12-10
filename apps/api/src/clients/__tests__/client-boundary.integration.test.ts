/**
 * The clients list is the roster of every other company this workspace works
 * for. An external role must be refused by the server, not merely un-linked in
 * the UI. Every clients/engagements endpoint is driven over HTTP as each
 * role that holds neither key, each a real member of the workspace through a
 * real role assignment - so a refusal is EXACTLY 403 (a non-member would get
 * 404, a missing row 404; 403 proves "the gate refused").
 *
 * Every POST/PATCH carries a body that is valid apart from permission, and the
 * same request succeeds for a manager (see the control block at the end), so a
 * refusal can only come from the gate, never from zod.
 */
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDatabase } from "../../database/connection";
import {
  clientContactTable,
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

/** Roles holding neither canViewClients nor canManageClients. */
const EXTERNAL_ROLES = [
  ["client role", "client"],
  ["contractor", "contractor"],
  ["stakeholder", "stakeholder"],
  ["guest", "guest"],
  ["workspace-viewer", "workspace-viewer"],
  ["project-viewer", "project-viewer"],
] as const;

type Ids = {
  clientId: string;
  contactId: string;
  engagementId: string;
};

type Endpoint = {
  label: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: (ws: string, ids: Ids) => string;
  body?: (ws: string, ids: Ids) => Record<string, unknown>;
  write: boolean;
};

const ENDPOINTS: Endpoint[] = [
  {
    label: "list clients",
    method: "GET",
    path: (ws) => `/api/clients?workspaceId=${ws}`,
    write: false,
  },
  {
    label: "get client",
    method: "GET",
    path: (_, i) => `/api/clients/${i.clientId}`,
    write: false,
  },
  {
    label: "list contacts",
    method: "GET",
    path: (_, i) => `/api/clients/${i.clientId}/contacts`,
    write: false,
  },
  {
    label: "list client projects",
    method: "GET",
    path: (_, i) => `/api/clients/${i.clientId}/projects`,
    write: false,
  },
  {
    label: "list engagements",
    method: "GET",
    path: (ws) => `/api/engagements?workspaceId=${ws}`,
    write: false,
  },
  {
    label: "get engagement",
    method: "GET",
    path: (_, i) => `/api/engagements/${i.engagementId}`,
    write: false,
  },
  {
    label: "create client",
    method: "POST",
    path: () => "/api/clients",
    body: (ws) => ({
      workspaceId: ws,
      name: `Boundary Created ${RUN}`,
      currency: "GBP",
    }),
    write: true,
  },
  {
    label: "update client",
    method: "PATCH",
    path: (_, i) => `/api/clients/${i.clientId}`,
    body: () => ({ name: `Boundary Renamed ${RUN}` }),
    write: true,
  },
  {
    label: "archive client",
    method: "POST",
    path: (_, i) => `/api/clients/${i.clientId}/archive`,
    body: () => ({}),
    write: true,
  },
  {
    label: "restore client",
    method: "POST",
    path: (_, i) => `/api/clients/${i.clientId}/restore`,
    body: () => ({}),
    write: true,
  },
  {
    label: "add contact",
    method: "POST",
    path: (_, i) => `/api/clients/${i.clientId}/contacts`,
    body: () => ({
      name: `Boundary Contact ${RUN}`,
      email: `new-${RUN}@boundary.example`,
    }),
    write: true,
  },
  {
    label: "update contact",
    method: "PATCH",
    path: (_, i) => `/api/clients/${i.clientId}/contacts/${i.contactId}`,
    body: () => ({ phone: "555-0100" }),
    write: true,
  },
  {
    label: "remove contact",
    method: "DELETE",
    path: (_, i) => `/api/clients/${i.clientId}/contacts/${i.contactId}`,
    write: true,
  },
  {
    label: "create engagement",
    method: "POST",
    path: () => "/api/engagements",
    body: (ws, i) => ({
      workspaceId: ws,
      clientId: i.clientId,
      name: `Boundary Engagement ${RUN}`,
      type: "time_and_materials",
      defaultBillRate: 100,
    }),
    write: true,
  },
  {
    label: "update engagement",
    method: "PATCH",
    path: (_, i) => `/api/engagements/${i.engagementId}`,
    body: () => ({ name: `Boundary Eng Renamed ${RUN}` }),
    write: true,
  },
  {
    label: "archive engagement",
    method: "POST",
    path: (_, i) => `/api/engagements/${i.engagementId}/archive`,
    body: () => ({}),
    write: true,
  },
  {
    label: "restore engagement",
    method: "POST",
    path: (_, i) => `/api/engagements/${i.engagementId}/restore`,
    body: () => ({}),
    write: true,
  },
];

describe.skipIf(!dbAvailable)("clients external boundary (integration)", () => {
  let app: TestApp;
  const tokens: Record<string, string> = {};
  const userIds: string[] = [];
  let workspaceId = "";
  let primary: Ids;
  let twin: Ids;
  /** Own client so archiving it cannot block the twin's engagement create. */
  let archiveTwin: Ids;
  /** Every seeded string a refused response must never contain. */
  const secrets: string[] = [];

  const send = (
    token: string,
    ep: Endpoint,
    ids: Ids,
    ws = workspaceId,
  ): Promise<Response> =>
    app.request(ep.path(ws, ids), {
      method: ep.method,
      headers: {
        ...cookie(token),
        ...(ep.body ? { "Content-Type": "application/json" } : {}),
      },
      body: ep.body ? JSON.stringify(ep.body(ws, ids)) : undefined,
    });

  /** Everything the three tables hold for the workspace, as comparable JSON. */
  async function snapshot(): Promise<string> {
    const db = getDatabase();
    const clients = await db
      .select()
      .from(clientTable)
      .where(inArray(clientTable.workspaceId, [workspaceId]));
    const contacts = await db
      .select()
      .from(clientContactTable)
      .where(
        inArray(
          clientContactTable.clientId,
          clients.map((c) => c.id),
        ),
      );
    const engagements = await db
      .select()
      .from(engagementTable)
      .where(inArray(engagementTable.workspaceId, [workspaceId]));
    const byId = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => a.id.localeCompare(b.id));
    return JSON.stringify({
      clients: byId(clients),
      contacts: byId(contacts),
      engagements: byId(engagements),
    });
  }

  async function seed(tag: string, ws: string): Promise<Ids> {
    const db = getDatabase();
    const clientName = `Zorblax ${tag} Holdings ${RUN}`;
    const contactName = `Quentin ${tag} Pemberton ${RUN}`;
    const contactEmail = `quentin-${tag}-${RUN}@zorblax.example`;
    const engagementName = `Quasar ${tag} Retainer ${RUN}`;
    secrets.push(clientName, contactName, contactEmail, engagementName);
    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId: ws, name: clientName, currency: "GBP" })
      .returning();
    if (!client) throw new Error("fixture client not created");
    const [contact] = await db
      .insert(clientContactTable)
      .values({
        clientId: client.id,
        name: contactName,
        email: contactEmail,
        isPrimary: false,
      })
      .returning();
    if (!contact) throw new Error("fixture contact not created");
    const [engagement] = await db
      .insert(engagementTable)
      .values({
        workspaceId: ws,
        clientId: client.id,
        name: engagementName,
        type: "time_and_materials",
        defaultBillRate: 100,
      })
      .returning();
    if (!engagement) throw new Error("fixture engagement not created");
    return {
      clientId: client.id,
      contactId: contact.id,
      engagementId: engagement.id,
    };
  }

  beforeAll(async () => {
    app = await bootApp();
    const people: [string, string][] = [
      ["manager", "workspace-manager"],
      ["member", "member"],
      ...EXTERNAL_ROLES.map(([, role]) => [role, role] as [string, string]),
    ];
    const outsider = await createUser("bnd-outsider", RUN);
    userIds.push(outsider.id);
    tokens.outsider = outsider.token;
    for (const [key] of people) {
      const user = await createUser(`bnd-${key}`, RUN);
      userIds.push(user.id);
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(
      userIds[1] as string,
      `Boundary WS ${RUN}`,
    );
    for (const [i, [, role]] of people.entries()) {
      await assignRole(userIds[i + 1] as string, role, workspaceId);
    }
    primary = await seed("A", workspaceId);
    twin = await seed("B", workspaceId);
    archiveTwin = await seed("C", workspaceId);
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [workspaceId]));
    await db.delete(userTable).where(inArray(userTable.id, userIds));
  });

  for (const [label, role] of EXTERNAL_ROLES) {
    describe(`${label} (member holding neither key)`, () => {
      for (const ep of ENDPOINTS) {
        it(`${ep.method} ${ep.label}: exactly 403, no leak${
          ep.write ? ", nothing changed" : ""
        }`, async () => {
          const before = await snapshot();
          const res = await send(tokens[role] as string, ep, primary);
          const text = await res.text();
          expect(res.status, text).toBe(403);
          for (const secret of secrets) expect(text).not.toContain(secret);
          expect(await snapshot()).toBe(before);
        });
      }
    });
  }

  describe("member (view-only)", () => {
    it("can read the clients and engagements lists", async () => {
      for (const ep of ENDPOINTS.filter((e) => !e.write)) {
        const res = await send(tokens.member as string, ep, primary);
        expect(res.status, ep.label).toBe(200);
      }
    });

    it("is refused one write per router and nothing changes", async () => {
      for (const label of ["create client", "create engagement"]) {
        const ep = ENDPOINTS.find((e) => e.label === label) as Endpoint;
        const before = await snapshot();
        const res = await send(tokens.member as string, ep, primary);
        const text = await res.text();
        expect(res.status, label).toBe(403);
        for (const secret of secrets) expect(text).not.toContain(secret);
        expect(await snapshot()).toBe(before);
      }
    });
  });

  describe("non-member", () => {
    it("gets 404, not 403, for another workspace's client row", async () => {
      const res = await send(
        tokens.outsider as string,
        ENDPOINTS.find((e) => e.label === "get client") as Endpoint,
        primary,
      );
      expect(res.status).toBe(404);
    });
  });

  // Control: the refusals above are only meaningful if the same requests
  // succeed for someone holding canManageClients. Runs last so the creates it
  // makes cannot disturb the refusal snapshots. Uses the twin rows so the
  // destructive ones (archive, remove) hit their own fixtures.
  describe("control: a manager succeeds with the identical requests", () => {
    for (const ep of ENDPOINTS) {
      it(`${ep.method} ${ep.label}`, async () => {
        // Restore client runs right after archive client, on the same row,
        // so the control proves an actual archived -> live round trip.
        const ids =
          ep.label === "archive client" || ep.label === "restore client"
            ? archiveTwin
            : twin;
        const res = await send(tokens.manager as string, ep, ids);
        expect(res.status, await res.clone().text()).toBeLessThan(300);
      });
    }
  });
});
