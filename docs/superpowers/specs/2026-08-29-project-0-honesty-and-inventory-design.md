# Project 0 — Honesty Pass & Live-Feature Inventory — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 0, first in build order
**Status:** Approved design, pending implementation plan

---

## 1. Why

Two jobs, both prerequisites for everything after.

**Honesty.** Anything user-facing that asserts something false gets
hidden or fixed *now*, ahead of the phase schedule. Unmounting a
route is zero-risk; a screen that lies is not.

**Inventory.** `DEAD_SURFACE_INVENTORY.md` catalogues what is
**dead**. Nothing catalogues what is **live but possibly not this
product** — departments, teams, calendar, templates, favorites,
API keys, the analytics and security dashboards. Until that
exists, nobody knows how much of Meridian is being kept, and every
later project is scoped against an unknown.

---

## 2. The third category

The dead-surface work found two kinds of thing: alive, and dead. The
data shows a third, and it is the largest.

| Table | Rows | Reachable from the UI? |
|---|---|---|
| `project_notes` | **0** | yes — project Notes tab |
| `note_comments` | **0** | yes |
| `calendar_events` | **0** | yes — Calendar route + settings |
| `event_attendees` | **0** | yes |
| `project_templates` | **0** | yes — Templates route |
| `template_tasks` | **0** | yes |
| `favorites` | **0** | yes |
| `api_key` | **0** | yes — API settings |
| `attachments` | **0** | yes — upload API works |
| `time_entries` | 2,219 | **no UI at all** (all seed) |

**Built, reachable, and never once used.** That is not fabrication —
these features work. It is unvalidated surface, and it costs the
same to maintain as the parts anyone uses.

The distinction that matters for this program is not *does it
work* but **does an agency or freelancer need it**. A working
feature nobody needs is still a liability: it carries schema, routes,
tests, and a place in the navigation that a needed feature could
occupy.

---

## 3. Method

For each user-facing feature, record five things and one decision.

1. **Route(s)** and nav entry
2. **API surface** backing it
3. **Tables** and their live row counts
4. **Usage** — is there evidence anyone has used it?
5. **Fit** — where does it sit in the agency/freelancer model?
6. **Decision** — keep / rework / cut / defer

Two rules carried from the dead-surface work, because they were
learned the hard way there:

- **Grep the table-name string, not the Drizzle symbol.** 47 tables
  are re-exported under a second alias, so a symbol search reports
  false zeros.
- **For any table whose symbol is an ordinary English word**
  (`files`, `tasks`, `teams`, `label label`), verify with the Drizzle
  call shape, never the bare identifier.

And one new one, from this project's own data:

- **Zero rows is a finding, not a verdict.** A feature shipped last
  week and a feature nobody ever wanted look identical in a row
  count. Check when it was built before reading anything into it.

---

## 4. Provisional classification

The inventory produces the real thing; this is the starting position,
with reasoning, to be confirmed or overturned by it.

### Keep — core to the agency model

**Projects, tasks, board, list, status columns, labels,
milestones, dependencies.** The work-management core, and the only
part with real usage.

**Attachments** (0 rows, but the upload path works). Project 4
makes it real; agencies live on deliverable files.

**Audit log** (2,342 rows). Already load-bearing, and it becomes
more so — D15a and the financial audit trail both want it.

**Notifications** (2,872 rows). Real, and Project 4 extends it.

### Keep and promote — undervalued for this audience

**Project templates** (0 rows). For an agency this is not a
nice-to-have: a website build is the same forty tasks every time,
and template-per-engagement-type is a genuine selling point. Zero
usage here reflects a product with no clients, not a feature
nobody wants. **Reconsider before cutting.**

### Rework — right idea, wrong shape

**Teams** (13 rows) **and departments** (7 rows). Agencies have
disciplines (design, engineering, copy), not departments, and
project membership already exists separately. `department-head`
has already been cut from the role model, which leaves the
`departments` table serving a role that no longer exists.
Candidate for collapsing into one concept.

**Analytics.** Keep the idea, distrust the current numbers — this
is where `Math.random()` milestone health and the fabricated 50%
lived. Project 6 replaces it with figures that derive from real
money.

### Cut or defer — decide in this project

**Calendar** (0 events). Agencies work to deadlines, but tasks
already carry dates, and every client of this product already owns
Google Calendar. High cost, unproven need.

**Favorites** (0 rows). Trivial convenience; carries a table, a
route and nav weight.

**API keys** (0 rows). Real for a SaaS eventually (Project 13),
premature now, and an unused key table is a security surface.

**Project notes + note comments** (0 rows each). Plausible for
client meeting notes — but Project 4 builds *task* comments, and
two comment systems in one product is how you get the duplicate
tables this codebase already suffers from. **Decide against the
Project 4 design, not in isolation.**

**Security dashboard.** Already resolved in the dead-surface
inventory (§H.2): drop the metrics layer, keep `audit_log`. The
route is live, so it must be repointed or unmounted in the same
commit.

---

## 5. The honesty pass

Independent of the inventory and not gated on it.

1. **`api-client.ts:491–529`** — `analytics.notifications()` returns
   `Math.random()` totals, opened/clicked counts and hourly
   engagement, plus hardcoded channel tables. Gated behind
   `this.useLive`, so production takes the live path — but it is
   one boolean from a real screen, and it is the exact shape of
   every fabrication already fixed here. **Delete the mock branch.**
2. **Any route whose backend is being removed** gets repointed or
   unmounted in the same commit, never left rendering against a
   deleted API.
3. **Any screen asserting something false** found during the
   inventory gets hidden immediately, whatever phase owns the
   feature.

---

## 5a. UX — what removal looks like

This project's whole output is *absence*, and absence
is the easiest thing to do badly.

**A cut feature leaves no trace.** No nav entry, no
route, no link from a related screen, no empty page
apologising. A half-removed feature is worse than a
kept one: it advertises a thing that is not there.

**A screen that lied says nothing rather than
something new.** Where a number was fabricated, the
honest interim is the panel *gone* or reading "not
available", not a plausible replacement invented in
the same commit. Project 6 supplies the real number
later.

**Never a disabled control with a tooltip.** If a
feature is cut, it is cut. A greyed button that
explains itself is a promise nobody scheduled.

**The inventory itself is a UX artefact for the
team** — the reason a screen vanished has to be
findable a year later by someone who never read
this spec.

## 6. Out of scope

Deleting the dead surface itself — that belongs to the phase that
touches each area (program §3), except where rule 5 forces it now.
Project 4's task-page fabrications, which have their own plan.

## 7. Done means

1. `docs/LIVE_SURFACE_INVENTORY.md` exists, covering every route
   in `apps/web/src/routes`, with a keep/rework/cut/defer decision
   and a reason for each.
2. Every "cut" has a named phase that executes it; no decision is
   left as an opinion in a document.
3. No `Math.random()` remains in any user-facing data path.
4. No route renders against a backend scheduled for removal.
5. The navigation reflects the decisions — a cut feature loses its
   nav entry in the same commit it loses its route.

## 8. Risk

**The inventory is a decision document, and decisions made without
users are guesses.** Zero rows here means "this product has no
customers", not "nobody wants calendars". The honest posture is to
cut what conflicts with the agency model (departments, favorites),
defer what is merely unproven (calendar, notes), and keep what the
model actively needs (templates) — rather than reading the row
counts as a verdict.
