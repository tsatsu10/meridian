# Project 11 — Expenses & Pass-Through Costs — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 11
**Status:** Approved design, pending implementation plan

---

## 1. Why

Project 3 shipped with a stated gap: **an invoice
cannot carry a cost you paid on a client's
behalf.** Stock photography, a font licence,
travel, a print run, a subcontractor's bill.

For most freelance work that is tolerable. For
agency work it makes invoices structurally
incomplete, and the workaround Project 3 named — a
manual line — loses the receipt, the cost, and the
margin.

It is last in the build order because everything
it feeds already exists: invoice lines (Project 3),
margin (Project 6), and the attachment path
(Project 4).

## 2. An expense is a time entry that cost money

Deliberately the same shape, because it answers the
same questions and lands in the same places:

| Time entry | Expense |
|---|---|
| belongs to a project | belongs to a project |
| `is_billable` | `is_billable` |
| `cost_rate` — what it cost you | `cost_amount` — what you paid |
| `bill_rate` — what the client pays | `charge_amount` — what the client pays |
| `invoice_id`, `billed_at` | `invoice_id`, `billed_at` |

**The same invariant applies:** issuing an invoice
stamps `invoice_id` onto every expense it covers,
in the same transaction as the lines, so a cost
cannot be billed twice.

## 3. Cost and charge are two numbers

An agency buys a £500 print run and bills the
client £575. **Storing one number loses either the
margin or the invoice.**

- `cost_amount` — what left your account.
- `charge_amount` — what the client is billed.
- `markup_basis_points` — optional, and only a
  convenience for computing `charge_amount` at
  entry. **The stored charge is the truth**, exactly
  as rates are stamped onto time entries (D6):
  changing a default markup in March must not
  rewrite what January billed.

A non-billable expense has a cost and **no charge**
— and it still reaches Project 6, because an
absorbed cost is exactly the thing margin exists
to reveal.

## 4. Currency, and the line D8 already drew

You pay a supplier in USD. You bill the client in
GBP. **Meridian will not convert.**

D8 fixed currency per client with no conversion,
deliberately, to avoid needing an FX rate source, a
historical-rate policy and a rate-locking date.
That decision holds here, and it has one honest
consequence:

**An expense is recorded in the client's currency.**
If you paid in another, you enter what it came to
in theirs. `original_amount` and
`original_currency` may be recorded **as a note
beside the receipt** — printed, never computed
from.

Inventing a conversion would be inventing money,
which is the one thing this whole effort exists to
stop.

## 5. The receipt

`attachments` already carries `task_id`,
`comment_id`, `project_id` and `workspace_id`, with
a working upload path. **It gains `expense_id`.**

### That is the fourth owner column, and Project 16 said to stop

Project 16 §8 set an explicit trigger: *"if
`attachments` grows a fourth nullable owner column,
the shape is wrong and it wants a polymorphic
rethink **before** this project, not after."*

**This is that column**, and the build order puts
this project before Project 16 — so the trigger
fires here, and until now no project owned it. A
condition written into one spec's risk section does
not execute itself.

Counting honestly: `task_id`, `comment_id`,
`project_id` are owners; `workspace_id` is tenant
scope and does not count. `expense_id` makes four.

**The decision is D44, and it is made here.** It is
deliberately *not* "rewrite the table now": four
nullable owners with a check constraint asserting
exactly one is set is unpleasant but honest, and it
is a smaller change than a polymorphic migration on
a table three other projects are about to write to.
What this project owes is the **constraint** — the
shape's failure mode is a row owned by nothing or by
two things at once, and nothing currently prevents
either.

**A fifth owner is where it changes.** Not a
judgement call; the count is the trigger.

### And two facts about the table that the specs got slightly wrong

**`attachments` holds zero rows.** Project 16 §2
distinguishes it from the dead `files` table on the
grounds that "it has a write path". That is true of
the *code* and not of the data — the distinction is
real but weaker than stated, and the upload path
should be exercised before three projects build on
the assumption that it works.

**`comment_id` has no foreign key**, while `task_id`
and `project_id` both do. It also references nothing
coherent: the only comment tables in the database
are `note_comments` and `file_comments`, and the
inventory rules the latter dead. Project 4 creates
`task_comments` and its §6.5 makes file visibility
**inherit through a join on this column** — so that
join is load-bearing and currently unconstrained.
**Project 4 adds the FK** when it creates the table.

A receipt is not decoration: it is what makes a
pass-through cost defensible to a client who asks,
and to an accountant later. An expense may exist
without one, and the UI should say when one is
missing rather than quietly accepting it.

## 6. Approval

Expenses follow **the same setting as time**
(Project 5's `requires_time_approval`). An agency
that reviews a junior's hours reviews their
receipts; a freelancer reviews neither.

Reusing the setting rather than adding a second one
is deliberate — two independent approval switches
is how a workspace ends up half-governed.

## 6a. UX — two numbers, and a receipt

The form is small and gets one thing wrong
easily: which number is which.

**Cost and charge are two labelled fields, in
words.** "What it cost you" and "What the client
pays". Not "amount" and "billable amount", which
are the same phrase twice.

**The charge fills from the markup and stays
editable.** An agency that agreed a fixed
recharge does not want it recomputed under them.

**The currency is stated on the form**, because
the rule that nothing converts will otherwise be
worked around by typing a foreign amount as if
it were local. "Amounts in GHS" beside the field
is what makes that visible — and there is no
exchange-rate field anywhere to suggest
otherwise.

**A missing receipt warns and never blocks.** A
receipt is what makes a rebilled cost defensible
to the client who asks and to an audit later —
but refusing the expense pushes it out of the
system entirely, which is worse.

**Non-billable is a normal choice, not a
failure.** Absorbed costs are real and the
product should not make recording one feel like
admitting something.

## 7. Out of scope

Mileage rates and per-diems. Corporate card or bank
feeds. OCR of receipts. Supplier records and
accounts payable — what you owe a supplier is
your accounting system's, exactly as D11 decided
for subcontractor payouts. Multi-currency
conversion (§4). Expense budgets separate from
engagement budgets.

## 8. Done means

1. An expense is recorded against a project, with
   cost, charge and a receipt.
2. A billable expense appears on the next invoice
   for its engagement, and **cannot be billed
   twice**.
3. A non-billable expense reaches margin and never
   reaches an invoice.
4. Changing a default markup does not alter what a
   past expense charged.
5. Voiding an invoice releases its expenses, as it
   does its time.
6. Nothing converts a currency.

## 9. Risks

- **The double-billing invariant now has a second
  source.** Project 3's issuing transaction must
  stamp time *and* expenses, and its "cannot bill
  the same hour twice" test needs a sibling. A
  cost billed twice is worse than an hour: it is
  someone else's invoice, attached.
- **Markup will be read as a rate.** It is a
  convenience at entry only, and the stored charge
  is the record. If that drifts, past invoices
  start moving.
- **The currency rule will feel like a limitation**
  and be worked around by entering the foreign
  amount as if it were local. The receipt and the
  `original_*` note are what make that visible.
