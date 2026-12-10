# Invoice Generation, Rendering & Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the first slice — turn unbilled billable time (and agreed fixed amounts) into a numbered, immutable, printable invoice, such that the same hour can never be billed twice.

**Architecture:** A generator that proposes lines **according to engagement type** — time for T&M, the agreed amount for fixed fee and retainers. Issuing is one transaction that allocates a gapless number from a locked counter row, writes the lines, and stamps `invoice_id` onto every covered time entry. Rendering is styled HTML with a print stylesheet; delivery is download, and the human sends it.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides. **No PDF library, no Puppeteer, no mail provider.**

**Spec:** `docs/superpowers/specs/2026-08-29-project-3-invoicing-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md` — numbering mechanics in §8a, rounding in §8b

---

## Global Constraints

- **Depends on Projects 0, 1, 2 and 12.** `clients`/`engagements` (P1), `time_entries` with `is_billable`/`bill_rate`/`invoice_id` (P2), `lib/money.ts` (P1 T1), `workspace-day.ts` (P2 T4), the five-role set (P0 T5). Run them first rather than stubbing.
- **Money is integer minor units. Time is seconds.** Reuse `apps/api/src/lib/money.ts` — including `roundUpSeconds`.
- **An hour can never be billed twice.** Lines and entry-stamping are one transaction. This is the project.
- **Inside a transaction, every write goes through `tx` — never `getDatabase()`.** The repo uses `db.transaction` in exactly one place today (`scripts/ensure-workspace-members-unique.ts`), never in a controller, so this is a new pattern in the request path and the failure mode is quiet: a helper that reaches for the singleton writes on a *different connection*, outside the transaction, and the atomicity is fake while every test still passes. Every helper the issuing path calls takes `tx` as its first argument.
- **Numbering is settled (D12) — do not redesign it.** Counter row locked `FOR UPDATE` inside the issuing transaction. **Never a Postgres `SEQUENCE`**: `nextval()` is non-transactional and burns a number on rollback, producing exactly the gaps the design forbids.
- **Rounding is per line, never per entry (D13).** Sum actual seconds in the line, then ceil to the engagement's increment.
- **An issued invoice is immutable.** No edit path, no delete path. Corrections are void-and-reissue.
- **Schema changes: explicit idempotent DDL** in `apps/api/drizzle/manual/NNNN_*.sql`, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`, then `describe.skipIf(!dbAvailable)`. Confirm the run says *failed*, never *skipped*.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()`. No MSW. Every web `fetch` passes `credentials: "include"`.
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
| `apps/api/drizzle/manual/<next>_invoices.sql` | Tables, the FK Project 2 deferred, the counter |
| `apps/api/src/invoices/index.ts` | Routes |
| `apps/api/src/invoices/lib/allocate-number.ts` | The locked counter |
| `apps/api/src/invoices/lib/build-lines.ts` | Proposes lines by engagement type |
| `apps/api/src/invoices/controllers/draft-invoice.ts` | Draft from an engagement + period |
| `apps/api/src/invoices/controllers/issue-invoice.ts` | **The transaction** |
| `apps/api/src/invoices/controllers/{void,mark-paid}-invoice.ts` | State changes |
| `apps/api/src/invoices/controllers/export-invoice-csv.ts` | Lines as CSV |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/clients/lib/currency-guard.ts` | **Replace `countInvoicesForClient`'s body** |
| `apps/api/src/database/schema.ts` | Invoice tables; `time_entries.invoice_id` FK |

**Created — Web**

| File | Responsibility |
|---|---|
| `routes/dashboard/invoices.tsx`, `invoices.$invoiceId.tsx` | List and detail |
| `routes/dashboard/invoices.$invoiceId.print.tsx` | The printable page |
| `components/invoices/{invoice-builder,invoice-lines,invoice-document}.tsx` | Draft, edit, render |

---

# Phase A — Schema

---

### Task 1: Invoices, lines, the counter, and the missing FK

**Files:**
- Create: `apps/api/drizzle/manual/<next>_invoices.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/invoices-schema.integration.test.ts`

**Interfaces:**
- Produces: `invoiceTable`, `invoiceLineTable`, `invoiceSequenceTable`; `time_entries.invoice_id` FK

- [ ] **Step 1: Write the failing test**

```typescript
it("stores a draft with no number", async () => {
  const db = getDatabase();
  const [inv] = await db.insert(invoiceTable).values({
    workspaceId, clientId, engagementId, currency: "GBP",
  }).returning();
  expect(inv.status).toBe("draft");
  // A draft consumes no number. Abandoned drafts would
  // otherwise produce gaps through ordinary use.
  expect(inv.number).toBeNull();
});

it("refuses two invoices with the same number in one workspace", async () => {
  const db = getDatabase();
  await db.insert(invoiceTable).values({
    workspaceId, clientId, currency: "GBP", number: "INV-2026-0001",
  });
  await expect(
    db.insert(invoiceTable).values({
      workspaceId, clientId, currency: "GBP", number: "INV-2026-0001",
    }),
  ).rejects.toThrow();
});

it("allows the same number in a different workspace", async () => {
  // The sequence is per workspace (D12) - one workspace is
  // one business is one legal entity.
});

it("refuses a time entry pointing at an invoice that does not exist", async () => {
  // The FK Project 2 deliberately deferred to here.
  const db = getDatabase();
  await expect(
    db.update(timeEntryTable)
      .set({ invoiceId: "no-such-invoice" })
      .where(eq(timeEntryTable.id, entryId)),
  ).rejects.toThrow();
});

it("keeps lines in order and cascades from the invoice", async () => { /* position */ });

it("starts a workspace's sequence where it is configured to", async () => {
  // Someone migrating from another tool is on invoice 247.
  const db = getDatabase();
  await db.insert(invoiceSequenceTable).values({
    workspaceId, year: 2026, nextNumber: 247, prefix: "ACME", padding: 4,
  });
  const [seq] = await db.select().from(invoiceSequenceTable)
    .where(eq(invoiceSequenceTable.workspaceId, workspaceId));
  expect(seq.nextNumber).toBe(247);
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

Run: `cd apps/api && npx vitest run src/database/__tests__/invoices-schema.integration.test.ts`

- [ ] **Step 3: Write the DDL**

```sql
-- 0007_invoices.sql
--
-- An invoice is a record of what is owed, built from real
-- time. Meridian is the system of record for money EARNED,
-- not money received (D2) - no tax engine, no ledger, no
-- reconciliation.
--
-- Money is integer minor units. Idempotent.

CREATE TABLE IF NOT EXISTS invoices (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id     text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  engagement_id text REFERENCES engagements(id) ON DELETE SET NULL,

  -- NULL while draft. Allocated at issue, never at draft
  -- creation: abandoned drafts would otherwise produce gaps
  -- through ordinary use (D12).
  number        text,
  sequence_year integer,

  -- draft | issued | paid | void
  status        text NOT NULL DEFAULT 'draft',
  -- Copied from the client and frozen. Reports are scoped
  -- to one currency and never converted (D8).
  currency      text NOT NULL,

  -- The period this invoice covers, in the workspace's
  -- timezone (D19). Derived, not materialised (D18).
  period_start  timestamptz,
  period_end    timestamptz,

  subtotal      integer NOT NULL DEFAULT 0,
  total         integer NOT NULL DEFAULT 0,

  notes         text,
  issued_at     timestamptz,
  due_at        timestamptz,
  -- Set by the human who says they sent it. The product
  -- must not claim to have sent anything it did not (D16).
  sent_at       timestamptz,
  paid_at       timestamptz,
  voided_at     timestamptz,
  void_reason   text,

  created_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_invoice_number
  ON invoices (workspace_id, number) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_client ON invoices (client_id);
CREATE INDEX IF NOT EXISTS idx_invoices_workspace_status
  ON invoices (workspace_id, status);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id          text PRIMARY KEY,
  invoice_id    text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  position      integer NOT NULL DEFAULT 0,
  description   text NOT NULL,

  -- Both are kept. Where they differ the the invoice states
  -- the increment applied - rounding is never silent (D13).
  actual_seconds  integer,
  billed_seconds  integer,

  quantity      integer NOT NULL DEFAULT 1,
  unit_amount   integer NOT NULL,   -- minor units
  amount        integer NOT NULL,   -- minor units
  -- hour | fixed
  unit          text NOT NULL DEFAULT 'hour',

  -- Tax per line. EN 16931 needs a category (BT-151) and
  -- rate; Ghana needs VAT plus levies. Stored AND
  -- calculated (D33, revising D2): where every VAT-
  -- registered business must issue a compliant invoice,
  -- one that cannot state its tax is not an invoice.
  vat_category  text,
  vat_rate      integer,          -- basis points, e.g. 1500 = 15%
  vat_amount    integer,          -- minor units, computed at issue
  -- Ghana adds NHIL 2.5% and GETFund 2.5% beside VAT.
  -- A jsonb of {name, rate_bp, amount} rather than two
  -- named columns: the next jurisdiction has different
  -- levies, and D32 says localise the rules, not the
  -- data model.
  levies        jsonb NOT NULL DEFAULT '[]'::jsonb,

  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoice_lines_invoice
  ON invoice_lines (invoice_id, position);

-- Deliberately NOT a Postgres SEQUENCE. nextval() is
-- non-transactional: a rolled-back issue burns a number
-- permanently, producing exactly the gaps this design
-- forbids. A counter row can be locked FOR UPDATE inside
-- the issuing transaction and rolls back with it.
CREATE TABLE IF NOT EXISTS invoice_sequences (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  -- The next number to hand out. Configurable at creation
  -- so a workspace migrating from another tool can start
  -- at 247 rather than 1.
  next_number  integer NOT NULL DEFAULT 1,
  prefix       text NOT NULL DEFAULT 'INV',
  padding      integer NOT NULL DEFAULT 4,
  PRIMARY KEY (workspace_id, year)
);

-- Seller identity. EN 16931 requires it and nothing in
-- Meridian holds it: workspaces have a name, a slug, a
-- logo and a timezone. Not calculated, not validated -
-- captured, so a structured export later reads rows that
-- exist rather than asking users to re-enter last year.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS legal_name    text,
  ADD COLUMN IF NOT EXISTS billing_address text,
  ADD COLUMN IF NOT EXISTS tax_reference  text;

-- Buyer country code (EN 16931 BT-55) is mandatory and is
-- not recoverable from a free-text address.
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS country_code text;

-- Payment terms. Project 1 modelled clients without them,
-- so due_at had nothing to compute from and would have
-- been hand-typed on every invoice — or quietly left null,
-- which is an invoice that never becomes overdue.
--
-- Days, on the client, with an engagement override: it is a
-- commercial term like the rate, and one client can hold two
-- engagements on different terms.
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS payment_terms_days integer NOT NULL DEFAULT 30;
ALTER TABLE engagements
  ADD COLUMN IF NOT EXISTS payment_terms_days integer;

-- The foreign key Project 2 deferred to this project. Without
-- it, invoice_id is a string that can point anywhere, and
-- "billed" is unverifiable.
ALTER TABLE time_entries
  DROP CONSTRAINT IF EXISTS time_entries_invoice_id_fkey;
ALTER TABLE time_entries
  ADD CONSTRAINT time_entries_invoice_id_fkey
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL;
```

Mirror in `schema.ts`.

> `ON DELETE SET NULL` on that FK is deliberate: deleting a
> *draft* invoice must release its entries, not cascade
> away deletion into someone's timesheet.

- [ ] **Step 4: Apply, verify, and run the guard**

```bash
cd apps/api && npm run db:migrate:manual
npx vitest run src/database/__tests__/invoices-schema.integration.test.ts
npx vitest run src/database/__tests__/schema-uniqueness.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(db): invoices, lines and the number counter

A draft carries no number - allocation happens at issue,
because abandoned drafts would otherwise produce gaps
through ordinary use.

The counter is a row locked FOR UPDATE, not a Postgres
SEQUENCE: nextval() is non-transactional and burns a
number on rollback, producing exactly the gaps this
design forbids.

Adds the time_entries.invoice_id foreign key Project 2
deferred here."
```

---

# Phase B — Generation

---

### Task 2: Allocate a number, correctly, under concurrency

**Files:**
- Create: `apps/api/src/invoices/lib/allocate-number.ts`
- Test: `apps/api/src/invoices/lib/__tests__/allocate-number.integration.test.ts`

**Interfaces:**
- Produces: `allocateNumber(tx, { workspaceId, year }): Promise<string>` — **takes a transaction**, never opens its own

> **Keep this swappable (D33).** Under a clearance regime
> the tax authority validates — and in some cases
> assigns — the identifier at issue. The local counter is
> correct where nobody else numbers the invoice, and it
> must be reachable through a seam the issuing
> transaction calls, rather than inlined into it, so a
> `GraClearanceNumberer` can take its place without
> touching §Task 5. **Size that work only after
> verifying GRA's current technical requirements
> directly.**

> **Which year.** The calendar year of the issue instant
> **in the workspace's timezone** (D19), via
> `workspaceDay()` from Project 2 — never `new Date().getFullYear()`
> on the server. An invoice issued at 23:30 on 31 December
> in New York would otherwise take next year's sequence,
> and the two sequences would interleave permanently.

- [ ] **Step 1: Write the failing test**

```typescript
it("formats as PREFIX-YYYY-NNNN", async () => {
  const n = await db.transaction((tx) => allocateNumber(tx, { workspaceId, year: 2026 }));
  expect(n).toBe("INV-2026-0001");
});

it("increments", async () => { /* 0001 then 0002 */ });

it("honours the numbers to two concurrent transactions", async () => {
  // The whole mechanism is a row lock. The shared mock
  // discards predicates and cannot observe a lock at all,
  // which is why this is an integration test.
  const [a, b] = await Promise.all([
    db.transaction((tx) => allocateNumber(tx, { workspaceId, year: 2026 })),
    db.transaction((tx) => allocateNumber(tx, { workspaceId, year: 2026 })),
  ]);
  expect(new Set([a, b]).size).toBe(2);
  expect([a, b].sort()).toEqual(["INV-2026-0001", "INV-2026-0002"]);
});

it("returns the number to the pool when the transaction rolls back", async () => {
  // The reason this is not a SEQUENCE.
  await db.transaction(async (tx) => {
    await allocateNumber(tx, { workspaceId, year: 2026 });
    throw new Error("abort");
  }).catch(() => {});

  const next = await db.transaction((tx) => allocateNumber(tx, { workspaceId, year: 2026 }));
  expect(next).toBe("INV-2026-0001");
});

it("keeps separate sequences per year and per workspace", async () => { /* ... */ });

it("honours a configured starting number and padding", async () => {
  await createSequence({ workspaceId: wsB, year: 2026, nextNumber: 247, prefix: "ACME", padding: 5 });
  const n = await db.transaction((tx) => allocateNumber(tx, { workspaceId: wsB, year: 2026 }));
  expect(n).toBe("ACME-2026-00247");
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

```sql
SELECT next_number, prefix, padding
  FROM invoice_sequences
 WHERE workspace_id = $1 AND year = $2
   FOR UPDATE;                    -- serialises concurrent issuance
```

Insert the row on first use (`ON CONFLICT DO NOTHING`, then re-select `FOR UPDATE`), format, then `UPDATE … SET next_number = next_number + 1`.

**It must accept the caller's transaction.** Opening its own would allocate outside the issuing transaction and defeat the rollback guarantee the fourth test asserts.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): gapless invoice number allocation

A counter row locked FOR UPDATE inside the caller's
transaction, so a rolled-back issue returns the number."
```

---

### Task 3: Propose lines by engagement type

**Files:**
- Create: `apps/api/src/invoices/lib/build-lines.ts`
- Test: `apps/api/src/invoices/lib/__tests__/build-lines.integration.test.ts`

**Interfaces:**
- Produces: `buildLines({ engagement, entries, groupBy }): ProposedLine[]` where `ProposedLine = { description, actualSeconds, billedSeconds, quantity, unitAmount, amount, unit, entryIds }`

- [ ] **Step 1: Write the failing test**

```typescript
it("bills hours on a time-and-materials engagement", () => {
  const lines = buildLines({ engagement: tAndM, entries, groupBy: "person" });
  expect(lines[0].unit).toBe("hour");
  expect(lines[0].entryIds.length).toBeGreaterThan(0);
});

it("bills the agreed amount on a fixed fee, not the hours", () => {
  // A client who agreed a price must not be charged for
  // hours as well. Time still drives margin (Project 6).
  const lines = buildLines({ engagement: fixedFee, entries, groupBy: "person" });
  expect(lines).toHaveLength(1);
  expect(lines[0].unit).toBe("fixed");
  expect(lines[0].amount).toBe(fixedFee.budgetAmount);
  expect(lines[0].entryIds).toEqual([]);
});

it("bills the period fee on a retainer", () => {
  const lines = buildLines({ engagement: retainer, entries, groupBy: "person" });
  expect(lines[0].unit).toBe("fixed");
  expect(lines[0].amount).toBe(retainer.budgetAmount);
});

it("rounds per line, not per entry", () => {
  // Ten 4-minute entries, 15-minute increment: 45 minutes,
  // not 150. The whole of D13 in one assertion.
  const ten = Array.from({ length: 10 }, () => entryOf(240));
  const lines = buildLines({
    engagement: { ...tAndM, roundingIncrementMinutes: 15 },
    entries: ten, groupBy: "person",
  });
  expect(lines[0].actualSeconds).toBe(2400);
  expect(lines[0].billedSeconds).toBe(2700);
});

it("does not round at all when the increment is 0", () => {
  const lines = buildLines({ engagement: tAndM, entries: [entryOf(247)], groupBy: "person" });
  expect(lines[0].billedSeconds).toBe(247);
});

it("uses the stamped rate, never a current one", () => {
  // The entry knows what it was worth. Re-resolving here
  // would rewrite history at invoice time.
  const lines = buildLines({ engagement: tAndM, entries: [entryOf(3600, { billRate: 12500 })], groupBy: "person" });
  expect(lines[0].amount).toBe(12500);
});

it("groups by person, task or project as asked", () => { /* three shapes */ });

it("excludes non-billable and already-billed entries", () => {
  const lines = buildLines({
    engagement: tAndM,
    entries: [entryOf(3600, { isBillable: false }), entryOf(3600, { invoiceId: "inv-1" })],
    groupBy: "person",
  });
  expect(lines).toEqual([]);
});

it("excludes entries flagged for review", () => {
  // A timer left running overnight (Project 2) must not
  // become the client's problem.
  const lines = buildLines({
    engagement: tAndM, entries: [entryOf(50400, { needsReview: true })], groupBy: "person",
  });
  expect(lines).toEqual([]);
});

it("mixes rates in one group without averaging them", () => {
  // Two people at different rates grouped by project must
  // total correctly, not multiply a mean.
  const lines = buildLines({
    engagement: tAndM,
    entries: [entryOf(3600, { billRate: 10000 }), entryOf(3600, { billRate: 20000 })],
    groupBy: "project",
  });
  expect(lines[0].amount).toBe(30000);
});
```

> The last case is the one a naive implementation gets
> wrong: `hours × rate` is only meaningful when the group
> has has one rate.

- [ ] **Step 2–3: Run, confirm failure, implement**

Pure function — no database, no clock. Rounding via `roundUpSeconds` from `lib/money.ts`.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): propose invoice lines by engagement type

Fixed fee and retainers bill the agreed amount, not the
hours - billing both would double-charge a client who
agreed a price. Rounding is per line: ten 4-minute
entries at a 15-minute increment bill as 45 minutes,
not 150."
```

---

### Task 4: Draft an invoice

**Files:**
- Create: `apps/api/src/invoices/controllers/draft-invoice.ts`, `apps/api/src/invoices/index.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/invoices/__tests__/draft.integration.test.ts`

**Interfaces:**
- Produces: `POST /api/invoices/draft` `{ engagementId, periodStart, periodEnd, groupBy }`; `GET|PATCH /api/invoices/:id`

- [ ] **Step 1: Write the failing test**

```typescript
it("drafts from unbilled time in the period", async () => { /* 201, lines present */ });

it("stamps nothing on a draft", async () => {
  // Only issuing stamps. A draft that reserved its entries
  // would strand them when abandoned.
  await draftInvoice({ engagementId, periodStart, periodEnd, groupBy: "person" });
  const entries = await listEntries({ engagementId });
  expect(entries.every((e) => e.invoiceId === null)).toBe(true);
});

it("bounds the period in the workspace timezone", async () => {
  // D19. An entry at 00:30 UTC on 1 April belongs to March
  // in New York, and must not land on April's invoice.
});

it("copies the client's currency", async () => { /* ... */ });

it("refuses an engagement from another workspace", async () => { /* 404 */ });

it("refuses drafting to a member", async () => { /* 403 */ });

it("refuses every invoice endpoint to a client role", async () => {
  for (const [method, path] of [["GET", "/api/invoices"], ["POST", "/api/invoices/draft"]]) {
    const res = await app.request(path, { method }, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("allows lines to be edited while draft", async () => { /* ... */ });

it("returns an empty draft rather than an error when there is nothing to bill", async () => {
  // "Nothing to invoice this period" is an answer, not a
  // failure.
  const inv = await draftInvoice({ engagementId: quietEngagement, periodStart, periodEnd });
  expect(inv.lines).toEqual([]);
  expect(inv.total).toBe(0);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Reads gate on `canViewClients`, writes on `canManageClients`.

---

# Phase C — The transaction

---

### Task 5: Issue

The task the project exists for.

**Files:**
- Create: `apps/api/src/invoices/controllers/issue-invoice.ts`
- Test: `apps/api/src/invoices/__tests__/issue.integration.test.ts`

**Interfaces:**
- Produces: `POST /api/invoices/:id/issue`

- [ ] **Step 1: Write the failing test**

```typescript
it("sets a due date from the client's payment terms", async () => {
  // net 30 by default, overridden per engagement.
  // Without terms this would be hand-typed on every
  // invoice, or quietly null - an invoice that never
  // becomes overdue.
  const inv = await issueInvoice(draftId);
  const days = (inv.dueAt - inv.issuedAt) / 86_400_000;
  expect(Math.round(days)).toBe(30);
});

it("prefers the engagement's terms over the client's", async () => {
  await updateEngagement(engagementId, { paymentTermsDays: 14 });
  const inv = await issueInvoice(otherDraftId);
  const days = (inv.dueAt - inv.issuedAt) / 86_400_000;
  expect(Math.round(days)).toBe(14);
});

it("allocates a number and stamps every covered entry", async () => {
  const inv = await issueInvoice(draftId);
  expect(inv.number).toBe("INV-2026-0001");
  expect(inv.status).toBe("issued");

  const entries = await entriesFor(draftId);
  expect(entries.length).toBeGreaterThan(0);
  expect(entries.every((e) => e.invoiceId === inv.id)).toBe(true);
  expect(entries.every((e) => e.billedAt !== null)).toBe(true);
});

it("cannot bill the same hour twice", async () => {
  // The invariant the whole project rests on.
  await issueInvoice(draftId);
  const second = await draftInvoice({ engagementId, periodStart, periodEnd, groupBy: "person" });
  expect(second.lines).toEqual([]);
});

it("leaves nothing behind when the stamp fails", async () => {
  // Lines without stamps bill hours twice; stamps
  // without lines lose them from billing silently.
  vi.spyOn(timeEntryRepo, "stampInvoice").mockRejectedValueOnce(new Error("boom"));
  await expect(issueInvoice(draftId)).rejects.toThrow();

  const inv = await getInvoice(draftId);
  expect(inv.status).toBe("draft");
  expect(inv.number).toBeNull();
  expect((await entriesFor(draftId)).every((e) => e.invoiceId === null)).toBe(true);

  // And the number was not burned.
  const next = await issueInvoice(otherDraftId);
  expect(next.number).toBe("INV-2026-0001");
});

it("refuses to issue an empty invoice", async () => { /* 400 */ });

it("refuses to issue twice", async () => {
  await issueInvoice(draftId);
  await expect(issueInvoice(draftId)).rejects.toThrow(/already issued/i);
});

it("refuses to edit an issued invoice", async () => {
  const inv = await issueInvoice(draftId);
  await expect(updateInvoice(inv.id, { notes: "changed" })).rejects.toThrow();
  await expect(deleteInvoice(inv.id)).rejects.toThrow();
});

it("gives consecutive numbers to two issues at once", async () => {
  const [a, b] = await Promise.all([issueInvoice(draftA), issueInvoice(draftB)]);
  expect([a.number, b.number].sort()).toEqual(["INV-2026-0001", "INV-2026-0002"]);
});

it("refuses to issue an entry already stamped by another invoice", async () => {
  // Belt and braces: the draft excluded it, but a
  // concurrent issue could still race.
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

One transaction, in order: load draft `FOR UPDATE` → assert `draft` and non-empty → `allocateNumber(tx, …)` → write lines → **stamp `invoice_id` and `billed_at` on every covered entry** → set `status`, `number`, `issued_at`, totals.

Stamping must be conditional — `WHERE invoice_id IS NULL` — and **assert the updated row count equals the entry count**. A silently-partial stamp is the worst outcome available.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): issue an invoice, atomically

One transaction: number, lines, and the stamp on every
covered entry. Lines without stamps bill hours twice;
stamps without lines lose them from billing silently.
The stamp is conditional and its row count asserted."
```

---

### Task 6: Void, pay, and release

**Files:**
- Create: `apps/api/src/invoices/controllers/{void,mark-paid}-invoice.ts`
- Test: `apps/api/src/invoices/__tests__/void.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("keeps the number when voided", async () => {
  // Void is not a gap. Deleting would create a real one,
  // which is why an issued invoice can never be deleted.
  const inv = await issueInvoice(draftId);
  const voided = await voidInvoice(inv.id, { reason: "wrong period" });
  expect(voided.status).toBe("void");
  expect(voided.number).toBe(inv.number);
});

it("releases its time entries so they can be billed again", async () => {
  const inv = await issueInvoice(draftId);
  await voidInvoice(inv.id, { reason: "wrong period" });

  const entries = await entriesFor(inv.id);
  expect(entries.every((e) => e.invoiceId === null)).toBe(true);
  expect(entries.every((e) => e.billedAt === null)).toBe(true);

  const redraft = await draftInvoice({ engagementId, periodStart, periodEnd, groupBy: "person" });
  expect(redraft.lines.length).toBeGreaterThan(0);
});

it("does not reuse the voided number on the replacement", async () => {
  const inv = await issueInvoice(draftId);
  await voidInvoice(inv.id, { reason: "x" });
  const replacement = await issueInvoice(await redraft());
  expect(replacement.number).toBe("INV-2026-0002");
});

it("requires a reason to void", async () => { /* 400 */ });

it("refuses to void a paid invoice without an explicit force", async () => { /* ... */ });

it("marks paid with a date, set by a human", async () => {
  // Never derived from a webhook. Meridian is the record
  // of money earned, not money received.
});

it("refuses to void a draft - drafts are deleted", async () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7: Make the currency guard live

**Files:**
- Modify: `apps/api/src/clients/lib/currency-guard.ts`
- Test: `apps/api/src/clients/__tests__/currency-freeze.integration.test.ts` (extend)

Project 1 wrote `countInvoicesForClient` returning `0`, deliberately, so the rule existed and was tested before the table it guards. **Left as-is it is permanently inert.**

> **Amended after the Project 1 final review (F12). These notes override the code below where they differ.**
>
> 1. **Real call shape.** `updateClient` is `updateClient(existing: Client, patch: UpdateClientInput)`: the first argument is the loaded client *row*, not its id (`apps/api/src/clients/controllers/update-client.ts`). The guard compares against `existing.currency`, never a value the request supplied. Either load the row first (`const [existing] = await db.select().from(clientTable).where(eq(clientTable.id, clientId))`, then `updateClient(existing, { currency: "EUR" })`), or, better, drive it over HTTP with `PATCH /api/clients/:id` as `currency-freeze.integration.test.ts` already does. That suite mocks `../lib/currency-guard` but delegates to the real `assertCurrencyChangeAllowed` by default (`vi.importActual`), so the real seam runs.
> 2. **The guard also refuses on engagement amounts (F2).** `assertCurrencyChangeAllowed` takes `Partial<{ countInvoicesForClient, countEngagementsWithAmounts }>` deps, and refuses (409) when any engagement of the client, archived included, has a non-null `budgetAmount` or `defaultBillRate`. Invoices are checked first, so an invoiced client gets the "already been invoiced" message. Consequence for the tests below: a draft invoice needs an engagement with an amount, so "still allows a change for a client with only drafts" is now refused by the engagement-amount rule. Either clear the engagement's amounts in that test (then the draft is the only thing left to check), or restate it as "a draft does not count in `countInvoicesForClient`" and assert on the count instead.
> 3. **Add an "atomic guard + write" step.** Project 1's guard is read-check-write: it counts, then `updateClient` writes, with nothing holding the row in between (Task 6 race, deferred to here). Once invoices exist, an invoice issued between the count and the write leaves an invoiced client with a changed currency. Close it in this task, in one of two ways:
>    - **Conditional write:** `UPDATE clients SET currency = $to, updated_at = now() WHERE id = $id AND currency = $from AND NOT EXISTS (SELECT 1 FROM invoices WHERE client_id = $id AND status IN ('issued','paid','void')) AND NOT EXISTS (SELECT 1 FROM engagements WHERE client_id = $id AND (budget_amount IS NOT NULL OR default_bill_rate IS NOT NULL)) RETURNING *`. Zero rows means something changed underneath: re-run the guard to produce the right 409 (or a "reload and try again" 409 if the currency itself moved).
>    - **Row lock:** in one transaction, `SELECT ... FROM clients WHERE id = $id FOR UPDATE`, then run both counts and the update inside it. Invoice issue (Task 5) must take the same lock on the client row (`FOR SHARE` is enough) before inserting, or the lock protects only one side.
>
>    Add a test that issues an invoice between the guard's count and the write (inject a `countInvoicesForClient` that returns 0 and then issues one) and asserts the currency is unchanged.

- [ ] **Step 1: Write the failing test**

```typescript
it("counts real invoices now that the table exists", async () => {
  await issueInvoice(draftId);
  expect(await countInvoicesForClient(clientId)).toBe(1);
});

it("refuses a currency change once the client has been invoiced", async () => {
  await issueInvoice(draftId);
  await expect(
    updateClient(clientId, { currency: "EUR" }),
  ).rejects.toThrow(/already been invoiced/i );
});

it("still allows a change for a client with only drafts", async () => {
  // A draft is not money. Nothing has been issued.
  await draftInvoice({ engagementId, periodStart, periodEnd });
  await expect(updateClient(clientId, { currency: "EUR" })).resolves.toBeDefined();
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

```typescript
export async function countInvoicesForClient(clientId: string): Promise<number> {
  const db = getDatabase();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoiceTable)
    .where(and(
      eq(invoiceTable.clientId, clientId),
      // A draft is not money. Only issued invoices freeze
      // the currency.
      inArray(invoiceTable.status, ["issued", "paid", "void"]),
    ));
  return row?.count ?? 0;
}
```

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): make the currency freeze live

Project 1 wrote this seam returning 0 so the rule
existed and was tested before the table it guards.
Left as-is it would have been permanently inert."
```

---

# Phase D — Rendering and export

---

### Task 8: The printable invoice

**Files:**
- Create: `routes/dashboard/invoices.$invoiceId.print.tsx`, `components/invoices/invoice-document.tsx`
- Test: `components/invoices/__tests__/invoice-document.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows everything an invoice is expected to carry", () => {
  render(<InvoiceDocument invoice={issued} />, { wrapper });
  for (const required of [
    "INV-2026-0001", "ACME Ltd", "Issued", "Due", "Total",
  ]) {
    expect(screen.getByText(new RegExp(required, "i"))).toBeInTheDocument();
  }
});

it("shows amounts in the invoice's currency, not the workspace's", () => {
  render(<InvoiceDocument invoice={{ ...issued, currency: "EUR" }} />, { wrapper });
  expect(screen.getByText(/€/)).toBeInTheDocument();
  expect(screen.queryByText(/£/)).not.toBeInTheDocument();
});

it("prints the client's tax reference when set, and infers nothing when not", () => {
  // No tax is calculated. A reference is printed if it
  // exists; nothing is derived from it.
  render(<InvoiceDocument invoice={{ ...issued, client: { taxReference: "GB123456789" } }} />, { wrapper });
  expect(screen.getByText(/GB123456789/)).toBeInTheDocument();

  render(<InvoiceDocument invoice={issued} />, { wrapper });
  expect(screen.queryByText(/VAT|tax/i)).not.toBeInTheDocument();
});

it("states the rounding increment on a line that was rounded", () => {
  // Rounding is never silent (D13).
  render(<InvoiceDocument invoice={roundedInvoice} />, { wrapper });
  expect(screen.getByText(/rounded up to the nearest 15 minutes/i)).toBeInTheDocument();
});

it("marks a void invoice unmistakably", () => {
  render(<InvoiceDocument invoice={voided} />, { wrapper });
  expect(screen.getByText(/void/i)).toBeInTheDocument();
});

it("carries no application chrome", () => {
  // This page is printed. A nav bar in a PDF sent to a
  // client is the tell that this was not designed.
  render(<InvoiceDocument invoice={issued} />, { wrapper });
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

A `@media print` stylesheet: no chrome, no shadows, black on white, no reliance on background colours (browsers drop them by default). Real heading hierarchy.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(web): printable invoice document

Styled HTML the user prints or saves as PDF - no
Puppeteer, no Chromium in the image. Rounding is
stated on any line that was rounded."
```

---

### Task 9: List, builder, and CSV export

**Files:**
- Create: `routes/dashboard/invoices.tsx`, `invoices.$invoiceId.tsx`, `components/invoices/{invoice-builder,invoice-lines}.tsx`
- Create: `apps/api/src/invoices/controllers/export-invoice-csv.ts`
- Modify: `components/navigation/unified-navigation-config.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("warns that issuing is final before it happens", async () => {
  render(<InvoiceBuilder draft={draft} />, { wrapper });
  await userEvent.click(screen.getByRole("button", { name: /issue/i }));
  expect(screen.getByText(/cannot be edited or deleted once issued/i)).toBeInTheDocument();
});

it("offers void on an issued invoice, and delete on a draft", async () => { /* ... */ });

it("shows unbilled value before drafting", async () => { /* from Project 2 */ });

it("says there is nothing to bill rather than failing", async () => {
  render(<InvoiceBuilder draft={{ ...draft, lines: [] }} />, { wrapper });
  expect(screen.getByText(/nothing to invoice for this period/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /issue/i })).toBeDisabled();
});

it("exports lines as CSV with amounts in major units", async () => {
  // Minor units are an internal representation. A
  // spreadsheet column of 125000 meaning £1,250 is a
  // support ticket waiting to happen.
  const csv = await exportInvoiceCsv(invoiceId);
  expect(csv).toContain("1250.00");
  expect(csv).not.toContain("125000");
});

it("quotes CSV fields containing commas and quotes", async () => {
  // RFC 4180: wrap the field, and double each embedded
  // quote. For `Design, review and "handback"` that is
  // TWO quotes before handback and three at the end.
  // Verified against a reference encoder, not eyeballed —
  // an executor writing code to satisfy a wrong
  // expectation here produces CSV that breaks on import.
  const csv = await exportInvoiceCsv(invoiceWithAwkwardDescriptions);
  expect(csv).toContain('"Design, review and ""handback"""');
});
```

- [ ] **Step 2–4: Run, implement, commit**

Nav item declares `permissions: ["canViewClients"]` so it is absent for external roles.

---

### Task 9b: Seller identity, on a screen

Task 1 adds `workspaces.legal_name`, `billing_address`
and `tax_reference` — for EN 16931 and Ghana's E-VAT,
both of which require the seller's identity — and
**nothing lets anyone fill them in.**

The result would be a printable invoice whose supplier
block is empty: the most important thing on the page,
blank, on the one document that reaches the client.

**Files:**
- Modify: `apps/web/src/routes/dashboard/settings/workspace.tsx`
- Test: `apps/web/src/routes/dashboard/settings/__tests__/invoice-identity.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("collects legal name, address and tax reference", () => {
  render(<WorkspaceSettings />, { wrapper });
  expect(screen.getByLabelText(/legal name/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/billing address/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/tax|vat number/i)).toBeInTheDocument();
});

it("says these appear on every invoice", () => {
  // People fill in a settings field more carefully
  // when they know a client will read it.
  render(<WorkspaceSettings />, { wrapper });
  expect(screen.getByText(/shown on every invoice you issue/i)).toBeInTheDocument();
});

it("warns before issuing when they are blank", async () => {
  // Warn, never block: someone invoicing at 6pm on a
  // Friday should not be stopped by a settings page.
  render(<InvoiceBuilder draft={draft} />, { wrapper: withWorkspace({ legalName: null }) });
  expect(screen.getByText(/your business details are missing/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /issue/i })).toBeEnabled();
});

it("prints them on the document", () => {
  render(<InvoiceDocument invoice={issued} workspace={{ legalName: "Meridian Ltd", taxReference: "GHA-123" }} />, { wrapper });
  expect(screen.getByText("Meridian Ltd")).toBeInTheDocument();
  expect(screen.getByText(/GHA-123/)).toBeInTheDocument();
});

it("falls back to the workspace name when no legal name is set", () => {
  // Better than blank, and honest - it is what the
  // workspace is called.
  render(<InvoiceDocument invoice={issued} workspace={{ name: "Meridian", legalName: null }} />, { wrapper });
  expect(screen.getByText("Meridian")).toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): seller identity on the invoice

Task 1 added the columns for EN 16931 and Ghana
E-VAT and nothing could fill them, so every invoice
would have printed a blank supplier block - the most
important thing on the one document a client reads."
```

---

### Task 9c: What is outstanding

`due_at` exists and **nothing looks at it.** Before
this task, the only two mentions of "overdue" in the
whole program are comments explaining why the column
is there.

This is not dunning — D2 declined that and still
does. It is **a list**: who owes what, and how late.
For an agency it is the most-opened finance screen
there is, and without it an invoice passes its due
date and nobody finds out.

**Files:**
- Create: `apps/api/src/invoices/controllers/get-outstanding.ts`
- Create: `apps/web/src/components/invoices/outstanding-list.tsx`
- Test: `apps/api/src/invoices/__tests__/outstanding.integration.test.ts`

**Interfaces:**
- Produces: `GET /api/invoices/outstanding` → `{ clientId, clientName, currency, total, paid, balance, daysOverdue }[]`

- [ ] **Step 1: Write the failing test**

```typescript
it("lists issued invoices with a balance", async () => {
  const rows = await getOutstanding({ workspaceId });
  expect(rows.map((r) => r.invoiceId)).toContain(issuedId);
});

it("excludes drafts, paid and void", async () => {
  // A draft is not owed. A void invoice is not owed.
  const ids = (await getOutstanding({ workspaceId })).map((r) => r.invoiceId);
  for (const id of [draftId, paidId, voidId]) expect(ids).not.toContain(id);
});

it("includes a partly paid invoice, at its balance", async () => {
  // Project 14: settled is a sum. £400 outstanding on
  // a £1,000 invoice is a £400 problem, not a £1,000
  // one and not none.
  const row = (await getOutstanding({ workspaceId })).find((r) => r.invoiceId === partlyPaidId);
  expect(row.balance).toBe(40000);
});

it("counts days from the due date, not the issue date", async () => {
  const row = (await getOutstanding({ workspaceId })).find((r) => r.invoiceId === lateId);
  expect(row.daysOverdue).toBe(12);
});

it("reports not-yet-due as zero days, not negative", async () => {
  // An invoice due next week is outstanding but not
  // late, and a "-6 days overdue" is nonsense on a
  // screen.
  const row = (await getOutstanding({ workspaceId })).find((r) => r.invoiceId === futureId);
  expect(row.daysOverdue).toBe(0);
});

it("groups by currency and never sums across them", async () => {
  // D8: no conversion. A total mixing GHS and USD is
  // a number that means nothing.
  const rows = await getOutstanding({ workspaceId });
  const totals = totalsByCurrency(rows);
  expect(Object.keys(totals).sort()).toEqual(["GHS", "USD"]);
});

it("is scoped to the workspace", async () => { /* real Postgres */ });

it("refuses the whole view to a client role", async () => {
  // It is every other client's debt.
  const res = await app.request("/api/invoices/outstanding", {}, clientSession);
  expect([403, 404]).toContain(res.status);
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Implement, and put it where it is seen**

The list is its own view **and** a total on the
invoices page. A number nobody navigates to is a
number nobody reads.

- [ ] **Step 4: Write the web test**

```typescript
it("shows separate totals per currency", () => {
  render(<OutstandingList rows={mixed} />, { wrapper });
  expect(screen.getByText(/₵12,400\.00/)).toBeInTheDocument();
  expect(screen.getByText(/\$3,000\.00/)).toBeInTheDocument();
  expect(screen.queryByText(/15,400/)).not.toBeInTheDocument();
});

it("distinguishes late from merely unpaid", () => {
  render(<OutstandingList rows={[dueNextWeek, twelveDaysLate]} />, { wrapper });
  expect(screen.getByText(/12 days late/i)).toBeInTheDocument();
  expect(screen.getByText(/due in 6 days/i)).toBeInTheDocument();
});

it("says nothing is outstanding rather than showing an empty table", () => {
  render(<OutstandingList rows={[]} />, { wrapper });
  expect(screen.getByText(/everything is paid/i)).toBeInTheDocument();
});
```

- [ ] **Step 5: Run and commit**

```bash
git commit -m "feat: what is outstanding

due_at existed and nothing looked at it. Not dunning
- a list. Grouped by currency and never summed
across them, and 'late' is distinguished from
'unpaid but not yet due'."
```

---

### Task 10: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts`; web collects `e2e/*.spec.ts` it should not. **No new failures.** Re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

1. Track billable time on a T&M engagement across two people at different rates.
2. Draft an invoice grouped by person — the total matches hand arithmetic.
3. Set the engagement's increment to 15 minutes and redraft — **rounding appears per line, and the document says so**.
4. Issue. The number is `INV-2026-0001`.
5. Draft again for the same period — **nothing to bill**. The hour cannot be billed twice.
6. Try to edit the issued invoice — refused. Try to delete it — refused.
7. Void it with a reason. Draft again — **the time is back**.
8. Reissue — `INV-2026-0002`. The voided number is not reused.
9. Print preview: no nav, black on white, legible.
10. Try to change that client's currency — **refused**, now that the guard is live.
11. Draft on a fixed-fee engagement — one line for the agreed amount, **not the hours**.
12. Sign in as a `client` role — no Invoices nav item, `/api/invoices` refuses.

- [ ] **Step 3: Commit**

---

## Definition of done

1. Unbilled time becomes a draft, rounded per line, grouped as chosen.
2. Fixed-fee and retainer engagements draft the agreed amount instead of hours.
3. Issuing allocates a gapless number and stamps every covered entry, atomically — and a failure leaves the draft, the entries and the counter untouched.
4. **The same hour cannot appear on two invoices**, proven.
5. Issued invoices cannot be edited or deleted; voiding keeps the number and releases the time.
6. The invoice prints legibly and exports as CSV in major units.
7. A client's currency cannot change once invoiced — the guard is live, not inert.

## Known gaps at ship, stated deliberately

- **No expenses** (Project 11). Pass-through costs need a manual line until then.
- **Bills unapproved time** (Project 5). Correct for a freelancer, wrong for an agency billing a junior's hours.
- **No recurring generation** (D18). A monthly retainer does not invoice itself; someone presses a button. A missed scheduled run that silently stops billing is worse — and per D39 the schedulers this codebase *does* run are the proof, not the counter-example: one of them has been delivering nothing.
- **No sending** (D16). Download and send it yourself. `sent_at` records what the human says they did.
