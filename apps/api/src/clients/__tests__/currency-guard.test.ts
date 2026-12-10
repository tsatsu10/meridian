import { describe, expect, it, vi } from "vitest";
import { assertCurrencyChangeAllowed } from "../lib/currency-guard";

const clientId = "client-1";

describe("assertCurrencyChangeAllowed", () => {
  it("allows a currency change before any invoice exists", async () => {
    await expect(
      assertCurrencyChangeAllowed({ clientId, from: "USD", to: "GBP" }),
    ).resolves.toBeUndefined();
  });

  it("allows a no-op 'change' to the same currency, without looking anything up", async () => {
    const countInvoicesForClient = vi.fn(async () => 1);
    await expect(
      assertCurrencyChangeAllowed(
        { clientId, from: "GBP", to: "GBP" },
        { countInvoicesForClient },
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
        { countInvoicesForClient },
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/already been invoiced/i),
    });
    expect(countInvoicesForClient).toHaveBeenCalledWith(clientId);
  });
});
