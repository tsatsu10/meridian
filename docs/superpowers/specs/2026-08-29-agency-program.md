# Meridian → Agency & Freelancer Platform — Program Plan

**Date:** 2026-08-29
**Status:** Sequencing agreed; per-project specs to follow
**Supersedes as top-level scope:** `2026-08-29-real-task-page-design.md`, which
becomes **Project 4** of this program rather than the whole of it.

---

## 1. What Meridian is becoming

A project management system for **client services work**, sold to two
customers who are the same person at different scales:

- **The freelancer.** One person, several clients. Needs to know what to
  work on, how long it took, and what to bill. Signs up alone and must be
  useful within an hour.
- **The agency.** Several people, many clients, some of them
  subcontractors. Needs everything above plus capacity, approval,
  margin, and the ability to tell a client something without telling
  them everything.

**This ordering is deliberate:** the freelancer product is a strict
subset of the agency product. Projects 1–3 deliver a complete freelancer
tool. Projects 5–9 turn it into an agency tool. Nothing is built twice.

### What it is not

- **Not an accounting system.** Money is tracked and exported, not
  reconciled. Invoices leave as PDF/CSV and into Xero / QuickBooks /
  Stripe. No tax engine, no ledger, no payment reconciliation, no
  dunning. (Decision, §7.)
- **Not an enterprise suite.** The mood tracking, kudos, OKRs, ROI
  metrics, customer-health scoring and security scoring already in the
  codebase are not the product. See §3.

---

## 2. Domain model

The entities a client-services system needs. **Bold = does not exist in
any form today.**

```
                      ┌────────────┐
                      │  Client   │  ← the company you invoice
                      └─────┬──────┘
                            │ 1..n
                      ┌─────┴────────────┐
                      │  Engagement       │  ← retainer | fixed fee | T&M
                      │  rate, budget,     │     the commercial terms
                      │  period, status    │
                      └─────┬──────────────┘
                            │ 1..n
      ┌──────────────┼───────────────────┐
      │                    │                     │
┌────┴─────┐      ┌────┴─────┐      ┌──────┴───────┐
│ Project  │      │ Invoice   │      │  Budget      │
│ (exists) │      │           │      │  vs actual   │
└────┬─────┘      └────┬─────┘      └───────────────┘
      │                    │ built from
┌────┴─────┐            │
│  Task     │            │
│ (exists)  │            │
└────┬─────┘            │
      │                    │
┌────┴──────────────────┴───────────┐
│  Time entry                          │
│  + billable  + bill rate  + cost rate │  ← the join between work and money
└───────────────────────────────────────┘
```

**The single most important missing link:** a time entry today knows a
task and a person. It does not know whether it is billable, what it is
worth, or what it cost. Everything commercial hangs off closing that gap.

---

## 3. Where the codebase actually stands

Verified against the running database, not assumed.

| Domain | State |
|---|---|
| Clients, engagements, contracts | **Nothing.** `projects` has no client column. |
| Rates, invoices, expenses, payments | **Nothing.** |
| **Time tracking** | **API only, never usable.** No web UI at all; `components/time-tracking/` holds only an orphan 344-line test for a `time-tracker.tsx` that was never written. All 2,219 rows are seeded by `seeds/07-time-activity.ts`. |
| Timesheets, approval | **Nothing.** `time_entries` has no billable flag, no rate, no approval. |
| Capacity, allocation | Nothing, except `user_availability` (0 rows) — which does have timezone and working hours, a usable start. |
| Custom fields, saved views | **Nothing.** |
| Approvals, proofing, deliverables | **Nothing.** |
| Work management | Projects, tasks, milestones, status columns, dependencies — **real and working.** |
| Task collaboration | Comments, files, activity — **fabricated.** See Project 4. |

### The six finance tables are a trap

`project_financials`, `project_revenue`, `revenue_metrics`, `roi_metrics`,
`financial_metrics`, `customer_health` all exist, all hold **0 rows**, and
**no code touches any of them.**

They are shaped as outputs — `budget`, `actual_cost`, `profit_margin` —
of a billing system that was never built. You cannot compute a profit
margin without rates and billable hours. They are the same fabrication
pattern as the hardcoded "Sarah Chen" activity line, at the schema layer.

**They are not foundations. Model billing fresh against real time
entries, and delete them.** (This matches `DEAD_SURFACE_INVENTORY.md` §B,
which reaches the same conclusion independently.)

### Dead surface

`docs/DEAD_SURFACE_INVENTORY.md` (2026-08-29) is the authority: 111 tables,
**24 with zero consumers**, 5 duplicate definitions, ~6,200 lines in three
dead clusters. Its rules govern every deletion in this program:

1. Grep the **table-name string**, not the Drizzle symbol — 47 tables are
   re-exported under a second alias, so symbol-only searches report false
   zeros.
2. Delete schema definition, service, route and web component in the
   **same commit** as the migration.
3. **Almost nothing dead is covered by tests**, so deletions cannot fail
   red. Verify by running the app.
4. `pg_dump` before any batch of drops.
5. **Anything user-facing that asserts something false gets hidden now**,
   independent of the phase schedule. Unmounting a route is zero-risk; a
   dishonest screen is not.

Deletion happens **inside the phase that touches the area**, not as a
separate demolition project — except rule 5, which is immediate.

---

## 4. The program

Eleven projects. Each produces working, shippable software.

| # | Project | Delivers | Serves |
|---|---|---|---|
| 0 | Honesty pass | Nothing false on screen | both |
| 1 | Clients & engagements | The commercial anchor | both |
| 2 | Billable time & rates | Work → money | both |
| 3 | Invoice generation & export | **Freelancer product complete** | both |
| 4 | The real task page | Comments, files, activity | both |
| 5 | Timesheets & approval | Trustworthy hours at scale | agency |
| 6 | Budgets & profitability | Margin, WIP, burn | agency |
| 7 | Capacity & utilisation | Who is free, who is drowning | agency |
| 8 | Solo mode | Freelancer onboarding without agency ceremony | freelancer |
| 9 | Client portal & approvals | Sign-off, shared deliverables | agency |
| 10 | Custom fields & saved views | Adapts to how a team works | both |
| 11 | Expenses & pass-through costs | Complete billable picture | both |

### Why this order

**Projects 1–3 are one slice.** They were chosen as the first
end-to-end path: *client → project → billable time → invoice*. That path
is the whole reason this is an agency product rather than a task tracker,
and it is simultaneously the **entire freelancer MVP**. Finishing it means
one real customer segment is served, not half-served.

**Project 4 comes fourth, not first.** The task page is fabricated today
and that is embarrassing — but a comment thread does not make anyone pay.
It lands immediately after the commercial spine so the tool is pleasant
to live in before agency scale is added. (Its 27-task plan is already
written; see §6.)

**Projects 5–7 are what the second person in the room needs.** One
freelancer does not need timesheet approval, capacity planning, or cost-
versus-bill margin. A five-person agency needs all three, and none can be
built before Project 2 defines rates.

**Project 8 exists because a subset is not a product.** A freelancer
signing up should not meet workspaces, role assignment, or team
management. Same tables, different front door.

**Projects 9–11 are refinement**, valuable but not load-bearing.

---

## 5. The first slice, in detail

### Project 0 — Honesty pass

Everything user-facing that asserts something false gets hidden or fixed
**now**, before feature work. From the inventory: the `Math.random()`
notification analytics in `api-client.ts:491-529`; the security dashboard
if its backend is being dropped; any route whose backend is deleted in a
later phase.

*Rule: unmounting a route is zero-risk; a screen that lies is not.*

### Project 1 — Clients & engagements

**New entities**

- `clients` — name, contacts, billing address, currency, default rate,
  notes, archived. Workspace-scoped.
- `client_contacts` — name, email, role, primary flag. (A client is a
  company; you email a person.)
- `engagements` — the commercial container: client, type
  (`retainer` | `fixed_fee` | `time_and_materials`), period, budget
  amount or hours, status. **Projects belong to an engagement.**

**Changed**

- `projects` gains `engagement_id` (nullable during migration, then
  required for new projects). Existing 28 projects get a migration path,
  not a silent backfill.

**Key decision — why `engagements` and not just `client_id` on a project.**
A retainer that runs Jan–Jun and covers four projects has one budget, one
rate, and one renewal date. Put those on the project and you cannot answer
"how much of the retainer is left". Put them on the client and you cannot
run two differently-priced engagements for the same client. The
engagement is where the commercial terms actually live.

**Done means:** you can create a client, open an engagement, attach
projects to it, and see every project for a client on one screen.

### Project 2 — Billable time & rates

**This builds time tracking; it does not extend it.** The API exists
(`GET`/`POST`/`PUT` on `/api/time-entry`) and no web code calls it. There
is no timer, no entry form, no timesheet view — only an orphan test for a
component that was never written, the same shape as the fabricated
comments panel. Every one of the 2,219 rows is seed data.

**Entry modes: both timer and manual duration.** Start/stop for work
happening now; "log 2.5h against this task" for reconstructing a day.
The table already carries `start_time`/`end_time`/`duration`/`is_active`,
so the schema anticipated the timer. Anyone who forgot to start it needs
the manual path, and refusing them one produces invented timings, which
is worse than an honest estimate.

**The billing change:** `time_entries` gains `is_billable`, `bill_rate`,
`cost_rate`, `invoice_id` (null until billed), and `billed_at`.

**Rates are resolved, not typed.** A rate card resolves in this order,
most specific first:

```
1. person on this engagement      (agreed exception)
2. role on this engagement        (senior dev on the ACME retainer)
3. engagement default rate
4. person's standard rate
5. workspace default rate
```

Both a **bill rate** (what the client pays) and a **cost rate** (what the
person costs you) are resolved. The difference is margin, and it is the
reason a subcontractor-heavy agency can be busy and unprofitable without
noticing.

**Rates are stamped onto the entry at write time**, never joined at read
time. A rate change in March must not silently rewrite what January was
worth. This is the single most common way time-and-billing systems lose
their users' trust.

**Done means:** you can start a timer or log time, mark it billable, and
see unbilled value by client, engagement and person.

### Project 3 — Invoice generation & export

**Scope: track and export.** (Decision, §7.)

- `invoices` — number, client, engagement, period, status
  (`draft` | `sent` | `paid` | `void`), currency, totals, issued/due dates.
- `invoice_lines` — from time entries (grouped by person, task, or
  project — the user chooses), plus manual lines.
- Generating an invoice **stamps `invoice_id` onto the time entries it
  covers**, so nothing can be billed twice. This is the invariant the
  whole feature rests on.
- Output: PDF and CSV. Export to Xero / QuickBooks / Stripe.

**Deliberately absent:** tax calculation, payment reconciliation,
dunning, part-payments, credit notes, multi-currency conversion. `status`
is set by a human, not derived from a payment webhook.

**Done means:** a freelancer can go client → project → tracked hours →
sent invoice → marked paid, without leaving Meridian and without
double-billing an hour.

---

## 6. Corrections to the task-page plan (Project 4)

`docs/superpowers/plans/2026-08-29-real-task-page.md` (27 tasks) stands,
with four amendments from the dead-surface inventory:

1. **Five duplicate table definitions, not three.** `users` and `tasks`
   are also duplicated. Both exist *solely* because `schema/files.ts`
   imports them — and the `files` subsystem is dead by construction
   (nothing ever inserts a row, so `/api/file-versions` 404s on every
   call). **Deleting the `files` subsystem resolves three of the five
   duplicates**, and `schema/users.ts` and `schema/tasks.ts` can then go
   outright. Task 1's guard will otherwise stay red after Task 2.
2. **`attachments` is the file system; `files` is not.** Confirmed: 8
   files use `attachments` with a real write path, 1 file touches `files`
   and only with `.update()`. Task 15 builds on `attachments`, correctly.
3. **Attachment sharing should use a narrow new `attachment_shares`**,
   borrowing only `sharedWithUserId`, `sharedBy`, `sharedWithEmail`,
   `createdAt` from the dead `file_shares` — and deliberately **not** its
   public `shareToken`, `passwordHash`, or four-way permission matrix.
   Unauthenticated token links are a materially larger security surface,
   and this codebase has a history of IDORs.
4. **Deletions cannot fail red.** The dead clusters have essentially no
   tests, so Tasks 2 and 4 must be verified by running the app, not by a
   green suite.

---

## 7. Decisions taken

| # | Decision | Rationale |
|---|---|---|
| D1 | **Both freelancers and agencies are customers** | The freelancer product is a strict subset; Projects 1–3 serve it completely with no duplicated work |
| D2 | **Track and export, not native invoicing** | Tax, reconciliation and dunning are a regulated pit with no end; agencies already own accounting software |
| D3 | **First slice is client → project → billable time → invoice** | It is the commercial spine and the freelancer MVP at once |
| D4 | **Dead surface governed by `DEAD_SURFACE_INVENTORY.md`** | It already exists, is method-checked, and its §H decisions are made |
| D5 | **Delete the six fabricated finance tables** | Outputs of a system that never existed; reviving them would mean fabricating inputs |
| D6 | **Rates stamped at write time** | A rate change must never rewrite history |
| D7 | **Engagement is the commercial container** | Neither project nor client can hold retainer terms correctly |
| D8 | **Currency per client; reports scoped to one currency, no conversion** | Serves overseas clients without an FX rate source, historical-rate policy, or conversion-date rules |
| D9 | **Retainer rollover configurable per engagement** (expire / carry / carry-with-cap) | It is a contractual term that genuinely differs between clients; a global setting would be wrong for someone |
| D10 | **Time entry supports both timer and manual duration** | The timer is more accurate; the manual path is what stops people inventing timings after the fact |
| D11 | **Cost rates give margin visibility only — no payables** | What you owe a subcontractor is an accounting concern; adding a second money object would breach the track-and-export line (D2) |

## 8. Open questions

The four questions this document opened are resolved as D8–D11 above.
These replaced them, and are Project 2 / 3 spec detail rather than
program-level forks:

- **Invoice numbering.** Per workspace or per client? Sequential with no
  gaps, or free-form? Some jurisdictions require gapless sequential
  numbering per legal entity, and a voided invoice must therefore leave a
  numbered hole rather than be deleted. Needs deciding before the first
  invoice is issued, because renumbering afterwards is not possible.
- **Billing increments.** Bill actual minutes, or round each entry up to a
  6- or 15-minute increment? Rounding is standard agency practice and
  materially changes revenue, so it belongs on the engagement next to the
  rate — but it must be visible to the client on the invoice, not silent.
- **Project 3 invoices unapproved time.** Timesheet approval is Project 5,
  so between them an invoice is generated from time nobody signed off.
  That is correct for a freelancer billing their own hours and wrong for
  an agency billing a junior's. Proposal: approval becomes a per-workspace
  requirement in Project 5 rather than changing Project 3.
- **The 2,219 seeded time entries.** Purge them when time tracking becomes
  real, or keep them as demo data? They will otherwise appear as unbilled
  billable value the moment Project 2 lands, which is exactly the kind of
  plausible-but-false number this whole effort exists to remove.

## 9. How the rest of this gets written

This document is the program. **Each project gets its own spec and
TDD implementation plan, written just before it starts**, at the depth of
the Project 4 plan (27 tasks, real test code, no placeholders).

Writing all eleven now would produce thousands of lines of tasks that go
stale as the first three teach us what the model actually needs. Project 4's
plan is the worked example of the depth to expect.

**Next artefact:** the Project 1 spec (clients & engagements).
