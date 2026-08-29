# Project 9 — Client Portal & Approvals — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 9
**Status:** Approved design, pending implementation plan

---

## 1. Why

Project 4 gave the `client` role a thin read
path: a real client login can open a task and see
the comments marked client-visible. That proved
the boundary works.

**It is not a portal.** What a client sees is the
staff application with the internal parts hidden.
There is no `clients`-to-login link, no
client-shaped surface, and nothing for them to
*do* except read a comment thread.

This project builds the surface, and the one
action worth having: **approval of deliverables.**

## 2. The bridge that already exists

`client_contacts.user_id` has been nullable and
unused since Project 1, put there deliberately
with a note saying Project 9 fills it.

**That is the whole identity model.** A client
contact is a person at a company; giving them a
login means creating a user, assigning the
`client` role scoped to the workspace, and
setting `user_id` on their contact row.

No new identity concept, no parallel user table,
no shared password for a company. **A login
belongs to a person**, and revoking one person's
access must not remove another's.

## 3. What a client can see

Scoped by **engagement**, not by workspace.

A client contact sees the projects under their
client's engagements, and within them: tasks,
client-visible comments, client-visible files,
milestones, and their own invoices.

They **never** see: other clients (the roster of
everyone you work for), rates, cost, margin,
utilisation, internal comments, internal files,
your team, your other engagements, or anything in
settings.

That list is not a UI decision. Every item is a
server-side scope, and Project 4's Task 15c
already established the shape: **drive the real
routes as a client session and assert what does
not appear in the payload**, not merely what does
not render.

## 4. Approval is the point

An agency sends work for sign-off constantly, and
it happens in email where it is untraceable.

**An approval request is made against a
deliverable** — a task, a milestone, or a file —
and asks for a decision. The client approves or
requests changes, with a comment. Every state
change is recorded with who, when, and what
version.

**Requesting changes is not rejection.** It is
the common case, it is iterative, and the wording
matters: a client who feels they are failing
someone's work will stop using the portal and go
back to email.

### What approval is not

**Not a signature.** Project 12 does signatures,
with a content hash and an intent ceremony,
because a contract is a legal instrument. A
deliverable sign-off is a project record. Pretending
otherwise would either overbuild this or
undermine that.

**Not a gate.** An unapproved deliverable is a
fact to show, never a block on work continuing.

## 5. Notification, and the wall we already built

D16 declined to own outbound email for invoices
— no deliverability, no bounces, no spam
reputation. **A portal breaks that**: a client who
is never told there is something to approve will
not approve it.

This is the project where transactional email
stops being optional, and it is the same
dependency Project 13 has for signup and
verification. It is currently **disabled at
startup** for want of an API key.

**Sequencing consequence — resolved.** The
original text said "either Project 13 lands the
mail path first, or this project does; it cannot
be nobody." **Project 13 has since been deferred
indefinitely (D31)**, which left this project
depending on something that will never be built —
the kind of dangling dependency that surfaces as a
blocked task rather than a decision.

**Project 18 lands the mail path**, and it is built
before this one. This project therefore inherits a
working sender rather than provisioning one.

**What each side owns.** Project 18 owns the
transport, the per-event-type preferences, the
digest and the sending identity — and deliberately
sends **only to signed-in Meridian users** (D16, as
clarified). **This project is what extends that to a
client**, and it is the only thing in the program
that does. That is a real widening of the
deliverability commitment, not a configuration
change: a client who never receives the email has
no other way of knowing there is something to
approve, whereas an internal user can always open
the app. Bounce handling and a visible "we could
not reach this address" state belong **here**, on
the approval request, not in Project 18.

## 6. The client role gets its second grant

Project 4 gave `client` the three permissions the
workspace → project → task path requires, plus
commenting. This adds approving.

**Which means the matrix and the generated web mirror
both change**, guarded by
`frontend-permission-parity.test.ts` — the same
obligation Project 1 states and this spec did not.
Granting in the backend only leaves a client who cannot
see the button; granting in the mirror only shows a
button the server refuses. `PermissionAction` is
`string`, so neither mistake is a compile error.

Everything else stays refused, and the
**scoping matters more than the grant**: a client
with `canViewTasks` must see the tasks under
*their* engagements, and no others. That is not a
permission question, it is a `WHERE` clause, and
it is exactly the class of thing D15a exists for.

## 6a. UX — someone else's product, on a phone

The person using this does not work for the
agency, did not choose this tool, and is
reviewing on a phone between meetings. **An
awkward portal adds days to every approval
cycle**, which is the whole thing this project
exists to shorten.

**Mobile is the primary case, not the responsive
afterthought.** Approve and Request changes are
reachable with a thumb, without horizontal
scroll, on the first screen.

**No application chrome.** No staff navigation
greyed out, no workspace switcher, no settings
cog, no "powered by" nagody. They see their
work and nothing else.

**Exactly two actions per deliverable.**
*Approve* and *Request changes*. Not a comment
box box that hopes to become a decision — "let
me know what you think" is what this replaces.

**"Request changes", never "Reject".** It is the
commonal case and it is iterative. A client who
feels they are failing someone's work stops
using the portal and goes back to email.

**Say what was approved, and when.** A decision
with no version attached causes the argument it
existed to prevent.

**Never call it a signature.** Project 12 does
those. Here, no seals, no certificates, no
legal language.

## 7. Out of scope

Client-side file upload (they will want it;
attachments and visibility come first). Client
users belonging to two clients. Branded or
white-labelled portals. Portal-only pricing.
Anything that lets a client see another
client's anything, ever.

## 8. Done means

1. A client contact can be given a login, and it
   belongs to a person.
2. They sign in and see only their own
   engagements' work.
3. **Nothing about your other clients, your
   rates, your costs or your team appears in any
   payload**, proven over HTTP.
4. They approve a deliverable or request changes
   with a comment, and both are recorded.
5. They are told when something needs them.
6. Revoking one contact's access leaves the
   others working.

## 9. Risks

- **This is the largest external surface in the
  program**, and it is authenticated rather than
  token-scoped, which makes it *broader* than
  Project 12's proposal link, not narrower. Four
  documented IDORs in this codebase's history
  argue for testing scope per endpoint rather
  than trusting a middleware.
- **Approval and signature will be confused** by
  users and, more dangerously, by whoever
  extends this later. The distinction is recorded
  in §4 and should be repeated in the code.
- **Email becomes load-bearing.** A portal
  nobody is notified about is worse than no
  portal: the work sits waiting and the agency
  believes it is with the client.
