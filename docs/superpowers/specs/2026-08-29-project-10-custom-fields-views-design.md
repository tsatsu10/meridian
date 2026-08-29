# Project 10 — Custom Fields & Saved Views — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 10
**Status:** Approved design, pending implementation plan

---

## 1. Why

Every agency works slightly differently, and the
gap is always the same two things: **a field
this product does not have**, and **a list
someone rebuilds by hand every Monday**.

Custom fields and saved views are how a tool
stops being take-it-or-leave-it without
becoming a spreadsheet.

## 2. This is greenfield

Verified: `custom_fields`, `saved_views` and
`settings_preset` **do not exist as tables**.
`settings_preset` has a Drizzle definition and
no table behind it — one of the schema's
several ghosts, and Project 0's inventory
decides its fate.

There is a Filters settings page. What it
does is Project 0's to record; this project
either adopts or replaces it, and **reads that
decision rather than making it**.

## 3. Custom fields

### Where they attach

`task`, `project`, `client`, `engagement`.
Not everywhere — a custom field on a time
entry is a data-entry tax paid by the person
with the least time, and a custom field on an
invoice line is a tax form.

### Types

`text`, `number`, `date`, `select`, `checkbox`,
`url`. **Six**, deliberately.

No formula, no rollup, no relation. Each is a
step toward a database product, and each
turns a schema question into a support
question. If an agency needs a formula, they
need a spreadsheet and an export.

### Shape

**Revised 2026-08-29, against my first draft.**

This spec originally specified EAV — a value
*row* per entity per field, typed by column —
on the reasoning that a `jsonb` bag makes
filtering and sorting slow.

**Checked, and the reasoning was half right and
the conclusion wrong for this product.** The
prevailing guidance is: escape EAV, land on
JSONB, index it with GIN, and extract a field
into a typed column only once it is provably
hot. Bare JSONB is fine below roughly 100,000
rows; the benchmark that scares people — JSONB
160× slower and 6× larger than a typed column —
is measured at a million.

An agency has thousands of tasks. **We are two
orders of magnitude below the threshold**, and
EAV's costs are not hypothetical at any scale:
rendering a list of 50 tasks with 3 custom
fields means 150 value rows to join or pivot,
on the product's most-used screen, plus a row
insert per field on every write.

**So: `custom_field_defs` for definitions, and a
single `custom_fields jsonb` column on each of
the four entities, GIN-indexed.**

The rules below are unchanged — they were never
about storage. And the escape hatch is
recorded rather than discovered: **if a field
becomes hot, extract it to a typed column**;
the definition table already knows its type.

### The rules that keep it honest

- **A field with no value is absent, not
  empty.** Project 6's rule, applied again:
  unknown and zero are different, and a
  "Budget code" nobody filled must not read
  as `0`.
- **Deleting a definition archives it**, keeping
  values. A field removed by mistake takes a
  year of data with it otherwise.
- **A `select`'s options are ordered and
  removable**, and removing one leaves rows
  holding it — shown as the old value, not
  blanked.

## 4. Saved views

A view is **a filter, a grouping, a sort and a
column set**, saved with a name.

### What makes it useful rather than decorative

- **Shared or private**, decided per view. A
  shared view is how an agency agrees what
  "the Monday list" is.
- **Filterable on custom fields**, or half the
  point is missing.
- **Deep-linkable.** A view has a URL. It is
  pasted into Slack, and that is most of its
  value.

### What it is not

Not a report (Project 6 does numbers). Not a
dashboard. Not a permission boundary — **a view
must never be the reason someone can or
cannot see a row.** Scoping is the query's
job, and a view that filtered rows for safety
would be a permission model built by
accident.

## 5. Where this bites

**Every list in the product already exists**:
tasks, all-tasks, projects, clients,
invoices, time. Saved views are only worth
having if they apply to those, which means
this project touches every list surface —
and either those lists share a query
shape, or this project makes them.

That is the real cost, and it is worth
naming: **this is a refactor of listing, with
a feature on top.**

## 5a. UX — someone else's vocabulary

A custom field is a word the agency chose, not
one this product did. Everything here is
about carrying that faithfully.

**Each type gets its own control**, not a text
box with validation. A date opens a date
picker; a select is a select; a checkbox is a
checkbox. Six types is a small enough number to
do properly.

**Unfilled reads as em dash, never zero and never
an empty string.** A "Budget code" nobody filled
and one filled with `0` must not look alike.

**A removed select option still reads on rows
that hold it**, marked as no longer offered.
Blanking it would silently rewrite history.

**Archiving a field says its values are kept**,
in the confirm, before it happens. The fear is
losing a year of data, and that fear is
correct unless answered.

**A view lives in the URL.** It is pasted into
Slack, and that is most of its value.

**A shared view says who can see it** — "everyone
in this workspace" — because sharing feels like a
permission and people will assume it is one.

**And a view never changes what a row shows.** Two
people opening the same shared view see the
same columns and different rows, if their
access differs — and neither is told the other's
rows exist.

## 6. Out of scope

Formula and rollup fields. Cross-entity
relations. Per-field permissions. Conditional
visibility. View subscriptions and digests.
Custom fields on time entries and invoice
lines.

## 7. Done means

1. A workspace defines a field of each of the
   six types, on each of the four entities.
2. Values are stored typed, filterable and
   sortable.
3. An unfilled field reads as absent, never as
   zero or empty.
4. Archiving a definition keeps its values.
5. A view saves filter, grouping, sort and
   columns; can be shared; has a URL.
6. Views filter on custom fields.
7. **No view changes what a user is permitted
   to see**, asserted by test.

## 8. Risks

- **The listing refactor is the project.** The
  feature is small; making six list surfaces
  share one query shape is not. Scoping this
  as "custom fields" and discovering the
  refactor halfway is the likely failure.
- **Six types will be asked to become seven.**
  The line is formulas and relations; hold
  it, or this becomes a database product with
  an invoicing feature.
- **A shared view is a small permission-shaped
  thing** and will be mistaken for one. §4's
  rule needs a test, not a paragraph.
