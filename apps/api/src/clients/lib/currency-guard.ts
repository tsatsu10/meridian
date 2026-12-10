import { ConflictError } from "../../utils/errors";

/**
 * A client's currency is fixed once money has been issued against
 * it. Changing it later would not convert anything — it would
 * silently reinterpret every historical amount as a different
 * currency.
 *
 * `invoices` arrives in Project 3. `countInvoicesForClient` is the
 * seam: it returns 0 until that table exists, and the rule is
 * already enforced and tested through it.
 *
 * PROJECT 3 MUST REPLACE THE BODY OF THIS FUNCTION, IN THIS FILE.
 * Leaving it returning 0 makes the guard permanently inert.
 */
export async function countInvoicesForClient(
  _clientId: string,
): Promise<number> {
  // Project 3: SELECT count(*) FROM invoices WHERE client_id = $1
  return 0;
}

/**
 * Throws a 409 (same ConflictError and envelope as the duplicate-name
 * refusal) when the client has been invoiced and the currency would change.
 * The lookup is injectable so tests can drive the refusal before `invoices`
 * exists; production callers use the default.
 */
export async function assertCurrencyChangeAllowed(
  params: { clientId: string; from: string; to: string },
  deps: { countInvoicesForClient: (clientId: string) => Promise<number> } = {
    countInvoicesForClient,
  },
): Promise<void> {
  if (params.from === params.to) return;
  const invoiced = await deps.countInvoicesForClient(params.clientId);
  if (invoiced > 0) {
    throw new ConflictError(
      "This client has already been invoiced, so their currency cannot be changed. Create a separate client if they now bill in a different currency.",
    );
  }
}
