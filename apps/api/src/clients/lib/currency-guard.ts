import { and, count, eq, isNotNull, or } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { engagementTable } from "../../database/schema";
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
 * Engagement money (budgetAmount, defaultBillRate) is integer minor units in
 * the client's currency. Changing the currency under it would re-scale it
 * (EUR -> JPY is a 100x error) or silently re-label it (EUR -> USD), so any
 * engagement carrying an amount blocks the change - archived ones included,
 * because their terms are still history someone will be asked about.
 */
export async function countEngagementsWithAmounts(
  clientId: string,
): Promise<number> {
  const [row] = await getDatabase()
    .select({ n: count() })
    .from(engagementTable)
    .where(
      and(
        eq(engagementTable.clientId, clientId),
        or(
          isNotNull(engagementTable.budgetAmount),
          isNotNull(engagementTable.defaultBillRate),
        ),
      ),
    );
  return row?.n ?? 0;
}

export type CurrencyGuardDeps = {
  countInvoicesForClient: (clientId: string) => Promise<number>;
  countEngagementsWithAmounts: (clientId: string) => Promise<number>;
};

/**
 * Throws a 409 (same ConflictError and envelope as the duplicate-name
 * refusal) when the currency would change and either
 *  - the client has been invoiced, or
 *  - any of its engagements carries an amount in the current currency.
 * The lookups are injectable so tests can drive the refusal before `invoices`
 * exists; production callers use the defaults.
 */
export async function assertCurrencyChangeAllowed(
  params: { clientId: string; from: string; to: string },
  deps: Partial<CurrencyGuardDeps> = {},
): Promise<void> {
  if (params.from === params.to) return;
  const invoices = deps.countInvoicesForClient ?? countInvoicesForClient;
  const amounts =
    deps.countEngagementsWithAmounts ?? countEngagementsWithAmounts;

  if ((await invoices(params.clientId)) > 0) {
    throw new ConflictError(
      "This client has already been invoiced, so their currency cannot be changed. Create a separate client if they now bill in a different currency.",
    );
  }
  if ((await amounts(params.clientId)) > 0) {
    throw new ConflictError(
      `This client's engagements have amounts in ${params.from}. Clear those amounts before changing the currency.`,
    );
  }
}
