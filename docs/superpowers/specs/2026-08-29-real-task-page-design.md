# Real Task Page — Design Spec

**Date:** 2026-08-29
**Status:** Approved design, pending implementation plan
**Project:** 1 of 3 (see Roadmap)

---

## 1. Why

Meridian's task detail page is the hub of the product. Every route into a task
— kanban cards, list rows, All Tasks, notification links — lands here. Three of
its five sections display fabricated content:

| Section | What it shows today |
|---|---|
| Comments | Badge `0`, text *"No comments yet. Be the first to comment!"* — inviting an action that is impossible. No table, no endpoint, no input. |
| Files | Badge `0`, text *"No files attached"*, and a `+` button wired to nothing — while a working upload API sits unused. |
| Activity | A hardcoded line: *"Sarah Chen created this task, 2 hours ago"* — the same fake person on every task, forever. |

`apps/web/src/components/comments/` contains exactly one thing: a test for a
component that was never written.

This is not cosmetic. Meridian is being built as a real product for agency and
client-services teams, and discussion-on-work is the core loop of every project
management tool. A task you cannot comment on is not a task.

### Audience constraint

Agencies, with **external clients holding logins**. This makes comment
visibility a day-one requirement rather than a later feature: internal
discussion and client-facing discussion must be separable at the database
level from the first row written. Retrofitting that after clients have
accounts risks disclosing internal remarks to a paying customer — the single
worst failure this feature can produce.

---

## 2. Scope

### In

- `task_comments` with internal/client visibility, markdown bodies, soft delete
- `@mentions`, validated against visibility
- Task watchers with auto-watch
- Notifications for mentions and watched-task comments
- Real activity feed, reading events that are actually written
- Files panel wired to the existing attachment API
- Deletion of the broken `team-awareness` subsystem
- A schema guard preventing duplicate table definitions

### Out

- **Sprints/iterations** — wrong abstraction for agencies; deliberately dropped
- **Threaded replies** — flat thread first; `parent_comment_id` can be added
  later without touching existing rows
- **Client portal** — no `clients` entity, project→client link, external
  invite flow, or client-facing shell. A real client login *can* read
  client-visible comments (added to the plan as Phase C2); see §9
- Custom fields, saved views, billable rates — Project 3

### Roadmap

1. **Real task page** (this spec)
2. **Client portal** — the `clients` entity, the project→client link, an
   external invite flow, and a client-facing shell. (The client *permission
   set* moved into Project 1 as Phase C2.)
3. **Agency model** — clients, billable rates, custom fields, saved views

---

## 3. Findings this design is built on

Established by direct inspection of the running system, not assumption.

| # | Finding | Consequence |
|---|---|---|
| F1 | Task route page is the destination of every entry point into a task | Fixing it fixes the hub, not a corner |
| F2 | **Two** activity tables: `activities` (1,001 rows, 100% seed) and `user_activity` (10 rows, actually written by `ActivityTracker`) | Feed reads `user_activity`; `activities` is seed noise |
| F3 | `activities` seed contains 92 rows of type `comment_added` — activity for comments that never existed | Confirms the fabrication pattern |
| F4 | `attachments` already has `task_id` **and** `comment_id`, 0 rows | No schema change needed for files |
| F5 | `POST /api/attachment/upload` works; `get-attachments` controller exists but is **not routed**; web has no attachment hook | Wire, don't build |
| F6 | `kudos`, `user_skills`, `user_status` are each declared **twice with the same table name** and different columns | Live bug — see F7 |
| F7 | `kudos-service.ts` imports the shadowed definition. Verified against the live DB: `column "giver_id" does not exist` | The team-awareness subsystem cannot work |
| F8 | The `client` role holds exactly three permissions: `canViewPublicProjects`, `canViewReports`, `canCreateFeedback` | A client cannot read a task at all |
| F9 | `canViewPublicProjects` is never checked, and `projects` has no `is_public` column | The client role's project permission is decorative |
| F10 | The shared test mock does `where: vi.fn().mockReturnThis()` — it discards predicates | Visibility tests **must** use real Postgres |
| F11 | `user_activity.is_public` is already filterable in `ActivityTracker.getActivities` | Visibility plumbing for activity exists |
| F12 | `react-markdown`, `remark-gfm`, `isomorphic-dompurify` already installed; so is `rehype-raw` | No new deps; `rehype-raw` must be avoided |

---

## 4. Data model

### 4.1 New: `task_comments`

| Column | Type | Notes |
|---|---|---|
| `id` | text PK | cuid2, matching repo convention |
| `task_id` | text NOT NULL | FK → `tasks.id`, `ON DELETE CASCADE` |
| `author_id` | text NOT NULL | FK → **`users.id`** |
| `body` | text NOT NULL | raw markdown, never rendered HTML |
| `visibility` | text NOT NULL | `'internal'` \| `'client'`, **DEFAULT `'internal'`** |
| `is_edited` | boolean | default false |
| `edited_at` | timestamptz | |
| `deleted_at` | timestamptz | soft delete |
| `deleted_by` | text | FK → `users.id`, nullable |
| `created_at` | timestamptz NOT NULL | |
| `updated_at` | timestamptz | |

Indexes: `(task_id, created_at)` for thread reads, `(task_id, visibility)` for
the filtered read path, `author_id`.

**Three deliberate decisions:**

1. **`author_id` → `users.id`, not `users.email`.** The existing
   `note_comments` uses an email FK, but 19 tables already do that and none are
   deferrable, so any email change breaks them. `attachments.uploaded_by` and
   `notifications.user_id` use `users.id`. We follow the newer, correct
   pattern rather than propagate the old one.
2. **`visibility` defaults to `'internal'`.** Fail-closed: a row written by
   code that forgets the field is private, never client-visible.
3. **Soft delete.** A comment vanishing from a thread a client already read is
   worse than showing a tombstone, and the audit trail survives.

### 4.2 New: `task_comment_mentions`

`id`, `comment_id` (FK cascade), `mentioned_user_id` (FK → `users.id`),
`created_at`. Unique on `(comment_id, mentioned_user_id)`.

Exists so notification fan-out is a join rather than a re-parse, and so
"who was told about this?" is answerable.

### 4.3 New: `task_watchers`

`id`, `task_id` (FK cascade), `user_id` (FK cascade), `source`
(`'manual'` \| `'auto'`), `created_at`. **Unique on `(task_id, user_id)`.**

### 4.4 Reused unchanged

- `user_activity` — the real event log. Has `entity_type`/`entity_id`,
  `workspace_id`, `project_id`, and `is_public` (F11)
- `attachments` — already shaped for this (F4)
- `notifications` — has `resource_id`/`resource_type`/`type`

---

## 5. Cleanup (prerequisite)

The bug in §3/F6–F7 is not the duplicate tables; it is that **nothing stopped
them**. We are about to add three tables to a schema file that has already
forked three times silently. Cleanup lands *first*.

### Keep

| Thing | Why |
|---|---|
| `ActivityTracker` | Called by 6 task/project controllers; writes `user_activity` |
| `user_activity` (10 rows) | The feed's source |
| `/activity`, `/activity/stats`, `/activity/top-users` | Web calls the first via `get-activities.ts` |
| `kudos` **table** (0 rows) | `digest-generator` + `notification-grouper` reference it; deleting the service ≠ dropping the table |
| `user_status` **table** + `/user/status` | A separate, *working* module uses the good definition |

### Delete

- **14 of 17 endpoints** in `routes/team-awareness/core.ts` — all `/kudos`,
  `/mood`, `/skills`, `/status`. The three `/activity` routes stay.
- **4 services**: `kudos-service`, `skills-service`, `user-status-service`,
  `mood-tracker-service`. All broken against the live schema; none reachable
  from the web.
- **3 shadow definitions** in `schema/team-awareness.ts`: `kudos`,
  `userSkills`, `userStatus`.
- **Tables dropped**: `user_skills` (0 rows, no consumers), `mood_checkins`
  (1,239 seeded rows), `mood_log`, `mood_analytics`.

### Structural

1. **Move `ActivityTracker` → `services/activity/`.** Its four neighbours are
   leaving; it should not live under a folder named for a deleted feature.
2. **Add a duplicate-table guard**: a test walking schema exports that fails if
   two `pgTable` calls declare the same name. This is what would have caught
   F7, and it must exist before §4's tables are added.

---

## 6. Server design

New module `apps/api/src/task-comments/`, following the `task/` module's
`controllers/` + `index.ts` shape.

### 6.1 Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/task-comments?taskId=` | List, visibility-filtered |
| POST | `/api/task-comments` | Create |
| PATCH | `/api/task-comments/:id` | Edit — author only |
| DELETE | `/api/task-comments/:id` | Soft delete / retract |
| PATCH | `/api/task-comments/:id/visibility` | Retract to internal |
| GET/POST/DELETE | `/api/task-watchers` | Watch / unwatch |
| GET | `/api/attachment?taskId=` | **Route the existing controller** (F5) |

### 6.2 Visibility — one choke point

Non-negotiable structure: a single helper resolves what the caller may see, and
it is applied **in the `WHERE` clause, never in a response mapper**. Internal
rows must never be *selected* for a client — not selected then hidden.

- Client-role users → `['client']` only. Staff → both.
- On write, a client user may only create `visibility='client'`; the server
  **overrides** rather than trusts the payload.
- Reads guard via `checkProjectPermission`, matching `task/index.ts`.
- **Export `isExternalUser`** — it exists but is private inside
  `security-audit.ts`. The helper must not re-implement that predicate. One
  definition, one place.

### 6.3 Mentions

Parsed **server-side from the body** at create time; a client-supplied mention
list is never trusted. Each mentioned user is checked against the comment's
visibility. Mentioning someone who cannot see the comment **fails the request
with an explicit error naming them**, rather than silently dropping. On a
client boundary a silent drop means someone believes they looped a colleague
in when they did not.

### 6.4 Notifications and activity

Reuse `notifications`; types `task_comment` and `task_mention`,
`resource_type='task'`. Fan-out = mentioned users **+** watchers, minus the
author, deduplicated. Auto-watch on commenting or being assigned.

**Reconciled with Project 18.** That project builds one event stream
and states that **task-level chatter is not in its event set** — a bell
that fires on every comment is a bell nobody opens twice. This section
predates it and would otherwise have built a **second, parallel
notification path**, which is precisely the "two comment systems in one
product" mistake this codebase already made once.

The two are compatible, and the boundary is the **sink**, not the
event:

- **In-app: yes.** A mention and a watched-task comment are exactly
  what an in-app bell is for, and they go through Project 18's stream
  like everything else.
- **Email: off by default**, opt-in per person, and **digest-only when
  on** — never immediate. Project 18's rule is that money events
  and blocked decisions default on, and everything else defaults off. A
  mention is neither: nothing waits on it, so this is everything else.
- **Webhook: never.** Task chatter is not an integration event, and
  emitting it would make every Zapier subscriber's inbox the thing
  Project 18 §9 exists to prevent.

Project 18 is built **before** this project, so this one emits into an
existing stream rather than writing to `notifications` directly. If the
order ever changes, this project writes the rows and Project 18 adopts
them — but it must not end up doing both.

`ActivityTracker.logTaskActivity` already declares a `"commented"` action that
nothing calls — we call it. `user_activity.is_public` mirrors the comment's
visibility so the activity feed honours the same boundary as the thread.

### 6.5 Files

Attachments need no `visibility` column:

- A file on a **comment** (`comment_id` set) inherits that comment's visibility
  via the join. A file on an internal comment is internal by construction.

  **That join is load-bearing and currently unconstrained.**
  `attachments.comment_id` has **no foreign key** — unlike `task_id` and
  `project_id`, which both have one — and the only comment tables in the
  database are `note_comments` and the dead `file_comments`. A dangling
  `comment_id` here does not merely orphan a row: the join returns nothing,
  and "no visibility found" must never resolve to client-visible.
  **This project adds the FK to `task_comments` with `ON DELETE CASCADE`**
  when it creates that table, and the fail-closed default is asserted by a
  test that deletes a comment out from under an attachment.
- A file on the **task** (`comment_id` null) is **internal by default**, with an
  explicit "share with client" action — matching the fail-closed rule.

Comment creation reuses the existing `checkRateLimit` / `RATE_LIMITS`
middleware (`SEND_MESSAGE`, 20/min, is the right analogue).

### 6.6 Retraction

Author **or project manager** may retract: soft-delete, or flip
`visibility='client'` → `'internal'`. Every retraction writes an audit entry
recording who and when. This balances damage control against an unfalsifiable
record — an agency needs an undo when a client-facing thread receives an
internal remark.

---

## 7. UX design

The engineering risk is data leakage. **The UX risk is a human posting to the
wrong audience.** These are different problems and the interface solves the
second one; no amount of server correctness prevents someone typing a candid
remark into a box pointed at the client.

### 7.1 Task page structure

The page keeps its two-column shape. The right sidebar (Task Details, status,
priority, assignee, dates) is unchanged. The left column's fabricated sections
are replaced in place, in this order:

```
Description
Subtasks          ← rendered from real children (panel exists, renders none)
Dependencies      ← already real, surfaced here
Comments          ← new: the thread
Files             ← wired to the attachment API
Activity          ← wired to user_activity
```

Comments sit **above** Files and Activity: discussion is the reason people open
a task, and it should not require a scroll past two quieter panels.

### 7.2 The visibility affordance

This is the most important interface decision in the project.

**The composer states its audience in words, not in an icon or a colour.**
Above the input, a segmented control:

```
┌──────────────────────┬──────────────────────┐
│  🔒 Internal only    │   👁 Visible to client │
└──────────────────────┴──────────────────────┘
   (selected by default)
```

Rules:

- **Always opens on Internal.** Defaults protect people; toggles do not. The
  safe state is never one click away from being forgotten.
- Selecting *Visible to client* changes the composer's own appearance —
  a tinted border and background, so the writer's peripheral vision registers
  the change while typing, not only at the moment of clicking.
- The placeholder text changes with the mode: *"Add an internal note…"* vs
  **"Write a comment your client will see…"** — second person, present tense,
  naming the audience.
- The submit button follows: **Post internal note** / **Post to client**.
  A generic "Comment" button is what lets mistakes through.

**In the thread**, a client-visible comment carries a persistent badge and a
left border in the accent colour. The distinction must survive scrolling,
screenshots, and someone reading the thread three weeks later. Internal
comments are the visually quiet default; client-visible ones are marked,
because the marked state is the one with consequences.

### 7.3 Composer behaviour

- Multi-line textarea, auto-growing to ~8 rows then scrolling.
- **Cmd/Ctrl+Enter** posts. Plain Enter inserts a newline — comments are
  paragraphs, not chat lines.
- Markdown is supported and *discoverable without a toolbar*: a small
  "Markdown supported" hint, and a **Preview** toggle for anything longer than
  a couple of lines. No WYSIWYG chrome; agency staff paste briefs and links,
  and a toolbar implies formatting guarantees markdown will not always keep.
- Drag-and-drop a file onto the composer attaches it to *that comment*,
  inheriting its visibility — the safe path is also the convenient one.
- The draft survives navigation within the task (kept in component state);
  losing a half-written comment to a misclick is a small betrayal users
  remember.

### 7.4 Mentions

- Typing `@` opens an autocomplete of project members, filtered as you type,
  keyboard-navigable (↑/↓/Enter/Esc).
- **The list is filtered by the composer's current visibility.** In internal
  mode, everyone; in client mode, only people who can see client comments.
  The people you cannot mention are not offered — the interface prevents the
  error before the server has to reject it.
- If the mode is switched *after* mentioning someone who is no longer valid,
  an inline warning names them and blocks submission until resolved. This is
  the one case where the server's hard-fail (§6.3) surfaces to the user, and
  it must read as a specific sentence — *"Priya cannot see client comments"* —
  not a generic validation error.
- A mention renders in the thread as a subtle chip, not a raw `@handle`.

### 7.5 Empty, loading, and error states

Every one of these currently lies. The replacements must not.

| State | Treatment |
|---|---|
| Loading | Skeleton rows matching comment shape — not a spinner, not a `0` badge |
| Genuinely empty | *"No comments yet."* plus a focused composer. **The invitation is only shown when the action is possible** — the current copy's core sin |
| Read-only (no permission) | *"You don't have permission to comment on this task."* No composer. Never a disabled box with no explanation |
| Load failed | *"Couldn't load comments."* + Retry. Never an empty thread, which reads as "no discussion" and is a lie |
| Posting | Optimistic insert, dimmed, with a spinner; on failure the comment stays on screen with a Retry and the text is never lost |
| Deleted | Tombstone: *"Comment deleted"* + who + when. Preserves thread coherence |

All copy goes through `userMessage(error, "action")`, per the repo's error
standard. No hand-written "Failed to X".

### 7.6 Files panel

- The dead `+` becomes a real upload, plus a drop zone across the panel body.
- Rows show name, size, uploader, date, and a **visibility badge** matching the
  comment vocabulary — the same two words, never a third synonym.
- Files attached via a comment show their originating comment, so the panel
  explains itself rather than presenting a pile of orphan files.
- Upload shows real progress; failures are actionable and keep the file
  selected for retry.

### 7.7 Activity feed

- Real events from `user_activity`, newest first, grouped by day.
- Copy is factual and specific: *"Ama moved this to In Progress"*, not
  *"updated the task"*. Vague activity lines are what made the fake one
  plausible for so long.
- Respects `is_public`, so the feed cannot become a side channel that leaks
  what the comment thread protects.
- Empty state is *"No activity yet"* — never an invented entry.

### 7.8 Accessibility and responsive

- The visibility control is a real `radiogroup` with labels, reachable and
  operable by keyboard; its state is announced, never conveyed by colour alone
  (hence the lock/eye icons **and** the words).
- New comments arriving via polling are announced in an `aria-live="polite"`
  region, and never steal focus from the composer.
- Mention autocomplete follows the combobox pattern with
  `aria-activedescendant`.
- Under `md`, the sidebar collapses beneath the content and the composer
  becomes sticky to the viewport bottom — on a phone the reply box is the
  reason the page is open.
- Respects `prefers-reduced-motion` for the optimistic-insert transition.

### 7.9 Live updates

React Query `refetchInterval` of **15s while the task page is open**, plus
refetch on window focus. No WebSocket: real-time infrastructure was
deliberately removed in the fork from Kaneo, and reintroducing it for a comment
thread is not a trade worth making. New comments animate in gently; the view
does not jump if the reader has scrolled up.

---

## 8. Testing

- **Visibility tests run against real Postgres — never the shared mock.** The
  mock does `where: vi.fn().mockReturnThis()` and discards predicates (F10).
  A mocked visibility test passes while leaking internal comments to clients:
  precisely the failure this project exists to prevent. This is how a missing
  `isActive` filter survived 24 commits and 5 reviews on the roles work.
- Both directions: a client cannot read internal rows; staff can read both.
- Mention rejection, retraction by author and by PM, rate limiting, soft-delete
  visibility.
- Web: composer defaults to internal; badge renders; mention list filters with
  the mode.
- The duplicate-`pgTable` guard (§5) lands before any new table.

---

## 9. Known limitation, stated deliberately

**A client can read, but there is no portal.**

*Revised 2026-08-29: this section originally recorded `visibility='client'`
as write-only. A thin client read path was added to the plan as Phase C2 —
the client role now gets the three permissions the workspace → project →
task path requires, and `client-boundary.integration.test.ts` proves over
HTTP that a real client session sees client comments and nothing else.
The reasoning below explains what is still missing.*

Staff can mark a comment client-visible. No client can read it yet, because the
`client` role holds no task-view permission and its only project permission is
decorative (F8, F9). Opening client logins is Project 2, and that project is
larger than "close some drift" — it means building the client permission set
from near-zero and deciding how a client links to a project. `canCreateFeedback`
already exists in the matrix, unchecked; it is the natural key for "a client may
comment".

What remains for Project 2: a `clients` entity, the project→client link, an
external invite flow, and a client-facing shell that does not simply hide the
staff navigation. This is recorded so nobody mistakes "a client can log in and
read a comment" for "the client portal shipped" — exactly the class of
overclaim this project exists to eliminate.

---

## 10. Definition of done

1. No fabricated content remains on the task page. The hardcoded "Sarah Chen"
   line is deleted.
2. `kudos`/`skills`/`mood`/`status` services and their shadow schema
   definitions are gone; mood tables dropped; `ActivityTracker` moved and still
   working from all six call sites.
3. The duplicate-table guard exists and passes.
4. Comments, mentions, watchers, notifications, and files work end-to-end for
   staff, with visibility enforced in the query layer.
5. Every empty state tells the truth, and no state invites an impossible
   action.
6. §9 is reflected in the code as a comment where `visibility` is defined.
