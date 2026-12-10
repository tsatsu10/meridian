/**
 * Constraints that must hold in Postgres, not merely in TypeScript.
 *
 * Run against a real database: the shared mock in
 * tests/helpers/test-database.ts does `where: vi.fn().mockReturnThis()`
 * and discards predicates, so it cannot observe a unique index at all.
 *
 * Skips cleanly when no database is provisioned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDatabase, initializeDatabase } from "../connection";
import {
  clientContactTable,
  clientTable,
  engagementTable,
  projectTable,
  userTable,
  workspaceTable,
} from "../schema";

/**
 * setup.ts pins DATABASE_URL to a dedicated `meridian_test`
 * database; fall back to the environment's real one when that
 * has not been created. Same helper as
 * middlewares/__tests__/custom-permission-override.integration.test.ts.
 */
async function connect(): Promise<boolean> {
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

const dbAvailable = await connect();

describe.skipIf(!dbAvailable)("clients schema", () => {
  let workspaceId: string;
  let userId: string;

  beforeAll(async () => {
    const db = getDatabase();

    const [user] = await db
      .insert(userTable)
      .values({
        email: `clients-schema-${Date.now()}@example.com`,
        name: "Fixture",
        password: "x",
      })
      .returning();
    userId = user.id;

    const [ws] = await db
      .insert(workspaceTable)
      .values({ name: "Clients Schema WS", ownerId: user.id })
      .returning();
    workspaceId = ws.id;
  });

  afterAll(async () => {
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db.delete(userTable).where(eq(userTable.id, userId));
  });

  it("refuses two clients with the same name in one workspace", async () => {
    const db = getDatabase();
    await db
      .insert(clientTable)
      .values({ workspaceId, name: "Acme", currency: "GBP" });

    await expect(
      db
        .insert(clientTable)
        .values({ workspaceId, name: "Acme", currency: "GBP" }),
    ).rejects.toThrow();
  });

  it("treats the name case-insensitively", async () => {
    const db = getDatabase();
    await expect(
      db
        .insert(clientTable)
        .values({ workspaceId, name: "ACME", currency: "GBP" }),
    ).rejects.toThrow();
  });

  it("allows the same client name in a different workspace", async () => {
    const db = getDatabase();
    const [other] = await db
      .insert(workspaceTable)
      .values({ name: "Other WS", ownerId: userId })
      .returning();

    await expect(
      db
        .insert(clientTable)
        .values({ workspaceId: other.id, name: "Acme", currency: "GBP" }),
    ).resolves.toBeDefined();

    await db.delete(workspaceTable).where(eq(workspaceTable.id, other.id));
  });

  it("allows at most one primary contact per client", async () => {
    const db = getDatabase();
    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId, name: "Contacts Co", currency: "GBP" })
      .returning();

    await db.insert(clientContactTable).values({
      clientId: client.id,
      name: "First",
      email: "a@example.com",
      isPrimary: true,
    });

    await expect(
      db.insert(clientContactTable).values({
        clientId: client.id,
        name: "Second",
        email: "b@example.com",
        isPrimary: true,
      }),
    ).rejects.toThrow();

    // A second non-primary contact is fine.
    await expect(
      db.insert(clientContactTable).values({
        clientId: client.id,
        name: "Third",
        email: "c@example.com",
        isPrimary: false,
      }),
    ).resolves.toBeDefined();
  });

  it("gives every workspace a timezone, defaulting to UTC", async () => {
    // D19: one timezone per workspace decides day and billing-period
    // boundaries. A null here would make "March" undefined.
    const db = getDatabase();
    const [ws] = await db
      .select({ timezone: workspaceTable.timezone })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId));

    expect(ws.timezone).toBe("UTC");
  });

  it("allows a project with no engagement", async () => {
    // Internal work: the agency's own website, admin, business
    // development. Non-billable by construction. This is a permanent
    // part of the model, not a migration artefact.
    const db = getDatabase();
    const [project] = await db
      .insert(projectTable)
      .values({
        name: "Our own website",
        workspaceId,
        ownerId: userId,
        slug: `internal-${Date.now()}`,
      })
      .returning();
    expect(project.engagementId).toBeNull();
  });

  it("attaches a project to an engagement", async () => {
    const db = getDatabase();
    const [client] = await db
      .insert(clientTable)
      .values({
        workspaceId,
        name: `Engaged Co ${Date.now()}`,
        currency: "GBP",
      })
      .returning();
    const [engagement] = await db
      .insert(engagementTable)
      .values({
        workspaceId,
        clientId: client.id,
        name: "2026 Retainer",
        type: "retainer",
        period: "monthly",
        budgetSeconds: 144000,
      })
      .returning();

    const [project] = await db
      .insert(projectTable)
      .values({
        name: "Retainer work",
        workspaceId,
        ownerId: userId,
        slug: `eng-${Date.now()}`,
        engagementId: engagement.id,
      })
      .returning();

    expect(project.engagementId).toBe(engagement.id);
  });

  it("keeps the project, detached, when its engagement row is deleted", async () => {
    // Archive or delete must never take a project with it. Archive is
    // an UPDATE and cannot touch projects; the hard delete is the case
    // that can, so prove ON DELETE SET NULL rather than CASCADE.
    const db = getDatabase();
    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId, name: `Delete Co ${Date.now()}`, currency: "GBP" })
      .returning();
    const [engagement] = await db
      .insert(engagementTable)
      .values({
        workspaceId,
        clientId: client.id,
        name: "Old",
        type: "time_and_materials",
        defaultBillRate: 10000,
      })
      .returning();
    const [project] = await db
      .insert(projectTable)
      .values({
        name: "Still here",
        workspaceId,
        ownerId: userId,
        slug: `del-${Date.now()}`,
        engagementId: engagement.id,
      })
      .returning();

    await db
      .delete(engagementTable)
      .where(eq(engagementTable.id, engagement.id));

    const [still] = await db
      .select()
      .from(projectTable)
      .where(eq(projectTable.id, project.id));
    expect(still).toBeDefined();
    expect(still.engagementId).toBeNull();
  });
});
