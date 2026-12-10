/**
 * GET /time-entry/context: the workspace timezone for anyone who may track
 * time there, including roles that cannot read workspace settings.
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
import { userTable, workspaceTable } from "../../database/schema";

const dbAvailable = await connect();
const RUN = `${Date.now()}`;
const TZ = "America/Los_Angeles";
const roles = ["owner", "contractor", "client", "outsider"] as const;
type Who = (typeof roles)[number];

describe.skipIf(!dbAvailable)("time-entry context (integration)", () => {
  let app: TestApp;
  const users = {} as Record<Who, { id: string; token: string }>;
  let workspaceId = "";

  const get = (as: Who, query: string) =>
    app.request(`/api/time-entry/context${query}`, {
      headers: cookie(users[as].token),
    });

  beforeAll(async () => {
    app = await bootApp();
    for (const key of roles) {
      const u = await createUser(`ctx-${key}`, RUN);
      users[key] = { id: u.id, token: u.token };
    }
    workspaceId = await createWorkspace(users.owner.id, `Ctx WS ${RUN}`);
    await getDatabase()
      .update(workspaceTable)
      .set({ timezone: TZ })
      .where(eq(workspaceTable.id, workspaceId));
    await assignRole(users.owner.id, "workspace-manager", workspaceId);
    await assignRole(users.contractor.id, "contractor", workspaceId);
    await assignRole(users.client.id, "client", workspaceId);
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db.delete(userTable).where(
      inArray(
        userTable.id,
        Object.values(users).map((u) => u.id),
      ),
    );
  });

  it("gives a contractor the workspace timezone", async () => {
    const res = await get("contractor", `?workspaceId=${workspaceId}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.timezone).toBe(TZ);
    expect(typeof body.plausibleDaySeconds).toBe("number");
  });

  it("gives a workspace manager the same", async () => {
    const res = await get("owner", `?workspaceId=${workspaceId}`);
    expect(res.status).toBe(200);
  });

  it("404s a non-member without confirming the workspace exists", async () => {
    const res = await get("outsider", `?workspaceId=${workspaceId}`);
    expect(res.status).toBe(404);
  });

  it("403s a member whose role cannot track time", async () => {
    const res = await get("client", `?workspaceId=${workspaceId}`);
    expect(res.status).toBe(403);
  });

  it("400s a request without workspaceId", async () => {
    const res = await get("contractor", "");
    expect(res.status).toBe(400);
  });
});
