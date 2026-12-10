/**
 * time_entries schema (0007_billable_time) against a real database.
 *
 * The constraints under test are database rules (NOT NULL, defaults, the
 * partial unique index), which the shared mock cannot express. Skips cleanly
 * when no database is provisioned.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDatabase, initializeDatabase } from "../connection";
import {
  projectTable,
  rateCardTable,
  timeEntryTable,
  userTable,
  workspaceTable,
} from "../schema";

const EMAIL = "time-entries-schema-fixture@example.invalid";
const FIXTURE = "time-entries-schema-fixture";

let db: ReturnType<typeof getDatabase>;
let userId = "";
let workspaceId = "";
let projectId = "";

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

describe.skipIf(!dbAvailable)("time_entries schema (integration)", () => {
  beforeAll(async () => {
    db = getDatabase();
    await db.delete(userTable).where(eq(userTable.email, EMAIL));
    const [user] = await db
      .insert(userTable)
      .values({ email: EMAIL, name: FIXTURE, password: "x" })
      .returning();
    if (!user) throw new Error("fixture user insert failed");
    userId = user.id;
    const [ws] = await db
      .insert(workspaceTable)
      .values({ name: FIXTURE, ownerId: userId })
      .returning();
    if (!ws) throw new Error("fixture workspace insert failed");
    workspaceId = ws.id;
    const [project] = await db
      .insert(projectTable)
      .values({ name: FIXTURE, workspaceId, ownerId: userId })
      .returning();
    if (!project) throw new Error("fixture project insert failed");
    projectId = project.id;
  });

  afterAll(async () => {
    if (!userId) return;
    // Cascades remove the workspace, project, entries and rate cards.
    await db.delete(userTable).where(eq(userTable.email, EMAIL));
  });

  it("requires a project on every entry", async () => {
    await expect(
      db.insert(timeEntryTable).values({
        userId,
        durationSeconds: 3600,
        startTime: new Date(),
      } as never),
    ).rejects.toThrow();
  });

  it("accepts an entry against a project with no task", async () => {
    // The common agency case: a client call, a review, scoping.
    const [entry] = await db
      .insert(timeEntryTable)
      .values({
        projectId,
        userId,
        durationSeconds: 1800,
        startTime: new Date(),
        source: "manual",
      })
      .returning();
    expect(entry?.taskId).toBeNull();
    expect(entry?.projectId).toBe(projectId);
  });

  it("defaults is_billable to false and approval to open", async () => {
    // Fail closed: an entry written by code that forgot the flag must not
    // silently become money.
    const [entry] = await db
      .insert(timeEntryTable)
      .values({ projectId, userId, durationSeconds: 60, startTime: new Date() })
      .returning();
    expect(entry?.isBillable).toBe(false);
    expect(entry?.approvalState).toBe("open");
    expect(entry?.needsReview).toBe(false);
    expect(entry?.source).toBe("manual");
  });

  it("allows only one running timer per user", async () => {
    await db.insert(timeEntryTable).values({
      projectId,
      userId,
      startTime: new Date(),
      isActive: true,
    });
    await expect(
      db.insert(timeEntryTable).values({
        projectId,
        userId,
        startTime: new Date(),
        isActive: true,
      }),
    ).rejects.toThrow();
  });

  it("stores a workspace plausible-day threshold defaulting to 10 hours", async () => {
    const [ws] = await db
      .select({ s: workspaceTable.plausibleDaySeconds })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId));
    expect(ws?.s).toBe(36000);
  });

  it("stores a rate card scoped to a workspace", async () => {
    const [card] = await db
      .insert(rateCardTable)
      .values({ workspaceId, billRate: 15000, costRate: 6000 })
      .returning();
    expect(card?.engagementId).toBeNull();
    expect(card?.billRate).toBe(15000);
  });

  it("no longer seeds time entries", () => {
    const seed = readFileSync(
      join(process.cwd(), "src/database/seeds/07-time-activity.ts"),
      "utf8",
    );
    expect(seed).not.toMatch(/timeEntries|timeEntryTable|time_entries/);
  });

  it("has no entry without a project", async () => {
    const rows = await db.execute(
      sql`select count(*)::int as count from time_entries where project_id is null`,
    );
    const first = (
      Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows
    )[0] as {
      count: number;
    };
    expect(first.count).toBe(0);
  });
});
