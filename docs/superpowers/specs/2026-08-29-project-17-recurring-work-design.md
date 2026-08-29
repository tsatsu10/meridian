# Project 17 — Recurring Work — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 17
**Status:** Approved design, pending implementation plan

---

## 1. Why

**Retainer work is definitionally repetitive.** A
monthly report, a weekly client call, quarterly
maintenance, the same six tasks every sprint.

Meridian models retainers as an engagement type
(Project 1), derives their periods (D18), and bills
them (Project 3) — and then **every task inside one
must be typed out by hand, every month, forever.**

`recurring_patterns` exists in the schema, holds zero
rows, and appears in **no plan in this program** —
though §8 records what reading it revealed: it is a
*calendar* recurrence table and cannot hold a task
recurrence at all.

## 2. The constraint that shapes everything: no job runner *worth trusting*

D18 decided billing periods are **derived on read**
rather than materialised, because there is no
scheduler and *a missed run that silently stops
billing is worse than a computed boundary.*

That reasoning applies here and reaches a **different
answer**, which is worth being explicit about.

A period can be derived because it is a *calculation*.
**A task cannot** — it is a row someone assigns,
comments on, and completes. It has to exist.

So recurrence needs something to create rows on a
schedule.

**Correction (D39): something does run on its own, and
it cannot be trusted with this.** `node-cron` starts
three schedulers on every boot. One of them is a digest
generator whose production email path returns `false`
without sending. That is not a job runner this project
can hand a billing-adjacent responsibility to — it is
the silent-failure mode D18 was written to avoid,
already running. The conclusion below is unchanged; it
just no longer rests on "nothing exists".

### The answer: materialise on read, not on a timer

**When someone opens a project, any occurrence whose
date has passed and which does not yet exist is
created.** No scheduler, no cron, no queue.

- Nothing runs when nobody is looking — which is
  fine, because nobody is looking.
- A missed week is created the moment anyone visits,
  not lost.
- The same mechanism as Project 14's reconcile-on-read,
  for the same reason: **the fallback is the design,
  not a patch on one.**

**The cost, stated plainly:** an occurrence does not
exist until someone opens the product, so nothing can
notify anyone about a task nobody has looked at yet.

**Project 18 accepts that cost rather than removing
it** — its event set (D40) is money and decisions, not
task chatter, so an unmaterialised occurrence is not
something anyone was waiting to be told about. If a
*trustworthy* scheduler is ever built, this becomes a
scheduled call to the same function and nothing else
changes.

## 3. What recurs

**Tasks.** A named piece of work, on a schedule,
inside a project.

**Not** recurring invoices (D18 — a human presses
generate), recurring proposals, or recurring
expenses. Each is money, and money should not appear
because a date passed.

## 4. The rules that keep it sane

**A pattern generates occurrences; occurrences are
ordinary tasks.** Once created, a task is a task —
it can be renamed, reassigned, commented on and
completed like any other, and editing it does not
touch the pattern.

**Deleting a pattern never deletes its occurrences.**
The work happened. Stopping a recurrence stops future
ones.

**An occurrence is created once.** Identity is
(pattern, due date), so no amount of opening a page
twice produces two copies of the Monday report.

**Nothing is generated more than a short horizon
ahead.** A weekly task running for a year is not
fifty-two rows in a backlog nobody can read — it is
the next few, and more when time passes.

**Skipping is normal.** A client cancels the March
call; that occurrence is skipped, and April still
happens.

## 5. UX — a pattern is not a task

**The pattern is edited where it lives**, not by
opening one of its occurrences and hoping. An
occurrence says *"repeats monthly"* and links to the
pattern.

**Changing a pattern affects future occurrences
only** — and says so before saving. Silently
rewriting last month's completed tasks would be
absurd; silently doing nothing would be confusing.

**A recurring task looks like a task.** No special
column, no separate list. It carries a small marker
so someone completing it understands another will
come.

**And ending a recurrence is not deleting it.** "Stop
repeating" leaves everything that happened intact —
the same distinction as archive-not-delete
everywhere else in this program.

## 6. Out of scope

Recurring invoices, proposals, expenses (§3).
Complex recurrence grammars — "third Tuesday unless
a holiday" is a calendar product. Dependencies
between occurrences. Auto-assignment by rota.

Daily, weekly, monthly and quarterly, with an
optional end date. That covers retainer work.

## 7. Done means

1. A task can be set to repeat daily, weekly, monthly
   or quarterly within a project.
2. Occurrences appear without any scheduler running.
3. An occurrence is never created twice.
4. Editing or completing an occurrence leaves the
   pattern alone.
5. Stopping a pattern keeps every occurrence it made.
6. Only a short horizon exists at any time.

## 8. Risks

- **Materialise-on-read means a first visit can
  create several rows at once.** After a month away,
  opening a project should not feel like it exploded.
  Generate the horizon, not the backlog.
- **`recurring_patterns` already exists, empty and
  unused.** Read its shape before adopting it, and if
  it does not fit, replace it rather than bending to
  it — it was written for something nobody built, and
  the dead-surface inventory's rules apply.

  **Read now. It does not fit, and the answer is
  replace.** Its actual shape:

  ```
  event_id  NOT NULL UNIQUE
            FK → calendar_events(id) ON DELETE CASCADE
  frequency, interval, end_date, occurrences,
  weekdays, day_of_month, week_of_month,
  custom_pattern, exception_dates
  ```

  **It is not a task-recurrence table.** It is calendar
  scaffolding: `event_id` is required, unique, and
  cascades from `calendar_events`, so a row cannot
  describe a repeating *task* at all — there is nowhere
  to put one.

  Worse, **`calendar_events` holds zero events and
  Project 0 §4 proposes cutting the calendar outright**
  ("tasks already carry dates and every client of this
  product already owns Google Calendar"). Adopting this
  table would mean building retainer recurrence on top
  of a feature another project is deleting — the exact
  trap Project 7 §9 names about `user_availability`, in
  a second place.

  And its grammar is **wider than §6 allows on purpose**:
  `week_of_month`, `day_of_month` and `custom_pattern`
  encode precisely the "third Tuesday unless a holiday"
  case this spec declines. Adopting the table would
  smuggle the scope back in as columns nobody chose.

  **So: this project creates its own table, keyed to a
  project and a task shape.** Whether the old one is
  dropped follows the calendar decision and belongs to
  Project 0, not here.

  **The correction this forces:** D37 listed
  "`recurring_patterns` appeared in no plan" as a gap —
  as though a usable table were sitting idle. It is not
  one. **The gap was real and the asset was imaginary**,
  which is a different and more expensive thing to
  discover during implementation.
- **This is the second feature to depend on
  reconcile-on-read.** If a third appears, the
  pattern deserves one shared implementation rather
  than three.
