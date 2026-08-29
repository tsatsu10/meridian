# Project 3 — Invoice Generation, Rendering & Delivery — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 3, **fifth in build order** (0, 1, 2, 12, **3**, …)
**Status:** Approved design, pending implementation plan

---

## 1. Why

This closes the first slice. After it, a freelancer can go
**client → proposal → accepted engagement → tracked billable
time → issued invoice → marked paid** without leaving
Meridian, and one customer segment is served rather than
half-served.

## 2. Track and export — revised 2026-08-29

In scope: the invoice as a **record of what is owed**, built
from real time, numbered correctly, **carrying its tax**,
rendered, and exported.

Out: dunning, credit notes, multi-currency conversion, and a
payments *ledger*.

### Two things moved in, and one moved out of reach

**VAT calculation is now in scope (D33).** The original "no
tax engine" was reasoned from a market where an agency's
accounting system issues the compliant document. Where VAT
is 15% plus a 2.5% NHIL and a 2.5% GETFund levy and every
VAT-registered business must issue a compliant invoice, an
invoice that cannot state its tax is not an invoice.

**Payment is now in scope, but not here (D30).** Project 14
adds a rail-agnostic payment object against these invoices.
This project's `status` is still set by a human; Project 14
is what lets a webhook set it.

**GRA e-VAT clearance is explicitly Phase 2 (D33).** Ghana's
regime validates an invoice *before* it is issued, from a
certified system — a synchronous third-party call inside
§4's transaction, plus a certification process. **Its size is
unknown until GRA's current technical requirements are
verified directly, and no date should be set before that.**

What this project owes that future: **capture the tax fields,
and keep number allocation swappable**, so a clearance step
slots in without a migration or a re-issue.

---

## 3. Where lines come from — and it is not one place

The obvious design bills time. That is correct for **one**
of the three engagement types, and wrong for the others.

| Engagement type | What the client owes | Line source |
|---|---|---|
| `time_and_materials` | hours × rate | **unbilled time entries** |
| `fixed_fee` | the agreed amount | **a manual line**, drafted from `budget_amount` |
| `retainer` | the period's fee | **a manual line**, drafted from `budget_amount`, for the period |

Time is still tracked on all three — on fixed fee and
retainer it drives **margin**, not billing (Project 6). An
invoice generator that bills hours on a fixed-fee engagement
would double-charge a client who agreed a price.

So: **the generator proposes lines according to the
engagement type, and every line is editable before issue.**

---

## 4. The invariant everything rests on

**Generating an invoice stamps `invoice_id` onto every time
entry it covers, in the same transaction as the lines.**

That single fact is what makes it impossible to bill an hour
twice. `time_entries.invoice_id` already exists from Project
2 with no constraint; **this project adds the foreign key**
to `invoices(id)`.

Everything else in this spec is arrangement. This is the
part that must not be got wrong.

---

## 5. Numbering (D12)

`{PREFIX}-{YYYY}-{NNNN}`, one sequence per workspace,
annual reset, gapless within the year, allocated at
**draft → issued**, never at draft creation.

Implemented as a counter row locked `FOR UPDATE` inside the
issuing transaction — **not** a Postgres `SEQUENCE`, whose
`nextval()` is non-transactional and burns a number on
rollback, producing exactly the gaps the design forbids.

`UNIQUE (workspace_id, number)` is the backstop.

Full mechanics: program §8a. It is settled and must not be
redesigned here.

## 6. Rounding (D13)

Rounding is applied when a **line** is built: sum the actual
seconds in the line, then round up to the engagement's
increment. Default is no rounding.

**Never per entry.** Ten four-minute entries with a
fifteen-minute increment bill as 45 minutes, not 150.

The line records both `actual_seconds` and `billed_seconds`,
and where they differ the invoice **states the increment
applied**. Rounding is never silent.

## 7. States

```
draft ──issue──> issued ──> paid
  │                 │
  └──delete         └──void (keeps its number, forever)
```

- **`draft`** — no number, fully editable, deletable.
- **`issued`** — numbered, **immutable**, entries stamped.
- **`paid`** — a human said so.
- **`void`** — keeps its number and stays in sequence. This
  is what makes "gapless" true. Voiding **releases its time
  entries** (`invoice_id` back to null) so they can be
  billed correctly on a replacement.

**Corrections are void-and-reissue.** There is no edit path
on an issued invoice, which is also why credit notes are out
of scope rather than an arbitrary omission.

## 8. Rendering (D17)

A styled HTML invoice the user prints or saves as PDF from
the browser. No Puppeteer, no Chromium in the image, no PDF
library.

The page carries what an invoice is expected to show:
supplier and client details, invoice number, issue and due
dates, line descriptions with quantities and amounts,
totals, currency, and the client's `tax_reference` if set.
**No tax is calculated** — a reference is printed if it
exists, and nothing is inferred.

A `@media print` stylesheet, a real `<h1>` hierarchy, and no
reliance on background colours that print white.

## 9. Delivery (D16)

**Download only. The user sends it.**

No mail provider to provision, no deliverability, bounces or
spam reputation to own. Freelancers already email clients
from their own address, and an invoice arriving from a
stranger's domain is worse than one arriving from theirs.

Export: the rendered page, plus **CSV** of lines for
Xero / QuickBooks / a spreadsheet.

`sent_at` is set by the human who says they sent it. The
product must not claim to have sent anything it did not.

---

## 9a. UX — the document is the deliverable

Almost everything in this product is read by
the agency. **The invoice is read by their
client**, often as the only artefact they
ever see, and it is the moment the agency
looks organised or does not.

**The printable invoice is the highest-stakes
visual thing in the product.** It carries
someone else's name to someone else's
client. No application chrome, no navigation
in a PDF, real heading structure, and legible
in black and white — browsers drop background
colours when printing, so nothing may depend
on them.

**Issuing feels irreversible, because it
is.** The confirm says what becomes true —
numbered, immutable, entries stamped — before
it happens, not in an error afterwards.

**Void and delete are different words and
different buttons.** A draft deletes. An
issued invoice voids, keeps its number, and
says so. They must never sit adjacent looking
alike.

**Rounding is stated on the line it
happened to.** "Rounded up to the nearest 15
minutes" is the sentence that stops a
client's email, and its absence is what
causes one.

**Nothing to bill is an answer, not a
failure.** "No unbilled time for this period"
with a disabled Issue, never an empty error
state.

**And the tax is shown even where it is
zero-rated**, because a VAT invoice with no
tax line reads as a mistake to the person
who has to file it.

## 10. One thing Project 1 did not foresee

`invoices.due_at` has nothing to compute from. Project 1
modelled clients with a billing address, a tax reference
and a currency — **and no payment terms**, so a due date
would be hand-typed on every invoice, or quietly left
null, which is an invoice that never becomes overdue.

**`payment_terms_days` is added here**: on the client
(default 30), with a nullable override on the engagement.
It is a commercial term like the rate, and one client can
hold two engagements on different terms.

## 11. Two things this project must repair

1. **`countInvoicesForClient`** (`clients/lib/currency-guard.ts`)
   returns `0` — a seam Project 1 wrote deliberately so the
   currency freeze existed and was tested before the table it
   guards. **Project 3 replaces its body.** Left as-is, the
   guard is permanently inert and a client's currency can
   change under issued invoices.
2. **`time_entries.invoice_id` has no foreign key.** Add it.

Both are recorded in those projects' plans as notes for this
one. Neither is optional.

## 11a. E-invoicing — a constraint found late, and it binds

**A PDF is not a legal invoice for domestic B2B in a
growing part of Europe, and the mandates are live
now.** Belgium required structured e-invoicing for
domestic B2B from 1 January 2026; Germany's regime
lands through 2026; France requires all businesses to
*receive* from September 2026. The rules explicitly
cover **freelancers and sole traders**, not only
large companies — which is this product's audience.

The format is structured data, not a document:
**EN 16931**, exchanged over a network such as
**Peppol**. Its core model defines 176 business
terms, and among the mandatory ones are seller
identity and VAT registration, buyer name (BT-44) and
country code (BT-55), a VAT category per line
(BT-151), and a VAT breakdown (BG-23).

**Meridian captures almost none of it.**

| EN 16931 needs | Meridian has |
|---|---|
| Seller legal name, address, VAT ID | **Nothing.** `workspaces` has name, slug, logo, timezone |
| Buyer name | `clients.name` ✅ |
| Buyer country code | Only `billing_address`, free text |
| Payment terms | ✅ (added by this project) |
| VAT category per line, VAT breakdown | **Nothing** — D2 calculates no tax |

### What this does and does not change

**It does not change D16 or D17.** Download-only PDF
remains right for this release, and building a Peppol
access point is a product in itself.

**It changes what the product may claim.** For EU
domestic B2B in a mandated country, Meridian's
invoice is a *record*, and the compliant issuance
happens in the user's accounting system. That must be
said plainly rather than discovered by a user in
January.

**And it changes the schema, cheaply, now.**
Capturing the *fields* costs a few columns today and
a data migration plus re-issued invoices later:

- **Seller identity on the workspace** — legal name,
  address, VAT/tax ID.
- **Buyer country code on the client**, separate from
  the free-text address.
- **A VAT category and rate per line**, defaulting to
  the workspace's, stored and printed but **not
  calculated** — D2 holds.

Structured export (EN 16931 XML) is then a later
project reading rows that already exist, rather than
a migration asking users to re-enter last year.

## 12. Known gaps at ship

Stated rather than discovered later:

- **Expenses are Project 11**, so an invoice cannot yet
  carry pass-through costs (stock photography, travel, a
  subcontractor's bill). For agency work that makes invoices
  structurally incomplete; for most freelance work it does
  not. A manual line is the interim answer.
- **Approval is Project 5**, so this bills time nobody has
  signed off. Correct for a freelancer billing their own
  hours, wrong for an agency billing a junior's. Project 5
  makes approval a per-workspace requirement rather than
  reordering the program.
- **Recurring invoices are a human action** (D18). A monthly
  retainer does not invoice itself; someone presses
  "generate this period's invoice". A missed scheduled run
  that silently stops billing is worse than a button — and
  per **D39** that is not hypothetical: this codebase runs
  three cron schedulers today, one of which delivers
  nothing and reports success.

## 13. Done means

1. A T&M engagement's unbilled time becomes a draft invoice,
   grouped as chosen, rounded per line.
2. A fixed-fee or retainer engagement drafts the agreed
   amount instead of hours.
3. Issuing allocates a gapless number and stamps every
   covered entry, atomically.
4. **The same hour cannot appear on two invoices**, proven.
5. An issued invoice cannot be edited or deleted; voiding
   keeps the number and releases the time.
6. The invoice renders and prints legibly, and exports as CSV.
7. A client's currency cannot change once invoiced — the
   guard is live, not inert.

## 14. Risks

- **The stamping transaction is the whole product.** If lines
  are written and entries are not stamped, hours get billed
  twice; if entries are stamped and lines fail, hours vanish
  from billing silently. It is one transaction, and the
  rollback path needs its own test.
- **Concurrent issuing** is serialised by the counter row
  lock. Two people issuing at once must produce consecutive
  numbers, tested against real Postgres — the shared mock
  discards predicates and cannot observe a lock at all.
- **Void-then-reissue must not double-bill.** Releasing
  entries on void is what allows a correct replacement, and
  it is the easiest place to leave an entry stamped to a
  dead invoice.
