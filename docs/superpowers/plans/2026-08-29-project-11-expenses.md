# Expenses & Pass-Through Costs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a cost you paid on a client's behalf reach their invoice with its receipt attached and its margin visible — and never reach two invoices.

**Architecture:** An expense is a time entry that cost money: same owner (a project), same billable flag, same cost-and-charge pair, same `invoice_id` stamp, same approval setting. Project 3's issuing transaction gains a second thing to stamp; Project 6's margin gains a second source of cost. Nothing converts a currency.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-11-expenses-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 1, 2, 3, 4, 5 and 6.** `engagements` (P1), the billable/cost/charge pattern (P2), the issuing transaction (P3), `attachments` (P4), `requires_time_approval` (P5), margin (P6).
- **Money is integer minor units.** Reuse `apps/api/src/lib/money.ts`.
- **The stored charge is the truth.** Markup is a convenience at entry; changing a default must never alter what a past expense charged — the same rule as stamped rates (D6).
- **Nothing converts a currency.** An expense is recorded in the client's currency (D8). `original_amount` / `original_currency` are a printed note, never computed from.
- **An expense cannot be billed twice.** Issuing stamps it in the same transaction as the lines, and inside that transaction **every write goes through `tx`, never `getDatabase()`**.
- **A non-billable expense still reaches margin.** An absorbed cost is exactly what margin exists to reveal.
- **Reuse Project 5's approval setting.** Do not add a second switch — two independent approval toggles is how a workspace ends up half-governed. **This means changing Project 5**, in two places, and neither is optional:
  - `assertEditable(entry: TimeEntry)` is typed to a time entry. Widen it to `assertEditable(row: { approvalState: string })` — an expense is not a `TimeEntry` and must not be cast into one.
  - `submitWeek` stamps entries in the window and **knows nothing about expenses**. It must stamp expenses by `incurred_on` in the same window, in the same transaction. Otherwise a workspace requiring approval approves its hours and bills its costs unreviewed — which is worse than not having the setting.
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
| `apps/api/drizzle/manual/<next>_expenses.sql` | The table, the receipt link |
| `apps/api/src/expenses/index.ts` + `controllers/*` | CRUD |
| `apps/api/src/expenses/lib/resolve-charge.ts` | Cost + markup → charge |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/invoices/lib/build-lines.ts` | Propose expense lines |
| `apps/api/src/invoices/controllers/issue-invoice.ts` | **Stamp expenses too** |
| `apps/api/src/invoices/controllers/void-invoice.ts` | Release expenses too |
| `apps/api/src/analytics/lib/margin.ts` | Count expense cost |
| `apps/api/src/timesheets/lib/assert-editable.ts` | Guard expenses too |

---

### Task 1: The table

**Files:**
- Create: `apps/api/drizzle/manual/<next>_expenses.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/expenses-schema.integration.test.ts`

**Interfaces:**
- Produces: `expenseTable`; `attachments.expense_id`

- [ ] **Step 1: Write the failing test**

```typescript
it("requires a project", async () => {
  // The billing link, exactly as for a time entry.
  const db = getDatabase();
  await expect(
    db.insert(expenseTable).values({ description: "Stock photo", costAmount: 4900 } as never),
  ).rejects.toThrow();
});

it("defaults is_billable to false", async () => {
  // Fail closed. An expense written by code that
  // forgot the flag must not silently become
  // the client's problem.
  const db = getDatabase();
  const [e] = await db.insert(expenseTable).values({
    workspaceId, projectId, description: "Coffee", costAmount: 500, incurredOn: new Date(),
  }).returning();
  expect(e.isBillable).toBe(false);
});

it("keeps cost and charge as separate numbers", async () => {
  const db = getDatabase();
  const [e] = await db.insert(expenseTable).values({
    workspaceId, projectId, description: "Print run",
    costAmount: 50000, chargeAmount: 57500, isBillable: true, incurredOn: new Date(),
  }).returning();
  expect(e.costAmount).toBe(50000);
  expect(e.chargeAmount).toBe(57500);
});

it("links a receipt through attachments", async () => {
  const db = getDatabase();
  await db.insert(attachmentTable).values({
    workspaceId, expenseId: expense.id, fileName: "receipt.pdf",
    fileSize: 1, fileType: "application/pdf", fileUrl: "/x", uploadedBy: userId,
  });
  const rows = await receiptsFor(expense.id);
  expect(rows).toHaveLength(1);
});

it("refuses an expense on another workspace's project", async () => { /* FK + scope */ });
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0015_expenses.sql
--
-- An expense is a time entry that cost money:
-- same owner (a project), billable or not, carrying
-- both what it cost you AND what the client pays,
-- and stamped with an invoice_id when billed. The
-- same shape means the same invariants apply.
--
-- Money is integer minor units, in the CLIENT'S
-- currency (D8). Nothing here converts anything.
-- Idempotent.

CREATE TABLE IF NOT EXISTS expenses (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  description   text NOT NULL,
  category      text,
  incurred_on   timestamptz NOT NULL,

  -- What left your account.
  cost_amount   integer NOT NULL,
  -- What the client is billed. NULL when not billable.
  -- The STORED charge is the truth: changing a
  -- default markup in March must not rewrite what
  -- January billed.
  charge_amount integer,
  -- Convenience at entry only, never recomputed.
  markup_basis_points integer,

  -- Fail closed.
  is_billable   boolean NOT NULL DEFAULT false,

  -- A printed note beside the receipt, for an expense
  -- paid in another currency. NEVER computed from:
  -- D8 fixed currency per client with no conversion,
  -- and inventing an FX rate is inventing money.
  original_amount   integer,
  original_currency text,

  -- Same shape as time_entries. Project 3 stamps it.
  invoice_id    text REFERENCES invoices(id) ON DELETE SET NULL,
  billed_at     timestamptz,

  -- Project 5's workflow, reusing its setting.
  approval_state text NOT NULL DEFAULT 'open',
  locked_at      timestamptz,

  created_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_project    ON expenses (project_id);
CREATE INDEX IF NOT EXISTS idx_expenses_unbilled   ON expenses (project_id, is_billable, invoice_id);
CREATE INDEX IF NOT EXISTS idx_expenses_incurred   ON expenses (workspace_id, incurred_on);

-- The receipt. attachments already carries task_id,
-- comment_id, project_id and workspace_id, and has a
-- working upload path.
--
-- A receipt is what makes a rebilled cost defensible
-- to the client who asks and to a tax audit later.
-- Missing one is warned about loudly and never
-- refused: refusing would push the expense out of
-- the system entirely, which is worse.
ALTER TABLE attachments
  ADD COLUMN IF NOT EXISTS expense_id text REFERENCES expenses(id) ON DELETE CASCADE;

-- Default markup, on the ENGAGEMENT. A markup may
-- only be charged where the contract says so;
-- otherwise expenses are rebilled at cost. The
-- engagement is where contract terms live (Project 1),
-- and one client can hold two engagements on
-- different terms.
--
-- NULL means no markup: the safe reading of a
-- contract that is silent.
ALTER TABLE engagements
  ADD COLUMN IF NOT EXISTS default_markup_basis_points integer;

CREATE INDEX IF NOT EXISTS idx_attachments_expense ON attachments (expense_id);
```

- [ ] **Step 4: Apply, run, commit**

---

### Task 2: Charge from cost and markup

**Files:**
- Create: `apps/api/src/expenses/lib/resolve-charge.ts`
- Test: `apps/api/src/expenses/lib/__tests__/resolve-charge.test.ts`

**Interfaces:**
- Produces: `resolveCharge({ costAmount, markupBasisPoints }): number`

- [ ] **Step 1: Write the failing test**

```typescript
it("applies a markup in basis points", () => {
  expect(resolveCharge({ costAmount: 50000, markupBasisPoints: 1500 })).toBe(57500);
});

it("returns the cost when there is no markup", () => {
  expect(resolveCharge({ costAmount: 50000, markupBasisPoints: 0 })).toBe(50000);
  expect(resolveCharge({ costAmount: 50000, markupBasisPoints: null })).toBe(50000);
});

it("rounds to whole minor units, never fractions of a penny", () => {
  expect(resolveCharge({ costAmount: 333, markupBasisPoints: 1500 })).toBe(383);
});

it("is a convenience, not a stored relationship", async () => {
  // The stored charge is the truth. Changing a
  // default markup must not move a past expense -
  // the same rule as stamped rates (D6).
  const e = await createExpense({ costAmount: 50000, markupBasisPoints: 1500 });
  await setEngagementDefaultMarkup(engagementId, 3000);
  expect((await getExpense(e.id)).chargeAmount).toBe(57500);
});

it("takes its default markup from the engagement", async () => {
  // A markup may only be charged if the contract
  // says so - otherwise expenses are rebilled at
  // cost. The engagement IS the contract terms
  // (Project 1), so that is where the default
  // belongs, not on the workspace: one client can
  // hold two engagements on different terms.
  await setEngagementDefaultMarkup(engagementId, 500);
  const e = await createExpense({ projectId, costAmount: 50000, isBillable: true });
  expect(e.chargeAmount).toBe(52500);
});

it("defaults to no markup when the engagement says nothing", async () => {
  // Billed at cost. The safe reading of a contract
  // that is silent.
  const e = await createExpense({ projectId: noMarkupProjectId, costAmount: 50000, isBillable: true });
  expect(e.chargeAmount).toBe(50000);
});

it("lets the charge be set directly, overriding any markup", () => {
  // An agency that agreed a fixed recharge does not
  // want it recomputed.
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 3: CRUD, receipts and approval

**Files:**
- Create: `apps/api/src/expenses/index.ts`, `controllers/{create,list,update,delete}-expense.ts`
- Modify: `apps/api/src/timesheets/lib/assert-editable.ts`
- Test: `apps/api/src/expenses/__tests__/expenses.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("records an expense against a project", async () => { /* 201 */ });

it("cannot mark an internal project's expense billable", async () => {
  // No client to bill. The same rule as time (P2).
  await expect(
    createExpense({ projectId: internalProjectId, costAmount: 500, isBillable: true }),
  ).rejects.toThrow(/no engagement/i);
});

it("warns when a billable expense has no receipt", async () => {
  // A pass-through cost without one is not
  // defensible to the client who asks, or to an
  // accountant later. A warning, never a refusal.
  const e = await createExpense({ projectId, costAmount: 50000, isBillable: true });
  expect(e.warnings).toContainEqual(expect.objectContaining({ reason: "no_receipt" }));
});

it("locks an approved expense, through every write path", async () => {
  // Reuses assertEditable from Project 5 rather than
  // a second lock. Two locks drift.
  const approved = await createApprovedExpense();
  await expect(updateExpense(approved.id, { description: "x" })).rejects.toThrow();
  await expect(deleteExpense(approved.id)).rejects.toThrow();
});

it("refuses expenses to a client role", async () => {
  for (const [method, path] of [["GET", "/api/expenses"], ["POST", "/api/expenses"]]) {
    const res = await app.request(path, { method }, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("records a foreign amount as a note, and converts nothing", async () => {
  const e = await createExpense({
    projectId, costAmount: 40000, originalAmount: 50000, originalCurrency: "USD",
  });
  expect(e.costAmount).toBe(40000);      // as entered, in the client's currency
  expect(e.originalAmount).toBe(50000);  // a note
  expect(e).not.toHaveProperty("exchangeRate");
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: On the invoice — **the invariant gains a second source**

**Files:**
- Modify: `apps/api/src/invoices/lib/build-lines.ts`, `controllers/{issue,void}-invoice.ts`
- Test: `apps/api/src/invoices/__tests__/expense-lines.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("proposes a line per billable unbilled expense", async () => {
  const lines = buildLines({ engagement: tAndM, entries: [], expenses: [printRun], groupBy: "person" });
  expect(lines[0].description).toContain("Print run");
  expect(lines[0].amount).toBe(57500);        // charge, not cost
  expect(lines[0].unit).toBe("fixed");
});

it("uses the charge, never the cost", async () => { /* 57500, not 50000 */ });

it("excludes non-billable and already-billed expenses", async () => { /* ... */ });

it("bills expenses on a fixed-fee engagement", async () => {
  // Unlike hours. A fixed fee covers the work; a
  // pass-through cost is not the work, and an agency
  // that absorbs client print costs by accident
  // learns it a quarter later.
  const lines = buildLines({ engagement: fixedFee, entries, expenses: [printRun] });
  expect(lines.some((l) => l.description.includes("Print run"))).toBe(true);
});

it("cannot bill the same expense twice", async () => {
  // The invariant, now with a second source. A cost
  // billed twice is worse than an hour: it is
  // someone else's invoice, attached.
  await issueInvoice(draftId);
  const second = await draftInvoice({ engagementId, periodStart, periodEnd });
  expect(second.lines.filter((l) => l.description.includes("Print run"))).toEqual([]);
});

it("stamps expenses in the same transaction as the lines", async () => {
  vi.spyOn(expenseRepo, "stampInvoice").mockRejectedValueOnce(new Error("boom"));
  await expect(issueInvoice(draftId)).rejects.toThrow();

  expect((await getInvoice(draftId)).status).toBe("draft");
  expect((await expensesFor(engagementId)).every((e) => e.invoiceId === null)).toBe(true);
  // And no time was stamped either.
  expect((await entriesFor(draftId)).every((e) => e.invoiceId === null)).toBe(true);
});

it("releases expenses when an invoice is voided", async () => {
  const inv = await issueInvoice(draftId);
  await voidInvoice(inv.id, { reason: "wrong period" });
  expect((await expensesFor(engagementId)).every((e) => e.invoiceId === null)).toBe(true);
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): expenses on invoices

The double-billing invariant gains a second source:
issuing stamps time AND expenses in one transaction,
and voiding releases both. A cost billed twice is
worse than an hour - it is someone else's invoice,
attached."
```

---

### Task 5: In margin

**Files:**
- Modify: `apps/api/src/analytics/lib/margin.ts`
- Test: `apps/api/src/analytics/lib/__tests__/margin.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

```typescript
it("counts a billable expense's cost and charge", () => {
  const m = margin({ entries: [], expenses: [{ costAmount: 50000, chargeAmount: 57500, isBillable: true }] });
  expect(m.revenue).toBe(57500);
  expect(m.cost).toBe(50000);
  expect(m.margin).toBe(7500);
});

it("counts a non-billable expense as pure cost", () => {
  // An absorbed cost is exactly what margin exists
  // to reveal.
  const m = margin({ entries: [], expenses: [{ costAmount: 50000, isBillable: false }] });
  expect(m.revenue).toBe(0);
  expect(m.cost).toBe(50000);
  expect(m.margin).toBe(-50000);
});

it("counts expenses toward a fixed fee's consumption", () => {
  // Budget consumption on a fixed fee is the COST of
  // delivering it (P6), and a print run is cost.
  const c = budgetConsumption({ engagement: fixedFee, entries: [], expenses: [printRun] });
  expect(c.consumed).toBe(50000);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6: Web

**Files:**
- Create: `routes/dashboard/expenses.tsx`, `components/expenses/{expense-form,expense-list,receipt-drop}.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows cost and charge as two fields", () => {
  render(<ExpenseForm projectId="p1" />, { wrapper });
  expect(screen.getByLabelText(/what it cost/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/what the client pays/i)).toBeInTheDocument();
});

it("fills the charge from a markup, and lets it be overridden", async () => {
  await userEvent.type(screen.getByLabelText(/what it cost/i), "500.00");
  expect(screen.getByLabelText(/what the client pays/i)).toHaveValue("575.00");

  await userEvent.clear(screen.getByLabelText(/what the client pays/i));
  await userEvent.type(screen.getByLabelText(/what the client pays/i), "600.00");
  expect(JSON.parse(mockFetch.mock.calls[0][1].body).chargeAmount).toBe(60000);
});

it("submits money as minor units", async () => { /* 57500 */});

it("says the client's currency, and offers no conversion", () => {
  // The rule will feel like a limitation and be
  // worked around by typing a foreign amount as if
  // it were local. Saying which currency is asked
  // for is what makes that visible.
  render(<ExpenseForm projectId="p1" />, { wrapper: withClient({ currency: "GBP" }) });
  expect(screen.getByText(/amounts in GBP/i)).toBeInTheDocument();
  expect(screen.queryByLabelText(/exchange rate/i)).not.toBeInTheDocument();
});

it("warns about a billable expense with no receipt, without blocking", async () => {
  await fillAndSubmit({ cost: "500.00", billable: true });
  expect(screen.getByText(/no receipt attached/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. Record a £500 print run with 15% markup — charge fills at £575, and is overridable.
2. Attach a receipt. Record a second billable expense **without** one — warned, not blocked.
3. Draft an invoice — both appear as lines at their **charge**.
4. Issue. Draft again — **neither reappears.**
5. Void — **both come back.**
6. Record a non-billable £200 cost. It never reaches an invoice, and **margin falls by £200.**
7. Record an expense paid in USD — you enter the client-currency amount, and there is **no rate field anywhere.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. An expense belongs to a project, carries cost and charge, and can hold a receipt.
2. Billable expenses reach the invoice at their charge; non-billable ones reach only margin.
3. **No expense is billed twice**, proven — and a failed stamp leaves the draft, the time and the expenses untouched.
4. Voiding releases expenses as it does time.
5. Changing a default markup moves nothing already recorded.
6. Nothing anywhere converts a currency.
