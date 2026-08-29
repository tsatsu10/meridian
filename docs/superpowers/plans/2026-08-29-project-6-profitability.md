# Budgets, Profitability & Realization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compute what an agency actually needs to know — how much of a budget is gone, what the work earns, and how much billable value turns into invoices — from the rows Projects 1–3 created, and delete the six fabricated tables shaped like this project's output.

**Architecture:** Everything is derived. No metrics table, no rollup, no snapshot: a stored metric can disagree with the rows it came from, and when it does nobody can tell which is wrong. Four query modules, each a pure function over rows plus one thin controller, so every number is checkable by hand.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-6-profitability-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 1, 2, 3 and 5.** `engagements` (P1), `time_entries` with `bill_rate`/`cost_rate` (P2), `invoice_lines` (P3), `approval_state` (P5).
- **Nothing is stored.** Every figure is a query. If one becomes slow, add an index or a materialised view **with a refresh the user can see** — never a number written by something nobody is watching.
- **Money is integer minor units. Time is seconds.** Reuse `apps/api/src/lib/money.ts`.
- **Use stamped rates, never current ones.** A rate card change must not move last month's margin.
- **Unknown is never zero.** A margin of 0% and a margin nobody set cost rates for look identical and mean opposite things. Every figure returns `null` when it cannot be computed, and the UI says why.
- **Passing a budget warns; it never blocks.** Refusing to record work that genuinely happened produces false data, which is what this whole effort exists to remove.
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
| `apps/api/src/analytics/lib/budget-consumption.ts` | Per engagement type |
| `apps/api/src/analytics/lib/margin.ts` | bill − cost, stamped |
| `apps/api/src/analytics/lib/realization.ts` | invoiced ÷ billable value |
| `apps/api/src/analytics/lib/billable-value.ts` | **The shared denominator** |
| `apps/api/src/analytics/lib/booked-revenue.ts` | Signed work not yet delivered (spec §5b) |
| `apps/api/src/analytics/controllers/get-engagement-health.ts` | One engagement, all four |
| `apps/api/src/analytics/controllers/get-workspace-summary.ts` | Across clients |
| `apps/api/drizzle/manual/<next>_drop_fabricated_metrics.sql` | The six tables |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/database/schema-features.ts` | Remove six definitions |
| `apps/web/src/routes/dashboard/analytics.tsx` | Real numbers, per Project 0's decision |

---

### Task 1: The shared denominator

Realization and budget consumption both need "the value of billable work". If they compute it differently the two numbers disagree and neither can be defended.

**Files:**
- Create: `apps/api/src/analytics/lib/billable-value.ts`
- Test: `apps/api/src/analytics/lib/__tests__/billable-value.test.ts`

**Interfaces:**
- Produces: `billableValue(entries: TimeEntry[]): { seconds: number; amount: number | null }`

- [ ] **Step 1: Write the failing test**

```typescript
it("values entries at their stamped rate", () => {
  const v = billableValue([entry(3600, { billRate: 12500 }), entry(3600, { billRate: 20000 })]);
  expect(v.amount).toBe(32500);
});

it("excludes non-billable time", () => {
  expect(billableValue([entry(3600, { isBillable: false })]).amount).toBe(0);
});

it("excludes entries flagged for review", () => {
  // A timer left running overnight (Project 2) is not
  // billable value until a human says so.
  expect(billableValue([entry(50400, { needsReview: true })]).amount).toBe(0);
});

it("returns null rather than guessing when a rate is missing", () => {
  // An unrated billable hour has unknown value. Treating
  // it as zero understates; guessing a workspace default
  // invents money.
  expect(billableValue([entry(3600, { billRate: null })]).amount).toBeNull();
});

it("counts seconds even when value is unknown", () => {
  expect(billableValue([entry(3600, { billRate: null })]).seconds).toBe(3600);
});

it("does not round at all", () => {
  // Rounding belongs to the invoice line (D13). A
  // denominator that rounds would make realization
  // exceed 100% for free.
  expect(billableValue([entry(240), entry(240)]).seconds).toBe(480);
});

it("counts billable time whatever its approval state", () => {
  // Deliberate, and it needs saying because Project 5
  // makes unapproved time UNBILLABLE while leaving it
  // billABLE. Both are right: the work was billable,
  // and it has not been realized. A workspace with a
  // large unapproved backlog therefore reads a
  // genuinely depressed realization, which is the
  // truth rather than an artefact.
  const v = billableValue([
    entry(3600, { billRate: 10000, approvalState: "open" }),
    entry(3600, { billRate: 10000, approvalState: "approved" }),
  ]);
  expect(v.amount).toBe(20000);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Pure function. No database, no clock.

---

### Task 2: Budget consumption, per engagement type

**Files:**
- Create: `apps/api/src/analytics/lib/budget-consumption.ts`
- Test: `apps/api/src/analytics/lib/__tests__/budget-consumption.test.ts`

**Interfaces:**
- Produces: `budgetConsumption({ engagement, entries, invoiceLines, period }): { consumed: number | null; budget: number | null; unit: "seconds" | "amount"; ratio: number | null; basis: string }`

- [ ] **Step 1: Write the failing test**

```typescript
it("measures a retainer in seconds against the period", () => {
  const c = budgetConsumption({ engagement: retainer, entries: periodEntries, period });
  expect(c.unit).toBe("seconds");
  expect(c.budget).toBe(retainer.budgetSeconds);
});

it("measures a fixed fee by COST of hours, not by fee invoiced", () => {
  // The client's price is fixed, so "budget used" is what
  // the work has COST you. Reading it as "fee invoiced"
  // hides exactly the projects that are losing money.
  const c = budgetConsumption({
    engagement: fixedFee,           // budgetAmount 500000
    entries: [entry(3600, { costRate: 9000 }), entry(3600, { costRate: 9000 })],
  });
  expect(c.unit).toBe("amount");
  expect(c.consumed).toBe(18000);
  expect(c.basis).toMatch(/cost/i);
});

it("measures time and materials against a not-to-exceed cap", () => {
  const c = budgetConsumption({ engagement: tAndM, entries, invoiceLines });
  expect(c.consumed).toBe(billedPlusUnbilled);
});

it("returns a null ratio rather than 0% when there is no cap", () => {
  // T&M with no cap is not "0% consumed".
  const c = budgetConsumption({ engagement: { ...tAndM, budgetAmount: null }, entries });
  expect(c.ratio).toBeNull();
});

it("returns null consumption when cost rates are unset", () => {
  // Not zero. Nobody has said what the work costs.
  const c = budgetConsumption({
    engagement: fixedFee, entries: [entry(3600, { costRate: null })],
  });
  expect(c.consumed).toBeNull();
});

it("reports over 100% rather than capping it", () => {
  // Over budget is the single most important thing this
  // function says. Clamping hides it.
  const c = budgetConsumption({ engagement: retainer, entries: doubleThePeriod, period });
  expect(c.ratio).toBeGreaterThan(1);
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): budget consumption per engagement type

Fixed fee is measured by the COST of hours worked, not
by fee invoiced: the price is fixed, so the only
question is what the work is costing. Over 100% is
reported, never clamped."
```

---

### Task 3: Margin

**Files:**
- Create: `apps/api/src/analytics/lib/margin.ts`
- Test: `apps/api/src/analytics/lib/__tests__/margin.test.ts`

**Interfaces:**
- Produces: `margin(entries): { revenue: number | null; cost: number | null; margin: number | null; ratio: number | null }`

- [ ] **Step 1: Write the failing test**

```typescript
it("is bill minus cost at stamped rates", () => {
  const m = margin([entry(3600, { billRate: 12500, costRate: 9000 })]);
  expect(m.margin).toBe(3500);
  expect(m.ratio).toBeCloseTo(0.28, 2);
});

it("does not move when a rate card changes", async () => {
  // The reason rates are stamped (D6).
  const before = margin(await entriesFor(engagementId));
  await createRateCard({ workspaceId, billRate: 99999 });
  const after = margin(await entriesFor(engagementId));
  expect(after.margin).toBe(before.margin);
});

it("reports a negative margin rather than hiding it", () => {
  // A subcontractor billed at less than they cost is the
  // exact thing this function exists to surface.
  const m = margin([entry(3600, { billRate: 8000, costRate: 9000 })]);
  expect(m.margin).toBe(-1000);
});

it("returns null margin rather than 100% when no cost rates are set", () => {
  // Unavailable, not perfect.
  const m = margin([entry(3600, { billRate: 12500, costRate: null })]);
  expect(m.cost).toBeNull();
  expect(m.margin).toBeNull();
  expect(m.ratio).toBeNull();
});

it("counts non-billable time as cost with no revenue", () => {
  // An hour written off still cost you a person's day.
  const m = margin([entry(3600, { isBillable: false, costRate: 9000 })]);
  expect(m.revenue).toBe(0);
  expect(m.cost).toBe(9000);
  expect(m.margin).toBe(-9000);
});
```

> The last case is a judgment call and is deliberate:
> non-billable work is real cost. A margin that ignores it
> flatters every engagement where someone absorbed a
> problem.

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: Realization

**Files:**
- Create: `apps/api/src/analytics/lib/realization.ts`
- Test: `apps/api/src/analytics/lib/__tests__/realization.integration.test.ts`

**Interfaces:**
- Produces: `realization({ entries, invoiceLines }): { invoiced: number; billable: number | null; ratio: number | null }`

- [ ] **Step 1: Write the failing test**

```typescript
it("is invoiced over billable value", () => {
  const r = realization({ entries: [entry(3600, { billRate: 10000 })], invoiceLines: [line(10000)] });
  expect(r.ratio).toBe(1);
});

it("falls below 1 when hours are billed at a discount", () => {
  const r = realization({ entries: [entry(3600, { billRate: 10000 })], invoiceLines: [line(8000)] });
  expect(r.ratio).toBeCloseTo(0.8, 2);
});

it("falls below 1 when billable hours are never invoiced", () => {
  // The failure mode realization exists to catch: everyone
  // busy, the work is billable, and it never turns
  // into an invoice.
  const r = realization({
    entries: [entry(3600, { billRate: 10000 }), entry(3600, { billRate: 10000 })],
    invoiceLines: [line(10000)],
  });
  expect(r.ratio).toBeCloseTo(0.5, 2);
});

it("can exceed 1 when a fixed fee beats the hours", () => {
  // Not an error. A fixed-fee job finished early earns
  // more than its hours were worth, and clamping would
  // hide the most profitable work.
  const r = realization({ entries: [entry(3600, { billRate: 10000 })], invoiceLines: [line(50000)] });
  expect(r.ratio).toBe(5);
});

it("uses the same denominator as billableValue", () => {
  // One definition. Two would disagree, and neither
  // could be defended.
  const entries = [entry(3600, { billRate: 10000 }), entry(3600, { isBillable: false })];
  expect(realization({ entries, invoiceLines: [] }).billable)
    .toBe(billableValue(entries).amount);
});

it("returns null rather than a ratio when any rate is missing", () => { /* ... */ });

it("excludes voided invoices", async () => {
  // A voided invoice was not realized. Its time was
  // released back to be billed again (P3).
  await voidInvoice(invoiceId, { reason: "wrong period" });
  const r = await realizationFor(engagementId);
  expect(r.invoiced).toBe(0);
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): realization

Invoiced over billable value, sharing one denominator
with budget consumption so the two cannot disagree.
Not clamped: under 1 is unbilled work, over 1 is a
fixed fee that beat its hours."
```

---

### Task 5: Delete the six fabricated tables

**Files:**
- Create: `apps/api/drizzle/manual/<next>_drop_fabricated_metrics.sql`
- Modify: `apps/api/src/database/schema-features.ts`

> 🛑 **APPROVAL GATE.** Drops six tables. Show the row
> counts and a `pg_dump` path, then stop and wait for an
> explicit yes. (Every one held 0 rows when last checked;
> confirm that is still true rather than assuming.)

- [ ] **Step 1: Confirm they are still unconsumed**

```bash
cd apps/api
for t in project_financials project_revenue revenue_metrics roi_metrics financial_metrics customer_health; do
  echo "-- $t --"
  grep -rn "$t" src --include=*.ts | grep -v database/schema | grep -v test | head -3
done
```

Expected: nothing. **Grep the table-name string, not the Drizzle symbol** — 47 tables are re-exported under a second alias and a symbol search reports false zeros.

- [ ] **Step 2: Show counts, back up, and STOP**

- [ ] **Step 3: Drop them**

```sql
-- 0009_drop_fabricated_metrics.sql
--
-- Six tables shaped exactly like this project's output,
-- holding zero rows, touched by no code. They were
-- written as outputs of a billing system that did not
-- exist - you cannot compute a profit margin without
-- rates and billable hours.
--
-- Projects 1-3 built the inputs; this project computes
-- the outputs as queries. These are the last of the
-- schema-level fabrication.
--
-- Drops their Drizzle definitions in the same
-- commit: a definition left behind gets resurrected by
-- `export *.

DROP TABLE IF EXISTS roi_metrics;
DROP TABLE IF EXISTS revenue_metrics;
DROP TABLE IF EXISTS financial_metrics;
DROP TABLE IF EXISTS project_revenue;
DROP TABLE IF EXISTS project_financials;
DROP TABLE IF EXISTS customer_health;
```

Remove the six definitions from `schema-features.ts` in the same commit.

- [ ] **Step 4: Verify and run the guard**

```bash
cd apps/api && npm run typecheck && npx vitest run src/database/__tests__/schema-uniqueness.test.ts
```

- [ ] **Step 5: Commit**

```bash
git commit -m "chore(db): drop the six fabricated metrics tables

Zero rows, zero consumers, and shaped as outputs of a
billing system that did not exist. Projects 1-3 built
the inputs; this project computes the outputs as
queries over rows a user could check by hand."
```

---

### Task 6: Engagement health endpoint

**Files:**
- Create: `apps/api/src/analytics/controllers/get-engagement-health.ts`
- Test: `apps/api/src/analytics/__tests__/engagement-health.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("returns all four figures for an engagement", async () => { /* ... */ });

it("is scoped to the caller's workspace", async () => { /* real Postgres */ });

it("refuses every analytics endpoint to a client role", async () => {
  // Margin is what you earn from them. A client must
  // never see it.
  for (const path of [`/api/analytics/engagements/${engagementId}`, "/api/analytics/summary"]) {
    const res = await app.request(path, {}, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("hides cost and margin from a member", async () => {
  // Cost rate is payroll (P2). A member seeing margin
  // sees what their colleagues cost.
  const res = await app.request(`/api/analytics/engagements/${engagementId}`, {}, memberSession);
  const body = await res.text();
  expect(body).not.toContain("costRate");
  expect(body).not.toContain("margin");
});

it("says a figure is unavailable rather than zero", async () => {
  const health = await getEngagementHealth(noRatesEngagementId);
  expect(health.margin.ratio).toBeNull();
  expect(health.margin.reason).toMatch(/no cost rates/i);
});
```

- [ ] **Step 2–4: Run, implement, commit**

The `reason` field is the point: a null with no explanation becomes a bug report.

---

### Task 7: Web — engagement health and the analytics screen

**Files:**
- Create: `components/analytics/{engagement-health,margin-bar,realization-tile}.tsx`
- Modify: `routes/dashboard/analytics.tsx` (per Project 0's decision on this screen)

- [ ] **Step 1: Write the failing test**

```typescript
it("shows unavailable, never 0%", () => {
  render(<EngagementHealth health={noCostRates} />, { wrapper });
  expect(screen.getByText(/not available/i)).toBeInTheDocument();
  expect(screen.queryByText("0%")).not.toBeInTheDocument();
});

it("says why a figure is unavailable", () => {
  render(<EngagementHealth health={noCostRates} />, { wrapper });
  expect(screen.getByText(/no cost rates set/i)).toBeInTheDocument();
});

it("shows over-budget as over budget, not as full", () => {
  render(<EngagementHealth health={{ ...ok, budget: { ratio: 1.3 } }} />, { wrapper });
  expect(screen.getByText(/130%/)).toBeInTheDocument();
});

it("distinguishes realization from utilisation in words", () => {
  // They are confused constantly, and the confusion is
  // expensive.
  render(<RealizationTile ratio={0.62} />, { wrapper });
  expect(screen.getByText(/of your billable work was invoiced/i)).toBeInTheDocument();
});

it("renders no Math.random anywhere", () => {
  // This screen is where the fabricated 50% and the
  // random milestone health lived.
  const source = readFileSync(join(__dirname, "..", "..", "..", "routes/dashboard/analytics.tsx"), "utf8");
  expect(source).not.toContain("Math.random");
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7b: Things about to become a problem

The spec's §3.4 says budgets warn rather than block.
This is where the warning lives — and it covers one
more thing than budget.

**An engagement has an `ends_on` and nothing watches
it.** An agency working past the end of a signed
engagement is doing unpaid work, and finds out at
invoicing. That is precisely the silent money loss
this program exists to stop.

**Files:**
- Create: `apps/api/src/analytics/lib/attention.ts`
- Create: `apps/web/src/components/analytics/attention-list.tsx`
- Test: `apps/api/src/analytics/lib/__tests__/attention.integration.test.ts`

**Interfaces:**
- Produces: `needsAttention(workspaceId): { kind: string; engagementId: string; detail: string }[]`

- [ ] **Step 1: Write the failing test**

```typescript
it("flags an engagement past its end date with unbilled time on it", async () => {
  // The expensive one. Work is still happening under
  // an agreement that ended.
  const rows = await needsAttention(workspaceId);
  expect(rows).toContainEqual(expect.objectContaining({
    kind: "engagement_ended", engagementId: endedId,
  }));
});

it("flags one ending within the month", async () => {
  // Renewal is a conversation that takes weeks. A
  // warning on the day it expires is too late to be
  // a warning.
  expect(await kinds(workspaceId)).toContain("engagement_ending_soon");
});

it("does not flag an ended engagement with nothing unbilled", async () => {
  // Finished and settled is not a problem.
  expect(await kinds(workspaceId)).not.toContain("engagement_ended");
});

it("flags a retainer past its period budget", async () => { /* consumption > 1 */ });

it("flags a fixed fee whose cost has passed its price", async () => {
  // The moment a fixed-fee project starts losing
  // money, expressed as the thing it is.
  expect(await kinds(workspaceId)).toContain("fixed_fee_over_cost");
});

it("flags a billable project with no engagement", async () => {
  // Project 1 made engagement_id nullable so internal
  // work could exist, and named this as the cost:
  // a client project left unattached is unbillable
  // and nobody notices. This is where it is noticed.
  expect(await kinds(workspaceId)).toContain("project_without_engagement");
});

it("says nothing when a figure is unavailable", async () => {
  // No cost rates means no margin, which means no
  // judgement - not a warning built on a null.
  expect(await needsAttention(noRatesWorkspaceId)).toEqual([]);
});

it("blocks nothing", async () => {
  // Warnings, always. Refusing to record work that
  // happened produces false data.
  await expect(logTime({ projectId: endedEngagementProject, durationSeconds: 3600 }))
    .resolves.toBeDefined();
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): things about to become a problem

An engagement's ends_on was stored and never watched,
so an agency working past a signed agreement found
out at invoicing. Also catches the billable project
with no engagement - the cost Project 1 named when
it made engagement_id nullable, now actually
noticed."
```

---

### Task 7c: Booked revenue — two lines, never one

Spec §5b. Everything above looks backwards; this is the only thing in Project 6 that looks forward, and it is arithmetic on signed contracts rather than a forecast.

**Files:**
- Create: `apps/api/src/analytics/lib/booked-revenue.ts`
- Test: `apps/api/src/analytics/lib/__tests__/booked-revenue.test.ts`
- Modify: `apps/api/src/analytics/controllers/get-workspace-summary.ts`
- Modify: `apps/web/src/routes/dashboard/analytics.tsx`

**Interfaces:**
- Consumes: `derivePeriods(engagement, asOf)` from Project 3 (D18); `billableValue` from Task 1 is **not** used — booked revenue is contract value, not worked value.
- Produces:

```typescript
export type BookedRevenue = {
  recurring: { amount: number | null; through: string | null; openEnded: number };
  project:   { amount: number | null; unpriced: number };
};

export function bookedRevenue(
  engagements: Engagement[],
  proposals: AcceptedProposal[],
  invoicedByEngagement: Map<string, number>,
  asOf: Date,
): BookedRevenue;
```

- [ ] **Step 1: Write the failing test**

```typescript
const asOf = new Date("2026-03-15T00:00:00Z");

it("counts a retainer's remaining periods, not its whole life", () => {
  // Monthly retainer at GHS 500.00, ends 2026-06-30.
  // Remaining after 15 March: Apr, May, Jun = 3.
  // March is the CURRENT period and is already being
  // earned, so it is not 'booked' future revenue.
  const r = bookedRevenue(
    [retainer({ periodAmount: 50000, cadence: "monthly", endsOn: "2026-06-30" })],
    [], new Map(), asOf,
  );
  expect(r.recurring.amount).toBe(150000);
  expect(r.recurring.through).toBe("2026-06-30");
});

it("does not extrapolate an open-ended retainer", () => {
  // Spec §5b: an open-ended retainer is not infinite
  // revenue. It contributes zero and is COUNTED, so the
  // screen can say the total excludes it.
  const r = bookedRevenue(
    [retainer({ periodAmount: 50000, cadence: "monthly", endsOn: null })],
    [], new Map(), asOf,
  );
  expect(r.recurring.amount).toBe(0);
  expect(r.recurring.openEnded).toBe(1);
});

it("counts a fixed fee net of what is already invoiced", () => {
  const e = fixedFee({ id: "eng-1", budgetAmount: 800000 });
  const r = bookedRevenue([e], [], new Map([["eng-1", 300000]]), asOf);
  expect(r.project.amount).toBe(500000);
});

it("never lets an over-invoiced engagement go negative", () => {
  // Invoicing more than the fee is a commercial event
  // (a change order nobody recorded). Booked work
  // remaining is zero, not minus.
  const e = fixedFee({ id: "eng-1", budgetAmount: 800000 });
  const r = bookedRevenue([e], [], new Map([["eng-1", 900000]]), asOf);
  expect(r.project.amount).toBe(0);
});

it("counts an accepted proposal that has no engagement yet", () => {
  const r = bookedRevenue([], [acceptedProposal({ amount: 250000 })], new Map(), asOf);
  expect(r.project.amount).toBe(250000);
});

it("does not double-count a proposal already converted to an engagement", () => {
  // Project 12 copies accepted terms ONTO the engagement
  // (D23). If both are counted the number is exactly
  // twice the truth, which is the single most likely
  // defect in this function.
  const e = fixedFee({ id: "eng-1", budgetAmount: 250000, proposalId: "prop-1" });
  const r = bookedRevenue([e], [acceptedProposal({ id: "prop-1", amount: 250000 })], new Map(), asOf);
  expect(r.project.amount).toBe(250000);
});

it("returns null rather than a partial total when an engagement has no price", () => {
  // §5a's rule. A booked total that silently omits an
  // unpriced engagement is worse than no total.
  const r = bookedRevenue(
    [fixedFee({ id: "eng-1", budgetAmount: null })],
    [], new Map(), asOf,
  );
  expect(r.project.amount).toBeNull();
  expect(r.project.unpriced).toBe(1);
});

it("keeps recurring and project revenue apart", () => {
  const r = bookedRevenue(
    [retainer({ periodAmount: 50000, cadence: "monthly", endsOn: "2026-06-30" }),
     fixedFee({ id: "eng-2", budgetAmount: 800000 })],
    [], new Map(), asOf,
  );
  expect(r.recurring.amount).toBe(150000);
  expect(r.project.amount).toBe(800000);
  // There is deliberately no `total` field. Spec §5b:
  // a blended number invites a hiring decision it
  // cannot support.
  expect(r).not.toHaveProperty("total");
});

it("excludes a T&M engagement entirely", () => {
  // T&M is not booked. Nobody agreed an amount; the
  // not-to-exceed cap is a ceiling, not a commitment.
  const r = bookedRevenue([timeAndMaterials({ budgetAmount: 900000 })], [], new Map(), asOf);
  expect(r.project.amount).toBe(0);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test -w apps/api -- booked-revenue`
Expected: FAIL — `booked-revenue.ts` does not exist.

- [ ] **Step 3: Implement**

Pure function, no database. It takes rows and a clock value; the controller does the querying. Remaining retainer periods come from `derivePeriods` (D18) — do not compute month arithmetic here, or this function and the invoice generator will disagree about what March means (D19: the workspace timezone decides).

- [ ] **Step 4: Run to verify it passes**

Run: `npm run test -w apps/api -- booked-revenue`
Expected: PASS, 9 tests.

- [ ] **Step 5: Surface it, with the labels the spec requires**

In `get-workspace-summary.ts`, return `bookedRevenue` alongside the backward-looking figures. On the analytics screen render **two labelled lines** — "Booked recurring" and "Booked project work" — and, where `openEnded > 0` or `unpriced > 0`, the sentence that says what the number leaves out: *"Excludes 2 open-ended retainers"*, *"1 engagement has no agreed amount"*. A `null` amount reads **not available** with its reason, per §5a. Never render a combined total.

Guard it with the same permission as margin (Task 7): booked revenue is commercial information, and a member does not see it.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/analytics/lib/booked-revenue.ts apps/api/src/analytics/lib/__tests__/booked-revenue.test.ts apps/api/src/analytics/controllers/get-workspace-summary.ts apps/web/src/routes/dashboard/analytics.tsx
git commit -m "feat(analytics): booked recurring and project revenue, as two lines"
```

---

### Task 8: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. A T&M engagement with two people at different bill and cost rates — margin matches hand arithmetic.
2. Invoice half the billable value — **realization reads 50%**.
3. A fixed-fee engagement: log hours worth more than the fee — **budget consumption exceeds 100% and is shown as over**.
4. A workspace with no cost rates — margin says **not available**, with a reason. Not 0%.
5. Change a rate card — **last month's margin does not move.**
6. Void an invoice — realization falls.
7. Sign in as a member — no cost, no margin. As a `client` role — no analytics at all.

- [ ] **Step 3: Commit**

---

## Definition of done

1. Budget consumption is correct per engagement type, including fixed fee measured by cost.
2. Margin uses stamped rates and is negative when it should be.
3. Realization shares one denominator with budget consumption.
4. Nothing is stored; every number is a query.
5. The six fabricated tables and their definitions are gone.
6. Unknown renders as unavailable with a reason, never as zero.
7. Cost and margin are invisible to members and to external roles.
8. Booked recurring and booked project revenue render as two separate lines, with no combined total, and say what they exclude.
