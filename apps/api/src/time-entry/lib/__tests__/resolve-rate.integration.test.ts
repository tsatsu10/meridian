/**
 * Rate resolution ladder against a real database (rate_cards, engagements).
 * Skips cleanly when no database is provisioned.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { getDatabase, initializeDatabase } from "../../../database/connection";
import {
  clientTable,
  engagementTable,
  rateCardTable,
  userTable,
  workspaceTable,
} from "../../../database/schema";
import { resolveRate } from "../resolve-rate";

const FIXTURE = "resolve-rate-fixture";
const emails = ["owner", "a", "b", "c", "d", "e"].map(
  (n) => `${FIXTURE}-${n}@example.invalid`,
);

let db: ReturnType<typeof getDatabase>;
let ws = "";
let emptyWs = "";
let eng = "";
let eng2 = "";
let uPerson = "";
let uRole = "";
let uUser = "";
let uDated = "";
let uBlanked = "";
const at = new Date("2026-03-01T12:00:00Z");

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

describe.skipIf(!dbAvailable)("resolveRate (integration)", () => {
  beforeAll(async () => {
    db = getDatabase();
    await db.delete(userTable).where(inArray(userTable.email, emails));
    const users = await db
      .insert(userTable)
      .values(emails.map((email) => ({ email, name: FIXTURE, password: "x" })))
      .returning();
    const ids = emails.map((e) => users.find((u) => u.email === e)?.id ?? "");
    const [owner, a, b, c, d, e] = ids as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    uPerson = a;
    uRole = b;
    uUser = c;
    uDated = d;
    uBlanked = e;

    const wss = await db
      .insert(workspaceTable)
      .values([
        { name: FIXTURE, ownerId: owner },
        { name: `${FIXTURE}-empty`, ownerId: owner },
      ])
      .returning();
    ws = wss[0]?.id ?? "";
    emptyWs = wss[1]?.id ?? "";

    const [client] = await db
      .insert(clientTable)
      .values({ workspaceId: ws, name: FIXTURE })
      .returning();
    const engs = await db
      .insert(engagementTable)
      .values([
        {
          workspaceId: ws,
          clientId: client?.id ?? "",
          name: "E1",
          type: "time_and_materials",
          defaultBillRate: 15000,
        },
        {
          workspaceId: ws,
          clientId: client?.id ?? "",
          name: "E2",
          type: "time_and_materials",
        },
      ])
      .returning();
    eng = engs[0]?.id ?? "";
    eng2 = engs[1]?.id ?? "";

    const past = new Date("2025-01-01T00:00:00Z");
    await db.insert(rateCardTable).values([
      // rung 1
      {
        workspaceId: ws,
        engagementId: eng,
        userId: uPerson,
        billRate: 20000,
        costRate: 9000,
        effectiveFrom: past,
      },
      // rung 2
      {
        workspaceId: ws,
        engagementId: eng,
        role: "member",
        billRate: 17500,
        costRate: 8000,
        effectiveFrom: past,
      },
      // rung 4
      {
        workspaceId: ws,
        userId: uUser,
        billRate: 12500,
        costRate: 7000,
        effectiveFrom: past,
      },
      // rung 5
      {
        workspaceId: ws,
        billRate: 10000,
        costRate: 4000,
        effectiveFrom: past,
      },
      // rung 1 on E2, bill only: cost must come from further down
      {
        workspaceId: ws,
        engagementId: eng2,
        userId: uRole,
        billRate: 30000,
        effectiveFrom: past,
      },
      // effective dating on a dedicated user's rung-4 cards
      {
        workspaceId: ws,
        userId: uDated,
        billRate: 11000,
        effectiveFrom: new Date("2025-06-01T00:00:00Z"),
      },
      {
        workspaceId: ws,
        userId: uDated,
        billRate: 14000,
        effectiveFrom: new Date("2026-02-01T00:00:00Z"),
      },
      {
        workspaceId: ws,
        userId: uDated,
        billRate: 99999,
        effectiveFrom: new Date("2099-01-01T00:00:00Z"),
      },
      // A superseded card, then a newer card for the same scope that leaves
      // bill blank: the newer card is the one in force.
      {
        workspaceId: ws,
        userId: uBlanked,
        billRate: 100,
        costRate: 30,
        effectiveFrom: new Date("2025-01-01T00:00:00Z"),
      },
      {
        workspaceId: ws,
        userId: uBlanked,
        costRate: 50,
        effectiveFrom: new Date("2025-02-01T00:00:00Z"),
      },
    ]);
  });

  afterAll(async () => {
    // Cascades remove workspaces, clients, engagements and rate cards.
    await db.delete(userTable).where(inArray(userTable.email, emails));
  });

  it("prefers a person on this engagement over everything", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: eng,
      userId: uPerson,
      role: "member",
      at,
    });
    expect(r.billRate).toBe(20000);
    expect(r.source).toBe("engagement_person");
    expect(r.costRate).toBe(9000);
    expect(r.costSource).toBe("engagement_person");
  });

  it("falls back to role on this engagement", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: eng,
      userId: uRole,
      role: "member",
      at,
    });
    expect(r.billRate).toBe(17500);
    expect(r.source).toBe("engagement_role");
    expect(r.costRate).toBe(8000);
  });

  it("then to the engagement default rate", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: eng,
      userId: uRole,
      role: "designer",
      at,
    });
    expect(r.billRate).toBe(15000);
    expect(r.source).toBe("engagement");
    // Engagements carry no cost rate: cost falls through to the workspace.
    expect(r.costRate).toBe(4000);
    expect(r.costSource).toBe("workspace");
  });

  it("then to the person's standard rate", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uUser,
      role: "member",
      at,
    });
    expect(r.billRate).toBe(12500);
    expect(r.source).toBe("user");
    expect(r.costRate).toBe(7000);
    expect(r.costSource).toBe("user");
  });

  it("then to the workspace default", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uRole,
      role: "member",
      at,
    });
    expect(r.billRate).toBe(10000);
    expect(r.source).toBe("workspace");
    expect(r.costRate).toBe(4000);
  });

  it("returns null rather than guessing when nothing matches", async () => {
    const r = await resolveRate({
      workspaceId: emptyWs,
      engagementId: null,
      userId: uPerson,
      role: null,
      at,
    });
    expect(r).toEqual({
      billRate: null,
      costRate: null,
      source: null,
      costSource: null,
    });
  });

  it("resolves bill and cost independently", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: eng2,
      userId: uRole,
      role: "member",
      at,
    });
    expect(r.billRate).toBe(30000);
    expect(r.source).toBe("engagement_person");
    expect(r.costRate).toBe(4000);
    expect(r.costSource).toBe("workspace");
  });

  it("ignores a card that is not yet effective", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uDated,
      role: null,
      at: new Date("2025-03-01T00:00:00Z"),
    });
    // The only user card then in force is none; workspace applies.
    expect(r.billRate).toBe(10000);
    expect(r.source).toBe("workspace");
  });

  it("takes the most recent card that is already effective", async () => {
    const mid = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uDated,
      role: null,
      at: new Date("2025-12-01T00:00:00Z"),
    });
    expect(mid.billRate).toBe(11000);
    const later = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uDated,
      role: null,
      at,
    });
    expect(later.billRate).toBe(14000);
    expect(later.source).toBe("user");
    const future = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uDated,
      role: null,
      at: new Date("2100-01-01T00:00:00Z"),
    });
    expect(future.billRate).toBe(99999);
  });

  it("does not resurrect a superseded card's value when the newer card leaves that side blank", async () => {
    const r = await resolveRate({
      workspaceId: ws,
      engagementId: null,
      userId: uBlanked,
      role: null,
      at,
    });
    // The newest user card blanks bill, so bill falls to the workspace rung
    // rather than reading 100 from the superseded card.
    expect(r.billRate).toBe(10000);
    expect(r.source).toBe("workspace");
    expect(r.costRate).toBe(50);
    expect(r.costSource).toBe("user");
  });

  it("never uses another workspace's cards or engagement", async () => {
    const r = await resolveRate({
      workspaceId: emptyWs,
      engagementId: eng,
      userId: uPerson,
      role: "member",
      at,
    });
    expect(r).toEqual({
      billRate: null,
      costRate: null,
      source: null,
      costSource: null,
    });
  });
});
