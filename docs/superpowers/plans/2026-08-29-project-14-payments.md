# Invoice Payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Revised 2026-08-31 for D49.** MoMo is removed and the product is
> international; **Ghana is served the way every other market is, through
> card.** D30 was never a MoMo decision, so the `payments` table, its
> states, the provider interface, idempotent callbacks, reconcile-on-read
> and manual-as-a-provider are all unchanged. Only the provider behind
> them changed, which is the interface earning its keep on its first test.
>
> One open item this plan does **not** settle: D2's revised rationale
> ("collection is a webhook away") is what earned this project its slot
> immediately after Project 3, and D49 removed that argument. **The
> sequencing is recorded as open in the program; the plan itself is
> correct wherever it lands.**

**Goal:** Let a client pay an invoice and have the invoice know — by card, or by a bank transfer someone confirms by hand — without the product ever telling anyone a debt is settled that is not.

**Architecture:** One rail-agnostic `payments` table against `invoices`, with providers behind an interface and **card as the first** (D49). An invoice is settled by the **sum** of its payments, never by one matching. Webhooks are signature-verified and idempotent, and a `pending` payment is reconciled **on read** — because a callback that never arrives is a deploy, an outage or a rejected retry, not an exception.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides. A card processor (Stripe-shaped: PaymentIntents, webhooks, a status read) as the first provider. **No provider SDK in the core** — the interface is ours and the vendor sits behind it.

**Spec:** `docs/superpowers/specs/2026-08-29-project-14-payments-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 1, 3 and 12.** `clients` with per-client currency (P1), `invoices` (P3), the public-link pattern (P12).
- **Not a card feature either (D30/D49).** Providers sit behind one interface. An international product meets regional rails it cannot predict — SEPA direct debit, iDEAL, Pix. The seam costs a `provider` column; assuming one rail costs a rewrite.
- **Never hardcode a currency (D32).** No currency literal outside a provider's own capability list. Currency comes from the invoice, which took it from the client. **D49 is the evidence this rule paid for itself** — an entire market was removed and no schema changed.
- **Settled is a sum, never a match.** Partial and over payment are normal and neither is refused.
- **Money is integer minor units.** Reuse `apps/api/src/lib/money.ts`. Never a float, never a bare `numeric` for money.
- **Webhooks: verify the signature, be idempotent, answer fast.** Same rules Project 13 wrote for Stripe, for the same reasons — and here a double-applied payment tells a client they owe nothing when they do.
- **A `pending` payment is reconciled on read.** A webhook that never arrives must not leave a payment pending forever.
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `apps/api/drizzle/manual/<next>_payments.sql` | The table |
| `apps/api/src/payments/lib/provider.ts` | **The interface every rail implements** |
| `apps/api/src/payments/providers/card.ts` | Create intent, read status, verify callback |
| `apps/api/src/payments/providers/manual.ts` | A human confirming a transfer |
| `apps/api/src/payments/lib/settle.ts` | Sum, state, `paid_at` |
| `apps/api/src/payments/lib/reconcile.ts` | Poll-on-read fallback |
| `apps/api/src/payments/webhook.ts` | Signature, idempotency |
| `apps/api/src/payments/controllers/{request,record,list}-payment.ts` | |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/invoices/controllers/void-invoice.ts` | Refuse to void a paid invoice |
| `apps/api/src/index.ts` | Mount payments; webhook joins the public allowlist |

---

### Task 1: The table

**Files:**
- Create: `apps/api/drizzle/manual/<next>_payments.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/payments-schema.integration.test.ts`

**Interfaces:**
- Produces: `paymentTable`; `invoices.status` gains `partially_paid`

- [ ] **Step 1: Write the failing test**

```typescript
it("records a payment against an invoice", async () => {
  const db = getDatabase();
  const [p] = await db.insert(paymentTable).values({
    workspaceId, invoiceId, provider: "card",
    amount: 50000, currency: "USD", state: "pending",
  }).returning();
  expect(p.state).toBe("pending");
});

it("allows many payments on one invoice", async () => {
  // Instalments, two people paying, a transfer
  // short by a bank charge. All normal.
});

it("refuses a payment in a currency the invoice is not in", async () => {
  // A EUR payment against a USD invoice is not a
  // partial payment, it is a mistake nobody can
  // reconcile later.
  await expect(
    db.insert(paymentTable).values({
      workspaceId, invoiceId: usdInvoiceId, provider: "card",
      amount: 50000, currency: "EUR", state: "pending",
    }),
  ).rejects.toThrow();
});

it("holds a provider reference unique per provider", async () => {
  // The idempotency backstop. A callback replayying
  // the same provider transaction must not become a
  // second payment.
  await db.insert(paymentTable).values({ ...base, providerRef: "card-tx-1" });
  await expect(
    db.insert(paymentTable).values({ ...base, providerRef: "card-tx-1" }),
  ).rejects.toThrow();
});

it("allows a manual payment with no provider reference", async () => {
  // A bank transfer someone typed in has no
  // provider transaction, and two of them must not
  // collide.
  for (let i = 0; i < 2; i++) {
    await expect(
      db.insert(paymentTable).values({ ...base, provider: "manual", providerRef: null }),
    ).resolves.toBeDefined();
  }
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0017_payments.sql
--
-- Money received against an invoice. D2 said Meridian
-- was not the system of record for this; D30 revised
-- that. D49 then made the product international and
-- card the first rail, and this table did not change --
-- which is the point of the next line.
--
-- Rail-agnostic on purpose (D30). The provider is a
-- column, never the design: an international product
-- meets regional rails it cannot predict.
--
-- Money is integer minor units. Idempotent.

CREATE TABLE IF NOT EXISTS payments (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_id    text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,

  -- card | manual | ... Open on purpose (D30/D49).
  provider      text NOT NULL,
  -- The provider's own id for this transaction.
  -- NULL for manual: a typed-in transfer has none.
  provider_ref   text,

  amount        integer NOT NULL,
  -- Copied from the invoice. Never inferred, never
  -- a default: a payment in another currency is a
  -- mistake, not a part payment.
  currency      text NOT NULL,

  -- pending | succeeded | failed | expired.
  -- expired is distinct from failed deliberately:
  -- the prompt timed out and nobody answered, so
  -- the next action is "try again", not
  -- "something is wrong".
  state         text NOT NULL DEFAULT 'pending',
  failure_reason text,

  -- Who confirmed a manual payment.
  recorded_by   text REFERENCES users(id) ON DELETE SET NULL,

  requested_at   timestamptz NOT NULL DEFAULT now(),
  settled_at     timestamptz,
  -- Last time a pending payment was checked against
  -- the provider. The poll-on-read fallback.
  checked_at    timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz DEFAULT now()
);

-- The idempotency backstop. A replayed callback must
-- not become a second payment.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_payment_provider_ref
  ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments (invoice_id, state);
CREATE INDEX IF NOT EXISTS idx_payments_pending
  ON payments (state, checked_at) WHERE state = 'pending';
```

- [ ] **Step 4: Apply, run, commit**

---

### Task 2: Settlement is a sum

**Files:**
- Create: `apps/api/src/payments/lib/settle.ts`
- Test: `apps/api/src/payments/lib/__tests__/settle.test.ts`

**Interfaces:**
- Produces: `settlement(invoice, payments): { paid: number; balance: number; status: "issued" | "partially_paid" | "paid"; overpaid: number }`

- [ ] **Step 1: Write the failing test**

```typescript
it("settles when payments sum to the total", () => {
  const s = settlement({ total: 100000 }, [succeeded(60000), succeeded(40000)]);
  expect(s.status).toBe("paid");
  expect(s.balance).toBe(0);
});

it("is partially paid below the total", () => {
  // Clients pay in instalments and pay round
  // numbers. Neither is an error.
  const s = settlement({ total: 100000 }, [succeeded(60000)]);
  expect(s.status).toBe("partially_paid");
  expect(s.balance).toBe(40000);
});

it("records an overpayment rather than absorbing it", () => {
  const s = settlement({ total: 100000 }, [succeeded(120000)]);
  expect(s.status).toBe("paid");
  expect(s.overpaid).toBe(20000);
});

it("counts only succeeded payments", () => {
  const s = settlement({ total: 100000 }, [
    succeeded(50000), pending(50000), failed(50000), expired(50000),
  ]);
  expect(s.paid).toBe(50000);
  expect(s.status).toBe("partially_paid");
});

it("is short by a bank charge without complaining", () => {
  // A transfer arriving 250 short is the single
  // most common real case.
  const s = settlement({ total: 100000 }, [succeeded(99750)]);
  expect(s.status).toBe("partially_paid");
  expect(s.balance).toBe(250);
});

it("never returns a negative balance", () => {
  expect(settlement({ total: 100000 }, [succeeded(120000)]).balance).toBe(0);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Pure function. No database, no clock, no provider.

---

### Task 3: The provider interface

Written before any real provider, deliberately: an interface extracted *after* one implementation is that implementation's shape wearing a hat. **D49 proved this task's worth before it was executed** — the first rail was swapped entirely and Tasks 1, 2, 3, 5, 6 and 7 did not move.

**Files:**
- Create: `apps/api/src/payments/lib/provider.ts`, `providers/manual.ts`
- Test: `apps/api/src/payments/providers/__tests__/manual.test.ts`

**Interfaces:**
- Produces:
  - `interface PaymentProvider { id: string; supports(currency: string): boolean; request(p): Promise<{ providerRef?: string; state: PaymentState }>; check(providerRef): Promise<PaymentState>; verifyCallback(req): { ok: boolean; providerRef?: string; state?: PaymentState } }`

- [ ] **Step 1: Write the failing test**

```typescript
it("manual supports every currency", () => {
  // A human confirming a transfer can confirm
  // one in any currency.
  for (const c of ["GHS", "USD", "EUR", "NGN"]) {
    expect(manualProvider.supports(c)).toBe(true);
  }
});

it("manual settles immediately", async () => {
  const r = await manualProvider.request({ amount: 50000, currency: "GHS" });
  expect(r.state).toBe("succeeded");
});

it("manual is a provider like any other", () => {
  // Otherwise the product has two notions of paid
  // and they disagree.
  expect(manualProvider).toMatchObject({
    id: expect.any(String),
    supports: expect.any(Function),
    request: expect.any(Function),
  });
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: The card provider

**Files:**
- Create: `apps/api/src/payments/providers/card.ts`
- Test: `apps/api/src/payments/providers/__tests__/card.test.ts`

**Interfaces:**
- Consumes: the `PaymentProvider` interface from Task 3
- Produces: `cardProvider: PaymentProvider`

- [ ] **Step 1: Write the failing test**

```typescript
it("supports the currencies it is configured for, and no others", () => {
  // The whole reason for the interface. An invoice in a
  // currency the processor cannot take must never be
  // offered a pay button (spec §7a).
  expect(cardProvider.supports("USD")).toBe(true);
  expect(cardProvider.supports("EUR")).toBe(true);
  expect(cardProvider.supports("GBP")).toBe(true);
  // Not a judgement about Ghana — a fact about the account.
  // If the processor is enabled for GHS this returns true,
  // and the capability list is the single place that says so.
  expect(cardProvider.supports("XXX")).toBe(false);
});

it("returns pending from an authorisation that is not yet complete", async () => {
  // 3-D Secure hands the payer to their bank. Nothing has
  // happened yet, and the invoice must not say otherwise.
  mockProviderStatus("requires_action");
  const r = await cardProvider.request({ amount: 50000, currency: "USD" });
  expect(r.state).toBe("pending");
  expect(r.providerRef).toBeTruthy();
});

it("returns succeeded only on a settled authorisation", async () => {
  mockProviderStatus("succeeded");
  expect(await cardProvider.check(ref)).toBe("succeeded");
});

it("distinguishes expired from failed", async () => {
  // "Try again" and "something is wrong" are different
  // sentences to show a client.
  mockProviderStatus("canceled");
  expect(await cardProvider.check(ref)).toBe("expired");

  mockProviderStatus("card_declined");
  expect(await cardProvider.check(ref)).toBe("failed");
});

it("rejects a callback with a bad signature", () => {
  expect(cardProvider.verifyCallback(unsignedRequest).ok).toBe(false);
});

it("rejects a callback replayed outside the tolerance window", () => {
  // A captured webhook must stop working. The processor
  // signs a timestamp; honour it rather than only the hash.
  const stale = signedCallback({ at: Date.now() - 60 * 60 * 1000 });
  expect(cardProvider.verifyCallback(stale).ok).toBe(false);
});

it("never logs a card number, a PAN fragment, or the payer's email", async () => {
  // It is the client's, it identifies them, and it ends up
  // in an error tracker otherwise. This began as a test about
  // payer phone numbers; the rail changed and the hazard did not.
  const spy = vi.spyOn(logger, "info");
  await cardProvider.request({
    amount: 50000, currency: "USD",
    payerEmail: "cfo@acme.example",
  });
  for (const call of spy.mock.calls) {
    const line = JSON.stringify(call);
    expect(line).not.toContain("cfo@acme.example");
    expect(line).not.toMatch(/\d{12,19}/);
  }
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd apps/api && npx vitest run src/payments/providers/__tests__/card.test.ts`
Expected: **FAIL** — `../card` cannot be resolved.

- [ ] **Step 3: Implement**

Map the processor's vocabulary onto ours at the boundary and nowhere else: `requires_action`/`processing` → `pending`, `succeeded` → `succeeded`, `canceled` → `expired`, everything else → `failed`. **The core must never see a vendor status string** — that mapping is what makes the second provider cheap.

`supports()` reads a configured capability list, not a hardcoded array. A Ghana-registered agency whose processor is enabled for GHS gets GHS, by configuration, like any other market.

- [ ] **Step 4: Run to verify it passes** — 7 tests.

- [ ] **Step 5: Commit**

Test credentials only. **No real key in a fixture.**

---

### Task 5: Request, record, and the webhook

**Files:**
- Create: `apps/api/src/payments/controllers/*`, `webhook.ts`, `index.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/payments/__tests__/payments.integration.test.ts`

> The callback route joins the **public-path allowlist**, beside password recovery and `/api/p/*` — it authenticates its own caller by signature rather than by session, exactly as Project 13's Stripe webhook does.

- [ ] **Step 1: Write the failing test**

```typescript
it("requests a card payment and leaves the invoice unpaid", async () => {
  const p = await requestPayment({ invoiceId, provider: "card" });
  expect(p.state).toBe("pending");
  expect((await getInvoice(invoiceId)).status).toBe("issued");
});

it("marks the invoice paid when the callback succeeds", async () => {
  await postSignedCallback({ providerRef, state: "SUCCESSFUL" });
  expect((await getInvoice(invoiceId)).status).toBe("paid");
  expect((await getInvoice(invoiceId)).paidAt).not.toBeNull();
});

it("changes nothing on a replayed callback", async () => {
  // Retries are normal. A double-applied payment
  // tells a client they owe nothing when they do.
  await postSignedCallback({ providerRef, state: "SUCCESSFUL" });
  await postSignedCallback({ providerRef, state: "SUCCESSFUL" });

  const payments = await paymentsFor(invoiceId);
  expect(payments).toHaveLength(1);
});

it("refuses an unsigned callback", async () => { /* 400 */});

it("records a manual payment with who confirmed it", async () => {
  const p = await recordPayment({ invoiceId, provider: "manual", amount: 100000 }, managerSession);
  expect(p.recordedBy).toBe(managerUserId);
  expect((await getInvoice(invoiceId)).status).toBe("paid");
});

it("refuses recording a payment to a member", async () => { /* 403 */});

it("refuses a payment against another workspace's invoice", async () => { /* 404 */});

it("answers the callback fast", async () => {
  // A slow response reads as a failure and turns
  // one callback into a pile of retries.
  const started = Date.now();
  await postSignedCallback({ providerRef, state: "SUCCESSFUL" });
  expect(Date.now() - started).toBeLessThan(1000);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6: Reconcile on read

The task that separates a demo from something an agency trusts.

**Files:**
- Create: `apps/api/src/payments/lib/reconcile.ts`
- Test: `apps/api/src/payments/lib/__tests__/reconcile.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("checks a stale pending payment when someone looks", async () => {
  // A callback that never arrives would otherwise
  // leave a payment pending forever, and a client
  // insisting they paid.
  const p = await createPending({ requestedAt: minutesAgo(10) });
  mockProviderStatus("SUCCESSFUL");

  await listPayments(invoiceId);

  expect((await getPayment(p.id)).state).toBe("succeeded");
  expect((await getInvoice(invoiceId)).status).toBe("paid");
});

it("does not check a payment requested seconds ago", async () => {
  // The client is still looking at the prompt.
  const p = await createPending({ requestedAt: secondsAgo(5) });
  const spy = vi.spyOn(cardProvider, "check");
  await listPayments(invoiceId);
  expect(spy).not.toHaveBeenCalled();
});

it("expires a pending payment the provider has lost", async () => {
  mockProviderStatus("TIMEOUT");
  const p = await createPending({ requestedAt: minutesAgo(30) });
  await listPayments(invoiceId);
  expect((await getPayment(p.id)).state).toBe("expired");
});

it("does not check the same payment twice in a burst", async () => {
  // Three people opening the invoice must not
  // become three provider calls.
  const spy = vi.spyOn(cardProvider, "check");
  await Promise.all([listPayments(invoiceId), listPayments(invoiceId), listPayments(invoiceId)]);
  expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
});

it("survives the provider being down", async () => {
  // Reconciliation is best-effort. A provider
  // outage must not make the invoice unreadable.
  mockProviderThrows();
  await expect(listPayments(invoiceId)).resolves.toBeDefined();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7: Voiding an invoice that has been paid

The case that will be got wrong.

**Files:**
- Modify: `apps/api/src/invoices/controllers/void-invoice.ts`
- Test: `apps/api/src/invoices/__tests__/void.integration.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

```typescript
it("refuses to void an invoice with a succeeded payment", async () => {
  // Project 3's void releases time to be rebilled.
  // Doing that under a payment would bill work the
  // client has already paid for, and orphan the
  // money.
  await recordPayment({ invoiceId, provider: "manual", amount: 100000 });
  await expect(voidInvoice(invoiceId, { reason: "wrong period" }))
    .rejects.toThrow(/has been paid/i);
});

it("says what to do instead", async () => {
  const err = await voidInvoice(invoiceId, { reason: "x" }).catch((e) => e);
  expect(err.message).toMatch(/refund|credit|record/i);
});

it("still voids an invoice whose only payments failed or expired", async () => {
  await createFailed({ invoiceId });
  await expect(voidInvoice(invoiceId, { reason: "wrong period" })).resolves.toBeDefined();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 8: Web — pay, and be paid

**Files:**
- Create: `components/payments/{payment-list,record-payment-form,pay-button}.tsx`
- Modify: the invoice detail and the client-facing invoice view

- [ ] **Step 1: Write the failing test**

```typescript
it("offers a pay action when the provider takes the invoice's currency", () => {
  render(<PayButton invoice={{ currency: "USD", total: 100000 }} capabilities={["USD", "EUR"]} />, { wrapper });
  expect(screen.getByRole("button", { name: /pay/i })).toBeInTheDocument();
});

it("offers no pay action when it cannot complete, and says why", () => {
  // D49 deleted the currency-CONDITIONAL button; the general
  // rule survived it. Offering a dead end with the client's
  // money in the balance is the failure being prevented, and
  // a disabled button with no explanation is the same failure
  // wearing a hat.
  render(<PayButton invoice={{ currency: "JPY", total: 100000 }} capabilities={["USD", "EUR"]} />, { wrapper });
  expect(screen.queryByRole("button", { name: /^pay/i })).not.toBeInTheDocument();
  expect(screen.getByText(/cannot be paid online/i)).toBeInTheDocument();
});

it("says a request is waiting on the client's phone", async () => {
  render(<PaymentList payments={[pending]} />, { wrapper });
  expect(screen.getByText(/check your phone/i)).toBeInTheDocument();
});

it("says try again on expired, and what went wrong on failed", () => {
  render(<PaymentList payments={[expired, failed]} />, { wrapper });
  expect(screen.getByText(/didn't go through — try again/i)).toBeInTheDocument();
  expect(screen.getByText(/insufficient funds/i)).toBeInTheDocument();
});

it("shows the balance on a partly paid invoice", () => {
  render(<PaymentList invoice={{ total: 100000 }} payments={[succeeded(60000)]} />, { wrapper });
  expect(screen.getByText(/₵400\.00 outstanding/i)).toBeInTheDocument();
});

it("shows an overpayment rather than hiding it", () => {
  render(<PaymentList invoice={{ total: 100000 }} payments={[succeeded(120000)]} />, { wrapper });
  expect(screen.getByText(/overpaid/i)).toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 9: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it against the processor's test mode**

1. Issue an invoice in a currency the processor takes. **The pay action appears.**
2. Request payment; the invoice shows pending and says what is happening.
3. Complete it in test mode — the invoice reads paid without a refresh.
4. Replay the callback — **nothing changes twice.**
5. Issue another; request payment; **cancel it.** It reads *expired*, and offers try again. Then use a declined test card: it reads *failed*, with the processor's reason in plain words.
6. Kill the callback (block it) and approve — then **open the invoice**. Reconcile-on-read settles it.
7. Pay an invoice in two parts — partially paid, then paid, with a correct balance throughout.
8. Overpay one — recorded and visible.
9. Try to **void a paid invoice** — refused, with what to do instead.
10. Issue an invoice in a currency the processor does **not** take. **No pay action, and a sentence saying why.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. Payments record against an invoice from any provider, including by hand.
2. **Settled is a sum**; partial and over payment are visible and neither is refused.
3. A replayed callback changes nothing twice, and an unsigned one is refused.
4. **A missing callback is recovered by reading**, not by waiting.
5. A pay action appears only where the configured provider can actually settle it, and its absence is explained.
6. A paid invoice cannot be voided, and the refusal says what to do instead.

## Note for Project 9

The portal shows a client their invoices. **It should show what they have paid and what is outstanding**, and — where the provider supports the invoice's currency — let them pay. That is the same payment object; do not build a second one there.
