# Project 6 — Budgets, Profitability & Realization — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 6
**Status:** Approved design, pending implementation plan

---

## 1. Why

Meridian already contains six tables shaped exactly
like this project's output — `project_financials`,
`project_revenue`, `revenue_metrics`, `roi_metrics`,
`financial_metrics`, `customer_health`. All hold **zero
rows** and **no code touches any of them.**

They were written as *outputs of a billing system that
did not exist*. You cannot compute a profit margin
without rates and billable hours.

**Projects 1–3 built the inputs. This project computes
the outputs — and deletes those six tables**, which is
the last of the schema-level fabrication.

## 2. Everything here is derived. Nothing is stored.

Budget consumption, margin, realization and burn are
**queries over `time_entries`, `invoice_lines` and
`engagements`**. There is no metrics table, no nightly
rollup, no snapshot.

Two reasons, and the second is the real one:

1. There is no job runner (D18), so a rollup would go
   stale silently.
2. **A stored metric can disagree with the rows it came
   from**, and when it does, nobody can tell which is
   wrong. That is precisely how the six dead tables
   would have failed if anything had ever written to
   them.

If a query becomes too slow, the answer is an index or
a materialised view **with an explicit refresh the user
can see** — not a number written at midnight by
something nobody is watching.

---

## 3. The four numbers

### 3.1 Budget consumption

*How much of this engagement is used?*

| Type | Consumed | Against |
|---|---|---|
| `retainer` | billable seconds in the period | `budget_seconds` |
| `fixed_fee` | **cost of hours worked** | `budget_amount` |
| `time_and_materials` | billed + unbilled value | `budget_amount` (a not-to-exceed cap, if set) |

**Fixed fee is the one that surprises people.** The
client's price is fixed, so "budget used" is not what
they owe — it is **what the work has cost you**. An
agency that reads 40% on a fixed-fee project meaning
"40% of the fee invoiced" learns nothing; the same
number meaning "40% of the fee consumed in labour"
is the whole game.

### 3.2 Margin

`bill_rate − cost_rate`, per entry, stamped at write
time (D6) — so margin is **historically accurate** and
does not move when a rate card changes.

Reported per engagement, client, project and person.

**This is why `cost_rate` exists.** An agency running
subcontractors can be fully booked and losing money,
and without cost rates nothing in the product can say
so.

### 3.3 Realization (D21)

`invoiced value ÷ value of billable hours`.

Distinct from utilisation (Project 7) and from margin,
and the one most often missing: **high utilisation with
poor realization still produces cash-flow failure.**
Everyone is busy, the work is billable, and it never
turns into an invoice.

It is also the only number that reveals what D13's
rounding and your write-offs actually cost — a line
rounded down, a discount applied at invoice time, and
hours that quietly never got billed all show up here
and nowhere else.

### 3.4 Burn and warning

For retainers: consumed against the period, with the
period derived (D18).

**Warning, not blocking.** Passing a budget is a fact to
surface, never a reason to refuse a time entry.
Refusing to record work that genuinely happened
produces false data, and the product's whole purpose is
to stop that.

---

## 4. What replaces the fabricated tables

Delete `project_financials`, `project_revenue`,
`revenue_metrics`, `roi_metrics`, `financial_metrics`,
`customer_health`, and their `schema-features.ts`
definitions, in the same commit as the queries that
supersede them.

**Do not revive their shapes.** They were designed
speculatively, with no write path and no source data.
Model these queries against the rows that now exist.

## 5. The analytics screens

The existing analytics surface is where `Math.random()`
milestone health and the fabricated 50% lived. Project 0
decides its fate; **this project supplies the first real
numbers it could show.**

Where a figure cannot be computed — no cost rates set,
no invoices yet — the screen says so. **It never shows
zero for unknown.** A margin of 0% and a margin nobody
has entered rates for look identical and mean opposite
things.

## 5a. UX — unavailable is not zero

Every screen in this project shows a number that
someone will make a decision on, and the whole
design problem is the numbers that **cannot be
computed**.

**Unknown never renders as zero.** A margin of 0%
and a margin nobody has set cost rates for look
identical and mean opposite things. Unknown reads
"not available".

**And it says why, in the place it would have
been.** "No cost rates set" is a sentence a user can
act on; a dash is a bug report.

**Negative margin is shown plainly** — not in
parentheses, not softened, not omitted from a chart
because it breaks the axis. It is the single most
important thing this project can tell someone.

**Over budget is shown as over.** 130% reads 130%,
never a bar clamped at full.

**Realization and utilisation are labelled in
words, never as ratios alone.** They are confused
constantly and the confusion is expensive: one is
"how much of what we sold got invoiced", the other
"how much of what we pay for is sold".

**Cost and margin are absent for anyone who cannot
manage clients**, at the component level — not
hidden by CSS, not fetched and then not rendered.

## 6. Out of scope

Forecasting and pipeline-weighted revenue (needs
Project 12's proposals plus a CRM). Cash-flow
projection (needs payments; D2 says Meridian is not the
record of money received). Per-person profitability as
a performance measure — the numbers support it and
using them that way is a management choice, not a
feature.

## 7. Done means

1. Budget consumption is correct **per engagement
   type**, including the fixed-fee cost interpretation.
2. Margin uses stamped rates and does not move when a
   rate card changes.
3. Realization is reported and is distinguishable from
   utilisation.
4. Nothing is stored; every number is derived from rows
   a user could check by hand.
5. The six fabricated tables are gone.
6. Unknown is never rendered as zero.

## 8. Risks

- **The fixed-fee interpretation is easy to get wrong**
  and wrong in an expensive direction: reading it as
  "invoiced against fee" hides exactly the projects that
  are losing money.
- **Realization needs a denominator everyone agrees
  on.** Billable value at *stamped* rates, not current
  ones, and not including non-billable time. Stated once,
  in one function.
- **Cost rates are optional in Project 2**, so margin is
  unavailable for workspaces that never set them. That
  must read as *unavailable*, not as 100%.
