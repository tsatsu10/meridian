# Project 14 — Invoice Payments — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 14, **immediately after Project 3**
**Status:** Approved design, pending implementation plan

---

## 1. Why, and why D2 moved

D2 said Meridian tracks and exports, and does **not**
reconcile payments. That was reasoned from a market
where an invoice is emailed and paid by bank transfer
some weeks later, so a payment is a fact someone types
in.

**Where a client pays by mobile money, collection is a
webhook away.** Refusing it means refusing the most
useful daily moment the product has: *the client paid,
and the invoice knows.*

Tax and dunning stay out. Payments come in.

## 2. This is not a MoMo feature (D30)

**One rail-agnostic payment object**, with MoMo as its
first provider.

The reason is concrete rather than architectural
tidiness: **a Ghanaian agency invoicing a foreign
client bills in USD, and that client cannot pay by
mobile money.** A design that treats MoMo as *the*
payment path fails the second customer.

So: providers are pluggable, and card and USD must be
able to arrive without a rewrite.

### Which ships first is a question for users

MoMo is ~90% of the Ghanaian market, which argues for
it. But the local-versus-foreign client mix decides
whether an agency's *invoices* are mostly GHS or mostly
USD, and that is not knowable from here. **Confirm it
with real users before choosing.**

---

## 3. The object

```
invoice ──1..n──> payment ──> provider (momo | card | manual)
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

- **`pending`** — a request is out. With MoMo the
  client is looking at a prompt on their phone, and it
  may sit there for minutes.
- **`failed`** — declined, insufficient funds, wrong PIN.
  A normal outcome, not an error page.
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

**And a poll-on-read fallback.** Mobile money callbacks
are less dependable than Stripe's; a webhook that never
arrives leaves a payment `pending` forever and a client
insisting they paid. So a `pending` payment older than
a threshold is **checked against the provider when
anyone looks at it**, and reconciled.

This is the difference between a demo and a thing an
agency trusts.

## 7. Where it appears

- **On the invoice**, for staff: what has been paid,
  what is outstanding, and a way to record a manual
  payment.
- **On the client's copy** — the payment action.
  **"Pay with MoMo" appears only on a GHS invoice**
  (D30); a USD invoice shows what it can actually
  offer.
- **In the portal** (Project 9), for a client contact
  who has a login.

## 7a. UX — the seconds after they tap pay

Mobile money is a two-device flow: the client
presseses a button here and finishes on their
phone. **everything about this UX is that
gap.**

**Pending says where to look.** "Check your phone
— approve the request" — not a spinner, not
"processing". A person who does not know to look
at their phone waits, gives up, and pays by
transfer instead.

**Expired and failed read differently**, because
they are different. Expired: "That request timed
out — try again." Failed: what the provider
said, in plain words. One is a retry, the other
is a reason.

**Never show Pay with MoMo where it cannot
pay.** On a USD invoice it is a dead end with
the client's money in the balance.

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
3. A MoMo request reaches the client, and the invoice
   updates without anyone refreshing anything.
4. A missing webhook is recovered by reading, not by
   waiting.
5. A duplicate callback changes nothing twice.
6. **"Pay with MoMo" never appears on an invoice it
   cannot pay.**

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
