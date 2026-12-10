/**
 * PUT /api/projects/:projectId must be scoped to the PROJECT'S workspace.
 * The route used to sit behind the deliberately workspace-unscoped
 * canEditProjects gate, so a workspace-manager of their OWN workspace could
 * rename any project in any other workspace given its id.
 *
 * Real app, real sessions, real Postgres (the shared mock DB discards where()
 * predicates and cannot prove scoping). Every body carries every field the PUT
 * schema requires, so each refusal comes from RBAC and not from zod.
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
import { projectTable, userTable, workspaceTable } from "../../database/schema";

const dbAvailable = await connect();

const RUN = `${Date.now()}`;
const ORIGINAL = "Victim project";

describe.skipIf(!dbAvailable)("project update scoping (integration)", () => {
  let app: TestApp;
  let attacker: { id: string; token: string };
  let ownerB: { id: string; token: string };
  let memberB: { id: string; token: string };
  let wsA = "";
  let wsB = "";
  let projectId = "";

  const put = (token: string, name: string) =>
    app.request(`/api/projects/${projectId}`, {
      method: "PUT",
      headers: { ...cookie(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        icon: "Layout",
        slug: `u${RUN.slice(-8)}`,
      }),
    });

  const nameInDb = async () => {
    const [row] = await getDatabase()
      .select({ name: projectTable.name })
      .from(projectTable)
      .where(eq(projectTable.id, projectId));
    return row?.name;
  };

  beforeAll(async () => {
    app = await bootApp();
    attacker = await createUser("pu-attacker", RUN);
    ownerB = await createUser("pu-ownerb", RUN);
    memberB = await createUser("pu-memberb", RUN);
    wsA = await createWorkspace(attacker.id, `PU WS A ${RUN}`);
    wsB = await createWorkspace(ownerB.id, `PU WS B ${RUN}`);
    await assignRole(attacker.id, "workspace-manager", wsA);
    await assignRole(ownerB.id, "workspace-manager", wsB);
    await assignRole(memberB.id, "member", wsB);
    const [row] = await getDatabase()
      .insert(projectTable)
      .values({
        workspaceId: wsB,
        ownerId: ownerB.id,
        name: ORIGINAL,
        slug: `v${RUN.slice(-8)}`,
      })
      .returning();
    if (!row) throw new Error("fixture project not created");
    projectId = row.id;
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

  it("refuses a manager of another workspace and leaves the project unchanged", async () => {
    const res = await put(attacker.token, "Hijacked");
    expect([403, 404]).toContain(res.status);
    expect(await nameInDb()).toBe(ORIGINAL);
  });

  it("refuses a member of the project's workspace who lacks canEditProjects", async () => {
    const res = await put(memberB.token, "Member edit");
    expect(res.status).toBe(403);
    expect(await nameInDb()).toBe(ORIGINAL);
  });

  it("still lets the project's own workspace manager edit it", async () => {
    const res = await put(ownerB.token, "Renamed by owner");
    expect(res.status).toBe(200);
    expect(await nameInDb()).toBe("Renamed by owner");
  });
});
