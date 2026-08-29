# Project 15 — Import — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 15
**Status:** Approved design, pending implementation plan

---

## 1. Why this stopped being "post-launch"

This program deferred import three times as a
nice-to-have. That was wrong.

**The average freelancer has 2,000+ time entries
after two years, and manual re-entry is 40+ hours.**
Migration is not a convenience feature — it is
**the switching barrier standing between a prospect
and adoption**, and it is why Toggl and Harvest both
ship importers.

A prospect who likes Meridian and cannot bring their
history does not switch. They stay where their data
is, and no amount of product quality moves them.

## 2. What comes in, and in what order

Import follows the dependency chain, because a time
entry with no project is unimportable:

```
clients → projects → time entries
                  ↘ tasks (optional)
```

**Clients and projects are the small, careful part.**
Time entries are the volume — thousands of rows, and
where every real problem lives.

**Not in scope:** invoices (they carry numbers,
tax and a legal history that must not be
reconstructed by a CSV), proposals, expenses,
users and permissions.

## 3. CSV, and why not an API integration

**A CSV upload with column mapping**, not a
direct Harvest or Toggl integration.

Every source exports CSV, and a direct integration
is a per-source build with per-source auth and
per-source breakage. The friction people report is
not the file — it is **being told the file is wrong
without being told how**, having to match headers by
hand, and formats that differ per tool.

So the work is not parsing. **The work is mapping,
validating, and explaining.**

## 4. The four rules that make it usable

**1. Map, don't demand.** The user points our fields
at their columns. We never require a specific header
name, and we guess sensibly from common ones
(Harvest, Toggl and Clockify exports).

**2. Dry-run before anything is written.** Show what
*would* be created, what would be skipped, and why —
row by row. **Nobody commits 2,000 rows blind.**

**3. Every import is reversible as a unit.** A batch
id on every created row, and one action that undoes
it. An import that turns out wrong at row 1,700 must
not leave someone hand-deleting.

**4. Imported rows emit no events.** Project 18 turns
domain facts into in-app notifications, emails and
outbound webhooks. An import writes **thousands of
historical rows in one action**, so without this rule a
first import sends every webhook subscriber a few
thousand deliveries and emails a digest the size of a
novel.

The import writes rows; **it does not replay history.**
Suppression is explicit and per batch, not a
side-effect of some flag — and the one thing that *is*
announced is the import itself: "1,842 time entries
imported", once.

**Only §2's scope keeps this simple.** Invoices are
deliberately not imported, so no imported row can
become overdue. **If invoice import is ever added, that
changes**: `invoice.overdue` is materialised on read
(D40), so an imported invoice would be swept the first
time anyone opened the list, and suppressing events at
write time would not save it. Whoever widens §2 owns
excluding imported invoices from that sweep.

## 5. What will actually go wrong

Named now because each becomes a support conversation
otherwise:

- **Dates and times in local formats.** `03/04/2026`
  is two different days. The mapper asks, once, and
  says which it read.
- **Durations as `1:30`, `1.5`, `90m`.** All three
  appear in real exports.
- **People identified by email who do not exist
  here.** Skip with a clear reason, never invent a
  user.
- **Projects and clients that partially match
  existing ones.** Offer to link, never merge
  silently.
- **Duplicate runs.** Someone imports twice.
  Idempotency is by source row identity, and a
  second run of the same file changes nothing.
- **Money and rates.** Imported as-is into minor
  units, never converted (D8/D32), and where a rate
  is absent it stays absent rather than defaulting.

## 6. UX — a wizard that earns trust in three screens

The user is handing over two years of their working
life, to a tool they have not decided to trust yet.

**Upload → map → preview → import.** Nothing
happens until the last step.

**The preview is the product.** "1,842 time entries,
14 projects, 6 clients. 23 rows skipped." — and the
23 are listed with reasons, not summarised as a
count. A skipped row nobody can see is a row someone
assumes was imported.

**Progress is honest for a long job.** Thousands of
rows take a while; a spinner with no number reads as
hung.

**And the undo is visible after it finishes**, not
buried in settings. The moment of doubt is
immediately after, and that is when the button must
be there.

## 7. Done means

1. A Harvest, Toggl or Clockify CSV imports clients,
   projects and time entries with mapped columns.
2. A dry run reports exactly what will happen,
   including every skipped row and its reason.
3. Nothing is written until the user confirms.
4. An import can be undone as a unit.
5. Re-running the same file changes nothing.
6. No date, duration, rate or currency is ever
   guessed silently.
7. An import emits no per-row events — no
   notifications, no emails, no webhook deliveries —
   and announces itself once.

## 8. Risks

- **This project writes thousands of rows into a
  system whose invariants were written for
  hand-entry.** Every guard Projects 1–3 added —
  required project, billable defaults, stamped
  rates, currency freeze — is now reached at volume
  by a path that did not exist when they were
  written. Import goes **through the service layer,
  never straight to SQL**, or it becomes the hole
  under every rule in the program.
- **A partial import is worse than a failed one.**
  Hence the batch id and the undo, before anything
  else.
- **Rates are the quiet danger.** An imported entry
  with a guessed rate produces an invoice someone
  sends. Absent stays absent.
