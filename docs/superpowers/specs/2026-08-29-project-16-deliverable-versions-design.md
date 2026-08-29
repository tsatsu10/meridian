# Project 16 — Deliverable Versions — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 16
**Status:** Approved design, pending implementation plan

---

## 1. Why

An agency sends **v1, v2, v3** of a design, and the
client approves one of them.

Today Meridian has files with names, and Project 9
has `subject_version` — a **text label on an
approval**, typed by a human. That is enough to
record what someone said they approved. It is not
enough to know what they actually saw.

**"Approved" against a deliverable that has since
changed twice causes the argument approvals exist to
prevent**, and that is the second time this program
has said so without doing anything about it.

## 2. What was already ruled out, and why this is different

The dead-surface inventory found `file_versions`,
`file_activity_log` and `file_shares` hanging off a
`files` table **nothing ever wrote a row to** —
versioning that 404s on every call, dead by
construction. It correctly ruled the whole subsystem
deleted.

**That was right, and it is not an argument against
versions.** It is an argument against *that*
implementation, which was built on the wrong table.
`attachments` is the file system — it has a write
path, it carries `task_id`, `comment_id`, `project_id`
and (from Project 11) `expense_id`.

**Two corrections to that sentence**, both found by
looking at the database rather than the schema file:

- **`attachments` holds zero rows.** The write path
  exists in code and has never been exercised. That is
  still a real difference from `files`, which 404s by
  construction — but it is a smaller one than "it has a
  write path" implies, and three projects are about to
  build on it.
- **`comment_id` has no foreign key**, and references no
  table that survives the inventory. Project 4 adds it.

**Versions attach to `attachments`.** Do not revive
`files`.

## 3. The model: a version is a file with an order

```
deliverable ──1..n──> attachment (v1, v2, v3)
     │
     └── approval (Project 9) references ONE version
```

A **deliverable** is a named thing being reviewed —
"Homepage design", "Q3 report". Versions are the
attachments under it, numbered in order.

**Numbers are assigned, never typed.** A human typing
"v3" is how you get two v2s and a v4 that came first.

**A version is immutable.** Replacing a file makes a
new version; it never overwrites one. The whole point
is that what the client saw still exists.

## 4. What this fixes in Project 9

`approval_requests.subject_version` stops being a
label and becomes **a reference to an attachment
version**.

That turns "approved v2" from something someone
wrote down into something the product can show: the
exact file, as it was, with the approval attached to
it.

**And a new version does not un-approve the old
one.** v2 stays approved. v3 is simply not yet — which
is the honest state, and lets an agency prove what
was signed off while continuing to work.

## 5. Deliberately small

**Not** a document management system. No folders, no
tags, no full-text search, no locking, no check-in
and check-out, no diffing, no proofing annotations on
the artwork itself.

An agency asking for annotation-on-artwork is asking
for a different product, and there are good ones. The
line here is: **which version, who approved it, and
can I still see it.**

## 6. UX — the version is the unit

**The current version is what you see; the history is
one click away.** Not a list of files that happen to
share a name.

**Every version says who uploaded it and when**, and
**which one the client approved** — the single most
asked question about a deliverable.

**Superseded is not deleted.** An old version reads
as superseded, stays downloadable, and never
disappears — someone will need to prove what was sent
in March.

**Uploading a new version says what it will do**: it
becomes current, the previous stays available, and an
existing approval stays attached to the version it
was given for.

## 7. Done means

1. A deliverable holds ordered, immutable versions.
2. Version numbers are assigned, never typed.
3. An approval references a specific version, not a
   label.
4. A new version supersedes without un-approving or
   deleting the old one.
5. Every version remains downloadable.

## 8. Risks

- **This is the third time the program has touched
  files** — Project 4 (task attachments), Project 11
  (receipts), and now versions. ~~If `attachments`
  grows a fourth nullable owner column, the shape is
  wrong and it wants a polymorphic rethink **before**
  this project, not after.~~

  **The trigger has fired, and it fired unnoticed.**
  Project 11's `expense_id` is the fourth owner, and
  Project 11 is built before this one — so this risk
  had already come true while still being written in
  the future tense. **A trigger condition in a risk
  section belongs to no project and therefore executes
  never**; that is the lesson worth keeping, more than
  the column count.

  It is resolved as **D44**, in Project 11 where the
  column is added: keep four nullable owners, add the
  check constraint that exactly one is set, and treat a
  **fifth** as the point where the shape changes. This
  project inherits that and adds no owner column of its
  own — a version hangs off a deliverable, not off a
  new kind of parent.
- **A version is not an approval.** Project 9 owns
  the decision; this owns the artefact. Keeping them
  separate is what stops either becoming a signature
  (Project 12), which neither is.
