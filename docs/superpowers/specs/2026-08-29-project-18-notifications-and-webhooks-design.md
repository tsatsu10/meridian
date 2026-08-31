# Project 18 — Notifications, Digests & Webhooks — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 18
**Status:** Approved design, pending implementation plan

---

## 1. Why

Nothing in this program ever tells anyone anything.

Meridian generates invoices (Project 3), takes
payments (Project 14), requests client approvals
(Project 9) and routes timesheets for sign-off
(Project 5) — and in **every one of those cases the
other party finds out by logging in and looking.**

The competitor research says this plainly. The
agency-relevant integration patterns every PSA ships
are dominated by one shape: *invoice created / paid /
**overdue** → tell someone.* An invoice that goes
overdue silently is not a missing notification, it is
a cash-flow bug, and Project 3 has no concept of
telling anybody.

## 2. This is not greenfield, and the program was wrong about why

**Correcting a premise, not a conclusion.**

D18 and D38 both reason from "the program has no job
runner". **That is false about this codebase.**
`node-cron` is a dependency and `index.ts` starts
**three schedulers on every boot** — the digest
scheduler (`:434`), the alert-rule scheduler (`:445`)
and the scheduled-reports scheduler. D15a already
named "a notification queue, a digest generator" as
non-route surface; the program has been contradicting
itself on this point in two directions at once.

There is roughly **1,500 lines** of notification
machinery already: 15 controllers mounted at
`/api/notification`, a queue, a delivery service, a
rule engine, a grouper, digest generation and email
templates.

### And the conclusions still stand

Derive-on-read (D18) and materialise-on-read (D38)
were justified by *a missed run silently stopping
billing*. A scheduler existing does not answer that —
**this one makes it worse.** Its production email path
is a `logger.warn` and `return false`, with the real
implementation sitting in a comment block. A cron job
that runs faithfully and delivers nothing is exactly
the failure those decisions were written to avoid.

**D18 and D38 keep their conclusions and lose their
premise.** They hold *because derived state does not
trust a background process*, not because none exists.
Nothing in Projects 14 or 17 is rewritten around cron.

## 3. What is actually there, and how much of it is real

`notifications` holds **2,872 rows**, and the shape of
them settles this project's character:

| Types | Rows | Window |
|---|---|---|
| `task_completed`, `comment`, `achievement_unlocked`, `kudos_received`, `goal_progress`, `deadline_approaching`, `task_assigned`, `mention`, `project_update` | ~2,838 | uniformly ~300 each, 2026-06-22 → 2026-07-22 |
| `workspace` | 33 | 2026-03 → 2026-08, organic |
| `time-entry` | 1 | one real event |

Nine evenly-sized buckets inside one 30-day window is
a seed script, not a product — `seeds/08-analytics.ts`
writes them. Two of the types (`achievement_unlocked`,
`kudos_received`) belong to the **team-awareness
gamification this program already deleted.**

**The bell shows a fabricated feed**, the same class of
object as the 2,219 seeded time entries and the six
fabricated finance tables.

Meanwhile `lib/notifications.ts` exports a `notify`
wrapper and a `createNotificationMiddleware`, and
**nothing outside the notification module calls
either.** Not task assignment, not comments, not
invites. The machinery is wired to itself.

`notification_preferences` (0 rows) is **already ruled
dead** by the inventory. `digest_metrics` and
`email_templates` are also empty.

## 4. So this project is an adopt-or-replace, not a build

Same shape as Project 7's handling of
`user_availability`: the notification module is a
**live, mounted feature**, so **Project 0's inventory
owns the decision on it** — this project reads that
decision rather than making it.

Three things the inventory must settle before a line is
written here:

1. **The module.** Adopt the queue, delivery service,
   grouper and rule engine, or replace them. 1,500
   lines of scaffolding for a feature nobody wired is
   not automatically worth keeping.
2. **Which email service survives.** There are
   **three**, and here is who actually imports each —
   an earlier draft of this list guessed and was wrong,
   which is the whole reason the inventory does this
   rather than a spec:

   | Service | Real consumer | Notes |
   |---|---|---|
   | `services/email/email-service.ts` | `auth/email-verification-service.ts` | "Unified delivery, supports SendGrid / SES / SMTP" — **no `nodemailer` import** |
   | `services/email-service.ts` | `notification/services/notification-delivery.ts`, `rules/rule-engine.ts` | **Real `nodemailer`.** Its header says "for sending invitations and notifications", but **nothing sends invitations** — those endpoints are commented out (D48) |
   | `notification/services/email-service.ts` | `notification/services/digest-scheduler.ts` | **The simulated one.** Production path is `logger.warn` + `return false` |

   So the "unified" one is not used by the notification
   stack, the one the notification stack uses is named
   for a feature that does not run, and the digest path
   uses the one that cannot send. **Exactly one should
   exist**, and the choice is the inventory's.
3. **The seeded rows and the gamification types.**
   They go the way the seeded time entries go.

**If the inventory has not decided, that is a blocker
for this project, not a detail.**

## 5. The design: one event stream, three sinks

```
domain action ──> event ──┬──> in-app notification
                          ├──> email (immediate or digest)
                          └──> outbound webhook
```

**Events are emitted by the feature that owns the
fact**, never by a scheduler scanning for changes. An
invoice knows when it was issued; nothing needs to poll
for that.

**One exception, and it is the important one:
overdue.** Nothing *happens* when an invoice becomes
overdue — a date simply passes. That is the one event
with no actor, and it is the single most valuable thing
this project delivers. It follows D38: **the overdue
event is materialised on read**, when anyone opens the
invoice list or the dashboard, and idempotently — an
invoice goes overdue once, not once per page view.

### The event set

Deliberately small, and every one of them is money or a
decision someone is waiting on:

- `invoice.issued`, `invoice.overdue`, `invoice.paid`
- `payment.received`, `payment.failed`
- `approval.requested`, `approval.decided`
- `proposal.viewed`, `proposal.accepted`, `proposal.declined`
- `timesheet.submitted`, `timesheet.approved`, `timesheet.rejected`
- `engagement.ending` (D37's `ends_on` watch)
- `budget.exceeded` (Project 6's warning, delivered)

And two that are **in the catalogue but bell-only** —
never emailed by default, never webhooked — because
Project 4 needs them and they must not become a second
notification path (below):

- `task.mentioned`, `task.commented`

**Seventeen in total.** The count is stated because the
plan asserts it: an event added to the union without a
catalogue entry would silently deliver nowhere.

**Task-level noise never reaches email or a webhook.**
Every comment and status change becoming an email is
how a notification system trains people to ignore it,
and Project 4 already puts that activity where it
belongs — on the task.

That is a statement about **email and webhooks, not
about the bell**, which is why the two task events sit
in the catalogue rather than outside it: one stream,
different sinks. Project 4's mentions and watched-task
comments are in-app notifications and belong there;
they ride this stream, default to **no email**, are
**digest-only** when someone opts in, and are **never**
webhooked. Project 4 §6.4 records the same boundary
from its side — it must not write to `notifications`
directly and create a second path.

### Half this set belongs to features already built

The build order puts this project at position seven, so
its events divide in two, and the halves have different
work in them:

**Retrofitted** — Projects 3, 12 and 14 ship before
this one and will already be writing invoices,
proposals and payments with no events at all. Their
emission points are added *by this project*, which
means touching three finished features. Each addition
is a line in a controller that already owns the fact;
none is a redesign. **Budget for it explicitly** rather
than discovering it as scope.

**Native** — Projects 5, 6 and 9 ship after this one
and emit from the start. Their specs say so.

**Bulk writes emit nothing.** Project 15 imports
thousands of historical rows in one action, and
replaying them would hand every webhook subscriber a
few thousand deliveries. Suppression is per batch and
explicit — Project 15 §4 rule 4 states it from its
side, and it is a property of *this* stream, so any
future bulk path inherits the same rule rather than
rediscovering it.

**And one event belongs to nobody yet:**
`engagement.ending` watches `ends_on` (D37). No project
in the program currently owns that watch — Project 1
models the column and nothing reads it. It is the same
shape as `invoice.overdue`: **a date passing, with no
actor**, so it is materialised on read here, by the
same mechanism, and this project owns it.

### Every event carries workspace context

D15a's rule, applied at the point it is most often
broken: the literature names background jobs, queues
and exports as exactly where tenant context silently
disappears. An event without a `workspace_id` is not
deliverable and must not be constructible.

## 6. Delivery

**In-app is the default and always happens.** It costs
nothing and is never wrong.

**Email is opt-in per event type, per person**, with an
immediate-or-daily-digest choice. The digest generator
already exists; whether it is adopted is §4's question.

### A daily digest needs a timer, and §2 just called timers untrustworthy

That is a contradiction inside this spec, and left
unstated it is the exact failure §12 warns about — the
next reader finds "no scheduler worth trusting" beside
"daily digest" and reverses the wrong half.

**The resolution is a trust gradient, not a retreat.**
D18's argument was never that schedulers are unusable;
it was that **a missed run must never silently stop
billing.** A missed digest is a late digest. Nobody is
owed money differently because of it.

So, stated once and quotably:

- **Cron may carry conveniences.** The daily digest is
  one. If it misses a day, the next one covers the
  window, and §9's honesty rule makes the window
  visible.
- **Nothing money-correct may depend on it.** Invoice
  generation, period boundaries, rollover, recurrence
  and `invoice.overdue` are all derived or materialised
  on read, and stay that way even after a trustworthy
  scheduler exists.
- **Immediate email is not scheduled.** It is sent on
  the event, in the request path that produced it.

The test for any future feature: *if this never ran,
would someone be owed money they do not get, or believe
something false?* If yes, it does not go on the timer.

**Email must actually send.** A configured SMTP path,
or the feature is not built. Shipping a second
`logger.warn` would repeat the exact defect this
project exists to fix, and D16's reasoning does not
apply here — D16 refused to *deliver invoices to
clients* on Meridian's mail reputation. **Telling your
own signed-in user their invoice is overdue is a
different act to a different recipient**, and it is
the one the product cannot do without.

**Nothing is sent to a client by this project.** Client
communication stays inside Project 9's portal, where it
is scoped and recorded.

**But this project unblocks it.** Project 9 §5 said
"either Project 13 lands the mail path first, or this
project does — it cannot be nobody", and Project 13 was
then deferred indefinitely (D31), leaving Project 9
depending on something that will never be built. **This
project lands it**, and ships first. Project 9 inherits
a working sender and owns the widening to client
recipients, including bounce handling — which is a real
deliverability commitment, because a client who never
gets the email has no other way to know something is
waiting.

## 7. Webhooks — the whole integration story, cheaply

The program has **no integration story at all.** D2 and
D16 assume a human exports to accounting software,
while Streamtime, Synergist and Productive all ship
Xero/QuickBooks/Zapier as headline features.

Building connectors is a product in itself. **One
outbound webhook on the same event stream gives us
Zapier, Make, n8n and Slack at once** — and that is the
entire proposal.

- A workspace registers a URL and picks event types.
- The payload is the event, versioned, with a
  `workspace_id` and no rows the subscriber did not ask
  for.
- **Signed** with a per-endpoint secret and a timestamp,
  so a receiver can verify it and reject replays.
- **Retried with backoff, then disabled with a visible
  reason.** An endpoint that has been failing for a week
  is dead, and silently retrying it forever is how
  queues become landfill.
- **Deliveries are inspectable** — status, response
  code, and a manual redeliver. Every integration
  support conversation is "did it fire?", and the
  answer must not be "check the logs".

**Not** inbound webhooks, not an app directory, not
OAuth for third parties, not a Zapier app listing.
Outbound only.

## 8. The accounting export, hardened

D2's "track and export" has always been the accounting
answer, and the export was never specified beyond
existing.

**It becomes a real, column-mapped export** — an
invoice-and-line CSV whose columns are named for what
an accountant maps them to, with the client identifier,
tax code, currency and issue date present, and
documented. Not a dump of internal column names.

This is deliberately **not** a Xero or QuickBooks API
sync. Two OAuth integrations with chart-of-accounts
mapping is a project of its own, and §7's webhook plus
a clean CSV covers the same ground for a five-person
agency at a fraction of the surface.

## 9. UX — the failure mode is noise, not silence

**A notification is a thing to act on, or it should not
exist.** The current fabricated feed —
`achievement_unlocked`, `kudos_received`,
`goal_progress` — is the anti-pattern in the codebase
already: a bell nobody opens twice.

**Overdue and failed payments read as attention, and
nothing else does.** If everything is urgent the badge
is decoration.

**Every notification links to the thing itself**, not
to a list containing it.

**Preferences are per event type, and the default is
conservative.** A product that emails everything on
signup is uninstalled by the second day. **Money events
and blocked decisions default on; everything else
defaults off.**

The second half of that rule is load-bearing and was
missing from an earlier draft. A submitted timesheet
carries no money, but **nothing proceeds until someone
acts on it** — Project 5 §7b depends on this wording,
and under "money only" its events would have defaulted
silently off, which is the hole that project exists to
close. The same applies to a requested approval.
"Waiting on a person" is the test, not "has an amount".

**Marking read is not the only exit.** An overdue
invoice stays surfaced until it is paid or written off,
because dismissing it does not make it untrue.

**Webhook settings say what happened, in plain
language.** "Last delivery failed 4 hours ago —
502 from your endpoint" and a redeliver button, never a
green dot that means nothing.

**Digest emails are honest about their window.** "12
things since Monday", with the count matching the
contents, and **no email at all when nothing happened.**
A daily digest that arrives empty is how a digest
becomes a filter rule.

## 10. Out of scope

Inbound webhooks and a public API for third parties.
Native Xero/QuickBooks/Slack connectors (§7, §8).
SMS and push. In-app real-time transport — the bell
polls; WebSockets were removed from this fork and
bringing them back for a badge count is not worth it.
Notification rules and conditions authored by users —
the existing rule engine may be adopted, but authoring
a rule language is not this project.

## 11. Done means

1. Project 0's inventory has ruled on the notification
   module, the three email services, and the seeded
   rows — and this project follows it.
2. A domain event exists for each item in §5, emitted by
   the feature that owns the fact.
3. `invoice.overdue` is produced on read, idempotently,
   with no scheduler required.
4. Every event carries a workspace and cannot be built
   without one.
5. Email sends for real, is opt-in per event type, and
   nothing goes to a client.
6. A signed, retried, inspectable outbound webhook
   delivers the same events.
7. The accounting export has documented, mappable
   columns.
8. No notification exists that a user cannot act on.

## 12. Risks

- **The premise correction is load-bearing, and it was
  in more places than first counted.** D18, D38,
  Project 17 §2, **Project 3's spec and plan, Project 5
  §2, Project 6 §2 and the program's own §8c** all
  asserted "no job runner" in prose — eight places, not
  four. All are corrected. Project 14 turned out **not**
  to be one of them: it argues poll-on-read from the
  unreliability of mobile-money callbacks, which is a
  different and still-correct reason. The risk remains
  live for anything written next: the sentence is
  quotable and wrong, and the half worth keeping is the
  conclusion.
- **Adopting 1,500 lines is not obviously cheaper than
  replacing them.** It was written for a feature nobody
  wired, it is the same authorship as the six dead
  finance tables, and the inventory should read it
  before assuming it is a head start.
- **This is the third feature to depend on
  materialise-on-read** — after Projects 14 and 17.
  Project 16's risk section said a third would justify
  one shared implementation. **This is the third.**
- **Email is a deliverability commitment.** D16 avoided
  owning it. This project owns it for internal
  recipients only, and that boundary must not erode
  into "and the client too" one ticket later.
