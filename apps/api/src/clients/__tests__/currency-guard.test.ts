import { describe, expect, it, vi } from "vitest";
import { assertCurrencyChangeAllowed } from "../lib/currency-guard";

const clientId = "client-1";

describe("assertCurrencyChangeAllowed", () => {
  // The engagement lookup is injected as "none" so these stay unit tests; the
  // real query is proven in currency-freeze.integration.test.ts.
  const noAmounts = { countEngagementsWithAmounts: async () => 0 };

  it("allows a currency change before any invoice exists", async () => {
    await expect(
      assertCurrencyChangeAllowed(
        { clientId, from: "USD", to: "GBP" },
        noAmounts,
      ),
    ).resolves.toBeUndefined();
  });

  it("refuses a change while any engagement carries an amount, naming the current currency", async () => {
    const countEngagementsWithAmounts = vi.fn(async () => 2);
    await expect(
      assertCurrencyChangeAllowed(
        { clientId, from: "EUR", to: "JPY" },
        { countEngagementsWithAmounts },
      ),
    ).rejects.toMatchObject({
      status: 409,
      message:
        "This client's engagements have amounts in EUR. Clear those amounts before changing the currency.",
    });
    expect(countEngagementsWithAmounts).toHaveBeenCalledWith(clientId);
  });

  it("allows a no-op 'change' to the same currency, without looking anything up", async () => {
    const countInvoicesForClient = vi.fn(async () => 1);
    await expect(
      assertCurrencyChangeAllowed(
        { clientId, from: "GBP", to: "GBP" },
        { countInvoicesForClient, ...noAmounts },
      ),
    ).resolves.toBeUndefined();
    expect(countInvoicesForClient).not.toHaveBeenCalled();
  });

  it("refuses a change once the client has been invoiced", async () => {
    // Project 3 creates the invoices table. Until then this drives the
    // guard through its injected lookup so the rule cannot be forgotten
    // when the table lands.
    const countInvoicesForClient = vi.fn(async () => 1);
    await expect(
      assertCurrencyChangeAllowed(
        { clientId, from: "GBP", to: "EUR" },
        { countInvoicesForClient, ...noAmounts },
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/already been invoiced/i),
    });
    expect(countInvoicesForClient).toHaveBeenCalledWith(clientId);
  });
});
