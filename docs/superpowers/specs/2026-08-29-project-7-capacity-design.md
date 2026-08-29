# Project 7 — Capacity & Utilisation — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 7
**Status:** Approved design, pending implementation plan

---

## 1. Why

Project 6 answers *did that work earn money*.
This one answers **can we take this on, and who is
drowning** — the two questions an agency owner asks
before saying yes to a client.

## 2. Two numbers, and they are not the same

**Utilisation** = billable seconds ÷ available
seconds. *How much of what we pay for is sold.*

**Capacity** = available seconds − committed seconds,
looking **forward**. *What can we still take.*

Utilisation is history; capacity is a forecast.
Products that conflate them produce a number that is
neither, and it is the most common failure in this
part of the category.

## 3. What "available" means, and why it is not 40

**Read the table before adopting it.** Its full shape
is `id`, `user_id`, **`status`, `status_message`,
`status_emoji`, `auto_status`, `manual_status_until`**,
`timezone`, `working_hours_start`, `working_hours_end`,
`working_days`.

That is a **presence table** — Slack-style "away, back
at 3" — with four scheduling columns attached. The four
this project needs are real and correctly shaped; the
table they live in is built for a different question,
and Project 4's inventory separately keeps a `user_status`
table on the grounds that "a separate, *working* module
uses the good definition". **Two presence concepts
already exist**, and this project should not become the
reason a third survives.

**What that means concretely:** adopt the four columns'
*shape*, not necessarily the table. If Project 0 cuts
the presence cluster, the working pattern moves
somewhere that belongs to this project — and it must
move, because it is the input everything here computes
from.

`user_availability` already carries `timezone`,
`working_hours_start`, `working_hours_end` and
`working_days` — the right shape, zero rows.

**It is not this project's to own.** It belongs to the
`smart-profile` cluster (a 250-line service behind
`/api/smart-profile`), whose fate **Project 0's
inventory decides**. This project either adopts it or
replaces it, and that decision is read from the
inventory rather than made here.

Whichever way: available time comes from a person's
declared working pattern, in **their own timezone**,
not from a hardcoded 40-hour week. An agency with a
four-day-week designer and a part-time bookkeeper
computes nonsense otherwise.

**Nobody's availability defaults to full time
silently.** A person with no pattern set is
`unknown`, not 40 hours — Project 6's rule, applied
here.

## 4. Utilisation reads actual time, never approval state

An unapproved hour was still worked.

Utilisation that moves when a manager clicks approve
is measuring the manager, not the work. It reads
`time_entries` as logged — the same rows, before
Project 5's workflow touches them.

**Billable ÷ available**, using `is_billable`, never
`bill_rate`: an hour with no rate set is still
billable time, and excluding it would flatter the
number.

## 5. Commitment, and what it is not

Capacity needs to know what a person is **expected**
to do. There are two honest sources and one dishonest
one:

- **Assigned tasks with estimates and dates** —
  `tasks.estimated_hours` exists, and dates exist.
- **An explicit allocation** — "Ama is on the ACME
  rebuild, 2 days a week, through March."

The dishonest one is **inferring commitment from past
time**. It says a busy person will stay busy and a
free one will stay free, which is exactly backwards
for planning.

**This project adds explicit allocations**, and reads
task estimates where they exist. Where neither is
present, capacity is **unknown for that person** and
says so.

## 6. Overallocation warns; it never refuses

Booking someone past their capacity is a fact to
show, not an action to block. Agencies deliberately
overbook, and a tool that refuses it will be worked
around within a week — after which its numbers are
fiction.

## 6a. UX — a grid people read in five seconds

Capacity is looked at while someone is on the phone
deciding whether to say yes. It is a glance, not a
study.

**Utilisation and capacity are visually distinct and
verbally labelled.** "Billable, last 30 days" and
"Free, next 4 weeks" — one is history, the other a
forecast, and a grid that shows both as bars invites
the wrong conclusion.

**A person with no working pattern reads
"unknown", with the reason and a way to fix it.**
Never 0%, never 40 hours, and never quietly omitted
from the list — the omission is how someone
disappears from planning.

**Over-allocated is visible and never blocked.**
Agencies overbook deliberately. A tool that refuses
gets worked around within a week, after which its
numbers are fiction.

**Over 100% is shown, not clamped.** Someone working
sixty hours in a forty-hour week is exactly what this
screen exists to surface.

**A member sees only themselves.** Not a filtered
grid with everyone greyed — their own row, and
nothing suggesting there is more.

## 6b. Unavailability — reversing a decline

Project 5's §8 declined leave and absence, and an
earlier draft of this spec declined it again by
reference. **Both were wrong, and the second one
corrupted this project's numbers.**

Availability here is computed from a weekly working
pattern. So **a person on two weeks' leave reads as
eighty free hours**, and the capacity grid says yes
to work nobody can do — which is the one thing this
project exists to prevent.

A declined feature that quietly breaks another
feature is not out of scope. It is a bug with a
justification.

### What is in scope, and what is still not

**In: unavailability.** A person is unavailable
between two dates, with an optional note.
`availability_exceptions`: person, from, to, reason.
It subtracts from available time. That is all.

**Still out: leave *management*.** Entitlements,
accrual, balances, carry-over, approval workflows,
public-holiday calendars, sick versus annual, and
anything resembling HR. An agency of five does not
need them, and every one is a policy question this
product should not hold an opinion about.

The distinction is deliberate: **this product needs
to know somebody is away. It does not need to know
why, or how many days they have left.**

## 7. Out of scope

Leave *management* — entitlements, accrual, balances,
approval, holiday calendars (§6b). Skills-based
matching. Cost optimisation and auto-levelling.
Hiring forecasts. Non-human resources.

## 8. Done means

1. Utilisation is billable ÷ available, per person,
   team and workspace, over a chosen window.
2. It does not move when time is approved.
3. Available time comes from declared working
   patterns in each person's timezone.
4. A person with no pattern reads `unknown`, never
   40 hours.
5. Allocations can be made and are visible as
   forward commitment.
6. Overallocation is shown, never blocked.
7. Capacity says `unknown` where there is neither an
   allocation nor an estimate.

## 9. Risks

- **`user_availability`'s ownership is undecided.**
  This project must not quietly adopt a table another
  project is deleting. Read Project 0's inventory
  first; if it is unresolved, that is a blocker, not
  a detail.

  **And it very nearly was.** Project 0's plan did not
  mention `smart-profile` or `user_availability` at
  all — this spec deferred a blocking decision to a
  document that had never been told it owned one. It
  is now **Step 2c** of Project 0's Task 3. Confirmed
  while fixing it: `routes/smart-profile.ts` is
  mounted at `/api/smart-profile`, and
  `user_availability` holds **zero rows**.

  If the table is kept, **someone must own the screen
  that fills it in.** A table with the right shape and
  no way to enter data is how it reached zero rows,
  and this project reads `unknown` for every person
  until that changes — which is honest, and useless.
- **Utilisation is a management number and will be
  read as a performance measure.** The design's job is
  to make it *accurate*; how an agency uses it is
  theirs. But defaulting unknown availability to full
  time would make a person look idle for a reason
  that is a missing setting, and that is the
  product's fault.
- **Estimates are optional and usually absent.**
  Capacity built mostly on task estimates will be
  mostly unknown, which is honest and may be
  useless. Allocations are the load-bearing source;
  estimates refine.
