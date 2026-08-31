# Project 14 — Invoice Payments — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 14, **immediately after Project 3**
**Status:** Approved design, pending implementation plan

---

## 1. Why, and why D2 moved — then moved back

D2 said Meridian tracks and exports, and does **not**
reconcile payments. That was reasoned from a market
where an invoice is emailed and paid by bank transfer
some weeks later, so a payment is a fact someone types
in.

An earlier version of this section argued that mobile
money changed that — collection a webhook away, *the
client paid and the invoice knows*, the most useful
daily moment the product has.

**D49 removed mobile money and made the product
international, which restores the market D2 originally
described.** That argument is gone, and this spec does
not pretend otherwise.

### So why does this project still exist?

A weaker reason, stated honestly, because the strong
one no longer applies:

- **Pay-by-card on an invoice is table stakes in the
  segment.** Bonsai, Harvest and HoneyBook all ship it,
  and a freelancer sending an invoice with no way to
  pay it looks unfinished next to them.
- **It closes the loop the rest of the program builds.**
  Time → invoice → *paid* is the shape; without the
  last step, "mark as paid" is a checkbox someone
  forgets, and every downstream number (realization,
  booked revenue, overdue) is only as good as that
  habit.

**What this project is no longer:** the differentiator.
**Its position immediately after Project 3 was earned
by the MoMo argument and should be re-decided** — the
honest reading is that it now competes with Projects 4
and 5 on merit rather than outranking them
automatically.

Tax and dunning stay out either way.

## 2. This is not a card feature either (D30)

**One rail-agnostic payment object**, with **card as
its first provider** (D49).

D30 was never a MoMo decision, which is exactly why
removing MoMo cost this project nothing structural: the
object, its states, its idempotent webhooks and its
poll-on-read fallback are unchanged. Only the provider
behind them changed.

**Keep it pluggable anyway.** Not for architectural
tidiness — because an international product meets
regional rails it cannot predict (SEPA direct debit,
iDEAL, Pix, and yes, mobile money if the market
question is ever revisited). The cost of the seam is a
`provider` column and a small interface; the cost of
assuming one rail is a rewrite.

### What was deleted with MoMo

- **The GHS-only "Pay with MoMo" gate.** There is no
  currency-conditional payment button any more, and the
  UI is simpler for it.
- **The two-device flow.** A card payment completes in
  the page; a mobile-money PIN prompt on a second
  device was the source of most of this spec's UX
  complexity.
- **"Which rail ships first" as an open user question.**
  It is card.

**What was kept, and matters more now:** the
poll-on-read fallback. It was justified by mobile-money
callbacks being less dependable than Stripe's — a
weaker argument for card, but still the right design,
because a webhook that never arrives is a payment the
invoice does not know about, and D38's materialise-on-
read is the program's answer to that everywhere else.

---


## 3. The object

```
invoice ──1..n──> payment ──> provider (card | manual | …)
                     │
                     └── attempts, each with a provider ref
```

A **payment** is money against an invoice: amount,
currency, provider, state, provider reference, and
when it landed.

**Manual is a provider.** A bank transfer someone
confirms by hand is a payment record like any other —
same table, same totals, same "is this invoice
settled" answer. Otherwise the product has two notions
of paid and they disagree.

## 4. The states, and why each exists

`pending` → `succeeded` | `failed` | `expired`

- **`pending`** — authorisation is in flight, or a
  provider is taking its time. Usually seconds for a
  card, but 3-D Secure can put the payer in front of
  their bank's challenge screen for minutes, so this
  state is not a formality.
- **`failed`** — declined, insufficient funds, failed
  authentication. A normal outcome, not an error page.
- **`expired`** — the prompt timed out and nobody
  answered. **Distinct from failed on purpose:** the
  right next action is "try again", not "something is
  wrong".

## 5. Partial and over payment are normal

An invoice is settled when payments **sum** to its
total, not when a payment matches it.

- Clients pay in instalments, and pay round numbers.
- Two people pay the same invoice.
- A transfer arrives short by a bank charge.

**Nothing is refused for not matching**, and an
over-payment is recorded and visible rather than
silently absorbed. `paid_at` is set when the sum
reaches the total; below it, the invoice is
`partially_paid` and shows the balance.

## 6. What makes this reliable

**Webhooks are idempotent and signature-verified**, the
same rules Project 13 wrote for Stripe and for the
same reasons — retries are normal, and a
double-applied payment is a client told they owe
nothing when they do.

**And a poll-on-read fallback.** This was justified by
mobile-money callbacks being less dependable than a
card processor's, and D49 weakens that argument without
removing it: **any** webhook that never arrives leaves
a payment `pending` forever and a client insisting they
paid — a delivery outage, a deploy during the callback,
a signature check that rejects a legitimate retry. So a `pending` payment older than
a threshold is **checked against the provider when
anyone looks at it**, and reconciled.

This is the difference between a demo and a thing an
agency trusts.

## 7. Where it appears

- **On the invoice**, for staff: what has been paid,
  what is outstanding, and a way to record a manual
  payment.
- **On the client's copy** — the payment action.
  **The currency-conditional gate is gone (D49):** one
  pay action, shown whenever the invoice's currency is
  one the configured provider accepts, and absent with
  a reason when it is not.
- **In the portal** (Project 9), for a client contact
  who has a login.

## 7a. UX — the seconds after they tap pay

An earlier version of this section was built entirely
around mobile money's **two-device gap** — press here,
finish on your phone. D49 removed that, and with it
most of this project's UX difficulty. What remains
still matters, because a payment page is where a client
decides whether this agency looks professional.

**Pending still needs words, not a spinner.** A card
usually settles in seconds, but 3-D Secure can hand the
payer to their bank, and "processing" with no
explanation is where people close the tab and pay by
transfer instead.

**Expired and failed read differently**, because they
are different. Expired: "That request timed out — try
again." Failed: what the provider said, in plain words.
One is a retry, the other is a reason.

**Never offer a pay action that cannot complete.** The
old rule was "no Pay with MoMo on a USD invoice"; the
general rule survives it — if the configured provider
cannot take this invoice's currency, say so instead of
presenting a dead end with the client's money in the
balance.

**The balance is always visible**, and partial
payment is shown as progress rather than as a
problem. Clients pay in instalments; the screen
should not read as an error.

**An overpayment is stated, not hidden.** Quietly
absorbing money is the fastest way to lose
someone's trust.

**And a payment nobody confirmed is never shown
as paid** — pending is pending, however long it
has been.

## 8. Out of scope

Dunning and reminders. Refunds — a real thing, and a
different flow with different authority. Payouts and
disbursements to contractors (D11 still holds: what
you owe a subcontractor is your accounting system's).
Payment plans and schedules. Fees and settlement
reconciliation — what the provider deducts is between
the agency and the provider.

## 9. Done means

1. A payment is recorded against an invoice by any
   provider, including by hand.
2. An invoice is settled by the **sum** of its
   payments; partial and over payment are both
   visible and neither is refused.
3. A card payment reaches the client, and the invoice
   updates without anyone refreshing anything.
4. A missing webhook is recovered by reading, not by
   waiting.
5. A duplicate callback changes nothing twice.
6. **No pay action is ever offered on an invoice the
   configured provider cannot settle.**

## 10. Risks

- **A payment object is the highest-consequence thing
  in the product.** Wrong, it tells someone a debt is
  settled that is not — the one error a client
  notices immediately and an agency never recovers
  from cleanly.
- **Provider reliability is not Stripe's.** The
  fallback in §6 is not optional politeness; it is
  the design.
- **Voiding an invoice with payments against it** is
  the case that will be got wrong. Project 3 lets a
  void release time; a paid invoice must not simply
  void, and the answer is likely refuse-and-explain
  rather than a cascade nobody asked for.
- **Money in, money out.** This project makes
  Meridian hold a record of received funds. D2 said
  it was not the system of record for that. It now
  partly is, and the honest limit needs restating
  rather than quietly forgotten.
