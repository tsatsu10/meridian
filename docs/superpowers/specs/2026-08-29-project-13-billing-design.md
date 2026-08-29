# Project 13 — Accounts, Subscriptions & Seats — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 13
**Status:** Approved design, pending implementation plan

---

## 1. Why

Every other project builds the product. This one
is how it gets paid for, and it is the only
project whose customer is **you**.

It sits outside the build order and lands
whenever billing is switched on.

## 2. There is no account object (D20)

**The workspace is the tenant.** The subscription
attaches to it.

That was decided early and everything since
assumes it: D12 puts the invoice sequence per
workspace *because a workspace is one legal
entity*, D19 puts the timezone there, Project 8's
solo mode is a workspace mode.

A customer wanting two businesses makes two
workspaces and pays twice — which is honest, and
is what many products do. **Adding an account
layer later touches every foreign key and every
scope**, so if it is ever going to be wrong, it is
worth being wrong about now rather than at
Project 13.

## 3. Stripe holds the money (D2 again)

Meridian stores **what plan a workspace is on
and what it may do**. Stripe holds the card, the
prices, the tax, the receipts and the dunning.

The same line D2 drew for the customer's
invoicing applies to our own: not an accounting
system, not a payments ledger. A `subscriptions`
row is a **local cache of a Stripe fact**, and
where the two disagree, **Stripe is right**.

## 4. Seats

**Staff consume seats. Clients do not.**

| Role | Seat |
|---|---|
| `workspace-manager` | ✅ |
| `project-manager` | ✅ |
| `member` | ✅ |
| `contractor` | ✅ |
| `client` | ❌ **free** |

Free client access is the market norm — the
tools agencies compare this against bring
client collaborators in without charging per
external user — and it is the third reason the
`client` role must stay cleanly separable, after
security (Project 4) and scoping (Project 9).

**Contractors consume a seat**, and this is a real
choice rather than an obvious one: a
subcontractor logs time, which is the product's
core loop, and a tool that made them free would
be priced by the wrong number. It should be
revisited with real customers.

## 5. What happens when payment fails

**Read-only. Never deletion, never a locked
export.**

A workspace past due keeps every row, keeps
every screen, and cannot create or edit. Its
invoices stay downloadable and its data stays
exportable **while it is past due**, not after
some grace period.

Holding someone's invoices hostage over a
failed card is a thing some products do. It
should not be a thing this one does, and saying
so in the spec is what stops it being added
later by someone reasoning purely about
conversion.

## 6. Trial

Time-limited, no card, full features, and it
**degrades to read-only** exactly as a lapse
does — same path, same code, tested once.

A trial that silently deletes work at day 15 is
the same failure as §5 wearing different
clothes.

## 7. The dependency this project owns

**Transactional email.** Signup, verification,
password reset, invitations, and every billing
notice. It is currently **disabled at startup**
for want of an API key.

Project 9 named the same dependency for approval
notifications and said plainly: *it cannot be
nobody.* **This project is the natural owner** —
whichever lands first builds it, and the other
consumes it.

## 8. The webhook is a tenant-context hazard

Stripe posts to us with no session. **D15a named
exactly this class**: background jobs, queues and
webhooks are where tenant context silently
disappears, and where a scoped-query helper that
only guards routes does not reach.

A webhook handler must resolve its workspace from
the *event's* customer id, verify the signature,
and be idempotent — Stripe retries, and a
double-applied downgrade is a customer locked out
by a duplicate.

## 8a. UX — a failed card is not a threat

Almost every screen here is read by someone
having a bad day: a card expired, a trial ended,
a renewal failed while they were working.

**The past-due banner says what still works.**
"You can still view and export everything" is
the first line, not a footnote. The fear is
losing the work, and it is answerable.

**Nothing threatens deletion**, because nothing
deletes. No countdown to erasure, no "your data
will be removed in 14 days". §5 means it, and the
copy has to mean it too.

**Read-only is explained where it bites**, not
only in a banner: the disabled Save button says
why, in place.

**Seats are shown as what they are made of** —
who is counted, and that client contacts are
free. Users ask, and answering in the UI
prevents the support conversation.

**A trial ending looks identical to a lapse**,
because it is the same state. Two different
designs for one condition is how one of them
gets it wrong.

**And billing is invisible to anyone who cannot
manage it.** A member should never meet a
payment screen or a plan nag.

## 9. Out of scope

Usage-based pricing and metering. Annual
contracts and invoicing our own customers by
hand. Coupons, referrals, affiliates. Multiple
payment methods per workspace. Reseller or
agency-of-agencies billing. In-app plan
comparison beyond what a checkout needs.

## 10. Done means

1. A workspace has a plan, a status and a seat
   count that matches the staff in it.
2. Client contacts never consume a seat.
3. Checkout, upgrade and cancellation work
   through Stripe, and the local row follows.
4. **A failed payment produces read-only, with
   exports and invoices intact.**
5. A trial ends the same way.
6. Webhooks are signature-verified, idempotent,
   and resolve their own tenant.
7. Nothing about billing changes what any
   permission check answers.

## 11. Risks

- **The local cache will drift from Stripe.**
  It always does. What matters is that the code
  says which is authoritative — and it is not
  us.
- **Seat counting will be wrong at the edges**
  — an invited-but-not-accepted member, a
  deactivated user, a contact who is also a
  contractor. Each needs a decision, and the
  count needs one definition used by both the
  gate and the invoice.
- **This is the second place where a
  role decides money** (the first is who is
  billable). A role model changed for a product
  reason now changes revenue, and nobody will
  notice until a month later.
