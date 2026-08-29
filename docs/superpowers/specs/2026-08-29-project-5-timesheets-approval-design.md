# Project 5 — Timesheets & Approval — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 5
**Status:** Approved design, pending implementation plan

---

## 1. Why

Projects 1–3 serve a freelancer completely: they bill their
own hours, and nobody needs to check them.

**An agency billing a junior's hours to a client needs
someone to have looked.** That is the whole of this
project, and it is the first thing in the program that
exists only for the second person in the room.

## 2. What is already here

Project 2 added the columns deliberately, ahead of the
workflow: `time_entries.approval_state`
(`open` | `submitted` | `approved` | `rejected`) and
`locked_at`, defaulting to `open`.

That was done because **Project 3 bills against these rows
before this project exists**, and adding an approval
dimension after money has been drawn from it is far
worse than carrying an unused column for two projects.

So this project builds the *workflow*, not the schema's
core.

## 3. The semantics are settled; do not invent

The category has converged, and the design follows it
rather than improvising:

```
open ──submit──> submitted ──approve──> approved (LOCKED)
  ^                   │                        │
  └────reject─────────┘                       │
  (with a required comment)                    │
  └──────────────reopen─────────────────────────┘
```

- **Only `open` and `rejected` are editable.** A submitted
  entry is awaiting judgement; an approved one is a record.
- **Rejection requires a comment.** "Rejected" with no
  reason is a task returned with no instruction, and the
  person will resubmit the same thing.
- **Approved is locked until an approver reopens it.**
  Reopening is a deliberate act by someone with authority,
  and it is recorded.

## 4. The period is a week, and it is derived

A timesheet is **a person's entries for a week**, not a
row. There is no `timesheets` table.

The week is bounded in the **workspace timezone** (D19),
using `periodBounds` from Project 2. Deriving it rather
than materialising it follows D18, for the same reason:
a missed run that silently stops submission is worse
than a computed boundary. (**D39** corrects the old
phrasing here — there *is* a scheduler; it is simply not
one anything should trust to open next week.)

**Submission is per person per week**, and it is an event:
it sets `approval_state` on every entry in that window.

## 5. Approval is a workspace choice

**`workspaces.requires_time_approval`, default false.**

- **Off** — entries stay `open` and are billable
  immediately. Projects 1–3 behave exactly as they do
  today. This is the freelancer, and it must not become
  harder for them.
- **On** — Project 3 may only bill `approved` time.

This is the fix for the gap Project 3 shipped with, and it
is a setting rather than a reordering because both
behaviours are correct for their audience.

## 6. Who approves

`canApproveTime`, held by `project-manager` and
`workspace-manager`.

**It is a new key, and adding one has two halves.**
Project 1 states this and this spec did not: a
permission goes into the backend matrix **and the
generated web mirror**, guarded by
`frontend-permission-parity.test.ts`. **Backend only**
leaves an approver who cannot see the button;
**mirror only** shows a button the server refuses,
which is the over-permissive direction the parity test
exists to catch. **Neither** is quieter and worse: the
key checks false everywhere, no button renders, no test
fails, and approval simply does not exist — which looks
exactly like the feature not being built yet.

`PermissionAction` is `string`, so a misspelling
compiles and lands you in that third case without an
error anywhere.

**Nobody approves their own time.** A project manager
submitting their own week needs someone else to approve it,
or the control is theatre. Where a workspace has exactly
one person who can approve, the setting should be off —
the product should say so rather than pretend.

## 7. What locking actually enforces

An `approved` or `submitted` entry cannot be edited,
deleted, or have its billability changed. Enforced **in
the controller and asserted by test**, not merely hidden
in the UI.

Voiding an invoice (Project 3) does **not** reopen
approval. Those are different questions: one is "was this
work done", the other is "was it billed correctly".

## 7a. UX — two people, two different screens

This project has two users with opposite needs, and
one screen cannot serve both.

**The person submitting** needs a week they can read
at a glance and a submit that feels like a
commitment. Submitting locks their work, so it says
so *before*, not in an error afterwards.

**The approver** needs a queue, not a report. "Whose
weeks are waiting" is the whole screen. Approving
several in a sitting is the normal case.

**A rejection comment is the only instruction the
person has**, so it is not a hover, a tooltip, or a
line in an activity feed. It is the most prominent
thing on their week until they resubmit.

**"Rejected" is the wrong word to show** and the
right word to store. A person whose week comes back
reads it as a judgement on them. *Changes requested*
— the same wording Project 9 uses with clients, and
for the same reason.

**Nobody sees an approve button on their own week.**
Not disabled — absent, with one line saying why.

**When the workspace does not require approval, none
of this exists.** No nav item, no submit bar, no
"approval is off" notice. A freelancer must not be
shown a workflow they have no second person for.

## 7b. Somebody has to be told

An earlier draft of this spec **never notified anyone**.
A person submits a week; the approver finds out by
opening a screen and looking. That is the hole D40
names, and it lands hardest here — approval is the one
workflow in the program where the *whole point* is that
a second person acts, and where nothing happens until
they do. A submitted timesheet nobody was told about is
work that sits, invisibly, until someone chases it in
Slack.

Project 18 ships before this one, so this project emits
into an existing stream and provisions nothing:

- `timesheet.submitted` → the approver
- `timesheet.approved`, `timesheet.rejected` → the
  submitter

**Rejection is the one that must carry its reason.**
"Your week was rejected" with no note is a message that
guarantees a second conversation. §3 already requires a
comment on rejection; **it travels with the event**, or
the requirement buys nothing.

**These default to email on**, unlike task chatter.
Project 18's rule is that money and blocked decisions
default on, and an unapproved week blocks an invoice.

Nothing here is sent to a client.

## 8. Out of scope

Payroll, overtime rules, statutory working-time limits,
leave and absence, per-day hour caps, and approval
chains more than one deep. Each is a real thing; none is
this project, and an agency of five needs none of them.

## 9. Done means

1. A person submits a week and cannot then edit it.
2. An approver approves or rejects with a comment; a
   rejected week is editable and resubmittable.
3. Approved entries are locked until deliberately reopened.
4. Nobody can approve their own time.
5. With the setting on, Project 3 bills only approved time.
6. With it off, nothing about Projects 1–3 changes.
7. Submitting, approving and rejecting each emit an
   event, and a rejection carries its reason.

## 10. Risks

- **The lock is only as good as its enforcement.** Every
  write path to `time_entries` — the timer, manual entry,
  bulk edits, and anything Project 7 adds — must respect
  it. A single unguarded path makes the whole control
  decorative, which is this codebase's most repeated
  failure.
- **Turning the setting on mid-flight** leaves existing
  `open` entries unbillable overnight. The switch needs to
  say what will happen and offer to approve what is
  already invoiced.
