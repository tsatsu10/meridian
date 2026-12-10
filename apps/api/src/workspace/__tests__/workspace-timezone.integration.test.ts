/**
 * Workspace timezone, set through the existing workspace-settings path
 * (PATCH /api/workspace/:id/settings), against real Postgres.
 *
 * The column `workspaces.timezone` decides which day logged time belongs to,
 * when billing periods end and which year an invoice number takes, so the
 * settings path must write it, validate it, and refuse non-managers.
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
  userTable,
  workspaceMembers,
  workspaceTable,
} from "../../database/schema";

const dbAvailable = await connect();
const RUN = `${Date.now()}`;
const keys = ["manager", "member", "outsider"] as const;
type Key = (typeof keys)[number];

describe.skipIf(!dbAvailable)("workspace timezone (integration)", () => {
  let app: TestApp;
  const tokens = {} as Record<Key, string>;
  const userIds = {} as Record<Key, string>;
  let workspaceId = "";

  const patch = (as: Key, body: unknown) =>
    app.request(`/api/workspaces/${workspaceId}/settings`, {
      method: "PATCH",
      headers: { ...cookie(tokens[as]), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const read = (as: Key) =>
    app.request(`/api/workspaces/${workspaceId}/settings`, {
      headers: cookie(tokens[as]),
    });
  const column = async () => {
    const [row] = await getDatabase()
      .select()
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId));
    return row;
  };

  beforeAll(async () => {
    app = await bootApp();
    for (const key of keys) {
      const user = await createUser(`tz-${key}`, RUN);
      userIds[key] = user.id;
      tokens[key] = user.token;
    }
    workspaceId = await createWorkspace(userIds.manager, `TZ WS ${RUN}`);
    await assignRole(userIds.manager, "workspace-manager", workspaceId);
    await assignRole(userIds.member, "member", workspaceId);
    // The settings controller checks workspace_members as well as the role
    // assignment the permission middleware reads; real members have both.
    await getDatabase()
      .insert(workspaceMembers)
      .values([
        {
          workspaceId,
          userId: userIds.manager,
          userEmail: `tz-manager-${RUN}@example.invalid`,
          role: "workspace-manager",
        },
        {
          workspaceId,
          userId: userIds.member,
          userEmail: `tz-member-${RUN}@example.invalid`,
          role: "member",
        },
      ]);
  }, 120_000);

  afterAll(async () => {
    if (!dbAvailable || !workspaceId) return;
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(userIds)));
  });

  it("lets a manager set the zone, and a read returns it", async () => {
    const res = await patch("manager", { timezone: "Africa/Accra" });
    expect(res.status).toBe(200);
    expect((await column())?.timezone).toBe("Africa/Accra");

    const read1 = await read("manager");
    expect(read1.status).toBe(200);
    expect((await read1.json()).timezone).toBe("Africa/Accra");
  });

  it("keeps the column and the settings JSON in agreement after a save", async () => {
    await patch("manager", { timezone: "America/New_York" });
    const row = await column();
    expect(row?.timezone).toBe("America/New_York");
    const json = (row?.settings as Record<string, unknown> | null) ?? {};
    // Nothing reads settings.timezone any more; it must not disagree.
    expect(json.timezone === undefined || json.timezone === row?.timezone).toBe(
      true,
    );
  });

  it("accepts UTC", async () => {
    expect((await patch("manager", { timezone: "UTC" })).status).toBe(200);
    expect((await column())?.timezone).toBe("UTC");
  });

  it("rejects an invalid zone with the standard 400 and leaves the column alone", async () => {
    await patch("manager", { timezone: "Africa/Accra" });
    const res = await patch("manager", { timezone: "Mars/Olympus" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VAL_001");
    expect(body.error.errors).toEqual([
      expect.objectContaining({ field: "timezone" }),
    ]);
    expect((await column())?.timezone).toBe("Africa/Accra");
  });

  it("refuses a plain member with 403 and changes nothing", async () => {
    const res = await patch("member", { timezone: "Asia/Tokyo" });
    expect(res.status).toBe(403);
    expect((await column())?.timezone).toBe("Africa/Accra");
  });

  it("refuses a non-member with 403", async () => {
    const res = await patch("outsider", { timezone: "Asia/Tokyo" });
    expect(res.status).toBe(403);
    expect((await column())?.timezone).toBe("Africa/Accra");
  });

  it.each(["+01:00", "africa/accra", "EST", ""])(
    "rejects non-IANA value %j and leaves the column unchanged",
    async (value) => {
      await patch("manager", { timezone: "Africa/Accra" });
      const res = await patch("manager", { timezone: value });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VAL_001");
      expect(body.error.errors).toEqual([
        expect.objectContaining({ field: "timezone" }),
      ]);
      expect((await column())?.timezone).toBe("Africa/Accra");
    },
  );

  it.each(["UTC", "Africa/Accra", "Asia/Kolkata", "Asia/Calcutta"])(
    "accepts %s",
    async (value) => {
      expect((await patch("manager", { timezone: value })).status).toBe(200);
      expect((await column())?.timezone).toBe(value);
    },
  );

  it("saves another field without touching the timezone when none is sent", async () => {
    await patch("manager", { timezone: "Asia/Tokyo" });
    const res = await patch("manager", { description: "tz-untouched" });
    expect(res.status).toBe(200);
    const row = await column();
    expect(row?.description).toBe("tz-untouched");
    expect(row?.timezone).toBe("Asia/Tokyo");
  });
});
