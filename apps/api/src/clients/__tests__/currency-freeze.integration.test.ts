/**
 * Proves updateClient actually runs the currency guard, over real HTTP with a
 * real session and real Postgres. The guard module is mocked so the 409 can
 * be forced before `invoices` exists (Project 3); the guard's own rule is
 * covered by currency-guard.test.ts.
 */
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
import { getDatabase } from "../../database/connection";
import {
  clientTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import { ConflictError } from "../../utils/errors";
import {
  assignRole,
  bootApp,
  connect,
  cookie,
  createUser,
  createWorkspace,
  type TestApp,
} from "./harness";

const FROZEN_MESSAGE =
  "This client has already been invoiced, so their currency cannot be changed. Create a separate client if they now bill in a different currency.";

const assertCurrencyChangeAllowed = vi.hoisted(() => vi.fn());
vi.mock("../lib/currency-guard", () => ({ assertCurrencyChangeAllowed }));

const dbAvailable = await connect();

const RUN = `${Date.now()}`;

describe.skipIf(!dbAvailable)(
  "client currency freeze wiring (integration)",
  () => {
    let app: TestApp;
    let token = "";
    let userId = "";
    let workspaceId = "";
    let clientId = "";

    const patch = (body: Record<string, unknown>) =>
      app.request(`/api/clients/${clientId}`, {
        method: "PATCH",
        headers: {
          ...cookie(token),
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
      app = await bootApp();
      const user = await createUser("currency-freeze", RUN);
      userId = user.id;
      token = user.token;
      workspaceId = await createWorkspace(userId, `Currency WS ${RUN}`);
      await assignRole(userId, "workspace-manager", workspaceId);
      const db = getDatabase();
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
