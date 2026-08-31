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

Nineteen projects. Each produces working, shippable software.

| # | Project | Delivers | Serves |
|---|---|---|---|
| 0 | Honesty pass **+ live-feature inventory** | Nothing false on screen; a decision on every live feature | both |
| 1 | Clients & engagements | The commercial anchor | both |
| 2 | Billable time & rates | Work → money | both |
| 3 | Invoice generation, **rendering and delivery** | **Freelancer product complete** | both |
| 4 | The real task page | Comments, files, activity | both |
| 5 | Timesheets & approval | Trustworthy hours at scale | agency |
| 6 | Budgets, profitability & realization | Margin, WIP, burn, realization | agency |
| 7 | Capacity & utilisation | Who is free, who is drowning | agency |
| 8 | Solo mode | Freelancer onboarding without agency ceremony | freelancer |
| 9 | Client portal & approvals | Sign-off, shared deliverables | agency |
| 10 | Custom fields & saved views | Adapts to how a team works | both |
| 11 | Expenses & pass-through costs | Complete billable picture | both |
| 12 | **Proposals & contracts** | **Quote → accept → engagement, with e-sign** | both |
| 13 | **Accounts, subscriptions & seats** | Meridian's own SaaS billing | **deferred (D31)** |
| 14 | **Invoice payments** | A client pays, and the invoice knows | both |
| 15 | **Import** | Bringing two years of somebody else's data in | both |
| 16 | **Deliverable versions** | v1, v2, v3 — and which one was approved | agency |
| 17 | **Recurring work** | Retainer work is repetitive; stop retyping it | both |
| 18 | **Notifications, digests & webhooks** | The product finally tells someone; one webhook = every integration | both |

### Named but unscheduled

**Project 15 — Import.** Deferred through this whole
program as "post-launch", and that is probably wrong.
The average freelancer has **2,000+ time entries after
two years**, and manual re-entry is 40+ hours — so
migration is not a nice-to-have, it is *the* switching
barrier standing between a prospect and adoption.
Toggl and Harvest both ship importers because of this.
Sized as a real project (mapping, validation, dry-run,
rollback) rather than a weekend of CSV parsing.

**Mobile and offline time capture — an open question,
not a project.** Both a mobile app and a web app are now
the baseline expectation in this category, with offline
capture "increasingly non-negotiable". Meridian's timer
(Project 2) is web-only and online-only. That is a real
competitive weakness for the core use case — a
freelancer tracking time away from a desk — and the
answer is a platform decision (PWA with a local queue,
versus native) that this program has not made. **Naming
it beats discovering it in a sales call.**

**Build order:** 0, 1, 2, **12**, 3, **14**, **18**, 4, 5, 6, 7, 8, 9, 10, 11.

**Project 18 follows Project 14**, because its headline
event — *this invoice is overdue* — cannot exist until
invoices and payments do. Everything before it emits
events once the stream lands; nothing before it is
blocked waiting for one.

**Project 13 is deferred indefinitely (D31).** The first ten
customers are invoiced by hand. Stripe does not support Ghana as
a merchant country, so it is also unbuildable as written for a
Ghana-registered entity — deferring it defers that question
rather than answering it. The plan stays written and unscheduled.

**Project 14 follows Project 3 immediately**, because an invoice
a client cannot pay is half a feature. (It followed even more
urgently when mobile money was the rail; D49 removed that, and
the sequencing still holds on the general argument.)

IDs are stable identity, not sequence — several written plans
reference their numbers.

### Why this order

**Projects 1–3 are one slice.** They were chosen as the first
end-to-end path: *client → project → billable time → invoice*. That path
is the whole reason this is an agency product rather than a task tracker,
and it is simultaneously the **entire freelancer MVP**. Finishing it means
one real customer segment is served, not half-served.

> **Corrected 2026-08-29.** The claim above — that Projects 1–3 are
> the entire freelancer MVP — is **wrong**, and market research says so
> plainly. A freelancer's workflow *starts at the proposal*: every
> leading tool in that segment (Bonsai, HoneyBook, Plutio, Indy,
> Agiled) leads with proposals and contracts **at the entry tier**, and
> proposal acceptance is what creates the contract, project and
> invoice downstream. Projects 1–3 are the back half of that
> workflow. **Project 12 is required before any freelancer
> release**, which is why it is sequenced immediately after Project 2.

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

**Rendering and delivery are in scope** — an invoice nobody can
send does not finish the slice. See the gap review (§8c) for the
state of the PDF and email dependencies.

**Deliberately absent:** tax calculation, payment reconciliation,
dunning, part-payments, credit notes, multi-currency conversion. `status`
is set by a human, not derived from a payment webhook.

**Done means:** a freelancer can go client → project → tracked hours →
sent invoice → marked paid, without leaving Meridian and without
double-billing an hour — **but see Project 12: this is the back half
of the freelancer workflow, not the whole of it.**

### Project 12 — Proposals & contracts

Sequenced after Project 2, before invoicing.

Professional-services platforms are built around
**quote-to-cash**: pipeline → quote/proposal → contract →
project → time → invoice → revenue. This program planned from
"project" rightward and called the result complete. It is not:
the proposal is where the client relationship starts, and where
competing tools differentiate.

**Scope:** a proposal (line items, scope, price, valid-until)
sent to a client contact; acceptance converts it into an
**engagement**, reusing every term Project 1 already models — so a
proposal is largely a draft engagement with a client-facing
face. Contracts with e-signature sit alongside; the entry tier
of every competitor bundles them.

**Not in scope:** a CRM pipeline with stages, lead capture and
forecasting. Proposals without a CRM are useful; a CRM without
proposals is not. Also out: third-party e-signature
integration, identity verification, proposal templates,
and payment on acceptance.

**Two gates currently refuse the prospect**, and both are
this project's to open — deliberately, explicitly, and
nowhere else:

- the API applies auth globally with an allowlist of
  public paths, which `/api/p/*` joins beside password
  recovery;
- the web router redirects any unauthenticated visitor to
  sign-in unless the path contains `"auth"`, so `/p/*`
  needs its own exemption or the page never renders.

Full design: `2026-08-29-project-12-proposals-contracts-design.md`.

### Project 13 — Accounts, subscriptions & seats

Meridian's own billing, not the customer's. Stripe-hosted, so D2
("not an accounting system") still holds.

**Scope:** subscription, plan, trial, seat counting, plan
limits, payment failure → downgrade, and the self-serve signup
and first-run path.

**Two decisions it forces:**

- **Which roles consume a seat.** The market answer is that
  clients and guests are free — Teamwork brings client
  collaborators in without charging per external user, and Slack
  allows a number of guests per paid member. That makes the
  `client` role a *pricing* boundary as well as a security one,
  and is a further argument for keeping it cleanly separable.
- **Transactional email becomes mandatory.** Signup,
  verification, reset and invites all require it, and it is
  currently **disabled at startup** for want of an API key. D16
  (invoice download-only) is unaffected: that avoided owning
  deliverability *of invoices*, not email as such.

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
| D2 | **Track and export, not native invoicing** — ~~no payment reconciliation~~ **superseded in part by D30** | Tax, reconciliation and dunning are a regulated pit with no end; agencies already own accounting software. **Revised 2026-08-29:** the "no payments" half was reasoned from a Western market where an invoice is emailed and paid by bank transfer weeks later. Where a client pays by mobile money against a payment request, collection is a webhook away and refusing it removes the product's most useful daily moment. Tax and dunning stay out; **payments come in (D30)**. **⚠️ D49 undercuts that reasoning and the tension is left visible rather than resolved quietly.** Going international restores exactly the market this decision originally described — an invoice emailed and paid by transfer weeks later — so the argument that made payments urgent no longer applies. Pay-by-card on an invoice is still worth having (Bonsai and Harvest both ship it) but it is now a *convenience feature in a crowded field*, not the product's daily moment. **Project 14's position immediately after Project 3 was earned by an argument that D49 removed, and should be re-decided rather than inherited.** **Further revised:** the *export* half was never specified beyond existing. Project 18 §8 makes it a **column-mapped accounting export** — columns named for what an accountant maps them to, with client identifier, tax code, currency and issue date, documented — rather than a dump of internal column names. Still not a Xero or QuickBooks API sync: two OAuth integrations with chart-of-accounts mapping is its own product, and D41's webhook plus a clean CSV covers the same ground for a five-person agency |
| D34 | **Build to WCAG 2.1 AA from the start, though we are currently exempt** | The European Accessibility Act has been enforceable since June 2025 and covers B2B SaaS reachable by EU users regardless of where the company sits. **Meridian qualifies for the microenterprise exemption today** (under 10 people and under €2M), so this is not a legal blocker — it is architectural debt. Accessibility built into a component costs almost nothing; retrofitted across a finished product it is a rewrite of every component, and the exemption disappears exactly when a rewrite is least affordable |
| D37 | **Six gaps an agency hits monthly, closed** | Found by walking an ordinary month rather than reading the plans: nothing showed **what is outstanding** (`due_at` existed and only comments mentioned it); nothing watched an engagement's **`ends_on`**, so working past a signed agreement surfaced at invoicing; **leave was declined twice** while Project 7 computed availability from a working pattern, making someone on two weeks' holiday read as eighty free hours; there was **no version story** for deliverables; **`recurring_patterns` appeared in no plan** though retainer work is definitionally repetitive *(and reading the table later showed the gap was real while the asset was imaginary — see below)*; and **project templates were fully built with zero rows**, decided-to-keep by Project 0 and owned by nobody. **Correction 2026-08-29:** the second of these was named, not closed — Project 1 models `ends_on` and *nothing reads it*, so "working past a signed agreement" still surfaced at invoicing. It is a date passing with no actor, the same shape as an invoice going overdue, and **Project 18 now owns it** as `engagement.ending`, materialised on read (D40). Naming a gap in a decisions table is not the same as giving it to a project. **Second correction:** `recurring_patterns` is **not a task-recurrence table** — `event_id` is `NOT NULL UNIQUE` with a cascading FK to `calendar_events`, which holds zero events and which Project 0 proposes to cut, and its `week_of_month` / `custom_pattern` grammar encodes exactly the complexity Project 17 §6 declines. This entry read as *a usable table sitting idle*; it is nothing of the sort. **The gap was real and the asset was imaginary** — a more expensive thing to find during implementation than before it (D45) |
| D38 | **Materialise-on-read wherever there is no scheduler** | D18 derived billing periods because a missed scheduled run silently stops billing. A recurring *task* cannot be derived — it is a row people assign and complete — so Project 17 creates overdue occurrences when someone opens the project. Same shape as Project 14's payment reconciliation: **the fallback is the design, not a patch on one.** ~~When a job runner arrives~~ **Corrected by D39: one exists.** It becomes a scheduled call to the same function *if that scheduler is ever made trustworthy* — and the function stays correct without it either way. Project 18 makes this the **third** dependant, which per Project 16's risk note is where one shared implementation becomes justified |
| D39 | **A job runner exists, and it is untrusted scaffolding — not a capability** | Found while scoping Project 18, and it contradicts D18 and D38 in prose while D15a already named "a notification queue, a digest generator" in the opposite direction. `node-cron` is a dependency and `index.ts` starts **three schedulers on every boot** (digest `:434`, alert rules `:445`, scheduled reports). Its production email path is `logger.warn` + `return false` with the implementation in a comment. **A scheduler that runs faithfully and delivers nothing is worse than none**, because it looks like coverage. The premises in D18, D38 and Project 17 §2 are corrected; **their conclusions are not** — derive-on-read and materialise-on-read hold *because* they do not depend on a background process |
| D40 | **Nothing in this program told anyone anything, and that is a cash-flow bug** | Invoices, payments, approvals and timesheets all relied on the other party logging in and looking. The one event with no actor — **an invoice becoming overdue** — is the most valuable thing the product can say and the only one nothing could produce. Project 18 adds it, materialised on read per D38, idempotently. The event set is deliberately small and every member of it is money or a decision someone is waiting on; **task-level chatter is excluded**, because a bell that fires on every comment is a bell nobody opens twice |
| D41 | **One signed outbound webhook is the entire integration story** | The program had none, while Streamtime, Synergist and Productive all ship Xero/QuickBooks/Zapier as headline features. Building connectors is a product in itself; **one outbound webhook on Project 18's event stream reaches Zapier, Make, n8n and Slack at once.** Signed, retried with backoff, disabled visibly when dead, and with inspectable deliveries — because every integration support conversation is "did it fire?" and the answer must not be "check the logs". No inbound webhooks, no app directory, no OAuth for third parties |
| D42 | **Booked revenue is in; weighted pipeline stays out** | Project 6 declined forecasting wholesale as needing a CRM. The category splits a forecast into **booked recurring**, **booked project** and **weighted pipeline** — and only the third needs one. The first two are arithmetic on contracts this codebase already holds: retainer periods remaining before `ends_on` (D18), and accepted proposals plus fixed fees net of invoicing. **They are reported as two separate lines with no combined total**, because retainer revenue can be hired against and project revenue cannot, and a blended number invites exactly the decision it cannot support |
| D43 | **The notification module's fate is Project 0's to decide, not Project 18's** | Same shape as Project 7 deferring `user_availability` to the inventory. It is a **live, mounted feature** — 15 controllers, a queue, a delivery service, a rule engine, a grouper — so the inventory owns it. Three things it must settle: adopt or replace the module; **which of the three email services survives** (`services/email/`, `services/`, and the simulated one in `notification/`); and the **2,838 seeded `notifications` rows**, which are nine evenly-sized buckets inside one 30-day window and include `achievement_unlocked` and `kudos_received` from the deleted team-awareness gamification. **The bell shows a fabricated feed** — the same object class as the 2,219 seeded time entries |
| D44 | **`attachments` keeps four nullable owners and gains a check constraint; a fifth is where the shape changes** | Project 16 §8 wrote a trigger — *"if `attachments` grows a fourth nullable owner column, it wants a polymorphic rethink **before** this project"* — and **it had already fired**: Project 11's `expense_id` is the fourth (`task_id`, `comment_id`, `project_id`; `workspace_id` is tenant scope, not an owner), and Project 11 builds first. A polymorphic migration on a table three projects are about to write to costs more than it returns; the failure mode worth preventing is **a row owned by nothing, or by two things at once**, and nothing prevents either today. So: the constraint, in Project 11, where the column is added. Two facts corrected while checking: **`attachments` holds zero rows** — its write path exists in code and has never run, which is a weaker distinction from the dead `files` table than Project 16 claimed — and **`comment_id` has no foreign key** and references no surviving table, while Project 4's file-visibility rule inherits *through a join on it*. Project 4 adds the FK. **The transferable lesson is not the column count: a trigger condition living in a risk section belongs to no project, and therefore never executes** |
| D48 | **Accepting a workspace invitation is broken, and Project 8 builds it rather than assuming it** | Project 8's spec claimed "`accept-invitation` and the workspace-invites module are built". None of it is. `workspace/index.ts:111–171` is inside a `/* */` block containing **both** `POST /:id/invite` and `POST /invitations/accept`, disabled *"pending schema implementation"*; `controllers/accept-invitation` does not exist and its import is commented out; the live module is `workspace/invites.ts` (not `workspace-invites/`) and offers only `/resend` and `/generate-link`. Meanwhile **the web ships a complete `routes/accept-invitation.tsx`** that POSTs to the dead endpoint and gets a **404** — a finished-looking screen in front of nothing, which is the exact defect Project 0 exists to remove. This is load-bearing twice over: it is the whole solo→team transition and D35's "invited a colleague" milestone, neither of which can fire through a 404. **And do not simply uncomment it** — its role enum contains `team-lead` and `department-head`, which Project 0 deletes, so reviving it verbatim reintroduces two removed roles inside a validator. **Worse on inspection: it is broken at three independent layers, and the one live piece is actively harmful.** `POST /workspace/invites/generate-link` is *not* commented out, is reachable from `settings/team-management.tsx:292`, **writes a real `workspace_invites` row**, and returns `${frontendBaseUrl}/invite/${token}` — while (a) the web has **no `/invite/:token` route**, only `/accept-invitation`; (b) that route reads the token from a **query parameter**, not a path segment; and (c) its POST target is the commented-out endpoint. So a manager can generate and send an invite link **today** that dead-ends before it ever reaches the missing API. **Disabling that button is a Project 0 action, not a Project 8 one** — every link already sent is dead, and the feature cannot be left minting more |
| D47 | **Migration numbers are allocated when the file is written, never reserved in a plan** | The plans had reserved `0003`–`0019` across 16 projects, and the reservations were already wrong. **`0003` was double-allocated** — Project 1's `0003_clients_engagements.sql` is applied *on disk* while Project 4's plan claimed the same number — and **`0005` twice more** (Project 0's role reduction and Project 2's billable time). **`0004` was never allocated at all.** The runner sorts by **filename** and records applied files by filename, so a collision does not fail loudly: `0005_billable_time` sorts before `0005_reduce_role_set`, which **runs Project 2's migration before Project 0's and inverts the build order** — decided by the alphabet, on a dependency the program states explicitly. Numbers reserved before execution are a guess about an ordering that has already changed once this session (Project 18's insertion). All 29 references now read `<next>_description.sql`, the rule is a Global Constraint in every plan, and Project 1's `0003` stays because it is applied |
| D46 | **A new permission is two edits and a parity test, in every project that adds one** | Project 1 says so; Projects 5 (`canApproveTime`) and 9 (the client's approve grant) added keys without mentioning it. A permission lands in the backend matrix **and** `backend-matrix.generated.ts`, guarded by `frontend-permission-parity.test.ts`. Backend-only leaves a button nobody can see; mirror-only shows a button the server refuses — the over-permissive direction, and the one that reads as a working feature. **`PermissionAction` is `string`**, so a misspelling compiles cleanly and silently grants nothing, which is why this is a checklist item rather than a type |
| D45 | **An existing empty table is evidence of an intention, not of a fit — read its columns before any project plans to adopt one** | Two specs planned to build on tables whose *shape* they had never opened, and both were wrong in the same direction. **`recurring_patterns`** looked like free retainer recurrence; it is calendar scaffolding — `event_id NOT NULL UNIQUE`, cascading from a `calendar_events` table with zero rows that Project 0 proposes to cut — and cannot hold a task recurrence at all. **`user_availability`** looked like a work-schedule table; it is a Slack-style presence table (`status`, `status_message`, `status_emoji`, `auto_status`, `manual_status_until`) with four scheduling columns attached, and Project 4 separately keeps a `user_status` table because a working module uses "the good definition" — so two presence concepts already exist. **Zero rows told us nothing here; the columns told us everything.** The program's existing rule that "zero rows is a finding, not a verdict" is right and insufficient — the shape is the finding |
| D36 | **Signup asks for an email, a name and a password. Nothing else, ever** | Not even agency-or-freelancer. A segmentation question is a survey answered aspirationally, and a self-declared "agency" of one is then shown a Team page with one name on it. The answer is derivable — inviting someone is what makes a workspace a team — and inference costs nothing when wrong, because `mode` changes only what is shown and self-corrects on the first invite. **One activation chain for both segments** (D35); "invited a colleague" is a separate milestone, not a competing definition |
| D35 | **Name the activation event and instrument it** | 75% of users abandon in the first week if they struggle to start, and the single action correlating most with retention is the *activation event*. For a PM tool that is a chain, not a moment. **Meridian's is: a client, a project, and one tracked hour** — the smallest path that produces something only this product gives you. Project 8 owns getting someone there; nothing else in the program measured it at all |
| D49 | **International, not Ghana-first. MoMo is removed; card is the first rail** | Decided 2026-08-31, reversing the market half of D30/D31/D33. **This removes the only structural differentiator identified so far** — the incumbents cannot transact in Ghana (D31: Stripe does not support it as a merchant country) and will not build GRA e-VAT clearance, and nothing else in this program is something Productive, Scoro, Streamtime or Bonsai lack. Going international is a decision about **audience size**, and it is taken knowingly: it trades a defensible unserved market for a larger one where Meridian is one of many. **"Why will anyone pay" is therefore an open question, to be answered from customer conversations rather than from these documents**, and no amount of further planning closes it. Two things it does *not* change: **D27 gets more important, not less** — Belgium, Germany and France mandate structured B2B e-invoicing covering freelancers, so an international product meets a compliance wall the Ghana-first one could defer; and **D31 still blocks Meridian charging its own customers** if the company is Ghana-registered, because incorporation is not a function of who you sell to |
| D30 | **One rail-agnostic payment object on the invoice** — ~~MoMo is its first provider~~ **card is (D49); the rail changed, the object did not** | Never a MoMo feature, which is exactly why removing MoMo costs nothing structural. Payment records, partial and over payment, pending/failed/expired, idempotent webhooks, poll-on-read fallback — with any rail able to plug into the same object without a rewrite. **The GHS-only "Pay with MoMo" gate is deleted** — there is no currency-conditional payment button any more, which makes the UI simpler than it was. Which provider ships first is a question for real users, not for this document |
| D31 | **Meridian's own billing leaves the critical path** | The first ten customers are invoiced by hand and pay by transfer. **Not reversed by D49:** Stripe's merchant-country restriction is about where Meridian is *incorporated*, not where it sells, so going international does not unblock Project 13. It stays deferred until that question is answered off-document. Stripe does not support Ghana as a merchant country, so Project 13 as written is unbuildable for a Ghana-registered entity — and this defers that question **indefinitely** rather than answering it. Project 13 stays written and unscheduled |
| D32 | **Localise defaults and tax rules, never the data model** | Currency per client, money in integer minor units, never a bare numeric — already D8 and D14, and they hold. No cedi hardcoded anywhere. The trap being avoided is two compliance regimes at zero customers, which lands hardest on the invoicing engine, the one thing not yet built. **D49 vindicates this decision rather than changing it** — because no currency or tax regime was ever baked into the model, removing Ghana costs three documents and no schema |
| D33 | ~~**GRA e-VAT clearance is Phase 2**~~ **— dropped entirely (D49). VAT calculation and a compliant layout remain first-slice** | Ghana's E-VAT is a *clearance* model — an invoice is validated by the GRA before issue, from a certified system — so it is a synchronous external dependency inside the issuing transaction, plus an approval process. **Ghana-specific clearance is now out of scope altogether**; what survives is the general rule that number allocation stays swappable and VAT fields are captured, which is what lets *any* jurisdiction's clearance step slot in later. **D27 is now the live compliance risk instead** — EU structured e-invoicing mandates cover freelancers and sole traders, and an international product cannot defer them the way a Ghana-first one could. Project 3 therefore keeps number allocation swappable and captures the VAT fields, so a clearance step can slot in without a migration |
| D3 | **First slice is client → project → billable time → invoice** | It is the commercial spine and the freelancer MVP at once |
| D4 | **Dead surface governed by `DEAD_SURFACE_INVENTORY.md`** | It already exists, is method-checked, and its §H decisions are made |
| D5 | **Delete the six fabricated finance tables** | Outputs of a system that never existed; reviving them would mean fabricating inputs |
| D6 | **Rates stamped at write time** | A rate change must never rewrite history |
| D7 | **Engagement is the commercial container** | Neither project nor client can hold retainer terms correctly |
| D8 | **Currency per client; reports scoped to one currency, no conversion** | Serves overseas clients without an FX rate source, historical-rate policy, or conversion-date rules |
| D9 | **Retainer rollover configurable per engagement** (expire / carry / carry-with-cap) | It is a contractual term that genuinely differs between clients; a global setting would be wrong for someone |
| D10 | **Time entry supports both timer and manual duration** | The timer is more accurate; the manual path is what stops people inventing timings after the fact |
| D11 | **Cost rates give margin visibility only — no payables** | What you owe a subcontractor is an accounting concern; adding a second money object would breach the track-and-export line (D2) |
| D12 | **Invoice numbers: per workspace, annual reset, gapless, allocated at issue** | Cannot be changed once invoices exist; see §8a |
| D13 | **Rounding applied per invoice line, ceiling, default none; actual never destroyed** | Per-entry ceiling inflates a fragmented day 3.75×; actual hours are needed for utilisation and for answering a client; see §8b |
| D14 | **`duration` → `duration_seconds`; money in integer minor units** | A timer yields seconds, and an undocumented unit beside a neighbour marked `// in days` is a 60× error waiting to happen |
| D15 | **Workspace isolation via a scoped-query helper + conformance test** | Per-route discipline has failed four times here; a test that enumerates routes converts it into a red suite (§8c) |
| D16 | **Invoice delivery: download only — the user sends it** | No mail provider to provision, no deliverability, bounces or spam reputation to own; freelancers already email clients from their own address. **Scope clarified by D40:** this refused to email *clients*. Project 18 emails **your own signed-in user** about their own overdue invoice — a different act to a different recipient, and the one thing the product cannot do without. That boundary must not erode into "and the client too" |
| D17 | **PDF via styled HTML → browser print** | Zero dependencies against a Chromium binary in the image; the invoice stays trivially restylable. Margins are the browser's, which is an acceptable trade for a first release |
| D18 | **Billing periods derived on read, not materialised; a recurring invoice is generated by a human action, never a job** | ~~The program has no job runner~~ **— premise corrected by D39; the conclusion stands.** A missed scheduled run silently stops billing, and a scheduler *does* exist here whose email path returns `false` — which is that failure, running today. Derive-on-read holds because it does not trust a background process, not because none exists. Rollover is computed from history rather than stored |
| D19 | **Workspace timezone decides day and period boundaries** | Matches how a small agency actually says "March"; per-user day boundaries are the source of every hard bug in this area |
| D15a | **Supersedes D15** — isolation must cover non-route paths, and RLS is back on the table | The guard as written enumerates the *route table*. Meridian already has exports, a notification queue, a digest generator and monitoring services that are not routes. The literature names exactly these — background jobs, scheduled tasks, queues, exports — as where tenant context silently disappears, and recommends `tenant_id` everywhere plus RLS from day one. A leak in SaaS is a breach notification, not a bug |
| D20 | **Workspace is the tenant; no `accounts` layer above it** | Every decision already assumes it (D12's sequence is "per workspace = one legal entity", D19's timezone likewise); the audience is one business; an extra scope level in a codebase with four documented scoping failures is the opposite of what D15 exists to fix. **The decision most worth challenging** — adding the layer later touches every FK and every scope |
| D21 | **Realization rate is a first-class metric (Project 6)** | Utilization (billable ÷ available) and margin do not catch it. High utilization with poor realization still produces cash-flow failure, and realization is what reveals what D13's rounding and write-offs actually cost |
| D22 | **A proposal *is* the agreement; no separate contract object** | For this audience accepting a proposal is signing the contract. Splitting them duplicates lines, signature and audit for no gain. An MSA/SOW hierarchy is agency-enterprise shape and can arrive later as a parent link |
| D23 | **Accepted terms are copied onto the engagement, never referenced** | A proposal records what was agreed on a date. If the engagement's rate changes in March, the proposal must still show what the client signed — the same principle as stamping rates onto time entries (D6) |
| D24 | **Simple electronic signature, evidenced by an audit trail and a content hash** | Enforceability rests on consent, intent, attribution, retention and accuracy; eIDAS additionally requires the signature be linked to the signer *and the data*. Hashing what was sent is what makes it provable *what* was signed. Identity verification (SMS, ID documents, qualified certificates) is explicitly out of scope, and the product must not claim more |
| D28 | **Custom field values are GIN-indexed `jsonb` on the entity, not EAV** | Reversed from an EAV first draft. The guidance is escape EAV, land on JSONB, extract to a typed column only once a field is provably hot; bare JSONB is fine below ~100k rows and the frightening benchmark is measured at a million. An agency is two orders of magnitude below that, while EAV's join-per-field cost lands immediately on the most-used screen. Type moves from the column to `setValue`, so the validation tests are load-bearing |
| D29 | **One route resolver, not a branch per project** | `__root.tsx`'s `beforeLoad` already decides by substring match, and Projects 8, 9 and 12 each add a rule. Whichever ran last would inherit a function nobody could reason about, and "why did this user land at sign-in" would be unanswerable. `resolveRoute` returns a redirect *and a reason* |
| D27 | **Capture EN 16931's required fields now; build structured e-invoicing later** | Belgium (Jan 2026), Germany and France (Sept 2026) mandate structured B2B e-invoicing and the rules cover freelancers and sole traders. A PDF is not a compliant invoice there. Building a Peppol access point is a product in itself, but the *fields* — seller VAT identity, buyer country code, per-line VAT category — cost a few columns today and a migration plus re-issued invoices later. Meridian's invoice is a record; compliant issuance happens in the user's accounting system, and the product must say so |
| D26 | **Payment terms live on the client (`payment_terms_days`, default 30) with an engagement override** | `invoices.due_at` had nothing to compute from — Project 1 modelled clients with no terms, so a due date would be hand-typed on every invoice or quietly null, which is an invoice that never becomes overdue. It is a commercial term like the rate, and one client can hold two engagements on different terms |
| D25 | **The proposal link is the program's only unauthenticated route** | A prospect has no account, so there is no alternative. It is therefore constrained hard (§Project 12): high-entropy, hash-stored, expiring with `valid_until`, revocable, single-purpose, rate-limited by IP, `no-store`, and indistinguishable from a missing token. Every other feature that wants a public link is refused |

## 8. Open questions

The four questions this document opened are resolved as D8–D11 above.
These replaced them, and are Project 2 / 3 spec detail rather than
program-level forks:

- **Project 3 invoices unapproved time.** Timesheet approval is Project 5,
  so between them an invoice is generated from time nobody signed off.
  That is correct for a freelancer billing their own hours and wrong for
  an agency billing a junior's. Proposal: approval becomes a per-workspace
  requirement in Project 5 rather than changing Project 3.
- **The 2,219 seeded time entries.** Purge them when time tracking becomes
  real, or keep them as demo data? They will otherwise appear as unbilled
  billable value the moment Project 2 lands, which is exactly the kind of
  plausible-but-false number this whole effort exists to remove.

---

## 8a. Invoice numbering — settled

Decided ahead of the rest of Project 3 because it constrains the schema
and **cannot be changed once invoices exist**.

### The rule

`{PREFIX}-{YYYY}-{NNNN}` — e.g. `INV-2026-0001`. One sequence **per
workspace**, **reset annually**, **gapless within the year**. The
workspace sets the prefix and the padding width; the structure is fixed.

### Why not a Postgres `SEQUENCE`

`SEQUENCE` / `SERIAL` is the obvious tool and it is wrong here.
`nextval()` is **non-transactional**: a transaction that consumes a
number and then rolls back burns that number permanently. The standard
mechanism for generating sequential numbers therefore *guarantees* the
gaps this design exists to prevent. It is correct for surrogate keys and
incorrect for anything legally sequential.

### Schema

```
invoice_sequences
  workspace_id   FK, part of PK
  year           int, part of PK
  next_number    int  NOT NULL  -- the next number to hand out
  prefix         text NOT NULL DEFAULT 'INV'
  padding        int  NOT NULL DEFAULT 4

invoices
  ...
  number         text NULL      -- NULL while draft; set once, forever
  sequence_year  int  NULL
  issued_at      timestamptz NULL
  UNIQUE (workspace_id, number)
```

`next_number` is configurable at creation so a workspace migrating from
another tool can start at 247 rather than 1.

### Allocation

The number is assigned at the **draft → issued** transition, never at
draft creation. Drafts are abandoned routinely; if creating a draft
consumed a number, gaps would arise from ordinary use. A draft has an
internal id and **no invoice number at all**.

Allocation happens in the *same transaction* as the state change:

```sql
BEGIN;
  SELECT next_number, prefix, padding
    FROM invoice_sequences
   WHERE workspace_id = $1 AND year = $2
     FOR UPDATE;                      -- serialises concurrent issuance

  -- format, write invoices.number, set issued_at

  UPDATE invoice_sequences
     SET next_number = next_number + 1
   WHERE workspace_id = $1 AND year = $2;
COMMIT;                                -- rollback returns the number
```

The `UNIQUE (workspace_id, number)` constraint is the backstop: if the
lock is ever bypassed, the write fails rather than duplicating a number.

### Invariants

1. A number is allocated **only** at issue, inside one transaction.
2. A number, once written, is **never changed and never reused**.
3. An issued invoice is **never deleted** — only voided.
4. **Void is not a gap.** A voided invoice keeps its number and stays in
   sequence, marked void. Deleting it would create a real gap.
5. An issued invoice is **immutable**. Corrections are made by voiding
   and reissuing, which is also why credit notes are out of scope (D2).

### Tests this requires

- Two invoices issued concurrently receive consecutive numbers, never
  the same one — exercised against **real Postgres**, since the whole
  mechanism is a row lock and the shared mock discards predicates.
- A failed issue (rollback after allocation) leaves `next_number`
  unchanged, and the next successful issue takes that number.
- Abandoned drafts consume no number.
- Voiding leaves the number present and the sequence unbroken.
- The first invoice of a new year starts at the configured start,
  and the previous year's sequence is untouched.


---

## 8b. Billing increments — settled

Settled with §8a because it lands on the engagement schema Project 1
defines, and on `time_entries` in Project 2.

### The rule

**Actual time is never rounded at write time.** Rounding is a transform
applied when an **invoice line** is built: sum the actual seconds in the
line, then round **up** to the engagement's increment. New engagements
default to **no rounding**.

### Why the line, not the entry

Ten entries of four minutes — a morning of small fixes:

| Policy | Billed | Multiplier |
|---|---|---|
| No rounding | 40 min | 1.0× |
| Ceiling to 6 min, per entry | 60 min | 1.5× |
| Ceiling to 15 min, per entry | 150 min | **3.75×** |
| Sum the line, then ceil to 15 | 45 min | 1.125× |

Per-entry rounding is standard practice and is also what clients
dispute hardest, because the inflation is invisible until they add it
up. **Where the rounding is applied matters more than the increment
chosen.** Rounding the line keeps increments available as a commercial
term without turning a fragmented morning into a 3.75× bill.

### Why actual is preserved

1. Utilisation and capacity (Project 7) need real hours, not billed
   ones — an agency rounding to 15 minutes would otherwise report
   fictional utilisation.
2. A policy agreed in March must not rewrite what February was worth.
   Same principle as stamping rates at write time (D6).
3. A client querying a line needs someone able to say what actually
   happened.

### Storage

`time_entries.duration` is an integer in **minutes**, undocumented —
while `estimated_duration` two lines below carries `// in days`. One
schema, one word, two units, neither enforced. In a billing system
that is how a 60× error happens.

**Move to seconds and document it.** A start/stop timer yields
seconds; storing minutes forces a lossy round at write time, before
any billing policy has been consulted. The 2,219 existing rows are
seed data due for purging, so the migration is nearly free now and
never will be again.

- Column renamed `duration_seconds`, so no existing call site keeps
  compiling against a changed meaning. A rename that breaks the build
  is safer than a unit change that does not.
- Money is stored in minor units (integer cents), never floats.

### Where the policy lives

`engagements.rounding_increment_minutes` (`0` = none, `6`, `15`, …),
with a workspace default. Contractual, so it sits beside the rate.

### On the invoice

The line shows billed time. Rounding is **never silent**: where a line
was rounded, the invoice states the increment applied, and the entry
detail can always show actual against billed.

### Tests this requires

- Ten 4-minute entries on one line, 15-minute increment → 45 minutes,
  not 150. This is the whole decision in one assertion.
- `0` increment bills exact actual time.
- Actual seconds are unchanged by invoice generation — assert the
  entries after billing.
- An engagement whose increment changes after invoicing does not alter
  already-issued lines.
- Utilisation reporting uses actual, never billed.


---

## 8c. Gap review (2026-08-29)

A deliberate pass over what the program did **not** cover. Five
items were genuine holes; four are recorded as deferred; two
became decisions.

### Folded into existing projects

1. **Invoice delivery — into Project 3.** The project said "PDF
   and CSV, export to Xero" and never said how the client
   *receives* it. There is **no PDF library installed** —
   `puppeteer` appears in the esbuild externals but not in
   `dependencies` — and email is present (`nodemailer`,
   `@sendgrid/mail`) but **disabled at startup** for want of an
   API key. Generating an invoice nobody can send does not
   finish the first slice, so Project 3 becomes *generate,
   render, deliver*.

2. **Retainer period rolling — into Project 2/3.** A monthly
   retainer implies something closes March, applies the rollover
   policy, and opens April. ~~The program has **no job runner
   anywhere in it**.~~ **Corrected by D39** — it has three,
   and none of them is trustworthy enough to close a billing
   period. The rollover stays derived. See D15.

3. **Live-feature inventory — into Project 0.**
   `DEAD_SURFACE_INVENTORY.md` covers dead surface only. Nothing
   has decided about **departments, teams, milestones, calendar,
   favorites, project templates, dashboards, analytics** —
   features that work but may have no place in an agency
   product. This is the same problem in a new form: not
   fabricated, just possibly not this product. Project 0
   produces the equivalent inventory with a keep / rework / cut
   decision per feature, and it is the largest unknown in the
   program until it exists.

### Deferred, explicitly

4. **Proposals and quotes.** Agencies quote before they win.
   `draft` status is adjacent but there is no quote → engagement
   conversion and no win/loss. Post-launch.
5. **Import from Harvest / Toggl / Asana.** The single biggest
   adoption blocker. Post-launch, but it should not surprise
   anyone later.
6. **Backups.** The moment invoices exist this is a system of
   record. Operational, not a project, but unowned today.
7. **Financial audit trail.** `audit_log` already exists with
   **~2,300 rows** and a working route (`/api/audit`, mounted at
   `index.ts:291`) — both verified. The count was written as
   "2,299" and is **2,342** a month later, which is the point:
   **a growing row count in a spec is a timestamp, not a fact.**
   Write zero-row claims exactly, since zero is a finding; write
   growing ones approximately, or the next reader treats a stale
   number as a discrepancy worth investigating. Rate changes, invoice voids
   and currency changes are exactly the events one must later
   explain to a client or an accountant — Project 6 should write
   to it rather than a new table.

### Became a decision

**D15 — workspace isolation gets a systemic guard.** Every
scoping in this codebase is per-route discipline, and that
discipline has failed four times already: the session IDOR,
the RBAC cross-tenant takeover, the user-preferences IDOR,
and the active-sessions leak. The program adds clients,
engagements, rates and invoices — the rows where a leak is
most expensive — to that same pattern.

Full row-level security is a large lift and fights Drizzle.
The proportionate answer is a **scoped-query helper plus a
conformance test**: every route touching a workspace-scoped
table resolves its scope through one function, and a test
enumerates the route table and fails on any handler that
reads such a table without it. That converts "remember to
scope it" into "the suite goes red", which is the only form
of discipline this codebase has retained.

Lands in Project 1, since it is the first project adding
workspace-scoped tables after the rule is written.

### Also decided

D16–D19: invoice delivery, PDF rendering, period
materialisation, and timezone authority. `workspaces`
gains a `timezone` column in Project 1.


## 9. State — 2026-08-29

In build order. Every project has a spec and a UX
section; those marked *spec only* deliberately have no
implementation plan yet, for the reason given below the
table.

| # | Project | Plan | Executed |
|---|---|---|---|
| 0 | Honesty pass + inventory | 5 tasks | — |
| 1 | Clients & engagements | 17 tasks | **2 of 17** |
| 2 | Billable time & rates | 12 tasks | — |
| 12 | Proposals & contracts | 9 tasks | — |
| 3 | Invoicing & delivery | 10 tasks | — |
| 14 | Invoice payments (card) | 9 tasks | — |
| 18 | Notifications, digests & webhooks | 13 tasks | — |
| 4 | The real task page | 26 tasks | — |
| 5 | Timesheets & approval | 7 tasks | — |
| 6 | Profitability, realization **& booked revenue** | 9 tasks | — |
| 7 | Capacity & utilisation | 7 tasks | — |
| 8 | Solo mode + activation | 6 tasks | — |
| 9 | Client portal & approvals | 8 tasks | — |
| 10 | Custom fields & saved views | 7 tasks | — |
| 11 | Expenses | 7 tasks | — |
| 16 | Deliverable versions | *spec only* | — |
| 17 | Recurring work | *spec only* | — |
| 15 | Import | 6 tasks | *unscheduled* |
| 13 | Accounts & subscriptions | 8 tasks | **deferred (D31)** |

**Seventeen of nineteen are planned. Almost nothing is
built.**
Executed: Project 1's money helpers and its three
tables.

**Named, deliberately unplanned:** mobile and offline
time capture (§4) — a platform decision this program
has not made, and inventing a plan for it would
pretend otherwise.

### The ratio is now the main risk

Roughly **6,000 lines of plan against about 60 lines of code.**
That is the wrong way round, and the evidence is in the plans
themselves: every audit so far has found something the writing
missed, and the misses are consistent in kind.

| Found by | What it was |
|---|---|
| Executing P1 T2 | `db:push` needs a TTY and asks whether a new table is a *rename*; a skipped integration test looked green and proved nothing |
| Auditing P12 | The public page would have been redirected to sign-in — the feature was dead on arrival |
| Auditing P3 | A CSV assertion off by one doubled quote; `due_at` with nothing to compute from |
| Auditing P1/P2 | The role reduction was sequenced sixth while two projects built permissions on the old matrix |
| Scoping P18 | **"The program has no job runner" was false.** Three cron schedulers boot with the API, and the digest one delivers nothing. Two decisions were reasoning from it and D15a was contradicting it |
| Scoping P18 | The `notifications` bell is a **seeded feed** — 2,838 of 2,872 rows written by `seeds/08-analytics.ts`, two of the types belonging to gamification this program deleted |

| Reviewing the specs | **P4 built a second notification path** against P18's stream; **P9 depended on Project 13** for the mail path, which D31 had deferred indefinitely; **P5 notified nobody at all** — in the one workflow whose entire point is that a second person acts |
| Reviewing the specs | **D37's `ends_on` gap was named, not closed** — P1 models the column and nothing reads it. Naming a gap in a decisions table does not give it to a project |
| Reviewing the specs | **P16's trigger had already fired** — `attachments` reached four owner columns via P11, which builds first (D44). And `comment_id` has no FK, while P4's file-visibility rule joins through it |
| Auditing the plans | **Migration numbers collided twice and left a hole** (D47) — and the runner's filename sort meant `0005_billable_time` would have run before `0005_reduce_role_set`, inverting a stated dependency by alphabet |
| Auditing the plans | **Accepting an invitation is a 404** (D48). P8 assumed the flow was built; both invite endpoints are commented out, the controller does not exist, and the web ships the screen anyway |
| Auditing the specs again | **Two tables specs planned to adopt do not fit** (D45). `recurring_patterns` is calendar scaffolding cascading from a table P0 proposes to cut; `user_availability` is a presence table with scheduling columns bolted on. Both were read for the first time in this pass |
| Reviewing the specs | **P7 deferred a blocking decision to a document that never knew it owned one** — its spec says `user_availability`'s fate "is Project 0's inventory to decide", and P0's plan mentioned neither it nor `smart-profile`. Now Step 2c |

The database-and-`index.ts` findings were not found by
reading the plans, which is the same lesson in a new
place: six thousand words had been written about what to
do when there is no scheduler, and one `grep` for `cron`
settles it.

**The spec-review findings share a different shape, and
it is worth naming separately.** Every one of them is a
**seam between two documents** — an obligation one spec
assumed another held. P4 and P18 both owned
notifications; P9 depended on a deferred project; P5's
approver depended on somebody telling them; D37 named a
watch no project adopted; P16 wrote a trigger P11 was
supposed to notice. Each spec is internally coherent and
the program is not, which is exactly the defect a
document reviewed **on its own** cannot produce.

**So: obligations belong to a project, never to a
decisions table or a risk section.** That is the rule
D44 exists to state, and four of the six findings above
are instances of breaking it.

**None of these were design errors.** They were specifics —
an escaped string, a year parameter, a column nothing
populates, an ordering. That is what writing produces fluently
and wrongly, and what running catches immediately.

That argument was made when six projects were written.
**All sixteen are written now**, at the user's direction,
and the ratio it warned about is worse rather than better:
roughly **12,000 lines of plan against 60 lines of code**.

Every audit since has continued to find the same class of
thing — a wrong type, a function that does not know about a
sibling table, an event-ordering assumption, a test calling
something nothing creates. **None were design errors.** They
surface when something runs.

**Project 18's plan is written (2026-08-31), at the
user's direction.** The blocker was real and is handled
rather than waived: **its Task 1 makes the D43 decision
and writes it to `docs/NOTIFICATION_MODULE_DECISION.md`**,
which Project 0's inventory then inherits. No later task
may assume the answer. That is the only honest way to
plan a project whose first question belongs to another
one — and it is a pattern worth reusing, because
Project 7 has the same shape.

**Next artefact: none. Next action: Project 1, Task 3** —
one nullable column, an index, three tests.
