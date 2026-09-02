# Meridian Feature Ledger

**Date:** 2026-09-02
**Method:** every line below was checked against the running database and the
mounted routes, not against the plans. Row counts are the evidence — they
separate a feature that works from one that was only ever written.

| | Count |
|---|---|
| Keep — works today | 21 |
| Keep — fix first | 4 |
| Undecided (Project 0 rules) | 7 |
| To build | 19 |

---

## 1. Keep

The work-management core is real and carries live data. This is the part of
Meridian that already behaves like a product, and everything commercial hangs
off it.

### 1.1 Works today

| Feature | What it is | Evidence |
|---|---|---|
| **Workspaces** | The tenant boundary. Every client, project and invoice hangs off one, and it is the scope every permission check answers to. | 31 rows |
| **Projects** | Containers for work. They gain a client and an engagement in Project 1 — today they float free of any commercial relationship. | 28 rows |
| **Tasks** | Assignees, dates, priorities, estimates, descriptions. The single most exercised surface in the product. | 410 rows |
| **Board, list, timeline & calendar views** | Four ways to read the same tasks. Drag-and-drop kanban with custom columns, a dense list, and a timeline. | 4 views |
| **Custom status columns** | Boards adapt per project. Default columns were virtual until recently; they are now real rows that can be reordered and inserted between. | 27 rows |
| **Milestones** | Dated checkpoints inside a project, with progress derived from the tasks credited to them. | 42 rows |
| **Task dependencies** | This blocks that. Already in real use, and the input any future scheduling would need. | 111 rows |
| **Labels** | Free-form tagging across tasks, and the most-used classification in the product by a distance. | 116 rows |
| **Goals** | Objectives with progress. Heavily populated, though whether it earns its place in an agency tool is a Project 0 question. | 183 rows |
| **Accounts & sign-in** | Email and password, two-factor, password reset, email verification, session management. Rebuilt this year and audited twice. | 63 users |
| **Roles & permissions** | A permission matrix, workspace-scoped assignment, and custom roles verified against real Postgres. Reduced from eleven roles to five in Project 0. | 49 assignments |
| **Members & teams** | Who is in a workspace and how they group. Departments exist too, but lose their reason to when `department-head` is cut. | 57 members |
| **Audit trail** | Who changed what, with before and after values. Real history, and the natural home for rate changes and invoice voids rather than a new table. | 2,287 rows |
| **Search** | Across projects and tasks, with a command palette. | live route |
| **Activity feed** | A per-workspace record of what happened. Thin today, and it becomes load-bearing when the task page is rebuilt. | 10 rows |
| **Profiles & avatars** | Name, phone, photo upload. Audited and repaired — every file upload in the product was failing before that pass. | live route |
| **Settings** | Workspace, profile, appearance, security, API keys, keyboard shortcuts. The sidebar had never rendered until it was fixed this year. | 12 screens |
| **API keys** | Programmatic access. Empty today, but the mechanism is real and it pairs with the webhooks arriving in Project 18. | 0 rows |
| **Time tracking — API only** | **Kept as a foundation, not as a feature.** The endpoints work; there is no web UI at all, and all rows are seeded. Project 2 makes it real and purges them. | 2,219 rows, all seeded |
| **Project notes** | Long-form notes against a project. Zero rows, and its fate is decided **against** the new task-page design rather than in isolation — two comment systems is how this schema got its duplicates. | 0 rows |
| **Favourites** | Pin a project or task. Small, cheap, and unexercised. | 0 rows |

### 1.2 Keep, but fix before anything is built on it

| Feature | The problem | Evidence |
|---|---|---|
| **Workspace invitations** | **Broken at three layers, and one of them is live.** The generate-link endpoint works, writes a real invite row and hands back a URL — but no route matches that URL, the screen that exists reads its token from a query string instead, and the accept endpoint is commented out. A manager can send a colleague a link today that dead-ends. The button gets disabled immediately; Project 8 builds the flow. | 404 on accept |
| **Notifications bell** | Of 2,872 notifications, **2,838 are seed data** — nine evenly-sized buckets inside one 30-day window, two of them belonging to gamification that has been removed. Nothing outside the notification module ever creates one. Project 18 rebuilds it on a real event stream. | 34 real of 2,872 |
| **File attachments** | The upload path exists in code and **has never run**. Its comment column has no foreign key while the new file-visibility rule inherits through a join on it, and it is one owner column away from needing a rethink. | 0 rows |
| **Task detail page** | Comments, files and activity are **fabricated** — the panels render invented content against no data. Project 4 replaces the whole page. | 3 fake panels |

### 1.3 Undecided — Project 0's inventory rules on these

| Feature | The question | Evidence |
|---|---|---|
| **Calendar** | Zero events. Tasks already carry dates and every customer owns Google Calendar. Proposed **cut** — which also drops the recurrence table hanging off it. | 0 events |
| **Project templates** | Fully built — eight controllers, five components, a route — and never used once. Proposed **keep and promote**: a website build is the same forty tasks every time. | 0 rows |
| **Notification engine** | Roughly 1,500 lines — a queue, delivery service, grouper, rule engine, digests — wired only to itself. Adopt or replace, and the default is replace. | ~1,500 lines |
| **Email delivery** | **Three separate email services exist.** Exactly one should. The one the notification stack uses is named for a feature that does not run; the one the digest path uses cannot send at all. | 3 services |
| **Working hours & presence** | A presence table with four scheduling columns bolted on. Capacity planning needs those four columns' shape — not necessarily the table they live in, and not a third presence concept. | 0 rows |
| **Analytics & reporting screens** | The surface where invented milestone health and a hardcoded score lived. Project 6 supplies the first numbers that are actually true. | pending |
| **Monitoring, security & system health** | Operator-facing dashboards with real backing data. They work; whether an agency tool ships them is a product question, not a technical one. | pending |

### 1.4 Removed already, and not coming back

Mood check-ins, kudos, skills and the rest of the team-awareness cluster; six
finance tables shaped like the outputs of a billing system that never existed;
the backlog page, whose data was hardcoded empty from the day it was written;
and the dead file-versioning subsystem built on a table nothing ever wrote to.

---

## 2. Build

Numbered by stable project ID and listed in build order. The first five turn a
task tracker into something a freelancer can run a business on; the rest are
what the second person in the room needs.

### 2.1 The commercial spine

| # | Project | What it delivers |
|---|---|---|
| **P0** | Honesty pass & feature inventory | Nothing false left on screen, and a recorded keep / rework / cut / defer decision for all 57 routes. Also cuts eleven roles down to five, because two later projects build permissions on that set. |
| **P1** | Clients & engagements | The commercial anchor. A client is who you invoice; an engagement holds the terms — retainer, fixed fee, or time and materials — with its own rate, budget, period and payment terms. Projects hang off engagements. |
| **P2** | Billable time & rates | The join between work and money. A timer and manual entry, a billable flag, and bill and cost rates **stamped at write time** so a rate change never rewrites what last month was worth. Includes the web UI time tracking has never had. |
| **P12** | Proposals & contracts | Quote, send a link, get it signed. Accepting the proposal **is** signing the contract, and it creates the engagement with the agreed terms copied onto it. Simple electronic signature with an audit trail and a content hash of exactly what was signed. |
| **P3** | Invoicing & delivery | Unbilled time becomes a numbered, immutable invoice — gapless numbering per workspace, reset annually, allocated only at issue. Rounding applied per line, never per entry. Renders to print, exports to CSV, and the same hour can never be billed twice. |
| **P14** | Invoice payments | A client pays and the invoice knows. One rail-agnostic payment object with card first, partial and over payment both visible, signed idempotent callbacks, and a pending payment reconciled **on read** so a lost webhook is recovered rather than waited on. |
| **P18** | Notifications & webhooks | The product finally tells someone. One event stream, three sinks: the bell, real email, and a signed outbound webhook that reaches Zapier, Make, n8n and Slack at once. **An overdue invoice is the event nothing could produce before** — nobody acts, a date simply passes. |

### 2.2 Living in it, and running a team

| # | Project | What it delivers |
|---|---|---|
| **P4** | The real task page | Comments with **client-visible or internal** as a first-class choice, mentions validated against that boundary, watchers, real file attachments and a true activity feed. Replaces the three fabricated panels. |
| **P5** | Timesheets & approval | A week of someone's hours, submitted and signed off before it reaches an invoice. Off by default — a freelancer billing their own hours needs nobody to check them. Approved time locks. |
| **P6** | Profitability & forward revenue | Budget burn, margin from stamped cost rates, and **realization** — how much billable work actually became an invoice. Plus booked revenue: signed retainers and accepted proposals, as two separate lines. Nothing is stored; every figure is a query you could check by hand. |
| **P7** | Capacity & utilisation | Who is free and who is drowning. Utilisation looks backwards, capacity looks forward, and the two are never blended. Availability comes from declared working patterns in each person's own timezone — never a hardcoded 40-hour week — and time off subtracts from it. |
| **P8** | Solo mode | A freelancer signing up should not meet workspaces, role assignment and team management. Same tables, fewer screens, and it flips to team mode the moment somebody accepts an invite. Signup asks for an email, a name and a password — nothing else. |
| **P9** | Client portal & approvals | A place to send the client. Scoped to their own engagements, with sign-off on deliverables recorded against the exact version they saw, and comments that stay where they can be found instead of in an email thread. |
| **P10** | Custom fields & saved views | Adapts to how a team works. Fields stored as indexed JSON on the entity rather than a join per field, and a saved view is a filter, grouping, sort and column set — over one shared list-query shape the six existing list screens do not have yet. |
| **P11** | Expenses & pass-through costs | The other half of what a client owes. A receipt, a markup, and a clear line between what you absorb and what you rebill — without which margin is wrong by exactly the cost of every subcontractor and stock photo. |

### 2.3 Named, not yet scheduled

| # | Project | What it delivers |
|---|---|---|
| **P15** | Import | The switching barrier. The average freelancer has two years and 2,000+ time entries somewhere else, and re-typing them is 40 hours. CSV with column mapping, a dry run that lists every skipped row and why, and an undo for the whole batch. **Imported rows notify nobody.** |
| **P16** | Deliverable versions | v1, v2, v3 — and which one the client approved. Numbers assigned rather than typed, versions immutable, and a new one supersedes without un-approving or deleting the last. Answers the question every deliverable eventually raises. |
| **P17** | Recurring work | Retainer work is repetitive by definition — the same monthly report, the same weekly call. Daily, weekly, monthly or quarterly, generated a short horizon ahead, and stopping a recurrence never deletes what it already made. |
| **P13** | Subscriptions & seats | **Deferred indefinitely.** Meridian's own billing. The first customers are invoiced by hand, and the processor's merchant-country rules depend on where the company is incorporated — a question to answer before this is scheduled, not during. |

---

## 3. What this list does not answer

Every feature in the Build column exists in Productive, Scoro, Teamwork,
Streamtime or Bonsai. Together they make Meridian credible in its category;
none of them is a reason to switch to it.

The differentiator that was here — being the only serious agency system that
could take payment in a market the incumbents structurally cannot serve — was
traded for a larger audience (D49). **What replaces it is a question for the
agencies you can talk to, not for another planning pass.**

---

*Verified against the running database, 2026-09-02. 19 projects, ~200 tasks,
2 executed. Published as an artifact at the same date; keep the two in step
if either changes.*
