# Accounts, Subscriptions & Seats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Get paid, without holding anyone's invoices hostage and without letting a billing state change what a permission check answers.

**Architecture:** The workspace is the tenant (D20), so a subscription attaches to it. Stripe holds the money; the local row is a cache of a Stripe fact, and where they disagree Stripe is right. A lapse degrades to read-only — never deletion, never a locked export — and a trial ends by the same path. Webhooks resolve their own tenant, because that is exactly where tenant context disappears.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Stripe Checkout + webhooks, Vitest both sides. **`stripe` is not currently a dependency** — this project adds it.

**Spec:** `docs/superpowers/specs/2026-08-29-project-13-billing-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1 and 8.** The five-role set (P0 T5), `clients`/`client_contacts` (P1), `workspaces.mode` (P8).
- **Stripe is authoritative.** The local `subscriptions` row is a cache. Every reconciliation resolves *toward* Stripe, and the code says so where it matters.
- **A lapse is read-only, never destructive.** No deletion, no disabled export, no withheld invoice — while past due, not after a grace period. Holding someone's invoices over a failed card is not a thing this product does.
- **Billing never changes a permission answer.** A past-due workspace refuses *writes*; it does not change who may see what. Asserted by test.
- **Webhooks: verify the signature, resolve the tenant from the event, be idempotent.** Stripe retries, and a double-applied downgrade is a customer locked out by a duplicate.
- **Events arrive out of order.** Order by the event's `created`, and **ignore one older than the state already applied**. A `subscription.updated` (active) delivered after a `.deleted` would otherwise resurrect a cancelled subscription — and the retry that causes it is normal, not exceptional.
- **Event-id idempotency does not deduplicate across event *types*.** `checkout.session.completed` and `invoice.paid` are genuinely different events that can describe the same outcome; the event-id table stops a *replay*, not a *double-apply from two sources*. State transitions must be written so applying both is harmless.
- **Answer fast.** A slow response reads to Stripe as a failure and turns one event into a pile of retries. Write the state change synchronously, hand anything slow (email, reconciliation) to a background task, and return.
- **Money is integer minor units.** Reuse `apps/api/src/lib/money.ts`.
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
| `apps/api/drizzle/manual/<next>_subscriptions.sql` | The cache table |
| `apps/api/src/billing/lib/count-seats.ts` | **One seat definition** |
| `apps/api/src/billing/lib/entitlements.ts` | What a plan+status permits |
| `apps/api/src/billing/webhook.ts` | Signature, tenant, idempotency |
| `apps/api/src/billing/controllers/{checkout,portal,get-subscription}.ts` | Stripe handoff |
| `apps/api/src/middlewares/require-writable.ts` | The read-only gate — mounted **once**, by method |
| `apps/api/src/services/mail/*` | **The sender** (see Task 0) |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/index.ts` | Mount webhook **outside** auth; mount billing |
| `apps/api/src/rbac/*` | Nothing — asserted by test |

---

## Task 0: The mail path — this project owns it

Project 9 named this dependency and said plainly it cannot be nobody. **This project is the natural owner**: signup, verification, password reset, invitations and every billing notice need it, and it is currently **disabled at startup** for want of an API key (`nodemailer` and `@sendgrid/mail` are installed).

- [ ] **Step 1: Check whether Project 9 already built it**

```bash
cd "$(git rev-parse --show-toplevel)"
ls apps/api/src/services/mail 2>/dev/null || echo "not built"
```

| If | Then |
|---|---|
| Project 9 built it | Add templates only. |
| Not built | **Build the minimum here**: one sender, templated, retried, and a failure that is **visible rather than silent** — the rule Project 9 wrote for approval notices applies to a failed dunning notice at least as much. |

- [ ] **Step 2: Record which arm was taken** at the top of this plan.

---

### Task 1: One seat definition

Seat count decides money *and* a gate. **Two definitions would disagree and one of them would be the invoice.**

**Files:**
- Create: `apps/api/src/billing/lib/count-seats.ts`
- Test: `apps/api/src/billing/lib/__tests__/count-seats.integration.test.ts`

**Interfaces:**
- Produces: `countSeats(workspaceId): Promise<{ seats: number; breakdown: Record<string, number> }>`

- [ ] **Step 1: Write the failing test**

```typescript
it("counts staff roles", async () => {
  // manager, PM, member, contractor
  expect((await countSeats(workspaceId)).seats).toBe(4);
});

it("never counts a client contact", async () => {
  // Free client access is the market norm, and it
  // is the third reason the client role must stay
  // separable - after security and scoping.
  await inviteContact({ clientId, contactId });
  expect((await countSeats(workspaceId)).seats).toBe(4);
});

it("counts a contractor", async () => {
  // A deliberate choice, not an obvious one: a
  // subcontractor logs time, which is the core
  // loop. Revisit with real customers.
  expect((await countSeats(workspaceId)).breakdown.contractor).toBe(1);
});

it("does not count an invitation nobody accepted", async () => {
  // A seat is a person who can sign in.
  await inviteMember({ workspaceId, email: "pending@example.com" });
  expect((await countSeats(workspaceId)).seats).toBe(4);
});

it("does not count a deactivated user", async () => { /* ... */ });

it("counts a person once when they hold two roles", async () => {
  // A contractor who is also a project manager is
  // one person and one seat.
  await assignRole({ userId: contractorUserId, workspaceId, role: "project-manager" });
  expect((await countSeats(workspaceId)).seats).toBe(4);
});

it("is scoped to one workspace", async () => { /* real Postgres */ });
```

> The last three are the edges the spec warned about. Each is a decision, and this function is where it lives — **used by both the gate and the invoice**.

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 2: The subscription cache

**Files:**
- Create: `apps/api/drizzle/manual/<next>_subscriptions.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/subscriptions-schema.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("holds one subscription per workspace", async () => {
  const db = getDatabase();
  await db.insert(subscriptionTable).values({ workspaceId, plan: "team", status: "trialing" });
  await expect(
    db.insert(subscriptionTable).values({ workspaceId, plan: "team", status: "active" }),
  ).rejects.toThrow();
});

it("defaults a new workspace to trialing", async () => {
  // A workspace with no row is not "unpaid": it is
  // a workspace nobody has decided about, and
  // treating that as lapsed would lock out every
  // account created before billing shipped.
  const s = await subscriptionFor(freshWorkspaceId);
  expect(s.status).toBe("trialing");
});

it("records the Stripe ids it is a cache of", async () => { /* customer, subscription */ });
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0016_subscriptions.sql
--
-- A local CACHE of a Stripe fact. Stripe holds the
-- card, the prices, the tax, the receipts and the
-- dunning; this row holds what plan a workspace is
-- on and what it may do. Where the two disagree,
-- Stripe is right.
--
-- The workspace IS the tenant (D20), so the
-- subscription attaches to it - no account layer.
-- Idempotent.

CREATE TABLE IF NOT EXISTS subscriptions (
  workspace_id     text PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,

  -- solo | team | scale. Meridian's own plans.
  plan            text NOT NULL DEFAULT 'solo',
  -- trialing | active | past_due | canceled
  status           text NOT NULL DEFAULT 'trialing',

  -- What Stripe calls this workspace.
  stripe_customer_id      text,
  stripe_subscription_id  text,

  trial_ends_at        timestamptz,
  current_period_end    timestamptz,

  -- Cached at the last reconciliation, for display
  -- and for the gate. countSeats() is the truth.
  seats                integer NOT NULL DEFAULT 1,

  -- The `created` of the newest Stripe event
  -- applied to this row. Events arrive out of
  -- order; an older one must be ignored rather
  -- than resurrecting a cancelled subscription.
  applied_event_created integer,

  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_subscription_stripe_customer
  ON subscriptions (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- Every webhook Stripe has already delivered.
-- Stripe retries, and a double-applied downgrade
-- is a customer locked out by a duplicate.
CREATE TABLE IF NOT EXISTS billing_events (
  id            text PRIMARY KEY,        -- Stripe's event id
  type          text NOT NULL,
  workspace_id   text REFERENCES workspaces(id) ON DELETE SET NULL,
  received_at   timestamptz NOT NULL DEFAULT now()
);
```

- [ ] **Step 4: Apply, run, commit**

---

### Task 3: Entitlements, and the read-only gate

**Files:**
- Create: `apps/api/src/billing/lib/entitlements.ts`, `apps/api/src/middlewares/require-writable.ts`
- Test: `apps/api/src/billing/__tests__/read-only.integration.test.ts`

**Interfaces:**
- Produces: `entitlements(subscription, seats): { writable: boolean; seatLimit: number | null; reason?: string }`

> **Mounted once, on method, not per route.** The
> lock in Project 5 is applied by every write path
> calling a helper, which is the right shape for a
> rule about *rows*. This is a rule about the
> *workspace*, so it is one middleware on
> `/api/*` that passes every `GET`/`HEAD` and
> refuses the rest — otherwise "every write path"
> becomes a list somebody eventually forgets to
> join, which is this codebase's most repeated
> failure.

- [ ] **Step 1: Write the failing test**

```typescript
it("refuses writes when past due", async () => {
  await setStatus(workspaceId, "past_due");
  const res = await app.request("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "New", currency: "GBP" }),
  }, managerSession);
  expect(res.status).toBe(402);
});

it("still allows every read", async () => {
  await setStatus(workspaceId, "past_due");
  for (const path of ["/api/clients", "/api/projects", "/api/invoices", "/api/time-entry/unbilled"]) {
    expect((await app.request(path, {}, managerSession)).status).toBe(200);
  }
});

it("still allows invoice download and export", async () => {
  // Holding someone's invoices over a failed card
  // is not a thing this product does. While past
  // due - not after some grace period.
  await setStatus(workspaceId, "past_due");
  expect((await app.request(`/api/invoices/${invoiceId}/csv`, {}, managerSession)).status).toBe(200);
});

it("deletes nothing, ever", async () => {
  await setStatus(workspaceId, "canceled");
  const after = await countRows(workspaceId);
  expect(after).toEqual(before);
});

it("ends a trial by exactly the same path", async () => {
  // A trial that silently deletes work at day 15 is
  // the same failure wearing different clothes.
  await setStatus(workspaceId, "trialing", { trialEndsAt: yesterday });
  const e = entitlements(await subscriptionFor(workspaceId), 4);
  expect(e.writable).toBe(false);
  expect(e.reason).toMatch(/trial/i);
});

it("changes no permission answer", async () => {
  // Billing gates WRITES. It does not change who
  // may see what.
  await setStatus(workspaceId, "past_due");
  const res = await app.request("/api/clients", {}, memberSession);
  expect(res.status).toBe(200);                    // member may still read

  const forbidden = await app.request("/api/rate-cards", {}, memberSession);
  expect(forbidden.status).toBe(403);              // and still may not do this
});

it("refuses a write that would exceed the seat limit", async () => {
  await setPlan(workspaceId, "solo");              // 1 seat
  const res = await app.request("/api/workspace-invites", { method: "POST", /* … */ }, managerSession);
  expect(res.status).toBe(402);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: Checkout and the customer portal

**Files:**
- Create: `apps/api/src/billing/controllers/{checkout,portal,get-subscription}.ts`, `index.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a checkout session for the caller's workspace", async () => { /* ... */ });

it("refuses checkout for another workspace", async () => { /* 404 */ });

it("refuses billing to anyone but a workspace manager", async () => {
  // Who pays is not a project manager's decision.
  expect((await app.request("/api/billing/checkout", { method: "POST" }, pmSession)).status).toBe(403);
});

it("refuses billing endpoints to a client role entirely", async () => { /* 403|404 */ });

it("sends the seat count from countSeats, never a client-supplied number", async () => {
  // The one place a wrong number is money.
  const spy = vi.spyOn(stripe.checkout.sessions, "create");
  await createCheckout({ workspaceId }, { seats: 999 } as never);
  expect(spy.mock.calls[0][0].line_items[0].quantity).toBe(4);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 5: The webhook

**Files:**
- Create: `apps/api/src/billing/webhook.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/billing/__tests__/webhook.integration.test.ts`

> **Mounted outside the auth gate**, joining the explicit public-path allowlist beside password recovery and `/api/p/*` — and for the same stated reason: it authenticates its own caller, here by **signature** rather than by session.

- [ ] **Step 1: Write the failing test**

```typescript
it("refuses an unsigned request", async () => {
  const res = await app.request("/api/billing/webhook", { method: "POST", body: "{}" });
  expect(res.status).toBe(400);
});

it("refuses a request signed with the wrong secret", async () => { /* 400 */ });

it("resolves the workspace from the event, not from a session", async () => {
  // D15a named exactly this: webhooks are where
  // tenant context silently disappears. There is
  // no session here at all.
  await postSigned(eventFor(stripeCustomerId, "customer.subscription.updated"));
  expect((await subscriptionFor(workspaceId)).status).toBe("active");
});

it("is idempotent", async () => {
  // Stripe retries. A double-applied downgrade is
  // a customer locked out by a duplicate.
  const event = eventFor(stripeCustomerId, "customer.subscription.deleted");
  await postSigned(event);
  await postSigned(event);

  const rows = await db.select().from(billingEventTable).where(eq(billingEventTable.id, event.id));
  expect(rows).toHaveLength(1);
});

it("ignores an event for a customer we do not know", async () => {
  // 200, not 500: Stripe must not retry forever
  // over an account that is not ours.
  const res = await postSigned(eventFor("cus_stranger", "customer.subscription.updated"));
  expect(res.status).toBe(200);
});

it("ignores an event older than the state already applied", async () => {
  // Events arrive OUT OF ORDER, and the retry
  // that causes it is normal. Without this, a
  // subscription.updated(active) delivered after a
  // .deleted resurrects a cancelled subscription -
  // and the customer is billed for a product they
  // cancelled.
  await postSigned(eventFor(stripeCustomerId, "customer.subscription.deleted", { created: 2000 }));
  await postSigned(eventFor(stripeCustomerId, "customer.subscription.updated", { created: 1000, status: "active" }));

  expect((await subscriptionFor(workspaceId)).status).toBe("canceled");
});

it("survives the same outcome arriving as two different events", async () => {
  // The event-id table stops a REPLAY, not a
  // double-apply from two sources.
  // checkout.session.completed and invoice.paid
  // are genuinely different events that can both
  // describe a first payment.
  await postSigned(eventFor(stripeCustomerId, "checkout.session.completed", { created: 1000 }));
  await postSigned(eventFor(stripeCustomerId, "invoice.paid", { created: 1001 }));

  const s = await subscriptionFor(workspaceId);
  expect(s.status).toBe("active");
  expect(await countSubscriptionRows(workspaceId)).toBe(1);
});

it("answers before doing anything slow", async () => {
  // A slow response reads to Stripe as a failure
  // and turns one event into a pile of retries.
  const slowMail = vi.fn(() => new Promise((r) => setTimeout(r, 5000)));
  const started = Date.now();
  await postSigned(eventFor(stripeCustomerId, "invoice.payment_failed"));

  expect(Date.now() - started).toBeLessThan(1000);
  // The state landed synchronously; only the
  // telling was deferred.
  expect((await subscriptionFor(workspaceId)).status).toBe("past_due");
});

it("never deletes anything on cancellation", async () => {
  await postSigned(eventFor(stripeCustomerId, "customer.subscription.deleted"));
  expect((await subscriptionFor(workspaceId)).status).toBe("canceled");
  expect(await countRows(workspaceId)).toEqual(before);
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): Stripe webhook

Signature-verified, idempotent, and resolves its own
tenant from the event - webhooks are exactly where
tenant context disappears (D15a). An unknown
customer gets 200, so Stripe does not retry
forever over an account that is not ours."
```

---

### Task 6: Web — billing settings

**Files:**
- Create: `routes/dashboard/settings/billing.tsx`, `components/billing/{plan-card,seat-summary,past-due-banner}.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows the seat count and what it is made of", () => {
  render(<SeatSummary breakdown={{ member: 2, contractor: 1, "project-manager": 1 }} />, { wrapper });
  expect(screen.getByText(/4 seats/i)).toBeInTheDocument();
});

it("says client contacts are free", () => {
  // Users ask. Saying it plainly prevents the
  // support conversation.
  render(<SeatSummary breakdown={breakdown} clientContacts={6} />, { wrapper });
  expect(screen.getByText(/6 client contacts, free/i)).toBeInTheDocument();
});

it("says what read-only means, and what is still possible", async () => {
  // Not a wall. A person whose card failed needs
  // to know their invoices are still there.
  render(<PastDueBanner />, { wrapper: withStatus("past_due") });
  expect(screen.getByText(/you can still view and export everything/i)).toBeInTheDocument();
});

it("never threatens deletion", () => {
  render(<PastDueBanner />, { wrapper: withStatus("past_due") });
  expect(screen.queryByText(/delete|erase|lose your data/i)).not.toBeInTheDocument();
});

it("is hidden for anyone who cannot manage billing", () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it against Stripe test mode**

1. Sign up. Trial, full features, no card.
2. Invite three staff and two client contacts — **seats reads 4, contacts free**.
3. Check out. Webhook lands; status active.
4. Force `past_due` from Stripe. **Reads work, exports work, invoices download, writes give 402.**
5. Confirm a member's permissions are unchanged — they still cannot see rate cards.
6. Replay the same webhook twice — nothing changes twice.
7. Cancel. **Count the rows: nothing was deleted.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. Seat count has **one definition**, used by the gate and by checkout.
2. Client contacts never consume a seat.
3. A lapse or an expired trial gives read-only **by the same path**, with exports and invoices intact.
4. **Nothing is ever deleted for non-payment.**
5. Webhooks verify signature, resolve their own tenant, and are idempotent.
6. **No permission answer changes with billing state**, asserted by test.
