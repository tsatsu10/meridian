/**
 * Shared fixtures for the clients/engagements integration suites: a real app
 * on a genuinely free port, real users with real sessions, real workspaces and
 * real role assignments. Deliberately small - not a framework.
 *
 * Typical use:
 *   const dbAvailable = await connect();
 *   describe.skipIf(!dbAvailable)("...", () => {
 *     beforeAll(async () => {
 *       app = await bootApp();
 *       const u = await createUser("manager", RUN);
 *       const ws = await createWorkspace(u.id, `WS ${RUN}`);
 *       await assignRole(u.id, "workspace-manager", ws);
 *       ...
 *       app.request(path, { headers: cookie(u.token) });
 *     }, 120_000);
 *   });
 */
import { createServer } from "node:net";
import { sha256 } from "@oslojs/crypto/sha2";
import { encodeHexLowerCase } from "@oslojs/encoding";
import { getDatabase, initializeDatabase } from "../../database/connection";
import {
  roleAssignmentTable,
  sessionTable,
  userTable,
  workspaceTable,
} from "../../database/schema";

export type TestApp = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
};

/**
 * Connect to the pinned test DB, falling back to .env. Resolves false (never
 * throws) so callers can `describe.skipIf(!dbAvailable)`.
 */
export async function connect(): Promise<boolean> {
  if (
    await initializeDatabase()
      .then(() => true)
      .catch(() => false)
  ) {
    return true;
  }
  const { config } = await import("dotenv");
  const fallback = config({ path: "./.env" }).parsed?.DATABASE_URL;
  if (!fallback) return false;
  process.env.DATABASE_URL = fallback;
  return initializeDatabase()
    .then(() => true)
    .catch(() => false);
}

/** Ask the OS for a port nobody holds right now. */
export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => (port ? resolve(port) : reject(new Error("no port"))));
    });
  });
}

/**
 * Import the real app. Importing boots its HTTP server on API_PORT, so each
 * file must pick its own free port first or two files collide (EADDRINUSE).
 * DEMO_MODE and the demo bypass are pinned off so a developer's .env cannot
 * make RBAC assertions vacuous.
 */
export async function bootApp(): Promise<TestApp> {
  process.env.DEMO_MODE = "false";
  process.env.ALLOW_DEMO_AUTH_BYPASS = "false";
  process.env.API_PORT = String(await freePort());
  return (await import("../../index")).default as unknown as TestApp;
}

export type TestUser = { id: string; email: string; token: string };

/** A user plus a live session whose cookie token is returned. */
export async function createUser(
  label: string,
  run: string,
): Promise<TestUser> {
  const db = getDatabase();
  const email = `${label}-${run}@example.invalid`;
  const token = `tok-${label}-${run}`;
  const [user] = await db
    .insert(userTable)
    .values({ email, name: label, password: "not-a-hash" })
    .returning();
  if (!user) throw new Error(`fixture user ${label} not created`);
  await db.insert(sessionTable).values({
    id: encodeHexLowerCase(sha256(new TextEncoder().encode(token))),
    userId: user.id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return { id: user.id, email, token };
}

export async function createWorkspace(
  ownerId: string,
  name: string,
): Promise<string> {
  const [ws] = await getDatabase()
    .insert(workspaceTable)
    .values({ name, ownerId })
    .returning();
  if (!ws) throw new Error("fixture workspace not created");
  return ws.id;
}

export async function assignRole(
  userId: string,
  role: string,
  workspaceId: string,
): Promise<void> {
  await getDatabase()
    .insert(roleAssignmentTable)
    .values({ userId, role, workspaceId });
}

/** Header for an authenticated request. */
export function cookie(token: string): Record<string, string> {
  return { Cookie: `session=${token}` };
}
