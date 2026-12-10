/**
 * Every /api/projects route must be scoped to the PROJECT'S workspace (or, for
 * the list/stats/bulk routes, to the workspace named in the request).
 *
 * The attacker is a workspace-manager of their OWN workspace A. Before this
 * fix they could read, edit, archive, delete, export and re-team any project
 * in workspace B given its id, because those routes sat behind the
 * deliberately workspace-unscoped requirePermission gate or had no gate at
 * all, and the controllers trusted a caller-supplied ?workspaceId.
 *
 * Real app, real sessions, real Postgres (the shared mock DB discards where()
 * predicates and cannot prove scoping). Bodies are valid for each route's zod
 * schema, so every refusal comes from authorization and not from validation.
 */
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assignRole,
  bootApp,
  connect,
  cookie,
  createUser,
  createWorkspace,
  type TestApp,
  type TestUser,
} from "../../clients/__tests__/harness";
import { getDatabase } from "../../database/connection";
import {
  projectMemberTable,
  projectSettingsTable,
  projectTable,
  statusColumnTable,
  teamMemberTable,
  teamTable,
  userTable,
  workspaceTable,
} from "../../database/schema";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const ORIGINAL = "Victim project";
const TEAM_NAME = "Victim team";
const BULK_NAME = `Bulk hijack ${RUN}`;

type Attack = {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: () => string;
  body?: () => unknown;
};

describe.skipIf(!dbAvailable)("project routes scoping (integration)", () => {
  let app: TestApp;
  let attacker: TestUser;
  let ownerB: TestUser;
  let memberB: TestUser;
  let wsA = "";
  let wsB = "";
  let projectId = "";
  let deleteVictimId = "";
  let archiveVictimId = "";
  let restoreVictimId = "";
  let teamId = "";
  let teamMemberId = "";
  let columnId = "";
  let columnCount = 0;

  const send = (token: string, a: Attack) =>
    app.request(a.path(), {
      method: a.method,
      headers: { ...cookie(token), "Content-Type": "application/json" },
      body: a.body ? JSON.stringify(a.body()) : undefined,
    });

  const p = () => `/api/projects/${projectId}`;
  const t = () => `${p()}/teams/${teamId}`;

  // Ordered so no earlier attack can delete a fixture a later one needs
  // (e.g. team-member attacks run before the team is hard-deleted), which
  // would turn a real hole into a false-passing 404.
  const attacks: Attack[] = [
    {
      name: "GET / (list another workspace's projects)",
      method: "GET",
      path: () => `/api/projects?workspaceId=${wsB}`,
    },
    {
      name: "GET /stats",
      method: "GET",
      path: () => `/api/projects/stats?workspaceId=${wsB}`,
    },
    {
      name: "GET /:projectId",
      method: "GET",
      path: () => `${p()}?workspaceId=${wsB}`,
    },
    {
      name: "GET /:id/overview",
      method: "GET",
      path: () => `${p()}/overview?workspaceId=${wsB}`,
    },
    {
      name: "POST /:projectId/export",
      method: "POST",
      path: () => `${p()}/export?workspaceId=${wsB}`,
      body: () => ({ format: "json" }),
    },
    {
      name: "POST /:projectId/duplicate",
      method: "POST",
      path: () => `${p()}/duplicate`,
      body: () => ({ workspaceId: wsB }),
    },
    {
      name: "GET /:projectId/members",
      method: "GET",
      path: () => `${p()}/members`,
    },
    {
      name: "POST /:projectId/members",
      method: "POST",
      path: () => `${p()}/members`,
      body: () => ({ userEmail: attacker.email, role: "owner" }),
    },
    {
      name: "PUT /:projectId/members/:memberEmail",
      method: "PUT",
      path: () => `${p()}/members/${encodeURIComponent(ownerB.email)}`,
      body: () => ({ role: "viewer" }),
    },
    {
      name: "DELETE /:projectId/members/:memberEmail",
      method: "DELETE",
      path: () => `${p()}/members/${encodeURIComponent(ownerB.email)}`,
    },
    {
      name: "GET /:projectId/settings/:category",
      method: "GET",
      path: () => `${p()}/settings/integrations`,
    },
    {
      name: "PUT /:projectId/settings/:category",
      method: "PUT",
      path: () => `${p()}/settings/integrations`,
      body: () => ({ settings: { hijacked: true } }),
    },
    {
      name: "POST /:projectId/status-columns",
      method: "POST",
      path: () => `${p()}/status-columns`,
      body: () => ({ name: "Hijack" }),
    },
    {
      name: "DELETE /:projectId/status-columns/:columnId",
      method: "DELETE",
      path: () => `${p()}/status-columns/${columnId}`,
    },
    {
      name: "POST /:projectId/fix-positions",
      method: "POST",
      path: () => `${p()}/fix-positions`,
    },
    {
      name: "GET /:projectId/teams",
      method: "GET",
      path: () => `${p()}/teams`,
    },
    {
      name: "POST /:projectId/teams",
      method: "POST",
      path: () => `${p()}/teams`,
      body: () => ({ name: "Hijack team" }),
    },
    {
      name: "PATCH /:projectId/teams/:teamId",
      method: "PATCH",
      path: t,
      body: () => ({ name: "Hijacked team" }),
    },
    {
      name: "POST /:projectId/teams/:teamId/members",
      method: "POST",
      path: () => `${t()}/members`,
      body: () => ({ userEmail: attacker.email, userName: "attacker" }),
    },
    {
      name: "PATCH /:projectId/teams/:teamId/members/:memberId/role",
      method: "PATCH",
      path: () => `${t()}/members/${teamMemberId}/role`,
      body: () => ({ role: "lead" }),
    },
    {
      name: "DELETE /:projectId/teams/:teamId/members/:memberId",
      method: "DELETE",
      path: () => `${t()}/members/${teamMemberId}`,
    },
    {
      name: "DELETE /:projectId/teams/:teamId",
      method: "DELETE",
      path: () => `${t()}?hard=true`,
    },
    {
      name: "PATCH /:id/archive",
      method: "PATCH",
      path: () => `/api/projects/${archiveVictimId}/archive?workspaceId=${wsB}`,
    },
    {
      name: "PATCH /:id/restore",
      method: "PATCH",
      path: () => `/api/projects/${restoreVictimId}/restore?workspaceId=${wsB}`,
    },
    {
      name: "DELETE /:projectId",
      method: "DELETE",
      path: () => `/api/projects/${deleteVictimId}?workspaceId=${wsB}`,
    },
    {
      name: "POST /bulk/create (into another workspace)",
      method: "POST",
      path: () => "/api/projects/bulk/create",
      body: () => ({
        projects: [
          {
            name: BULK_NAME,
            workspaceId: wsB,
            ownerId: attacker.id,
            slug: "bh",
          },
        ],
      }),
    },
  ];

  beforeAll(async () => {
    app = await bootApp();
    const db = getDatabase();
    attacker = await createUser("pr-attacker", RUN);
    ownerB = await createUser("pr-ownerb", RUN);
    memberB = await createUser("pr-memberb", RUN);
    wsA = await createWorkspace(attacker.id, `PR WS A ${RUN}`);
    wsB = await createWorkspace(ownerB.id, `PR WS B ${RUN}`);
    await assignRole(attacker.id, "workspace-manager", wsA);
    await assignRole(ownerB.id, "workspace-manager", wsB);
    await assignRole(memberB.id, "member", wsB);

    const mk = async (name: string, isArchived = false) => {
      const [row] = await db
        .insert(projectTable)
        .values({
          workspaceId: wsB,
          ownerId: ownerB.id,
          name,
          slug: `v${RUN.slice(-8)}`,
          isArchived,
        })
        .returning();
      if (!row) throw new Error(`fixture project ${name} not created`);
      return row.id;
    };
    projectId = await mk(ORIGINAL);
    deleteVictimId = await mk("Delete victim");
    archiveVictimId = await mk("Archive victim");
    restoreVictimId = await mk("Restore victim", true);

    await db
      .insert(projectMemberTable)
      .values({ projectId, userEmail: ownerB.email, role: "owner" });

    const [team] = await db
      .insert(teamTable)
      .values({ name: TEAM_NAME, workspaceId: wsB, projectId })
      .returning();
    if (!team) throw new Error("fixture team not created");
    teamId = team.id;
    const [tm] = await db
      .insert(teamMemberTable)
      .values({ teamId, userId: memberB.id, role: "member" })
      .returning();
    if (!tm) throw new Error("fixture team member not created");
    teamMemberId = tm.id;

    const [col] = await db
      .insert(statusColumnTable)
      .values({ projectId, name: "Victim column", slug: "victim", position: 0 })
      .returning();
    if (!col) throw new Error("fixture column not created");
    columnId = col.id;
    columnCount = 1;
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !wsA) return;
    const db = getDatabase();
    await db
      .delete(workspaceTable)
      .where(inArray(workspaceTable.id, [wsA, wsB]));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, [attacker.id, ownerB.id, memberB.id]));
  });

  describe("a manager of another workspace is refused", () => {
    it.each(attacks.map((a) => [a.name, a]))("%s", async (_name, attack) => {
      const res = await send(attacker.token, attack as Attack);
      expect([403, 404]).toContain(res.status);
    });

    it("and nothing in the victim workspace changed", async () => {
      const db = getDatabase();
      const projects = await db
        .select({
          id: projectTable.id,
          name: projectTable.name,
          isArchived: projectTable.isArchived,
        })
        .from(projectTable)
        .where(eq(projectTable.workspaceId, wsB));
      const byId = new Map(projects.map((r) => [r.id, r]));

      expect(byId.get(projectId)?.name).toBe(ORIGINAL);
      expect(byId.has(deleteVictimId)).toBe(true);
      expect(byId.get(archiveVictimId)?.isArchived).toBe(false);
      expect(byId.get(restoreVictimId)?.isArchived).toBe(true);
      // No duplicate, no bulk-created project.
      expect(projects).toHaveLength(4);

      const members = await db
        .select({
          email: projectMemberTable.userEmail,
          role: projectMemberTable.role,
        })
        .from(projectMemberTable)
        .where(eq(projectMemberTable.projectId, projectId));
      expect(members).toEqual([{ email: ownerB.email, role: "owner" }]);

      const settings = await db
        .select()
        .from(projectSettingsTable)
        .where(eq(projectSettingsTable.projectId, projectId));
      expect(settings).toHaveLength(0);

      const columns = await db
        .select({ id: statusColumnTable.id })
        .from(statusColumnTable)
        .where(eq(statusColumnTable.projectId, projectId));
      expect(columns.map((c) => c.id)).toEqual([columnId]);
      expect(columns).toHaveLength(columnCount);

      const teams = await db
        .select({
          id: teamTable.id,
          name: teamTable.name,
          isActive: teamTable.isActive,
        })
        .from(teamTable)
        .where(eq(teamTable.projectId, projectId));
      expect(teams).toEqual([{ id: teamId, name: TEAM_NAME, isActive: true }]);

      const teamMembers = await db
        .select({ id: teamMemberTable.id, role: teamMemberTable.role })
        .from(teamMemberTable)
        .where(eq(teamMemberTable.teamId, teamId));
      expect(teamMembers).toEqual([{ id: teamMemberId, role: "member" }]);
    });
  });

  describe("the project's own workspace keeps its access", () => {
    it("manager of B can read the project", async () => {
      const res = await app.request(`${p()}?workspaceId=${wsB}`, {
        headers: cookie(ownerB.token),
      });
      expect(res.status).toBe(200);
    });

    it("manager of B can list B's projects and stats", async () => {
      const list = await app.request(`/api/projects?workspaceId=${wsB}`, {
        headers: cookie(ownerB.token),
      });
      expect(list.status).toBe(200);
      const stats = await app.request(
        `/api/projects/stats?workspaceId=${wsB}`,
        {
          headers: cookie(ownerB.token),
        },
      );
      expect(stats.status).toBe(200);
    });

    it("a plain member of B can still read the project, its members and teams", async () => {
      for (const path of [
        `${p()}?workspaceId=${wsB}`,
        `${p()}/members`,
        `${p()}/teams`,
        `${p()}/overview?workspaceId=${wsB}`,
      ]) {
        const res = await app.request(path, { headers: cookie(memberB.token) });
        expect(res.status, path).toBe(200);
      }
    });

    it("manager of B can add a status column", async () => {
      const res = await app.request(`${p()}/status-columns`, {
        method: "POST",
        headers: {
          ...cookie(ownerB.token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Owner column" }),
      });
      expect(res.status).toBe(200);
    });

    it("manager of B can bulk-create into B", async () => {
      const res = await app.request("/api/projects/bulk/create", {
        method: "POST",
        headers: {
          ...cookie(ownerB.token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          projects: [
            { name: `Owner bulk ${RUN}`, workspaceId: wsB, ownerId: ownerB.id },
          ],
        }),
      });
      expect(res.status).toBe(200);
      const [row] = await getDatabase()
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(
          and(
            eq(projectTable.workspaceId, wsB),
            eq(projectTable.name, `Owner bulk ${RUN}`),
          ),
        );
      expect(row).toBeDefined();
    });
  });
});
