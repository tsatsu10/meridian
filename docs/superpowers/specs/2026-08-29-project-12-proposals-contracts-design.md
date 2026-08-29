# Project 12 — Proposals & Contracts — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 12, **third in build order** (0, 1, 2, **12**, 3, …)
**Status:** Approved design, pending implementation plan

---

## 1. Why this is third, not last

The program originally planned from *project* rightward and called
Projects 1–3 the freelancer MVP. That was wrong. Professional-services
platforms are built around **quote-to-cash**, and every leading tool in
the freelancer segment — Bonsai, HoneyBook, Plutio, Indy, Agiled —
leads with proposals and contracts **at the entry tier**, where
acceptance is what creates the project and the invoice downstream.

**A freelancer's workflow starts at the proposal.** Projects 1–3
build the back half of it.

## 2. The model: a proposal is a draft engagement with a face

Project 1 already models everything a proposal needs to say —
type, rate, budget, period, rollover, rounding. A proposal is those
terms, **before the client has agreed to them**, wrapped in something
a client can read and sign.

So the shape is:

```
proposal  --(accepted)-->  engagement  -->  projects  -->  time  -->  invoice
   |                            ^
   └── terms are COPIED, not referenced ──┘
```

**Copied, never referenced.** A proposal is a historical record of what
was agreed on a date. If the engagement's rate changes in March, the
proposal must still show what the client actually signed. Same
principle as stamping rates onto time entries (D6), for the same
reason.

## 3. The proposal *is* the agreement

For this audience, accepting a proposal **is** signing the contract.
That is how the freelancer tools work, and splitting proposal from
contract would duplicate lines, signature and audit for no gain.

One object, `proposals`, carrying optional contract terms and a
signature.

**Deferred:** a master-agreement hierarchy (MSA plus SOWs against it).
That is agency-enterprise shape, and it can be added later as a
parent link without changing anything here.

---

## 4. Entities

### 4.1 `proposals`

| Column | Notes |
|---|---|
| `id`, `workspace_id`, `client_id` | A prospect you are pitching is a client; you create them when you decide to pitch |
| `number` | Human reference. **Not** gapless — this is not an invoice (D12 does not apply) |
| `title`, `summary` | |
| `body` | Markdown — scope, approach, terms. Rendered with the Project 4 pipeline: `react-markdown` + `remark-gfm`, **never `rehype-raw`** |
| `status` | `draft` \| `sent` \| `accepted` \| `declined` \| `expired` \| `withdrawn` |
| `currency` | Copied from the client (D8), frozen once sent |
| `valid_until` | Drives `expired`; also bounds the public link |
| **Engagement terms** | `engagement_type`, `default_bill_rate`, `budget_amount`, `budget_seconds`, `period`, `rollover`, `rounding_increment_minutes` — the Project 1 shape, validated by the **same** `validateEngagement` |
| `engagement_id` | Set on acceptance. The link forward |
| `sent_at`, `decided_at` | |
| `content_hash` | SHA-256 of what was sent. §6 |

### 4.2 `proposal_lines`

`proposal_id`, `position`, `description`, `quantity`,
`unit_amount` (minor units), `unit` (`hour` \| `day` \| `fixed`).

Lines are what the client reads and what the total is computed from.
They do **not** become invoice lines automatically — Project 3 builds
those from time.

### 4.3 `proposal_events`

The audit trail, and the thing that makes a signature hold up (§6).

`proposal_id`, `type` (`created` \| `sent` \| `viewed` \| `accepted` \|
`declined` \| `withdrawn`), `actor_user_id?`, `actor_email?`,
`ip_address`, `user_agent`, `content_hash`, `occurred_at`.

**Append-only. No update path, no delete path.**

### 4.4 `proposal_signatures`

`proposal_id`, `signer_name`, `signer_email`, `signed_at`,
`content_hash`, `ip_address`, `user_agent`,
`intent evidence` (what they did — see §6), `signature_image?`.

---

## 5. The public link — the one place a public token is justified

A prospect has no account. They cannot log in, and requiring them to
would lose most proposals. **This is the one feature in the program
that genuinely needs an unauthenticated link**, and the dead-surface
inventory's warning about `file_shares`' `shareToken` applies with
full force everywhere else.

**Two gates have to let it through, and both currently
refuse it:**

- The API applies auth globally (`index.ts:159`,
  `app.use("*", …)`) with an explicit allowlist of public
  paths. `/api/p/*` joins that list, beside password
  recovery, which is public for the same reason — it
  authenticates its own caller with a token.
- The web router redirects any unauthenticated visitor to
  sign-in (`__root.tsx:23`) unless the path is `/` or
  contains `"auth"`. `/p/*` needs an explicit exemption, or
  the prospect never sees the page at all.

Constraints, all of them:

- **High-entropy opaque token**, one per proposal, stored hashed.
  Not a JWT — nothing needs to be carried in it.
- **Expires with `valid_until`**, and never later.
- **Revocable** — withdrawing a proposal kills the link immediately.
- **Single-purpose.** It grants read of *one* proposal and the
  ability to accept or decline *that* proposal. Nothing else,
  ever. It is not a session and must not become one.
- **Rate-limited**, and it must not be enumerable.
- **Every fetch writes a `viewed` event.** Knowing a client opened
  it three times is useful; more importantly, the record is the
  audit trail.

## 6. What makes the signature hold up

Under ESIGN/UETA and eIDAS the requirements are **consent, intent,
attribution, record retention, and accuracy**, and what satisfies
them in practice is the audit trail: signer identity, a timestamp per
action, evidence of a deliberate act, and a sequential document
history. eIDAS additionally requires the signature be **securely
linked to the signer *and to the data*.**

That last clause is the design constraint most easily missed, and it
has a concrete answer:

**Hash the rendered proposal when it is sent, store the hash on the
signature, and re-verify on every read.** Without it you can prove
someone signed *something*; with it you can prove what they signed.
If a stored hash ever fails to match, the proposal is shown as
**tampered** — never silently re-rendered.

**Intent is an affirmative act, and it must be recorded as one.**
A checkbox reading "I agree to these terms" plus a button labelled
**Accept and sign**, with the typed name captured — and the event
recording exactly which action was taken. A one-click "Accept"
with no consent step records no intent and is the thing that
fails in a dispute.

**Not in scope:** identity verification (SMS, ID documents,
qualified certificates). This is a simple electronic signature —
which is what freelance and agency work uses, and which is
enforceable where intent and attribution are evidenced. Saying so
plainly matters more than pretending to more.

---

## 7. Acceptance

One transaction:

1. Verify token, status `sent`, not past `valid_until`.
2. Verify `content_hash` still matches the rendered proposal.
3. Write the signature and an `accepted` event.
4. **Create the engagement**, copying every term.
5. Set `status = accepted`, `engagement_id`, `decided_at`.

If any step fails, none of it happened. A signature with no
engagement, or an engagement from an unsigned proposal, are both
worse than an error.

**The client does not get an account.** Acceptance creates an
engagement, not a login. Portal access is Project 9.

## 7a. UX — the only page a stranger sees

Two audiences, and the second one has never
heard of Meridian.

**The public page has no product in it.** No
chrome, no navigation, no sign-in prompt, no
"powered by". It is the agency's document,
and it is the whole first impression.

**Mobile is the common case.** A proposal link is
opened on a phone, often first.

**Intent has to be legible to the person
performing it.** A consent checkbox reading "I
agree to these terms", a typed name, and a
button reading **Accept and sign** — never
"Submit". A one-click accept records no intent
and is exactly what fails in a dispute.

**Say plainly what happens.** "This creates a
binding agreement" appears before the button, not
in small text under it.

**Expired reads as expired, not as an error.** A
prospect opening a stale link is told to ask for
a new one — a 404 page makes the agency look
broken to someone deciding whether to hire them.

**Tampered is shown, never silently
re-rendered**, and signing is blocked.

**After accepting, they keep something.** A
confirmation of what was signed and when — the
signer has no copy otherwise.

**On the authoring side:** the terms form is
type-first, exactly as Project 1's engagement
form, and sending warns that the document
freezes.

## 8. Out of scope

A CRM pipeline with stages, lead capture, and forecasting —
proposals without a CRM are useful; a CRM without proposals is not.
Third-party e-signature integration (DocuSign, Dropbox Sign).
Identity verification (§6). Proposal templates — plausible, and
better decided once a few real proposals exist. Payment on
acceptance (deposits) — Project 3 territory.

## 9. Done means

1. A proposal can be drafted with lines and engagement terms, and
   sent.
2. A prospect with no account can open it from a link, read it,
   and accept or decline.
3. Accepting creates an engagement carrying copied terms, in one
   transaction with the signature.
4. Every view and decision is recorded with timestamp, IP and
   the content hash.
5. A changed proposal cannot be silently presented as the signed
   one.
6. A withdrawn or expired proposal's link is dead.

## 10. Risks

- **The public link is the largest new attack surface in the
  program.** It is unauthenticated by necessity. Every constraint
  in §5 is load-bearing, and this codebase has four documented
  IDORs — so the token must be tested against enumeration,
  expiry, revocation and scope creep, not just the happy path.
- **`validateEngagement` is now shared between two callers.**
  Project 1 validates on create; this validates before send.
  They must not drift — one function, tested once.
- **Signature law is jurisdictional and this spec is not legal
  advice.** The design records evidence well; it does not certify
  enforceability, and the product should not claim to.
