/**
 * Attaching a project to an engagement, and the per-client project list, through
 * the real app with real sessions, role assignments and Postgres (the shared
 * mock DB discards where() predicates, so it cannot prove scoping).
 *
 * Every request body carries every field the project schemas require, so each
 * refusal below is produced by the engagement guard and not by zod.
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
  customPermissionTable,
  engagementTable,
  projectTable,
  userTable,
  workspaceTable,
} from "../../database/schema";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const roles = [
  "manager",
  "blind", // workspace-manager whose canViewClients is revoked
  "member",
  "contractor",
  "outsider",
  "otherOwner",
  // Own user: the project rate limiter shares one counter per user across
  // create and update, so the duplicate tests must not inherit manager's.
  "duplicator",
] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("project engagement (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Who, string>;
  const userIds = {} as Record<Who, string>;
  let workspaceId = "";
  let otherWorkspaceId = "";
  let clientId = "";
  let otherClientId = "";
  let foreignClientId = "";
  let engagementA = "";
  let engagementB = "";
  let otherClientEngagement = "";
  let archivedEngagement = "";
  let closedEngagement = "";
  let foreignEngagement = "";
  /** A live engagement whose client is archived. */
  let archivedClientEngagement = "";

  function call(as: Who, path: string, method = "GET", body?: unknown) {
    return app.request(path, {
      method,
      headers: {
        ...cookie(tokens[as]),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  let slugCounter = 0;
  const nextSlug = () => `p${RUN.slice(-5)}${slugCounter++}`;

  const createBody = (extra: Record<string, unknown> = {}) => ({
    workspaceId,
    name: "Website",
    slug: nextSlug(),
    ...extra,
  });
  const updateBody = (extra: Record<string, unknown> = {}) => ({
    name: "Website",
    icon: "Layout",
    slug: nextSlug(),
    ...extra,
  });

  async function insertClient(ws: string, name: string) {
    const [row] = await getDatabase()
      .insert(clientTable)
      .values({ workspaceId: ws, name, currency: "GBP" })
      .returning();
    if (!row) throw new Error("fixture client not created");
    return row.id;
  }

  async function insertEngagement(
    ws: string,
    client: string,
    name: string,
    extra: { status?: string; isArchived?: boolean } = {},
  ) {
    const [row] = await getDatabase()
      .insert(engagementTable)
      .values({
        workspaceId: ws,
        clientId: client,
        name,
        type: "time_and_materials",
        defaultBillRate: 100,
        ...extra,
      })
      .returning();
    if (!row) throw new Error("fixture engagement not created");
    return row.id;
  }

  async function insertProject(
    name: string,
    engagementId: string | null,
    isArchived = false,
  ) {
    const [row] = await getDatabase()
      .insert(projectTable)
      .values({
        workspaceId,
        ownerId: userIds.manager,
        name,
        slug: nextSlug(),
        engagementId,
        isArchived,
      })
      .returning();
    if (!row) throw new Error("fixture project not created");
    return row.id;
  }

  const engagementOf = async (projectId: string) => {
    const [row] = await getDatabase()
      .select({ engagementId: projectTable.engagementId })
      .from(projectTable)
      .where(eq(projectTable.id, projectId));
    return row?.engagementId;
  };

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const user = await createUser(`pe-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `PE WS ${RUN}`);
    otherWorkspaceId = await createWorkspace(
      userIds.otherOwner,
      `PE Other WS ${RUN}`,
    );
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.blind, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    await assignRole(userIds.contractor, "contractor", workspaceId);
    await assignRole(userIds.otherOwner, "workspace-manager", otherWorkspaceId);
    await assignRole(userIds.duplicator, "workspace-manager", workspaceId);
    await getDatabase().insert(customPermissionTable).values({
      userId: userIds.blind,
      permission: "canViewClients",
      granted: false,
      workspaceId,
    });

    clientId = await insertClient(workspaceId, "Acme");
    otherClientId = await insertClient(workspaceId, "Globex");
    foreignClientId = await insertClient(otherWorkspaceId, "Foreign Co");
    engagementA = await insertEngagement(workspaceId, clientId, "Acme support");
    engagementB = await insertEngagement(workspaceId, clientId, "Acme build");
    otherClientEngagement = await insertEngagement(
      workspaceId,
      otherClientId,
      "Globex support",
    );
    archivedEngagement = await insertEngagement(
      workspaceId,
      clientId,
      "Acme old",
      { isArchived: true },
    );
    closedEngagement = await insertEngagement(
      workspaceId,
      clientId,
      "Acme closed",
      { status: "closed" },
    );
    foreignEngagement = await insertEngagement(
      otherWorkspaceId,
      foreignClientId,
      "Foreign Engagement",
    );
    const formerClientId = await insertClient(workspaceId, "Former Co");
    archivedClientEngagement = await insertEngagement(
      workspaceId,
      formerClientId,
      "Former retainer",
    );
    await getDatabase()
      .update(clientTable)
      .set({ isArchived: true })
      .where(eq(clientTable.id, formerClientId));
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
    it("creates a project attached to an engagement", async () => {
      const res = await call(
        "manager",
        "/api/projects",
        "POST",
        createBody({ engagementId: engagementA }),
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.engagementId).toBe(engagementA);
      expect(await engagementOf(body.id)).toBe(engagementA);
    });

    it("creates an internal project when engagementId is omitted", async () => {
      const res = await call("manager", "/api/projects", "POST", createBody());
      expect(res.status).toBe(200);
      expect((await res.json()).engagementId).toBeNull();
    });

    it("refuses an engagement from another workspace with a 404", async () => {
      const res = await call(
        "manager",
        "/api/projects",
        "POST",
        createBody({ engagementId: foreignEngagement }),
      );
      expect(res.status).toBe(404);
    });

    it("refuses attaching without canViewClients with a 403", async () => {
      const res = await call(
        "blind",
        "/api/projects",
        "POST",
        createBody({ engagementId: engagementA }),
      );
      expect(res.status).toBe(403);
    });

    it("refuses an engagement whose CLIENT is archived (400 on engagementId)", async () => {
      const res = await call(
        "manager",
        "/api/projects",
        "POST",
        createBody({ engagementId: archivedClientEngagement }),
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VAL_001");
      expect(body.error.errors).toEqual([
        { field: "engagementId", message: expect.stringMatching(/archived/) },
      ]);
    });

    it("tells the picker which engagements belong to archived clients", async () => {
      const res = await call(
        "manager",
        `/api/engagements?workspaceId=${workspaceId}&includeArchived=true`,
      );
      const rows = (await res.json()) as {
        id: string;
        clientIsArchived: boolean;
      }[];
      expect(
        rows.find((e) => e.id === archivedClientEngagement)?.clientIsArchived,
      ).toBe(true);
      expect(rows.find((e) => e.id === engagementA)?.clientIsArchived).toBe(
        false,
      );
    });
  });

  describe("update", () => {
    it("lets a project be detached back to internal", async () => {
      const id = await insertProject("Detach me", engagementA);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: null }),
      );
      expect(res.status).toBe(200);
      expect(await engagementOf(id)).toBeNull();
    });

    it("lets a user without canViewClients detach (null needs no client access)", async () => {
      const id = await insertProject("Blind detach", engagementA);
      const res = await call(
        "blind",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: null }),
      );
      expect(res.status).toBe(200);
      expect(await engagementOf(id)).toBeNull();
    });

    it("attaches an internal project to an engagement", async () => {
      const id = await insertProject("Attach me", null);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: engagementB }),
      );
      expect(res.status).toBe(200);
      expect(await engagementOf(id)).toBe(engagementB);
    });

    it("leaves the engagement unchanged when engagementId is omitted", async () => {
      const id = await insertProject("Keep me", engagementA);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ description: "renamed only" }),
      );
      expect(res.status).toBe(200);
      expect(await engagementOf(id)).toBe(engagementA);
    });

    it("refuses attaching to an archived engagement with a 400", async () => {
      const id = await insertProject("To archived", null);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: archivedEngagement }),
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VAL_001");
      expect(body.error.message).toMatch(/ended/);
      expect(await engagementOf(id)).toBeNull();
    });

    it("refuses an engagement whose CLIENT is archived (400 on engagementId)", async () => {
      const id = await insertProject("To archived client", null);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: archivedClientEngagement }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.errors[0].field).toBe("engagementId");
      expect(await engagementOf(id)).toBeNull();
    });

    it("refuses attaching to a closed engagement with a 400", async () => {
      const id = await insertProject("To closed", null);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: closedEngagement }),
      );
      expect(res.status).toBe(400);
      expect(await engagementOf(id)).toBeNull();
    });

    it("refuses an engagement from another workspace with a 404", async () => {
      const id = await insertProject("To foreign", null);
      const res = await call(
        "manager",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: foreignEngagement }),
      );
      expect(res.status).toBe(404);
      expect(await engagementOf(id)).toBeNull();
    });

    it("refuses attaching without canViewClients with a 403", async () => {
      const id = await insertProject("Blind attach", null);
      const res = await call(
        "blind",
        `/api/projects/${id}`,
        "PUT",
        updateBody({ engagementId: engagementA }),
      );
      expect(res.status).toBe(403);
      expect(await engagementOf(id)).toBeNull();
    });
  });

  describe("read", () => {
    it("GET project returns engagementId", async () => {
      const id = await insertProject("Readable", engagementA);
      const res = await call(
        "manager",
        `/api/projects/${id}?workspaceId=${workspaceId}`,
      );
      expect(res.status).toBe(200);
      expect((await res.json()).engagementId).toBe(engagementA);
    });

    it("GET projects list returns engagementId", async () => {
      const id = await insertProject("Listed", engagementB);
      const res = await call(
        "manager",
        `/api/projects?workspaceId=${workspaceId}`,
      );
      expect(res.status).toBe(200);
      const list = (await res.json()) as {
        id: string;
        engagementId: string | null;
      }[];
      expect(list.find((p) => p.id === id)?.engagementId).toBe(engagementB);
    });
  });

  describe("GET /api/clients/:id/projects", () => {
    let aProject = "";
    let bProject = "";
    let globexProject = "";
    let internalProject = "";
    let archivedProject = "";

    beforeAll(async () => {
      // A separate client so earlier tests' projects cannot satisfy the asserts.
      const client = await insertClient(workspaceId, "Initech");
      const e1 = await insertEngagement(workspaceId, client, "Initech support");
      const e2 = await insertEngagement(workspaceId, client, "Initech build");
      aProject = await insertProject("Initech one", e1);
      bProject = await insertProject("Initech two", e2);
      archivedProject = await insertProject("Initech gone", e1, true);
      globexProject = await insertProject("Globex one", otherClientEngagement);
      internalProject = await insertProject("Internal", null);
      initech = client;
    });
    let initech = "";

    it("returns the client's projects across engagements only", async () => {
      const res = await call("manager", `/api/clients/${initech}/projects`);
      expect(res.status).toBe(200);
      const list = (await res.json()) as {
        id: string;
        name: string;
        engagementId: string;
        engagementName: string;
      }[];
      const ids = list.map((p) => p.id);
      expect(ids).toEqual([aProject, bProject]);
      expect(list.map((p) => p.engagementName)).toEqual([
        "Initech support",
        "Initech build",
      ]);
      expect(ids).not.toContain(globexProject);
      expect(ids).not.toContain(internalProject);
      expect(ids).not.toContain(archivedProject);
    });

    it("lets a member (canViewClients) read it", async () => {
      const res = await call("member", `/api/clients/${initech}/projects`);
      expect(res.status).toBe(200);
    });

    it("refuses a contractor (no canViewClients) with a 403", async () => {
      const res = await call("contractor", `/api/clients/${initech}/projects`);
      expect(res.status).toBe(403);
    });

    it("returns 404 for another workspace's client", async () => {
      const res = await call(
        "manager",
        `/api/clients/${foreignClientId}/projects`,
      );
      expect(res.status).toBe(404);
    });

    it("returns 404 to a non-member of the client's workspace", async () => {
      const res = await call("outsider", `/api/clients/${initech}/projects`);
      expect(res.status).toBe(404);
    });
  });
  describe("duplicate", () => {
    const duplicate = (as: Who, projectId: string) =>
      call(as, `/api/projects/${projectId}/duplicate`, "POST", {
        workspaceId,
      });

    it("carries the source's engagement into the copy", async () => {
      const source = await insertProject("Billed work", engagementA);
      const res = await duplicate("duplicator", source);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.engagementId).toBe(engagementA);
      expect(body.engagementNotice).toBeNull();
      expect(await engagementOf(body.id)).toBe(engagementA);
    });

    it("makes the copy Internal, and says so, when the engagement has since been archived", async () => {
      const source = await insertProject("Old billed work", archivedEngagement);
      const res = await duplicate("duplicator", source);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.engagementId).toBeNull();
      expect(await engagementOf(body.id)).toBeNull();
      expect(body.engagementNotice).toBe(
        "The original's engagement has ended, so this copy is Internal (not billed to a client).",
      );
    });

    it("does the same for a closed engagement and for an archived client's", async () => {
      for (const engagementId of [closedEngagement, archivedClientEngagement]) {
        const source = await insertProject("Ended work", engagementId);
        const res = await duplicate("duplicator", source);
        expect(res.status, engagementId).toBe(200);
        const body = await res.json();
        expect(body.engagementId).toBeNull();
        expect(body.engagementNotice).toMatch(/copy is Internal/);
      }
    });
  });
});
