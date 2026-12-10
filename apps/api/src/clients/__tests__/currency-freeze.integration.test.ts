/**
 * Proves updateClient actually runs the currency guard, over real HTTP with a
 * real session and real Postgres. The guard module is mocked so the 409 can
 * be forced before `invoices` exists (Project 3); the guard's own rule is
 * covered by currency-guard.test.ts. By default the mock runs the REAL guard,
 * so the engagement-amount refusal (F2) is proven against real rows.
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
  engagementTable,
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

    beforeEach(async () => {
      const actual = await vi.importActual<
        typeof import("../lib/currency-guard")
      >("../lib/currency-guard");
      assertCurrencyChangeAllowed.mockReset();
      assertCurrencyChangeAllowed.mockImplementation(
        actual.assertCurrencyChangeAllowed,
      );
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

    describe("engagement amounts are in the client's currency", () => {
      let amountsClientId = "";
      const patchClient = (id: string, body: Record<string, unknown>) =>
        app.request(`/api/clients/${id}`, {
          method: "PATCH",
          headers: { ...cookie(token), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      const currencyOf = async (id: string) =>
        (
          await getDatabase()
            .select()
            .from(clientTable)
            .where(eq(clientTable.id, id))
        )[0]?.currency;
      const newClient = async (name: string) => {
        const [row] = await getDatabase()
          .insert(clientTable)
          .values({ workspaceId, name: `${name} ${RUN}`, currency: "EUR" })
          .returning();
        if (!row) throw new Error("fixture client not created");
        return row.id;
      };
      const addEngagement = (
        id: string,
        values: Partial<typeof engagementTable.$inferInsert>,
      ) =>
        getDatabase()
          .insert(engagementTable)
          .values({
            workspaceId,
            clientId: id,
            name: "Terms",
            type: "time_and_materials",
            ...values,
          });
      const AMOUNTS_MESSAGE =
        "This client's engagements have amounts in EUR. Clear those amounts before changing the currency.";

      it("refuses a currency change while an engagement has a budget amount (409, unchanged)", async () => {
        amountsClientId = await newClient("Budgeted");
        await addEngagement(amountsClientId, {
          type: "fixed_fee",
          budgetAmount: 120000000,
        });
        const res = await patchClient(amountsClientId, { currency: "JPY" });
        expect(res.status).toBe(409);
        const body = await res.json();
        expect(body.error.message).toBe(AMOUNTS_MESSAGE);
        expect(body.error.code).toBe("RES_003");
        expect(await currencyOf(amountsClientId)).toBe("EUR");
      });

      it("counts an ARCHIVED engagement's bill rate too", async () => {
        const id = await newClient("Archived rate");
        await addEngagement(id, { defaultBillRate: 9000, isArchived: true });
        const res = await patchClient(id, { currency: "USD" });
        expect(res.status).toBe(409);
        expect((await res.json()).error.message).toBe(AMOUNTS_MESSAGE);
        expect(await currencyOf(id)).toBe("EUR");
      });

      it("allows the change when the engagements carry no amounts", async () => {
        const id = await newClient("Hours only");
        await addEngagement(id, {
          type: "retainer",
          period: "monthly",
          budgetSeconds: 36000,
        });
        const res = await patchClient(id, { currency: "GBP" });
        expect(res.status).toBe(200);
        expect(await currencyOf(id)).toBe("GBP");
      });

      it("still allows other edits, and a same-currency patch, on a client with amounts", async () => {
        const res = await patchClient(amountsClientId, {
          currency: "EUR",
          notes: "unchanged currency",
        });
        expect(res.status).toBe(200);
      });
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
