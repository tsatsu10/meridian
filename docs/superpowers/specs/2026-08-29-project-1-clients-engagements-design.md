# Project 1 — Clients & Engagements — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 1 of 11
**Status:** Approved design, pending implementation plan

---

## 1. Why this is first

Every commercial question in the program resolves through an
engagement. *What is this hour worth?* — the engagement's rate. *Can
we still bill it?* — the engagement's budget. *Who do we invoice?* —
the engagement's client. Nothing in Projects 2 or 3 can be built
before this exists, and it is small.

Today `projects` has **no client column at all**. A project belongs
to a workspace and an owner. There is no `clients` table, no
`engagements` table, and no contract terms anywhere.

---

## 2. A naming collision to settle before anything else

Meridian is about to contain two different things called "client":

| | What it is | Lives in |
|---|---|---|
| **`client` role** | A *person* who logs in — an RBAC role | `role_assignment` |
| **`clients` entity** | A *company* you invoice | new `clients` table |

They are related and they are not the same. A client company has
several contacts; zero, one, or several of those contacts may
eventually be given a login carrying the `client` role (Project 9).
A `client`-role user may exist with no `clients` row at all.

**Rule adopted here:** in code, UI and docs, the company is a
**client**, the person is a **contact**, and the RBAC role is
always written as **`client` role** — never bare "client" — wherever
both could be meant. The link between them (`client_contacts.user_id`)
is nullable and stays unused until Project 9.

---

## 3. Entities

### 3.1 `clients`

The company you bill.

| Column | Notes |
|---|---|
| `id`, `workspace_id` | workspace-scoped, like every other entity |
| `name` | required |
| `legal_name` | optional; what goes on the invoice if set |
| `currency` | ISO-4217, **per client** (D8) |
| `billing_email` | where invoices go |
| `billing_address` | text |
| `tax_reference` | optional; printed on the invoice, never validated |
| `notes` | |
| `is_archived` | archived, never deleted — invoices reference it forever |
| `created_at`, `updated_at` | |

Unique on `(workspace_id, lower(name))` — two clients with the same
name in one workspace is always a mistake.

**Currency is fixed once an invoice exists** for the client. A
client's currency changing after they have been invoiced would
silently reinterpret historical money. Enforced in the service,
tested.

### 3.2 `client_contacts`

A client is a company; you email a person.

`id`, `client_id`, `name`, `email`, `role_title`, `phone`,
`is_primary`, `user_id` (**nullable**, unused until Project 9),
`created_at`.

At most one primary contact per client, enforced by a partial unique
index.

### 3.3 `engagements`

The commercial container — the entity this project exists for.

| Column | Notes |
|---|---|
| `id`, `workspace_id`, `client_id` | |
| `name` | "2026 Retainer", "Website Rebuild" |
| `type` | `retainer` \| `fixed_fee` \| `time_and_materials` |
| `status` | `draft` \| `active` \| `paused` \| `closed` |
| `starts_on`, `ends_on` | `ends_on` nullable for open-ended retainers |
| `default_bill_rate` | integer minor units (D14); rate cards refine this in Project 2 |
| `budget_amount` | integer minor units, nullable |
| `budget_seconds` | nullable — hours are presented, seconds are stored (D14) |
| `period` | `monthly` \| `quarterly` \| `none` — retainers only |
| `rollover` | `expire` \| `carry` \| `carry_capped` (D9) |
| `rollover_cap_seconds` | nullable; required when `rollover = carry_capped` |
| `rounding_increment_minutes` | `0` = none (D13); default `0` |
| `notes`, `is_archived`, timestamps | |

### 3.4 `projects` gains `engagement_id`

**Nullable, deliberately and permanently.**

A project with no engagement is **internal work** — the agency's own
website, admin, business development. Time logged against it is
non-billable by construction, which is the honest model: an agency
genuinely does work that no client is paying for, and forcing every
project under a fake "Internal" client would corrupt every
client-level report.

The 28 existing projects are all demo data and migrate to
`engagement_id = NULL`.

---

## 4. What each engagement type actually needs

The three types are not cosmetic; they answer *"can I still bill
this?"* differently.

**`retainer`** — `period` and one of `budget_seconds` /
`budget_amount` are required, plus a `rollover` policy. The
question it answers is "how much of this period is left", so it is
the only type that needs period boundaries and rollover.

**`fixed_fee`** — `budget_amount` required, `period` is `none`.
Time is still tracked in full, but it drives **margin, not
billing**: the client pays the fixed amount whatever the hours. An
agency that stops tracking hours on fixed-fee work cannot tell a
profitable engagement from a ruinous one, which is the most common
way agencies lose money without noticing.

**`time_and_materials`** — `default_bill_rate` required.
`budget_amount` is optional and means a **not-to-exceed cap**: a
warning threshold, not a hard stop, because refusing to record work
that genuinely happened produces false data. Project 6 does the
alerting; Project 1 only stores it.

Validated at the service boundary per type, not by a single
schema-wide constraint that would have to be `NULL`-permissive
everywhere.

---

## 5. Permissions

Two new keys, added to the matrix and the generated web mirror:

- `canViewClients`
- `canManageClients` — create, edit, archive clients and engagements

| Role | View | Manage |
|---|---|---|
| `workspace-manager` | ✅ | ✅ |
| `project-manager` | ✅ | ✅ |
| `member` | ✅ | ❌ |
| `contractor` | ❌ | ❌ |
| `client` role | ❌ | ❌ |

**A `client`-role user must not see the clients list** — it is the
roster of every other company you work for. Asserted by a test, not
left to the UI.

`contractor` is excluded for the same reason at lower stakes: a
subcontractor sees the work they are assigned, not the client
book.

---

## 6. UX — surfaces, and the type-first form

- **Clients list** — name, engagements, open value, last activity.
  Archived hidden by default.
- **Client detail** — contacts, engagements, projects, and (from
  Project 3) invoices.
- **Engagement create/edit** — the form is **type-first**: choosing
  the type decides which fields appear, so a fixed-fee engagement
  never shows a rollover policy. A single form showing every field
  with most disabled is how people end up with a retainer that has
  no period.
- **Project form** gains an engagement picker, grouped by client,
  with an explicit **"Internal — no client"** option. Not a blank
  default: leaving it empty must be a choice someone made, not one
  they missed.
- **Rounding and rollover are labelled in plain words** on the
  engagement form — "Round each invoice line up to the nearest 15
  minutes", not "increment: 15". These are terms someone agreed with
  a client and will be asked about later.

---

## 7. Decisions honoured here

| From | Decision | Where it lands |
|---|---|---|
| D8 | Currency per client, no conversion | `clients.currency`, frozen after first invoice |
| D9 | Rollover configurable per engagement | `engagements.rollover` + cap |
| D13 | Rounding per engagement, default none | `engagements.rounding_increment_minutes` default `0` |
| D14 | Money in integer minor units; time in seconds | `default_bill_rate`, `budget_amount`, `budget_seconds` |

## 8. Out of scope

Rate cards and per-person rates (Project 2 — this project has one
default rate per engagement). Invoices (Project 3). Budget burn and
alerting (Project 6). Contact logins and the portal (Project 9).
Document storage against a client — no phase plans it.
**Contracts, SOWs and e-signature move to Project 12**
(proposals & contracts), sequenced immediately after Project 2:
every competing tool in the freelancer segment bundles them at
the entry tier, so they are not optional extras.

## 9. Done means

1. A client can be created with contacts and a currency.
2. An engagement of each of the three types can be created, with
   only the fields that type needs.
3. A project can be attached to an engagement, or explicitly marked
   internal.
4. Every project for a client is visible on one screen.
5. A `client`-role or `contractor` user gets 403 from every clients
   endpoint, proven over HTTP as in Project 4's Task 15c.
6. A client's currency cannot change once an invoice references it —
   inert until Project 3, so the test asserts the guard directly.

## 10. Risks

- **`projects.engagement_id` nullable forever** is load-bearing for
  internal work, and also the easiest way for a client project to end
  up unbilled by accident. Project 6 should report "billable projects
  with no engagement" rather than the schema forbidding the state.
- **Archive, never delete.** Invoices reference clients permanently;
  a delete would orphan financial history. `is_archived` everywhere,
  and no delete endpoint at all — not a guarded one.

## 11. Next

Implementation plan via the writing-plans skill, at the depth of
`2026-08-29-real-task-page.md`.
