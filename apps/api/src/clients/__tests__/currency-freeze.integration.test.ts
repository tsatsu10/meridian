/**
 * Proves updateClient actually runs the currency guard, over real HTTP with a
 * real session and real Postgres. The guard module is mocked so the 409 can
 * be forced before `invoices` exists (Project 3); the guard's own rule is
 * covered by currency-guard.test.ts.
 */
import { sha256 } from "@oslojs/crypto/sha2";
import { encodeHexLowerCase } from "@oslojs/encoding";
import { eq, inArray } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDatabase, initializeDatabase } from "../../database/connection";
import {
  clientTable,
  roleAssignmentTable,
  sessionTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import { ConflictError } from "../../utils/errors";

const FROZEN_MESSAGE =
  "This client has already been invoiced, so their currency cannot be changed. Create a separate client if they now bill in a different currency.";

const assertCurrencyChangeAllowed = vi.hoisted(() => vi.fn());
vi.mock("../lib/currency-guard", () => ({ assertCurrencyChangeAllowed }));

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

const RUN = `${Date.now()}`;
const email = `currency-freeze-${RUN}@example.invalid`;
const token = `tok-currency-freeze-${RUN}`;

describe.skipIf(!dbAvailable)(
  "client currency freeze wiring (integration)",
  () => {
    type App = {
      request: (path: string, init?: RequestInit) => Promise<Response>;
    };
    let app: App;
    let userId = "";
    let workspaceId = "";
    let clientId = "";

    const patch = (body: Record<string, unknown>) =>
      app.request(`/api/clients/${clientId}`, {
        method: "PATCH",
        headers: {
          Cookie: `session=${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

    const currencyInDb = async () =>
      (
        await getDatabase()
          .select()
          .from(clientTable)
          .where(eq(clientTable.id, clientId))
      )[0]?.currency;

    beforeAll(async () => {
      process.env.DEMO_MODE = "false";
      process.env.ALLOW_DEMO_AUTH_BYPASS = "false";
      // Importing the app boots its HTTP server. A fixed port makes two
      // app-importing test files collide (EADDRINUSE -> process.exit), so
      // each file takes its own.
      process.env.API_PORT = String(
        20_000 + Math.floor(Math.random() * 20_000),
      );
      app = (await import("../../index")).default as unknown as App;

      const db = getDatabase();
      const [user] = await db
        .insert(userTable)
        .values({ email, name: "manager", password: "not-a-hash" })
        .returning();
      if (!user) throw new Error("fixture user not created");
      userId = user.id;
      await db.insert(sessionTable).values({
        id: encodeHexLowerCase(sha256(new TextEncoder().encode(token))),
        userId,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      const [ws] = await db
        .insert(workspaceTable)
        .values({ name: `Currency WS ${RUN}`, ownerId: userId })
        .returning();
      if (!ws) throw new Error("fixture workspace not created");
      workspaceId = ws.id;
      await db
        .insert(roleAssignmentTable)
        .values({ userId, role: "workspace-manager", workspaceId });
      const [client] = await db
        .insert(clientTable)
        .values({ workspaceId, name: "Frozen Co", currency: "GBP" })
        .returning();
      if (!client) throw new Error("fixture client not created");
      clientId = client.id;
      // Importing the whole app is slow when the full suite runs in parallel.
    }, 120_000);

    afterAll(async () => {
      if (!workspaceId) return;
      const db = getDatabase();
      await db
        .delete(workspaceTable)
        .where(inArray(workspaceTable.id, [workspaceId]));
      await db.delete(userTable).where(eq(userTable.id, userId));
    });

    beforeEach(() => {
      assertCurrencyChangeAllowed.mockReset();
      assertCurrencyChangeAllowed.mockResolvedValue(undefined);
    });

    it("returns the guard's 409 in the API envelope and leaves the currency unchanged", async () => {
      assertCurrencyChangeAllowed.mockRejectedValueOnce(
        new ConflictError(FROZEN_MESSAGE),
      );
      const res = await patch({ currency: "EUR" });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error.message).toBe(FROZEN_MESSAGE);
      expect(body.error.code).toBeDefined();
      expect(assertCurrencyChangeAllowed).toHaveBeenCalledWith({
        clientId,
        from: "GBP",
        to: "EUR",
      });
      expect(await currencyInDb()).toBe("GBP");
    });

    it("does not call the guard when the patch has no currency", async () => {
      const res = await patch({ notes: "no currency here" });
      expect(res.status).toBe(200);
      expect(assertCurrencyChangeAllowed).not.toHaveBeenCalled();
    });

    it("applies a currency change the guard allows, comparing against the stored currency", async () => {
      const res = await patch({ currency: "EUR" });
      expect(res.status).toBe(200);
      expect(assertCurrencyChangeAllowed).toHaveBeenCalledWith({
        clientId,
        from: "GBP",
        to: "EUR",
      });
      expect(await currencyInDb()).toBe("EUR");
    });
  },
);
