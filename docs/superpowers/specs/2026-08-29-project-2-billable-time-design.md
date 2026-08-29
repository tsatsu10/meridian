# Project 2 — Billable Time & Rates — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 2 of 13
**Status:** Approved design, pending implementation plan

---

## 1. Why

A time entry today knows a task and a person. It does not know
whether it is billable, what it is worth, or what it cost.
**Every commercial question in the program resolves through
closing that gap.**

## 2. This builds time tracking; it does not extend it

The API exists — `GET`, `GET /:id`, `POST`, `PUT` on
`/api/time-entry`, with four controllers behind it — and
**no web code calls any of it**. There is no timer, no entry
form, no timesheet view. `components/time-tracking/` contains
only `__tests__`: a 344-line test for a `time-tracker.tsx`
that was never written, byte for byte the same shape as the
fabricated comments panel.

All 2,219 rows are seeded by `seeds/07-time-activity.ts`.

**So the scope is: build the thing, then make it billable.**

## 3. Two problems the current schema has

### 3.1 A time entry cannot reach a project

```
taskId: text("task_id").references(() => tasks.id)   -- nullable
```

`task_id` is the **only** link to work, and it is nullable. So an
entry with no task has no project, no engagement, no client and
no rate — it is unbillable by construction.

That is the common agency case, not an edge one: people log time
to *a project* ("client call", "review", "scoping") far more
often than to a specific task.

**`project_id` becomes the required link; `task_id` stays
optional refinement.** A task always has a project, so an entry
made against a task fills both.

### 3.2 `user_email` as the identity

`time_entries.userEmail` references `users.email` — the pattern
19 tables already use and none deferrable, so an email change
breaks them. Money rows must not join this way.

**`user_id` → `users.id` is added and becomes the identity**, as
in `attachments.uploaded_by` and `notifications.user_id`.

---

## 4. Schema

**Changed on `time_entries`:**

| Column | Notes |
|---|---|
| `duration` → **`duration_seconds`** | Renamed, not retyped, so call sites break rather than silently change meaning (D14) |
| `project_id` | **required** — FK, the billing link |
| `user_id` | FK → `users.id`; `user_email` retained until the read paths move |
| `is_billable` | not null, **default false** |
| `bill_rate` | integer minor units, **stamped at write** |
| `cost_rate` | integer minor units, stamped at write |
| `invoice_id` | null until billed (Project 3 adds the FK) |
| `billed_at` | |
| `source` | `timer` \| `manual` |
| `needs_review` | set when a timer ran longer than the workspace's plausible day (§6) |
| `approval_state` | `open` \| `submitted` \| `approved` \| `rejected`, default `open` (§8) |
| `locked_at` | set when approved; the column exists here, the workflow is Project 5 |
| `is_active` | **made `NOT NULL`** — it is nullable today, and the partial unique index guarding "one running timer per person" excludes `NULL` as well as `false`, so a null-flagged row would escape it |

**New — `rate_cards`:** `workspace_id`, `engagement_id?`,
`user_id?`, `role?`, `bill_rate`, `cost_rate`, `effective_from`.
Nullable scope columns are what make one table serve the whole
ladder.

---

## 5. Rate resolution

Most specific wins:

```
1. person on this engagement        (an agreed exception)
2. role on this engagement          (senior dev on the ACME retainer)
3. engagement default rate          (Project 1 already stores this)
4. person's standard rate
5. workspace default rate
```

Resolved **once, at write time, and stamped onto the entry** (D6).
Never joined at read time.

A rate change in March must not silently rewrite what January was
worth. This is the single most common way time-and-billing systems
lose their users' trust permanently, and the stamped column is the
whole defence.

**Cost rate is resolved by the same ladder**, and the two together
are margin. An agency running subcontractors can be fully booked
and unprofitable; without `cost_rate` nothing in the product can
say so.

## 6. Entry modes (D10)

**Timer** — start/stop. One running entry per person, enforced;
a second start stops the first rather than erroring, because the
alternative is a person losing an afternoon to a modal.

**Manual** — "log 2.5h against this project, yesterday".
Anyone who forgot to start the timer needs this; refusing them
produces invented timings, which is worse than an honest estimate.

`source` records which, because they have different reliability
and a manager reading a timesheet should be able to tell.

### The forgotten timer

A timer left running overnight, found next morning claiming
fourteen hours, is *the* classic time-tracking failure. Every
major tool guards it — typically with idle detection at a
5–20 minute threshold plus a discard/keep/continue prompt.

**Meridian does not do idle detection.** It is a web app, so
keyboard and mouse monitoring is unavailable without a desktop
agent — and surveillance-shaped tracking is wrong for a product
sold to freelancers and small agencies.

**Instead: flag, do not cap.** An entry longer than the
workspace's plausible day (default 10h) is kept, marked
`needs_review`, and **held out of billable value until a human
confirms it**. Capping invents a number; auto-stopping at
midnight invents a different one. The entry is real and its
duration is suspect, and those are different claims.

## 7. Days and periods (D19)

The **workspace timezone** decides which day an entry belongs to
and when a billing period ends. Entries store instants; the day is
computed in the workspace zone at read time.

Without this an entry at 00:30 UTC belongs to no particular day,
and "March" is undefined — which matters the moment a retainer
period or an invoice is built from it.

## 8. Approval state exists here; the workflow does not

The standard semantics are settled across the category:
submit → approve or reject with a required comment;
**approved time is locked until reopened**; only *open* and
*rejected* entries are editable.

The **workflow** is Project 5. The **column** is here:
`approval_state` (`open` | `submitted` | `approved` |
`rejected`) and `locked_at`, defaulting to `open`.

An entry must be able to freeze, and Project 3 will bill
against these rows before Project 5 exists. Adding the
dimension after money has been drawn from it is far worse
than carrying an unused column for two projects.

## 8a. UX — the timer is the product here

Everything else in this project is a column. The
timer is the thing someone touches eight times a day,
and its failures are all the same shape: **the person
cannot tell what state it is in.**

**A running timer is visible from everywhere.** Not
only on the page it was started from. Someone who
starts a timer, opens a task, then goes to lunch must
see it running without looking for it.

**It says which project it is running on**, not just
that something is running. "Timer running" is
useless in a workspace with nine projects.

**Elapsed time derives from the server's start
time**, never a local counter. A refresh must not
reset the clock, because people refresh.

**Switching projects warns before it stops the
first.** Stopping is correct behaviour (§6) and a
surprise if it happens silently.

**Manual entry is equal, not "advanced".** It is not
hidden behind a menu or framed as a correction.
Anyone who forgot to start the timer needs it, and
making them feel like they failed produces invented
timings — the exact thing §6 exists to avoid.

**Cost rate is never on screen for anyone who cannot
manage clients.** It is payroll. A member seeing a
cost rate sees what a colleague costs.

## 9. Out of scope

The approval **workflow** (Project 5 — until then entries are
billable the moment they are logged, which is correct for a
freelancer and wrong for an agency billing a junior's hours).
Invoicing and the `invoice_id` FK (Project 3). Budget burn and
alerting (Project 6). Utilization and realization (Projects
6–7). Expenses (Project 11). Idle detection (§6 — not
deferred, declined).

## 10. The seeded rows

2,219 entries exist, all from `seeds/07-time-activity.ts`, in the
old unit and with no project link.

**They are purged in this project.** Under D14 they are rows in a
unit that no longer exists, and the moment `is_billable` lands they
would surface as unbilled billable value — a precise, false number
telling someone what they are owed. That is the exact failure this
whole effort exists to remove.

## 11. Done means

1. A person can start and stop a timer, and log time manually,
   against a project or a task.
2. Every entry records whether it is billable and what it was
   worth, stamped at write time.
3. Changing a rate today does not alter what last month was worth.
4. Unbilled billable value is visible by client, engagement and
   person.
5. No seeded time remains.

## 12. Risks

- **`project_id` required is a migration on a table with 2,219
  rows** — resolved by purging them (§10) rather than backfilling
  a project that was never true.
- **Rate resolution is five branches and silently wrong if
  ordered incorrectly.** It gets its own unit tests, one per
  rung, plus one asserting a March rate change leaves January
  entries untouched.
- **`user_email` and `user_id` coexist during the transition.**
  Two identities on one table is exactly how this codebase
  produced its duplicate-definition bugs; the transition must not
  outlast this project.
