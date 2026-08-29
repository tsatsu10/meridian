# Real Task Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three fabricated sections of Meridian's task detail page (Comments, Files, Activity) with real, visibility-aware features, and remove the broken `team-awareness` subsystem that blocks safe schema work.

**Architecture:** A new `task-comments` API module following the existing `task/` module shape, with comment visibility (`internal` | `client`) enforced in the SQL `WHERE` clause through a single choke-point helper. Mentions are parsed server-side and validated against visibility. Notifications and activity reuse tables that already exist. The frontend replaces three hardcoded panels with React Query-backed components, polling every 15s.

**Tech Stack:** Hono + Drizzle ORM + PostgreSQL (API), React + TanStack Router/Query + Tailwind/shadcn (web), Vitest both sides, `react-markdown` + `remark-gfm` for rendering.

**Spec:** `docs/superpowers/specs/2026-08-29-real-task-page-design.md`

---

## Global Constraints

Every task's requirements implicitly include this section.

- **Fail-closed visibility.** `task_comments.visibility` is `NOT NULL DEFAULT 'internal'`. Any code path that forgets to set it produces a private comment, never a client-visible one.
- **Visibility is filtered in the query, never in a response mapper.** Internal rows must never be *selected* for a client user.
- **Never trust client-supplied visibility on write.** The server derives and overrides it.
- **Real Postgres for every visibility test.** The shared mock at `apps/api/tests/helpers/test-database.ts` does `where: vi.fn().mockReturnThis()` and discards predicates. A mocked visibility test passes while leaking. Name these files `*.integration.test.ts`.
- **A skipped integration test is a failed one.** Gate with the repo's existing helper, not `process.env.DATABASE_URL ? describe : describe.skip` - `tests/setup.ts` pins `DATABASE_URL` to a `meridian_test` database that may not exist, so the naive gate reports green-looking skips and proves nothing. Copy the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts` (try the pinned DB, fall back to `.env`, then `describe.skipIf(!dbAvailable)`), and confirm the run says *failed*, never *skipped*, before implementing.
- **Never use `rehype-raw`** in the comment render path. It is installed for other purposes; combining it with user-authored markdown reintroduces stored XSS.
- **Never introduce `dangerouslySetInnerHTML`.** The web app currently has zero uses. Keep it at zero.
- **Every web `fetch` passes `credentials: "include"`.** Omitting it produces 401s that appear only in production.
- **User-facing errors go through `userMessage(error, "action")`** from `@/lib/user-message`. Never hand-write "Failed to X" and never surface `error.message` in a toast.
- **`author_id` references `users.id`**, never `users.email`.
- **Permission keys are not type-checked.** `PermissionAction` is `type PermissionAction = string` (`types/rbac.ts:20`), so a misspelled key compiles cleanly and fails open or closed only at runtime. Every gate added in this plan needs a test that exercises it; `tsc` will not catch a typo.
- **Web tests mock fetch the repo's way**, not with MSW. `msw` is in `package.json` but no test uses it and there is no `setupServer` — do not introduce one. Follow `components/auth/__tests__/email-verification-banner.test.tsx`:

  ```typescript
  global.fetch = vi.fn();
  const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;
  beforeEach(() => mockFetch.mockClear());
  ```

  Every web test in this plan assumes `mockFetch` is defined this way.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`.
- **Typecheck:** API `cd apps/api && npm run typecheck`. Web **must** use `npx tsc -p tsconfig.app.json --noEmit` — a bare `tsc --noEmit` in `apps/web` checks zero files.
- **Schema changes: write explicit DDL, do not use `db:push` for new tables.** `push` requires a TTY, and on a create-tables diff it reaches `tablesResolver` and asks whether the new table is a **rename** of an existing one - a wrong answer there renames a live table instead of creating a new one. Put both additive and destructive DDL in `apps/api/drizzle/manual/NNNN_*.sql`, apply with `npm run db:migrate:manual`, and keep every statement idempotent. Keep the Drizzle definition in `schema.ts` in step with the SQL by hand; `typecheck` will not catch a drift between them.
- **Branch:** this work lands on a **new branch cut from `main`**, not on
  `feat/aurora-auth-surface` (133 commits ahead and unmerged). Cherry-pick the
  spec and plan commits across. Expect one rebase where aurora's custom-roles
  work and this plan's role reduction both touch `constants/rbac.ts`.
- **Two steps are gated on explicit human approval and must not run
  unattended** — Task 4 (drops four tables) and Task 6 Step 4 (rewrites 35
  role rows). Stop, show the exact SQL and the `pg_dump` output, and wait for
  a yes. Do not infer approval from approval of the surrounding task.
- **Commit after every task.** Do not batch.

---

## Role model — decided

This product ships **five** roles. The other six are removed in Task 6, and
every task below assumes the reduced set.

| Role | Who it is in an agency | Perms |
|---|---|---|
| `workspace-manager` | Agency principal / owner | 157 |
| `project-manager` | Runs a client engagement | 19 |
| `member` | Staff doing the work | 7 |
| `contractor` | Freelancer, limited to assigned tasks | 3 |
| `client` | The external customer | 3 |

`contractor` is kept deliberately despite zero live rows: "can see and update
only assigned work" is a shape no other role covers, agencies run on
freelancers, and it costs one matrix entry now against designing it under
pressure later. It is the one speculative keep in this list.

**Removed:** `department-head` (departments are an enterprise construct;
agencies have disciplines), `team-lead` (duplicates project-manager without a
distinct decision to own), `workspace-viewer`, `project-viewer` and
`stakeholder` (all duplicates of `client`), and `guest` as an assignable role.

`guest` **survives as an internal sentinel only** — it remains the
least-privileged fallback that `resolveCallerRole` returns when no assignment
exists (Task 8). It must not appear in any role picker.

**Why this is safe to do now:** the four roles at the bottom hold 1–6
permissions each and none of the 29 permissions the server actually checks, so
they are already indistinguishable from one another in behaviour. Removing
them deletes a distinction that was never real.

### The two-vocabulary bug this exposes

`workspace_members.role` is fed by **two different vocabularies**:

- the Postgres enum `userRole` at `schema.ts:24` — `['admin','manager','member','viewer']`
- the RBAC `UserRole` union at `types/rbac.ts:7` — the eleven roles above

`create-workspace.ts:84` writes `role: "admin"`, a value the RBAC union does
not contain. **30 of the live rows say `admin`.** This is the root cause of the
old defect where a workspace-manager was refused access to their own workspace
settings by a check that accepted only `"admin"`/`"manager"`. Task 6
reconciles them.

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `apps/api/src/database/__tests__/schema-uniqueness.test.ts` | Guard: no two `pgTable` calls share a name |
| `apps/api/drizzle/manual/0003_drop_team_awareness_tables.sql` | Drops `mood_*`, `user_skills` |
| `apps/api/src/task-comments/index.ts` | Router: routes, validation, permission gates |
| `apps/api/src/task-comments/lib/visibility.ts` | **The choke point.** Resolves readable visibilities |
| `apps/api/src/task-comments/lib/mentions.ts` | Server-side `@mention` parsing |
| `apps/api/src/task-comments/controllers/list-comments.ts` | Read, visibility-filtered |
| `apps/api/src/task-comments/controllers/create-comment.ts` | Create + mentions + fan-out |
| `apps/api/src/task-comments/controllers/update-comment.ts` | Edit body (author only) |
| `apps/api/src/task-comments/controllers/delete-comment.ts` | Soft delete |
| `apps/api/src/task-comments/controllers/retract-comment.ts` | Flip `client` → `internal` |
| `apps/api/src/task-comments/services/notify.ts` | Notification fan-out |
| `apps/api/src/watchers/index.ts` | Watch / unwatch routes |

**Created — Web** (all under `apps/web/src/`)

| File | Responsibility |
|---|---|
| `fetchers/task-comments/*.ts` | Network calls (5 files, one per operation) |
| `hooks/queries/task-comments/use-get-task-comments.ts` | Query + 15s polling |
| `hooks/mutations/task-comments/*.ts` | create / update / delete / retract |
| `hooks/mutations/task/use-toggle-watch.ts` | Watch toggle |
| `components/task/task-comments/comment-thread.tsx` | List + states |
| `components/task/task-comments/comment-item.tsx` | One comment, markdown, badge |
| `components/task/task-comments/comment-composer.tsx` | Input + submit |
| `components/task/task-comments/visibility-control.tsx` | The segmented radiogroup |
| `components/task/task-comments/mention-autocomplete.tsx` | `@` picker |
| `components/task/task-files/task-files-panel.tsx` | Real Files panel |
| `components/task/task-activity/task-activity-feed.tsx` | Real Activity feed |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/database/schema.ts` | +3 tables |
| `apps/api/src/database/schema/team-awareness.ts` | −3 shadow definitions |
| `apps/api/src/routes/team-awareness/core.ts` | −14 endpoints |
| `apps/api/src/services/team-awareness/activity-tracker.ts` | → `services/activity/activity-tracker.ts` |
| `apps/api/src/constants/rbac.ts` | Grant `canCreateComments` to 3 roles |
| `apps/api/src/index.ts` | Mount 2 routers |
| `apps/api/src/attachment/index.ts` | Route the orphaned `get-attachments` |
| `apps/api/src/middlewares/security-audit.ts` | Export `isExternalUser` |
| `apps/web/src/routes/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId.tsx` | Replace 3 fake sections |

**Deleted**

`apps/api/src/services/team-awareness/{kudos,skills,user-status,mood-tracker}-service.ts`, `apps/web/src/components/comments/__tests__/comment-thread.test.tsx` (test for a component that never existed; superseded by Task 18).

---

# Phase A — Prerequisite cleanup

The bug being fixed here is not the duplicate tables; it is that nothing stopped them. This phase lands **before** any new table is added.

---

### Task 1: Duplicate-table guard

Three tables (`kudos`, `user_skills`, `user_status`) are declared twice with the same name and different columns. `kudos-service.ts` imports the shadowed one, and its query fails against the live database with `column "giver_id" does not exist`. This test makes that visible and stops it recurring.

**Files:**
- Create: `apps/api/src/database/__tests__/schema-uniqueness.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: nothing (guard only)

- [ ] **Step 1: Write the failing test**

```typescript
/**
 * Guard: every pgTable name is declared exactly once across the schema.
 *
 * `kudos`, `user_skills` and `user_status` were each declared twice - once in
 * schema.ts and once in schema/team-awareness.ts - with different columns.
 * Because schema.ts re-exports team-awareness with `export *`, the ambiguous
 * name is silently dropped and the local declaration wins, so nothing failed
 * at build time. Services importing the shadowed definition queried columns
 * that do not exist in the database.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SCHEMA_ROOT = join(__dirname, "..");

function sqlFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      // migrations/ and seeds/ hold SQL and fixtures, not schema declarations
      return entry === "migrations" || entry === "seeds" ? [] : sqlFilesUnder(full);
    }
    return entry.endsWith(".ts") && !entry.includes(".test.") ? [full] : [];
  });
}

describe("schema table-name uniqueness", () => {
  it("declares every pgTable name exactly once", () => {
    const seen = new Map<string, string[]>();

    for (const file of sqlFilesUnder(SCHEMA_ROOT)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/pgTable\(\s*["'`]([a-zA-Z0-9_]+)["'`]/g)) {
        const name = match[1];
        seen.set(name, [...(seen.get(name) ?? []), file]);
      }
    }

    const duplicates = [...seen.entries()]
      .filter(([, files]) => files.length > 1)
      .map(([name, files]) => `${name}: ${files.join(", ")}`);

    expect(duplicates).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/database/__tests__/schema-uniqueness.test.ts`

Expected: **FAIL**, listing `kudos`, `user_skills`, and `user_status` each in two files. If it does not fail, the test is not finding the schema files — fix the traversal before continuing, because a guard that passes vacuously is worse than none.

- [ ] **Step 3: Commit the failing guard**

```bash
git add apps/api/src/database/__tests__/schema-uniqueness.test.ts
git commit -m "test(db): guard against duplicate pgTable declarations

Currently failing: kudos, user_skills and user_status are each declared
twice with different columns. Task 2 removes the shadow definitions."
```

---

### Task 2: Delete the broken team-awareness code

All four services import shadowed schema definitions and cannot work against the live database. None is reachable from the web app. The three `/activity` endpoints and `ActivityTracker` **must survive** — the web calls `/team-awareness/activity`, and six task/project controllers call the tracker.

**Files:**
- Delete: `apps/api/src/services/team-awareness/{kudos-service,skills-service,user-status-service,mood-tracker-service}.ts`
- Modify: `apps/api/src/database/schema/team-awareness.ts` (remove `kudos`, `userSkills`, `userStatus` and the mood tables)
- Modify: `apps/api/src/routes/team-awareness/core.ts` (remove 14 endpoints)

**Interfaces:**
- Consumes: nothing
- Produces: `routes/team-awareness/core.ts` retains exactly `/activity`, `/activity/stats`, `/activity/top-users`

- [ ] **Step 1: Confirm what must survive**

Run:
```bash
cd "apps/api" && grep -rn "ActivityTracker" src --include=*.ts | grep -v test
grep -rn "team-awareness" ../web/src | head
```

Expected: six controllers plus `routes/team-awareness/core.ts` use `ActivityTracker`; the web references only `/team-awareness/activity`. Do not proceed if anything else appears.

- [ ] **Step 2: Delete the four services**

```bash
cd "apps/api" && git rm src/services/team-awareness/kudos-service.ts \
  src/services/team-awareness/skills-service.ts \
  src/services/team-awareness/user-status-service.ts \
  src/services/team-awareness/mood-tracker-service.ts
```

- [ ] **Step 3: Remove the endpoints that used them**

In `apps/api/src/routes/team-awareness/core.ts`, delete every route handler for `/status`, `/status/heartbeat`, `/kudos`, `/kudos/leaderboard`, `/mood`, `/mood/stats`, `/mood/trend`, `/mood/morale`, `/skills`, `/skills/search`, `/skills/matrix`, `/skills/popular`, `/skills/experts` — 14 handlers. Keep `/activity`, `/activity/stats`, `/activity/top-users`. Remove the now-unused imports.

- [ ] **Step 4: Remove the shadow schema definitions**

In `apps/api/src/database/schema/team-awareness.ts`, delete the `kudos`, `userSkills`, and `userStatus` `pgTable` declarations and the mood tables (`moodCheckins`, `moodLog`, `moodAnalytics`). Keep `userActivity` and everything else the file exports.

> The `kudos` and `user_status` **tables** stay in the database — `digest-generator`, `notification-grouper`, and the working `/user/status` module use the *good* definitions in `schema.ts`. Only the shadow declarations go.

- [ ] **Step 5: Verify the guard now passes**

Run: `cd apps/api && npx vitest run src/database/__tests__/schema-uniqueness.test.ts`
Expected: **PASS**

- [ ] **Step 6: Verify nothing else broke**

Run: `cd apps/api && npm run typecheck && npm run test:run`
Expected: typecheck clean. Tests: 13 pre-existing failures in `tests/unit/Validator.test.ts` (an undefined `fail()` global) are the known baseline — no *new* failures.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor(api): delete broken team-awareness services

kudos/skills/status/mood services imported shadow schema definitions whose
columns do not exist in the database (verified: column \"giver_id\" does not
exist). None was reachable from the web app.

Keeps ActivityTracker, user_activity, and the three /activity endpoints -
the web calls the first and six controllers call the tracker.

Makes the Task 1 guard pass."
```

---

### Task 3: Move `ActivityTracker` out of the deleted feature's folder

Its four neighbours are gone; it should not live under a folder named for a deleted feature. It is about to become load-bearing for the activity feed.

**Files:**
- Move: `apps/api/src/services/team-awareness/activity-tracker.ts` → `apps/api/src/services/activity/activity-tracker.ts`
- Modify: 7 importers

**Interfaces:**
- Produces: `import { ActivityTracker } from "<rel>/services/activity/activity-tracker"` — same exported API, new path

- [ ] **Step 1: Move the file**

```bash
cd "apps/api" && mkdir -p src/services/activity && git mv src/services/team-awareness/activity-tracker.ts src/services/activity/activity-tracker.ts
```

- [ ] **Step 2: Update every importer**

Update the import path in all seven: `src/task/controllers/{create-task,update-task,delete-task}.ts`, `src/project/controllers/{create-project,update-project,delete-project}.ts`, `src/routes/team-awareness/core.ts`. Also update the `userActivity` import inside the moved file to `../../database/schema/team-awareness`.

- [ ] **Step 3: Verify**

Run: `cd apps/api && npm run typecheck`
Expected: clean, no unresolved imports.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "refactor(api): move ActivityTracker to services/activity

Its four team-awareness neighbours were deleted in the previous commit, and
it is about to become the source of the task activity feed."
```

---

### Task 4: Drop the dead tables

**Files:**
- Create: `apps/api/drizzle/manual/0003_drop_team_awareness_tables.sql`

**Interfaces:**
- Consumes: Task 2 (nothing references these tables any more)

> 🛑 **APPROVAL GATE.** This task drops four tables. Present the SQL and the
> row counts, then stop and wait for an explicit yes before Step 2.

- [ ] **Step 1: Write the migration**

```sql
-- 0003_drop_team_awareness_tables.sql
--
-- Drops tables whose only consumers were the team-awareness services deleted
-- in the previous commit. Verified row counts before dropping:
--   user_skills     0 rows, zero consumers
--   mood_checkins   1239 rows, all seeded by seeds/07-time-activity.ts
--   mood_log        0 rows
--   mood_analytics  60 rows, seeded
--
-- NOT dropped: kudos and user_status. Both are referenced by working code
-- (digest-generator, notification-grouper, and the /user/status module) via
-- the correct definitions in schema.ts.
--
-- Idempotent: safe to re-run.

DROP TABLE IF EXISTS mood_analytics;
DROP TABLE IF EXISTS mood_log;
DROP TABLE IF EXISTS mood_checkins;
DROP TABLE IF EXISTS user_skills;
```

- [ ] **Step 2: Apply it**

Run: `cd apps/api && npm run db:migrate:manual`
Expected: reports 0003 applied.

- [ ] **Step 3: Verify the drops and the survivors**

Run:
```bash
cd apps/api && node -e "
require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});
(async()=>{for(const t of ['mood_checkins','mood_log','mood_analytics','user_skills','kudos','user_status','user_activity']){
try{const r=await sql.unsafe('select count(*)::int c from '+t);console.log(t.padEnd(18),'EXISTS',r[0].c)}catch(e){console.log(t.padEnd(18),'GONE')}}process.exit(0)})();"
```

Expected: the four mood/skills tables `GONE`; `kudos`, `user_status`, `user_activity` still `EXISTS`.

- [ ] **Step 4: Remove the seed code for dropped tables**

In `apps/api/src/database/seeds/07-time-activity.ts`, delete the blocks seeding `mood_checkins` / `mood_analytics` and their imports. Run `cd apps/api && npm run typecheck` — expected clean.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore(db): drop mood and user_skills tables

Their only consumers were the deleted team-awareness services. kudos and
user_status tables are kept - working modules use their schema.ts definitions."
```

---

# Phase B — Data model

---

### Task 5: Add the three comment tables

**Files:**
- Modify: `apps/api/src/database/schema.ts`

> No manual migration is needed: the indexes are declared in the `pgTable`
> callbacks and the manual DDL creates them.

**Interfaces:**
- Produces: `taskCommentTable`, `taskCommentMentionTable`, `taskWatcherTable` exported from `database/schema`, plus types `TaskComment`, `NewTaskComment`

- [ ] **Step 1: Add the tables to `schema.ts`**

Place these after the `tasks` table definition (near line 365) so related tables stay together:

```typescript
/**
 * Task comments.
 *
 * `visibility` is NOT NULL DEFAULT 'internal' deliberately: this product has
 * external client logins, and a comment written by a code path that forgets
 * the field must be private, never client-visible. Every read filters on this
 * column in the WHERE clause - never in a response mapper - so internal rows
 * are never selected for an external user in the first place.
 *
 * NOTE: when this table is added the client role still holds no task-view
 * permission, so nothing can read a client-visible row. Phase C2 (Task 15b)
 * grants that permission and Task 15c proves the boundary over HTTP. Until
 * those land, treat `visibility = 'client'` as write-only.
 *
 * author_id references users.id, not users.email: 19 tables already use the
 * email as an FK target and none are deferrable, so any email change breaks
 * them. attachments.uploaded_by and notifications.user_id use the id.
 */
export const taskComments = pgTable(
  "task_comments",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    visibility: text("visibility").notNull().default("internal"),
    isEdited: boolean("is_edited").default(false),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    taskCreatedIdx: index("idx_task_comments_task_created").on(
      table.taskId,
      table.createdAt,
    ),
    taskVisibilityIdx: index("idx_task_comments_task_visibility").on(
      table.taskId,
      table.visibility,
    ),
    authorIdx: index("idx_task_comments_author").on(table.authorId),
  }),
);

export const taskCommentMentions = pgTable(
  "task_comment_mentions",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    commentId: text("comment_id")
      .notNull()
      .references(() => taskComments.id, { onDelete: "cascade" }),
    mentionedUserId: text("mentioned_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    uniquePair: uniqueIndex("uniq_comment_mention").on(
      table.commentId,
      table.mentionedUserId,
    ),
    mentionedIdx: index("idx_mentions_user").on(table.mentionedUserId),
  }),
);

export const taskWatchers = pgTable(
  "task_watchers",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // 'auto' when added by commenting or being assigned; 'manual' when the
    // user pressed Watch. Distinguishing them lets an explicit unwatch stick.
    source: text("source").notNull().default("auto"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    uniquePair: uniqueIndex("uniq_task_watcher").on(table.taskId, table.userId),
    userIdx: index("idx_task_watchers_user").on(table.userId),
  }),
);

// Aliases, matching the *Table convention used across this schema
export const taskCommentTable = taskComments;
export const taskCommentMentionTable = taskCommentMentions;
export const taskWatcherTable = taskWatchers;

export type TaskComment = typeof taskComments.$inferSelect;
export type NewTaskComment = typeof taskComments.$inferInsert;
```

Ensure `uniqueIndex` is in the `drizzle-orm/pg-core` import at the top of the file; add it if absent.

- [ ] **Step 2: Write and apply the DDL**

Write `apps/api/drizzle/manual/NNNN_task_comments.sql` mirroring the Drizzle definitions exactly: `CREATE TABLE IF NOT EXISTS` for the three tables and `CREATE [UNIQUE] INDEX IF NOT EXISTS` for each index, including the unique `(comment_id, mentioned_user_id)` and `(task_id, user_id)` pairs.

Run: `cd apps/api && npm run db:migrate:manual`
Expected: reports the file applied.

- [ ] **Step 3: Verify the fail-closed default in the database**

Run:
```bash
cd apps/api && node -e "
require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});
sql\`select column_name, is_nullable, column_default from information_schema.columns where table_name='task_comments' and column_name='visibility'\`
.then(r=>{console.log(r);process.exit(0)});"
```

Expected: `is_nullable: 'NO'` and `column_default` containing `'internal'`. This is the single most important line in the schema — if the default is missing, stop and fix it.

- [ ] **Step 4: Run the guard**

Run: `cd apps/api && npx vitest run src/database/__tests__/schema-uniqueness.test.ts`
Expected: **PASS** — the three new tables introduced no duplicates.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(db): add task_comments, mentions and watchers

visibility is NOT NULL DEFAULT 'internal' - fail-closed, because this product
has external client logins. author_id references users.id rather than the
legacy email FK."
```

---

### Task 6: Reduce the role set to five

Eleven roles collapse to five. This runs first because Task 6b and Tasks 7, 9 and 13 all branch on the role list, and reconciling it afterwards would mean editing four finished modules.

> ⚠️ **This task rewrites live rows.** Step 4 remaps 35 `workspace_members` and `role_assignment` records. Get explicit sign-off before running it, and take a dump first.

**Files:**
- Modify: `apps/api/src/types/rbac.ts` (the `UserRole` union)
- Modify: `apps/api/src/constants/rbac.ts` (`ROLE_HIERARCHY`, `ROLE_PERMISSIONS`)
- Modify: `apps/api/src/middlewares/security-audit.ts` (`isExternalUser`)
- Modify: `apps/web/src/lib/permissions/types.ts`, `backend-matrix.generated.ts`
- Create: `apps/api/drizzle/manual/0005_reduce_role_set.sql`
- Test: `apps/api/src/constants/__tests__/role-coherence.test.ts`

**Interfaces:**
- Produces: `type UserRole = "workspace-manager" | "project-manager" | "member" | "contractor" | "client" | "guest"` — where `guest` is the non-assignable sentinel
- Produces: `ASSIGNABLE_ROLES: UserRole[]` — the five, for every role picker

- [ ] **Step 1: Write the failing test**

```typescript
import { ASSIGNABLE_ROLES, ROLE_HIERARCHY, ROLE_PERMISSIONS } from "../rbac";

describe("role set", () => {
  it("offers exactly five assignable roles", () => {
    expect([...ASSIGNABLE_ROLES].sort()).toEqual([
      "client",
      "contractor",
      "member",
      "project-manager",
      "workspace-manager",
    ]);
  });

  it("does not offer guest for assignment", () => {
    // guest survives only as the fail-closed fallback resolveCallerRole
    // returns when no assignment exists. It must never reach a role picker.
    expect(ASSIGNABLE_ROLES).not.toContain("guest");
    expect(ROLE_HIERARCHY.guest).toBe(0);
  });

  it("has no permissions or hierarchy entry for a removed role", () => {
    for (const gone of [
      "stakeholder",
      "team-lead",
      "project-viewer",
      "workspace-viewer",
      "department-head",
    ]) {
      expect(ROLE_HIERARCHY).not.toHaveProperty(gone);
      expect(ROLE_PERMISSIONS).not.toHaveProperty(gone);
    }
  });

  it("ranks every assignable role above guest and below workspace-manager", () => {
    for (const role of ASSIGNABLE_ROLES) {
      expect(ROLE_HIERARCHY[role]).toBeGreaterThan(0);
      expect(ROLE_HIERARCHY[role]).toBeLessThanOrEqual(
        ROLE_HIERARCHY["workspace-manager"],
      );
    }
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/constants/__tests__/role-coherence.test.ts`
Expected: **FAIL** — `ASSIGNABLE_ROLES` is not exported and the removed roles are still present.

- [ ] **Step 3: Shrink the role definitions**

In `types/rbac.ts`, reduce the union to the six names above. In `constants/rbac.ts`, delete the `ROLE_HIERARCHY` and `ROLE_PERMISSIONS` entries for `stakeholder`, `team-lead`, `project-viewer`, `workspace-viewer`, and `department-head`, and add:

```typescript
/**
 * The roles a human may be assigned. `guest` is deliberately absent: it is
 * the fail-closed value resolveCallerRole returns when a caller has no
 * assignment, not a role anyone is given.
 */
export const ASSIGNABLE_ROLES: UserRole[] = [
  "workspace-manager",
  "project-manager",
  "member",
  "contractor",
  "client",
];
```

Re-rank the hierarchy with no gaps: `guest: 0`, `client: 1`, `contractor: 1`, `member: 2`, `project-manager: 4`, `workspace-manager: 10`. Keep the existing ordering rule — a read-only role never outranks a role that can write at the same scope.

In `security-audit.ts`, reduce `isExternalUser` to `["guest", "client", "contractor"]`.

- [ ] **Step 4: Write the data migration** ⚠️ destructive

```sql
-- 0005_reduce_role_set.sql
--
-- Collapses eleven roles to five, and reconciles the two vocabularies that
-- were both writing to workspace_members.role:
--   * the Postgres enum userRole  ['admin','manager','member','viewer']
--   * the RBAC UserRole union     ['guest','member','team-lead',...]
-- create-workspace.ts:84 wrote 'admin', which the RBAC union never contained.
-- 30 live rows carry it. That mismatch is why a workspace-manager could be
-- refused access to their own workspace settings.
--
-- Mapping rule: NEVER map a role upward. A person regains privilege by being
-- re-granted it, never by a migration guessing on their behalf.
--   admin            -> workspace-manager  (these rows ARE the workspace
--                                           creators; 'admin' was always
--                                           meant as owner)
--   department-head  -> project-manager    (22 perms -> 19, downward)
--   team-lead        -> member             (16 perms -> 7, downward)
--   project-viewer   -> client             (read-only, downward)
--   workspace-viewer -> client             (read-only, downward)
--   stakeholder      -> client             (2 perms -> 3, same shape)
--   guest            -> client             (no longer assignable)
--
-- Idempotent: safe to re-run.

UPDATE workspace_members SET role = 'workspace-manager' WHERE role = 'admin';
UPDATE workspace_members SET role = 'project-manager'   WHERE role = 'department-head';
UPDATE workspace_members SET role = 'member'            WHERE role = 'team-lead';
UPDATE workspace_members SET role = 'client'
  WHERE role IN ('project-viewer', 'workspace-viewer', 'stakeholder', 'guest');

UPDATE role_assignment SET role = 'workspace-manager' WHERE role = 'admin';
UPDATE role_assignment SET role = 'project-manager'   WHERE role = 'department-head';
UPDATE role_assignment SET role = 'member'            WHERE role = 'team-lead';
UPDATE role_assignment SET role = 'client'
  WHERE role IN ('project-viewer', 'workspace-viewer', 'stakeholder', 'guest');
```

- [ ] **Step 5: Back up, then STOP for approval, then apply**

> 🛑 **APPROVAL GATE.** Take the dump, show its path and the current role
> distribution, and wait for an explicit yes before running the migration.

```bash
cd apps/api
pg_dump "$DATABASE_URL" -t workspace_members -t role_assignment -f ../../backup-roles-$(date +%Y%m%d).sql
npm run db:migrate:manual
```

- [ ] **Step 6: Verify no row holds a removed role**

```bash
cd apps/api && node -e "
require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});
(async()=>{const ok=['workspace-manager','project-manager','member','contractor','client'];
for(const t of ['workspace_members','role_assignment']){
  const r=await sql.unsafe('select role, count(*)::int c from '+t+' group by 1 order by 2 desc');
  console.log('---',t,'---');
  for(const row of r) console.log((ok.includes(row.role)?'  OK  ':'  BAD '), row.role, row.c);
}process.exit(0)})();"
```

Expected: every line `OK`. Any `BAD` means a role slipped through the mapping — stop and extend the migration rather than deleting the row.

- [ ] **Step 7: Fix the write path that caused the split**

`create-workspace.ts:84` writes `role: "admin"`. Change it to `"workspace-manager"`. Then reconcile the `userRole` pgEnum at `schema.ts:24` with the RBAC union — if the column is typed by that enum, it must gain the RBAC values before the migration in Step 4 can succeed; add the enum values in the same manual migration, before the UPDATE statements, and re-run if it failed on a constraint.

- [ ] **Step 8: Consolidate the duplicate hierarchies**

CodeGraph found `ROLE_HIERARCHY` declared in **four** places, three with no covering tests:

- `apps/api/src/constants/rbac.ts` (canonical — keep)
- `apps/api/src/workspace-user/controllers/change-member-role.ts:36`
- `apps/api/src/workspace-user/utils/role-hierarchy.ts:9`
- `apps/web/src/hooks/useTeamPermissions.ts:147`

Make the latter three import the canonical one. A second ranking is how a viewer came to outrank a manager once already.

- [ ] **Step 9: Regenerate the web mirror and run everything**

Regenerate `apps/web/src/lib/permissions/backend-matrix.generated.ts` as the parity test directs, and shrink `apps/web/src/lib/permissions/types.ts` to match.

Run:
```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit
```
Expected: `frontend-permission-parity.test.ts` passes; no new failures against the known baseline.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat(rbac): reduce eleven roles to five

Keeps workspace-manager, project-manager, member, contractor and client -
the roles an agency with client logins actually needs. Removes
department-head, team-lead, workspace-viewer, project-viewer and
stakeholder; guest survives only as the fail-closed sentinel.

The four removed bottom roles held 1-6 permissions each and none of the 29
the server actually checks, so they were already indistinguishable.

Also reconciles the two vocabularies writing to workspace_members.role:
create-workspace.ts wrote 'admin' from the Postgres enum, a value the RBAC
union never contained, on 30 live rows. Never maps a role upward."
```

---

### Task 6b: Grant `canCreateComments` to the roles that need it

`canCreateComments` already exists but is held only by `member` and `workspace-manager`. Gating on it unchanged would leave team leads, project managers, and department heads unable to comment — the same class of bug the earlier authority audit found, where project managers could not open a task they were allowed to create.

**Files:**
- Modify: `apps/api/src/constants/rbac.ts`
- Test: `apps/api/src/constants/__tests__/role-coherence.test.ts`

**Interfaces:**
- Consumes: the five-role set from Task 6
- Produces: `canCreateComments: true` for `member`, `project-manager`, `workspace-manager`

- [ ] **Step 1: Write the failing test**

Add to `apps/api/src/constants/__tests__/role-coherence.test.ts`:

```typescript
describe("comment permissions", () => {
  /**
   * A role that can update a task must be able to discuss it. The reverse
   * bug shipped once already: project-manager could create, update, assign
   * and delete a task it could not open.
   */
  it("grants canCreateComments to every role that can update tasks", () => {
    const canUpdate = Object.entries(ROLE_PERMISSIONS)
      .filter(([, perms]) => perms.canUpdateTasks === true)
      .map(([role]) => role);

    const missing = canUpdate.filter(
      (role) => ROLE_PERMISSIONS[role as UserRole].canCreateComments !== true,
    );

    expect(missing).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/constants/__tests__/role-coherence.test.ts`
Expected: **FAIL**, listing `project-manager` — the only remaining role that can update tasks but cannot comment.

- [ ] **Step 3: Add the grants**

In `apps/api/src/constants/rbac.ts`, add `canCreateComments: true,` to the `project-manager` block. Do **not** add it to `client` or `contractor`: external commenting is Project 2.

- [ ] **Step 4: Run the full constants suite**

Run: `cd apps/api && npx vitest run src/constants/__tests__/`
Expected: **PASS**, including `frontend-permission-parity.test.ts`. If parity fails, regenerate the web mirror at `apps/web/src/lib/permissions/backend-matrix.generated.ts` as that test's message directs, and re-run.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "fix(rbac): let team leads, PMs and dept heads comment

canCreateComments was held only by member and workspace-manager. Gating
comments on it unchanged would repeat the authority bug where a project
manager could update a task but not participate in it.

Runs after the role reduction so no permission is granted to a role that is
about to be deleted."
```

---

# Phase C — Server

---

### Task 7: The visibility choke point

Everything in this project depends on one function. It must exist alone, be used everywhere, and never be reimplemented inline.

**Files:**
- Create: `apps/api/src/task-comments/lib/visibility.ts`
- Modify: `apps/api/src/middlewares/security-audit.ts` (export `isExternalUser`)
- Test: `apps/api/src/task-comments/lib/__tests__/visibility.test.ts`

**Interfaces:**
- Produces:
  - `type CommentVisibility = "internal" | "client"`
  - `readableVisibilities(role: UserRole): CommentVisibility[]`
  - `writableVisibility(role: UserRole, requested: string | undefined): CommentVisibility`
  - `isExternalUser(role: UserRole): boolean` (re-exported)

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from "vitest";
import { readableVisibilities, writableVisibility } from "../visibility";

describe("readableVisibilities", () => {
  it("gives external roles client comments only", () => {
    // Post-Task-6 external roles. `guest` stays only as the internal
    // fallback sentinel, so it is asserted here too.
    for (const role of ["client", "contractor", "guest"] as const) {
      expect(readableVisibilities(role)).toEqual(["client"]);
    }
  });

  it("gives internal roles both", () => {
    expect(readableVisibilities("member").sort()).toEqual(["client", "internal"]);
    expect(readableVisibilities("workspace-manager").sort()).toEqual([
      "client",
      "internal",
    ]);
  });
});

describe("writableVisibility", () => {
  it("forces external roles to client regardless of what they ask for", () => {
    expect(writableVisibility("client", "internal")).toBe("client");
    expect(writableVisibility("client", undefined)).toBe("client");
  });

  it("defaults internal roles to internal when unspecified", () => {
    expect(writableVisibility("member", undefined)).toBe("internal");
  });

  it("honours an explicit client choice from an internal role", () => {
    expect(writableVisibility("member", "client")).toBe("client");
  });

  it("falls back to internal on an unrecognised value", () => {
    expect(writableVisibility("member", "public")).toBe("internal");
    expect(writableVisibility("member", "")).toBe("internal");
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/task-comments/lib/__tests__/visibility.test.ts`
Expected: **FAIL** — module not found.

- [ ] **Step 3: Export `isExternalUser` from its existing home**

In `apps/api/src/middlewares/security-audit.ts`, change `function isExternalUser(` (line ~310) to `export function isExternalUser(`. Do not copy the predicate — one definition, one place.

- [ ] **Step 4: Implement**

```typescript
/**
 * The single place that decides who may see which comments.
 *
 * Applied in the SQL WHERE clause, never in a response mapper: an internal
 * comment must never be selected for an external user and then filtered out,
 * because every future code path that forgets the filter would leak it.
 */
import type { UserRole } from "../../constants/rbac";
import { isExternalUser } from "../../middlewares/security-audit";

export type CommentVisibility = "internal" | "client";

const ALL: CommentVisibility[] = ["internal", "client"];

export function readableVisibilities(role: UserRole): CommentVisibility[] {
  return isExternalUser(role) ? ["client"] : ALL;
}

/**
 * Never trusts the payload. An external user's comment is always client-
 * visible (they cannot write to an internal thread), and anything an internal
 * user sends that is not exactly "client" resolves to "internal" - the
 * fail-closed direction.
 */
export function writableVisibility(
  role: UserRole,
  requested: string | undefined,
): CommentVisibility {
  if (isExternalUser(role)) return "client";
  return requested === "client" ? "client" : "internal";
}

export { isExternalUser };
```

- [ ] **Step 5: Run the test**

Run: `cd apps/api && npx vitest run src/task-comments/lib/__tests__/visibility.test.ts`
Expected: **PASS** (10 assertions).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(comments): add the visibility choke point

One function decides who reads what. Exports the existing isExternalUser
rather than reimplementing the external-role predicate."
```

---

### Task 8: List comments, visibility-filtered

**Files:**
- Create: `apps/api/src/task-comments/controllers/list-comments.ts`
- Create: `apps/api/src/task-comments/lib/caller-role.ts`
- Create: `apps/api/src/task-comments/index.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/task-comments/__tests__/list-comments.integration.test.ts`

**Interfaces:**
- Consumes: `readableVisibilities` (Task 7), `taskCommentTable` (Task 5)
- Produces: `listComments({ taskId, role }) => CommentDto[]` where `CommentDto = { id, taskId, body, visibility, isEdited, editedAt, deletedAt, createdAt, author: { id, name, email } }`, oldest first; route `GET /api/task-comments?taskId=`; `resolveCallerRole(userEmail, projectId) => UserRole`

- [ ] **Step 1: Write the failing integration test**

> This runs against real Postgres. The shared mock discards `.where()` predicates, so a mocked version of this test would pass while leaking every internal comment to a client.

```typescript
/**
 * Comment visibility, against a real database.
 *
 * The shared mock in tests/helpers/test-database.ts does
 * `where: vi.fn().mockReturnThis()` - it returns the chain and throws the
 * predicate away. A mocked test here cannot distinguish a filtered read from
 * an unfiltered one, which is precisely the failure that matters.
 *
 * Skips cleanly when no database is provisioned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDatabase, initializeDatabase } from "../../database/connection";
import {
  projectTable,
  taskCommentTable,
  taskTable,
  userTable,
  workspaceTable,
} from "../../database/schema";
import { listComments } from "../controllers/list-comments";

const hasDb = !!process.env.DATABASE_URL;
const d = hasDb ? describe : describe.skip;

d("listComments visibility", () => {
  let taskId: string;
  let authorId: string;
  const ids: { workspace?: string; user?: string } = {};

  beforeAll(async () => {
    await initializeDatabase();
    const db = getDatabase();

    const [user] = await db
      .insert(userTable)
      .values({
        email: `vis-test-${Date.now()}@example.com`,
        name: "Visibility Fixture",
        password: "x",
      })
      .returning();
    authorId = user.id;
    ids.user = user.id;

    const [ws] = await db
      .insert(workspaceTable)
      .values({ name: "Vis WS", ownerId: user.id })
      .returning();
    ids.workspace = ws.id;

    const [project] = await db
      .insert(projectTable)
      // projects.owner_id is NOT NULL - omitting it fails at insert.
      .values({
        name: "Vis Project",
        workspaceId: ws.id,
        ownerId: user.id,
        slug: `vis-${Date.now()}`,
      })
      .returning();

    const [task] = await db
      .insert(taskTable)
      .values({ title: "Vis Task", projectId: project.id })
      .returning();
    taskId = task.id;

    await db.insert(taskCommentTable).values([
      { taskId, authorId, body: "internal remark", visibility: "internal" },
      { taskId, authorId, body: "client update", visibility: "client" },
    ]);
  });

  afterAll(async () => {
    const db = getDatabase();
    if (ids.workspace) {
      await db.delete(workspaceTable).where(eq(workspaceTable.id, ids.workspace));
    }
    if (ids.user) await db.delete(userTable).where(eq(userTable.id, ids.user));
  });

  it("returns only client comments to an external role", async () => {
    const result = await listComments({ taskId, role: "client" });
    expect(result.map((c) => c.body)).toEqual(["client update"]);
  });

  it("returns both to an internal role", async () => {
    const result = await listComments({ taskId, role: "member" });
    expect(result.map((c) => c.body).sort()).toEqual([
      "client update",
      "internal remark",
    ]);
  });

  it("blanks the body of a soft-deleted comment but keeps the row", async () => {
    const db = getDatabase();
    await db
      .update(taskCommentTable)
      .set({ deletedAt: new Date() })
      .where(eq(taskCommentTable.body, "internal remark"));

    const result = await listComments({ taskId, role: "member" });
    const deleted = result.find((c) => c.deletedAt !== null);
    expect(deleted).toBeDefined();
    expect(deleted?.body).toBe("");
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/task-comments/__tests__/list-comments.integration.test.ts`
Expected: **FAIL** — `listComments` not found.

- [ ] **Step 3: Implement the controller**

```typescript
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import { taskCommentTable, userTable } from "../../database/schema";
import type { UserRole } from "../../constants/rbac";
import { readableVisibilities } from "../lib/visibility";

export interface ListCommentsParams {
  taskId: string;
  role: UserRole;
}

export async function listComments({ taskId, role }: ListCommentsParams) {
  const db = getDatabase();

  const rows = await db
    .select({
      id: taskCommentTable.id,
      taskId: taskCommentTable.taskId,
      body: taskCommentTable.body,
      visibility: taskCommentTable.visibility,
      isEdited: taskCommentTable.isEdited,
      editedAt: taskCommentTable.editedAt,
      deletedAt: taskCommentTable.deletedAt,
      createdAt: taskCommentTable.createdAt,
      authorId: userTable.id,
      authorName: userTable.name,
      authorEmail: userTable.email,
    })
    .from(taskCommentTable)
    .innerJoin(userTable, eq(userTable.id, taskCommentTable.authorId))
    .where(
      and(
        eq(taskCommentTable.taskId, taskId),
        // The filter that matters. In the WHERE clause, not the mapper.
        inArray(taskCommentTable.visibility, readableVisibilities(role)),
      ),
    )
    .orderBy(asc(taskCommentTable.createdAt));

  return rows.map((row) => ({
    id: row.id,
    taskId: row.taskId,
    // A deleted comment keeps its place in the thread but surrenders its
    // text - the tombstone preserves conversational coherence without
    // preserving the content.
    body: row.deletedAt ? "" : row.body,
    visibility: row.visibility,
    isEdited: row.isEdited,
    editedAt: row.editedAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    author: { id: row.authorId, name: row.authorName, email: row.authorEmail },
  }));
}

export default listComments;
```

- [ ] **Step 4: Implement `caller-role.ts`**

Read `apps/api/src/middlewares/rbac.ts:574` (`checkProjectPermission`) and reuse the role-resolution it performs — the least-privileged active assignment scoped to the project's workspace. Export it as:

```typescript
export async function resolveCallerRole(
  userEmail: string | undefined,
  projectId: string,
): Promise<UserRole>
```

Return `"guest"` when no assignment is found — the least-privileged fallback, never a permissive default.

- [ ] **Step 5: Create the router**

```typescript
import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { checkProjectPermission } from "../middlewares/rbac";
import { getDatabase } from "../database/connection";
import { taskTable } from "../database/schema";
import { resolveCallerRole } from "./lib/caller-role";
import listComments from "./controllers/list-comments";

const taskComments = new Hono().get(
  "/",
  zValidator("query", z.object({ taskId: z.string() })),
  async (c) => {
    const { taskId } = c.req.valid("query");
    const db = getDatabase();

    const [task] = await db
      .select({ projectId: taskTable.projectId })
      .from(taskTable)
      .where(eq(taskTable.id, taskId))
      .limit(1);

    if (!task) return c.json({ error: "Task not found" }, 404);

    const permission = await checkProjectPermission(
      c.get("userEmail"),
      task.projectId,
      "canViewTasks",
    );
    if (!permission.allowed) {
      return c.json(
        permission.body ?? { error: "Forbidden" },
        permission.status ?? 403,
      );
    }

    const role = await resolveCallerRole(c.get("userEmail"), task.projectId);
    return c.json(await listComments({ taskId, role }));
  },
);

export default taskComments;
```

- [ ] **Step 6: Mount the router**

In `apps/api/src/index.ts`, beside the other task routes (near line 281):

```typescript
const taskCommentsRoute = app.route("/api/task-comments", taskComments);
```

- [ ] **Step 7: Run the tests**

Run: `cd apps/api && npx vitest run src/task-comments/`
Expected: **PASS**, all three cases.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(comments): list comments with visibility filtering

Filtered in the WHERE clause. Integration-tested against real Postgres
because the shared mock discards where() predicates."
```

---

### Task 9: Create a comment

**Files:**
- Create: `apps/api/src/task-comments/controllers/create-comment.ts`
- Modify: `apps/api/src/task-comments/index.ts`
- Test: `apps/api/src/task-comments/__tests__/create-comment.integration.test.ts`

**Interfaces:**
- Consumes: `writableVisibility` (Task 7), `taskWatcherTable` (Task 5)
- Produces: `createComment({ taskId, authorId, role, body, requestedVisibility }) => TaskComment`; route `POST /api/task-comments`

- [ ] **Step 1: Write the failing test**

Reuse the fixture setup from Task 8 (user → workspace → project → task in `beforeAll`, cleanup in `afterAll`), then:

```typescript
it("defaults to internal when visibility is omitted", async () => {
  const comment = await createComment({
    taskId,
    authorId,
    role: "member",
    body: "no visibility given",
    requestedVisibility: undefined,
  });
  expect(comment.visibility).toBe("internal");
});

it("ignores a payload that asks for internal from an external role", async () => {
  const comment = await createComment({
    taskId,
    authorId,
    role: "client",
    body: "client trying to write internally",
    requestedVisibility: "internal",
  });
  expect(comment.visibility).toBe("client");
});

it("rejects an empty body", async () => {
  await expect(
    createComment({
      taskId, authorId, role: "member", body: "   ", requestedVisibility: undefined,
    }),
  ).rejects.toThrow(/empty/i);
});

it("auto-watches the task for the author", async () => {
  const db = getDatabase();
  await createComment({
    taskId, authorId, role: "member", body: "watch me", requestedVisibility: undefined,
  });
  const watchers = await db
    .select()
    .from(taskWatcherTable)
    .where(eq(taskWatcherTable.taskId, taskId));
  expect(watchers.some((w) => w.userId === authorId)).toBe(true);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/__tests__/create-comment.integration.test.ts`
Expected: **FAIL** — `createComment` not found.

- [ ] **Step 3: Implement**

```typescript
import { HTTPException } from "hono/http-exception";
import { getDatabase } from "../../database/connection";
import { taskCommentTable, taskWatcherTable } from "../../database/schema";
import type { UserRole } from "../../constants/rbac";
import { writableVisibility } from "../lib/visibility";

const MAX_BODY = 10_000;

export interface CreateCommentParams {
  taskId: string;
  authorId: string;
  role: UserRole;
  body: string;
  requestedVisibility: string | undefined;
}

export async function createComment(params: CreateCommentParams) {
  const body = params.body.trim();
  if (!body) {
    throw new HTTPException(400, { message: "A comment cannot be empty." });
  }
  if (body.length > MAX_BODY) {
    throw new HTTPException(400, {
      message: `A comment cannot be longer than ${MAX_BODY} characters.`,
    });
  }

  const db = getDatabase();

  // Derived, never taken from the payload.
  const visibility = writableVisibility(params.role, params.requestedVisibility);

  const [comment] = await db
    .insert(taskCommentTable)
    .values({ taskId: params.taskId, authorId: params.authorId, body, visibility })
    .returning();

  // Commenting is an expression of interest, so auto-watch. onConflictDoNothing
  // means an existing row - including a deliberate manual one - is left alone.
  await db
    .insert(taskWatcherTable)
    .values({ taskId: params.taskId, userId: params.authorId, source: "auto" })
    .onConflictDoNothing();

  return comment;
}

export default createComment;
```

- [ ] **Step 4: Add the route**

Append to the chain in `apps/api/src/task-comments/index.ts`:

```typescript
  .post(
    "/",
    zValidator(
      "json",
      z.object({
        taskId: z.string(),
        body: z.string().min(1),
        visibility: z.enum(["internal", "client"]).optional(),
      }),
    ),
    async (c) => {
      const { taskId, body, visibility } = c.req.valid("json");
      const userEmail = c.get("userEmail");
      const userId = c.get("userId");

      // checkRateLimit takes a userId and THROWS on limit - it does not
      // return a response. This is the pattern task/index.ts:187 uses.
      if (userId) {
        try {
          await checkRateLimit(userId, RATE_LIMITS.CREATE_COMMENT);
        } catch {
          return c.json(
            { error: "Too many comments. Please wait a moment." },
            429,
          );
        }
      }

      const db = getDatabase();
      const [task] = await db
        .select({ projectId: taskTable.projectId })
        .from(taskTable)
        .where(eq(taskTable.id, taskId))
        .limit(1);
      if (!task) return c.json({ error: "Task not found" }, 404);

      const permission = await checkProjectPermission(
        userEmail,
        task.projectId,
        "canCreateComments",
      );
      if (!permission.allowed) {
        return c.json(
          permission.body ?? { error: "Forbidden" },
          permission.status ?? 403,
        );
      }

      // No lookup needed: the auth middleware already sets userId
      // (middlewares/secure-auth.ts:97).
      if (!userId) return c.json({ error: "Authentication required" }, 401);

      const role = await resolveCallerRole(userEmail, task.projectId);
      const comment = await createComment({
        taskId,
        authorId: userId,
        role,
        body,
        requestedVisibility: visibility,
      });

      return c.json(comment, 201);
    },
  )
```

Add the imports it needs: `checkRateLimit`, `RATE_LIMITS` from `../middlewares/chat-rate-limiter`, and `createComment`. `RATE_LIMITS.CREATE_COMMENT` already exists (chat-rate-limiter.ts:203) — do not add a new entry.

- [ ] **Step 5: Run the tests**

Run: `cd apps/api && npx vitest run src/task-comments/`
Expected: **PASS**, Task 8's cases still green.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(comments): create comments with derived visibility

The server derives visibility from the caller's role and never trusts the
payload. Commenting auto-watches the task."
```

---

### Task 10: Mentions

**Files:**
- Create: `apps/api/src/task-comments/lib/mentions.ts`
- Modify: `apps/api/src/task-comments/controllers/create-comment.ts`
- Test: `apps/api/src/task-comments/lib/__tests__/mentions.test.ts`

**Interfaces:**
- Produces: `parseMentions(body: string): string[]` (unique lowercase handles); `resolveMentions({ handles, projectId, visibility }) => { userIds: string[]; rejected: { id: string; name: string }[] }`

- [ ] **Step 1: Write the failing parser test**

```typescript
import { describe, expect, it } from "vitest";
import { parseMentions } from "../mentions";

describe("parseMentions", () => {
  it("finds simple mentions", () => {
    expect(parseMentions("hey @ama and @kofi")).toEqual(["ama", "kofi"]);
  });

  it("deduplicates", () => {
    expect(parseMentions("@ama @ama @ama")).toEqual(["ama"]);
  });

  it("ignores email addresses", () => {
    expect(parseMentions("mail me at ama@example.com")).toEqual([]);
  });

  it("ignores mentions inside fenced code blocks", () => {
    expect(parseMentions("```\n@ama\n```\nreal: @kofi")).toEqual(["kofi"]);
  });

  it("ignores mentions inside inline code", () => {
    expect(parseMentions("use `@decorator` then ping @ama")).toEqual(["ama"]);
  });

  it("returns nothing for a body with no mentions", () => {
    expect(parseMentions("just a normal comment")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/lib/__tests__/mentions.test.ts`
Expected: **FAIL** — module not found.

- [ ] **Step 3: Implement the parser**

```typescript
/**
 * Parses @mentions from a comment body, server-side.
 *
 * A client-supplied mention list is never trusted: it decides who receives a
 * notification, and on a product with external client logins it also decides
 * whether a mention is legal at all.
 *
 * Code spans are stripped first so `@decorator` in a snippet does not page a
 * colleague, and the pattern requires a non-word, non-dot character before the
 * @ so email addresses are not mistaken for mentions.
 */
const FENCED = /```[\s\S]*?```/g;
const INLINE = /`[^`\n]*`/g;
const MENTION = /(^|[^\w@.])@([a-zA-Z0-9][a-zA-Z0-9._-]{0,63})/g;

export function parseMentions(body: string): string[] {
  const stripped = body.replace(FENCED, " ").replace(INLINE, " ");
  const seen = new Set<string>();
  for (const match of stripped.matchAll(MENTION)) {
    seen.add(match[2].toLowerCase());
  }
  return [...seen];
}
```

- [ ] **Step 4: Run the parser test**

Run: `cd apps/api && npx vitest run src/task-comments/lib/__tests__/mentions.test.ts`
Expected: **PASS**, 6 cases.

- [ ] **Step 5: Write the failing resolution test**

Add to `create-comment.integration.test.ts`. The fixture needs a second user holding the `client` role in the workspace (`externalUser`) and the author's handle (`authorHandle`, the local part of their email):

```typescript
it("rejects mentioning a user who cannot see the comment", async () => {
  await expect(
    createComment({
      taskId,
      authorId,
      role: "member",
      body: `@${internalOnlyHandle} please review`,
      requestedVisibility: "client",
    }),
  ).rejects.toThrow(/cannot see client comments/i);
});

it("records mentions that are valid", async () => {
  const db = getDatabase();
  const comment = await createComment({
    taskId,
    authorId,
    role: "member",
    body: `@${authorHandle} look`,
    requestedVisibility: undefined,
  });
  const rows = await db
    .select()
    .from(taskCommentMentionTable)
    .where(eq(taskCommentMentionTable.commentId, comment.id));
  expect(rows).toHaveLength(1);
});
```

- [ ] **Step 6: Implement resolution and wire it in**

In `mentions.ts` add `resolveMentions`. **A handle is the lowercased local part of a member's email** (`ama.mensah@agency.com` → `ama.mensah`). Look each handle up against the project's workspace members;
**if a handle matches more than one member, treat it as rejected** with a message naming the ambiguity — never guess between two people on a client-boundary feature. Then compute each candidate's role via `resolveCallerRole`, and partition on `readableVisibilities(theirRole).includes(visibility)` into `userIds` and `rejected`.

In `create-comment.ts`, after computing `visibility` and before the insert:

```typescript
const handles = parseMentions(body);
const { userIds, rejected } = await resolveMentions({
  handles,
  projectId: params.projectId,
  visibility,
});

if (rejected.length > 0) {
  const names = rejected.map((r) => r.name).join(", ");
  throw new HTTPException(400, {
    message:
      rejected.length === 1
        ? `${names} cannot see client comments. Remove the mention, or switch this comment to internal.`
        : `${names} cannot see client comments. Remove those mentions, or switch this comment to internal.`,
  });
}
```

Insert the accepted `userIds` into `taskCommentMentionTable` immediately after the comment insert. Add `projectId` to `CreateCommentParams` and pass it from the route (it already resolves the task's project).

> A silent drop is the wrong behaviour: it leaves someone believing they looped a colleague in when they did not.

- [ ] **Step 7: Run the tests**

Run: `cd apps/api && npx vitest run src/task-comments/`
Expected: **PASS**.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(comments): server-side mentions validated against visibility

Mentioning someone who cannot see the comment fails the request and names
them, rather than dropping the mention silently."
```

---

### Task 11: Edit, soft-delete and retract

**Files:**
- Create: `apps/api/src/task-comments/controllers/update-comment.ts`
- Create: `apps/api/src/task-comments/controllers/delete-comment.ts`
- Create: `apps/api/src/task-comments/controllers/retract-comment.ts`
- Modify: `apps/api/src/task-comments/index.ts`
- Test: `apps/api/src/task-comments/__tests__/moderation.integration.test.ts`

**Interfaces:**
- Produces:
  - `updateComment({ commentId, actorId, body, projectId }) => TaskComment`
  - `deleteComment({ commentId, actorId, canModerate }) => TaskComment`
  - `retractComment({ commentId, actorId, canModerate }) => TaskComment`
  - Routes `PATCH /api/task-comments/:id`, `DELETE /api/task-comments/:id`, `PATCH /api/task-comments/:id/visibility`

- [ ] **Step 1: Write the failing tests**

```typescript
it("lets the author edit their own comment and marks it edited", async () => {
  const updated = await updateComment({
    commentId, actorId: authorId, body: "revised", projectId,
  });
  expect(updated.body).toBe("revised");
  expect(updated.isEdited).toBe(true);
  expect(updated.editedAt).not.toBeNull();
});

it("refuses to let a non-author edit", async () => {
  await expect(
    updateComment({ commentId, actorId: otherUserId, body: "not mine", projectId }),
  ).rejects.toThrow(/only the author/i);
});

it("soft-deletes rather than removing the row", async () => {
  await deleteComment({ commentId, actorId: authorId, canModerate: false });
  const db = getDatabase();
  const [row] = await db
    .select()
    .from(taskCommentTable)
    .where(eq(taskCommentTable.id, commentId));
  expect(row).toBeDefined();
  expect(row.deletedAt).not.toBeNull();
  expect(row.deletedBy).toBe(authorId);
});

it("refuses deletion by an unrelated user without moderation rights", async () => {
  await expect(
    deleteComment({ commentId: otherComment, actorId: otherUserId, canModerate: false }),
  ).rejects.toThrow(/permission/i);
});

it("lets a moderator delete someone else's comment", async () => {
  await expect(
    deleteComment({ commentId: otherComment, actorId: pmUserId, canModerate: true }),
  ).resolves.toBeDefined();
});

it("retracts a client comment to internal", async () => {
  const retracted = await retractComment({
    commentId: clientComment, actorId: authorId, canModerate: false,
  });
  expect(retracted.visibility).toBe("internal");
});

it("treats retracting an already-internal comment as a no-op", async () => {
  const before = await retractComment({
    commentId: internalComment, actorId: authorId, canModerate: false,
  });
  expect(before.visibility).toBe("internal");
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/__tests__/moderation.integration.test.ts`
Expected: **FAIL** — controllers not found.

- [ ] **Step 3: Implement the three controllers**

`updateComment` — author only. If `actorId !== comment.authorId`, throw `HTTPException(403, { message: "Only the author can edit a comment." })`. If `comment.deletedAt` is set, throw `HTTPException(400, { message: "A deleted comment cannot be edited." })`. Re-run `parseMentions` + `resolveMentions` on the new body, replace the rows in `taskCommentMentionTable` for that comment, and set `isEdited: true`, `editedAt: new Date()`, `updatedAt: new Date()`.

`deleteComment` — allowed when `actorId === comment.authorId || canModerate`; otherwise `HTTPException(403, { message: "You do not have permission to delete this comment." })`. Sets `deletedAt: new Date()` and `deletedBy: actorId`. **Never issues a SQL `DELETE`.**

`retractComment` — same permission rule as delete. Sets `visibility: "internal"`. If already internal, return the row unchanged rather than erroring.

All three write an audit entry through the existing audit logger recording actor, comment id, task id, and action.

- [ ] **Step 4: Add the routes**

Each route resolves the comment's task → project, then computes
`canModerate` from `checkProjectPermission(userEmail, projectId, "canManageProject")`, and maps a thrown `HTTPException` to its status.

- [ ] **Step 5: Run the tests**

Run: `cd apps/api && npx vitest run src/task-comments/`
Expected: **PASS**.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(comments): edit, soft-delete and retract

Author or moderator may retract a client-visible comment to internal; every
action is audited. Deletes are soft - a comment vanishing from a thread a
client already read is worse than a tombstone."
```

---

### Task 12: Watchers

**Files:**
- Create: `apps/api/src/watchers/index.ts`
- Create: `apps/api/src/watchers/controllers/watch-task.ts`
- Modify: `apps/api/src/index.ts`, `apps/api/src/task/controllers/update-task.ts`
- Test: `apps/api/src/watchers/__tests__/watchers.integration.test.ts`

**Interfaces:**
- Produces: `watchTask({ taskId, userId })`, `autoWatch({ taskId, userId })`, `unwatchTask({ taskId, userId })`, `listWatchers(taskId)`; routes `GET /api/task-watchers?taskId=`, `POST /api/task-watchers`, `DELETE /api/task-watchers?taskId=`

- [ ] **Step 1: Write the failing test**

```typescript
it("adds a manual watcher and is idempotent", async () => {
  await watchTask({ taskId, userId });
  await watchTask({ taskId, userId });
  const rows = await listWatchers(taskId);
  expect(rows.filter((w) => w.userId === userId)).toHaveLength(1);
});

it("upgrades an auto watch to manual", async () => {
  await autoWatch({ taskId, userId });
  await watchTask({ taskId, userId });
  const [row] = (await listWatchers(taskId)).filter((w) => w.userId === userId);
  expect(row.source).toBe("manual");
});

it("does not downgrade a manual watch back to auto", async () => {
  await watchTask({ taskId, userId });
  await autoWatch({ taskId, userId });
  const [row] = (await listWatchers(taskId)).filter((w) => w.userId === userId);
  expect(row.source).toBe("manual");
});

it("removes the watcher on unwatch", async () => {
  await unwatchTask({ taskId, userId });
  expect((await listWatchers(taskId)).some((w) => w.userId === userId)).toBe(false);
});

it("auto-watches the assignee when a task is assigned", async () => {
  await updateTask(taskId, { assigneeId: otherUserId });
  expect((await listWatchers(taskId)).some((w) => w.userId === otherUserId)).toBe(true);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/watchers/`
Expected: **FAIL**.

- [ ] **Step 3: Implement**

```typescript
export async function watchTask({ taskId, userId }: WatchParams) {
  const db = getDatabase();
  await db
    .insert(taskWatcherTable)
    .values({ taskId, userId, source: "manual" })
    .onConflictDoUpdate({
      target: [taskWatcherTable.taskId, taskWatcherTable.userId],
      set: { source: "manual" },
    });
}

/**
 * Never overwrites an existing row. A user who deliberately pressed Watch (or
 * whose row is already there) should not have that decision quietly rewritten
 * by a side effect.
 */
export async function autoWatch({ taskId, userId }: WatchParams) {
  const db = getDatabase();
  await db
    .insert(taskWatcherTable)
    .values({ taskId, userId, source: "auto" })
    .onConflictDoNothing();
}
```

In `update-task.ts`, call `autoWatch` when `assigneeId` changes to a non-null value, inside the existing try/catch so a watcher failure never fails the update — matching how activity logging is handled there.

- [ ] **Step 4: Run, typecheck, commit**

Run: `cd apps/api && npx vitest run src/watchers/ && npm run typecheck`

```bash
git add -A
git commit -m "feat(watchers): watch/unwatch tasks with auto-watch on assignment

An explicit choice sticks: auto-watch uses onConflictDoNothing so it never
overwrites a manual decision."
```

---

### Task 13: Notification fan-out

**Files:**
- Create: `apps/api/src/task-comments/services/notify.ts`
- Modify: `apps/api/src/task-comments/controllers/create-comment.ts`
- Test: `apps/api/src/task-comments/services/__tests__/notify.integration.test.ts`

**Interfaces:**
- Consumes: mentions (Task 10), watchers (Task 12), `readableVisibilities` (Task 7)
- Produces: `notifyComment({ comment, mentionedUserIds, taskTitle, projectId }) => void`

- [ ] **Step 1: Write the failing test**

```typescript
it("notifies mentioned users with type task_mention", async () => {
  await notifyComment({ comment, mentionedUserIds: [mentionedId], taskTitle: "T", projectId });
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, mentionedId));
  expect(rows[0].type).toBe("task_mention");
  expect(rows[0].resourceId).toBe(comment.taskId);
  expect(rows[0].resourceType).toBe("task");
});

it("notifies watchers with type task_comment", async () => {
  await autoWatch({ taskId, userId: watcherId });
  await notifyComment({ comment, mentionedUserIds: [], taskTitle: "T", projectId });
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, watcherId));
  expect(rows[0].type).toBe("task_comment");
});

it("never notifies the author", async () => {
  await autoWatch({ taskId, userId: authorId });
  await notifyComment({ comment, mentionedUserIds: [authorId], taskTitle: "T", projectId });
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, authorId));
  expect(rows).toHaveLength(0);
});

it("sends one notification when a user is both mentioned and watching", async () => {
  await autoWatch({ taskId, userId: bothId });
  await notifyComment({ comment, mentionedUserIds: [bothId], taskTitle: "T", projectId });
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, bothId));
  expect(rows).toHaveLength(1);
  expect(rows[0].type).toBe("task_mention");
});

it("does not notify an external watcher about an internal comment", async () => {
  await autoWatch({ taskId, userId: externalUserId });
  await notifyComment({
    comment: internalComment, mentionedUserIds: [], taskTitle: "T", projectId,
  });
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, externalUserId));
  expect(rows).toHaveLength(0);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/services/`

- [ ] **Step 3: Implement**

Build the recipient set as mentioned ∪ watchers; remove the author; dedupe with **mention taking precedence** over watch (it is the more specific reason); then filter every remaining recipient through
`readableVisibilities(theirRole).includes(comment.visibility)` — the same choke point as reads, so a notification can never disclose what a read would hide. Insert into `notificationTable` with `resourceType: "task"`, `resourceId: comment.taskId`, and the appropriate `type`.

Call it from `create-comment.ts` in a try/catch — a notification failure must not fail the comment.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(comments): notify mentions and watchers

Recipients pass through the same visibility helper as reads, so a
notification cannot disclose what a read would hide."
```

---

### Task 14: Emit the `commented` activity event

`ActivityTracker.logTaskActivity` already declares a `"commented"` action that nothing calls.

**Files:**
- Modify: `apps/api/src/task-comments/controllers/create-comment.ts`
- Modify: `apps/api/src/services/activity/activity-tracker.ts` (accept `isPublic` on the task helper)
- Test: `apps/api/src/task-comments/__tests__/comment-activity.integration.test.ts`

**Interfaces:**
- Consumes: `ActivityTracker` (Task 3, new path)

- [ ] **Step 1: Write the failing test**

```typescript
it("writes a user_activity row when a comment is created", async () => {
  await createComment({
    taskId, authorId, role: "member", body: "hello", requestedVisibility: undefined, projectId,
  });
  const rows = await db
    .select()
    .from(userActivity)
    .where(and(eq(userActivity.entityId, taskId), eq(userActivity.action, "commented")));
  expect(rows.length).toBeGreaterThan(0);
});

it("marks activity for an internal comment as not public", async () => {
  await createComment({
    taskId, authorId, role: "member", body: "internal", requestedVisibility: "internal", projectId,
  });
  const [row] = await db
    .select().from(userActivity)
    .where(eq(userActivity.entityId, taskId))
    .orderBy(desc(userActivity.createdAt))
    .limit(1);
  expect(row.isPublic).toBe(false);
});

it("marks activity for a client comment as public", async () => {
  await createComment({
    taskId, authorId, role: "member", body: "client", requestedVisibility: "client", projectId,
  });
  const [row] = await db
    .select().from(userActivity)
    .where(eq(userActivity.entityId, taskId))
    .orderBy(desc(userActivity.createdAt))
    .limit(1);
  expect(row.isPublic).toBe(true);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/__tests__/comment-activity.integration.test.ts`

- [ ] **Step 3: Implement**

`workspaceId` and `taskTitle` are not in scope in the controller — resolve them
first with the same lookup `create-task.ts:124` already performs (select the
task's `title` and its project's `workspaceId`).

Add an optional `isPublic` parameter to `logTaskActivity` and pass it through to `logActivity` (which already accepts it). In `create-comment.ts`:

```typescript
try {
  await ActivityTracker.logTaskActivity(
    params.authorId,
    workspaceId,
    params.projectId,
    "commented",
    params.taskId,
    taskTitle,
    undefined,
    visibility === "client",
  );
} catch (error) {
  // Activity logging must never fail a comment - same treatment as create-task.
  console.error("Failed to log comment activity:", error);
}
```

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(comments): emit the commented activity event

logTaskActivity already declared a 'commented' action that nothing called.
is_public mirrors comment visibility, so the feed honours the same boundary
as the thread."
```

---

### Task 15: Route the orphaned attachments controller

`get-attachments.ts` exists and is wired to no route; the web has no attachment hook at all.

**Files:**
- Modify: `apps/api/src/attachment/index.ts`
- Test: `apps/api/src/attachment/__tests__/list-by-task.integration.test.ts`

**Interfaces:**
- Produces: `listAttachmentsByTask({ taskId, role }) => { id, fileName, fileSize, fileType, fileUrl, commentId, uploadedBy, createdAt }[]`, exposed as `GET /api/attachment?taskId=`

- [ ] **Step 1: Write the failing test**

```typescript
it("lists attachments for a task", async () => {
  const rows = await listAttachmentsByTask({ taskId, role: "member" });
  expect(rows.map((a) => a.fileName)).toContain("brief.pdf");
});

it("hides an attachment on an internal comment from an external role", async () => {
  const rows = await listAttachmentsByTask({ taskId, role: "client" });
  expect(rows.map((a) => a.fileName)).not.toContain("internal-notes.pdf");
});

it("shows an attachment on a client comment to an external role", async () => {
  const rows = await listAttachmentsByTask({ taskId, role: "client" });
  expect(rows.map((a) => a.fileName)).toContain("deliverable.pdf");
});

it("treats a task-level attachment with no comment as internal", async () => {
  const rows = await listAttachmentsByTask({ taskId, role: "client" });
  expect(rows.map((a) => a.fileName)).not.toContain("brief.pdf");
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

Add `GET /` to `apps/api/src/attachment/index.ts`, guarded by `checkProjectPermission(..., "canViewTasks")`. Left-join `attachments` to `task_comments` on `comment_id`, and express the rule as one WHERE clause so it lives in the query like every other visibility decision:

```
comment_id IS NULL          -> treated as 'internal' (fail-closed default)
comment_id IS NOT NULL      -> inherit that comment's visibility
```

so an external caller matches only rows where the joined comment's visibility is `client`.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(attachments): list attachments by task

Routes the get-attachments controller, which existed unrouted. Attachments
inherit their comment's visibility; task-level files are internal by default."
```

---

# Phase C2 — Thin client read path

Not a portal. Just enough that a real `client` login can reach a task and see
the client-visible half of its conversation — so the visibility boundary is
exercised by an actual external session rather than only by tests calling
`listComments({ role: "client" })`.

A boundary that is never crossed in anger is a boundary you do not yet know
works.

**Still out of scope:** a `clients` entity, the project→client link, an
external invite flow, and a client-facing UI shell. Those remain Project 2.

---

### Task 15b: Give `client` a real, scoped permission set

Today `client` holds three permissions, and the only one touching projects —
`canViewPublicProjects` — is checked by no code and gates a `projects.is_public`
column that does not exist. A client login therefore cannot reach a task at all.

**Files:**
- Modify: `apps/api/src/constants/rbac.ts`
- Modify: `apps/web/src/lib/permissions/backend-matrix.generated.ts` (regenerate)
- Test: `apps/api/src/constants/__tests__/role-coherence.test.ts`

**Interfaces:**
- Consumes: the five-role set (Task 6)
- Produces: `client` holding `canViewWorkspace`, `canViewProjects`, `canViewTasks`, `canCreateComments`, `canViewReports`, `canCreateFeedback`

- [ ] **Step 1: Write the failing test**

```typescript
describe("client role", () => {
  /**
   * The workspace -> project -> task path is gated on canViewWorkspace,
   * canViewProjects and canViewTasks (verified against workspace/index.ts,
   * project/index.ts and task/index.ts). A client missing any one of them
   * cannot reach the comment thread that exists for them.
   */
  it("can traverse workspace -> project -> task", () => {
    for (const perm of ["canViewWorkspace", "canViewProjects", "canViewTasks"]) {
      expect(ROLE_PERMISSIONS.client[perm]).toBe(true);
    }
  });

  it("can comment", () => {
    expect(ROLE_PERMISSIONS.client.canCreateComments).toBe(true);
  });

  it("cannot create, update or delete tasks", () => {
    for (const perm of [
      "canCreateTasks",
      "canUpdateTasks",
      "canDeleteTasks",
      "canAssignTasks",
    ]) {
      expect(ROLE_PERMISSIONS.client[perm]).toBeFalsy();
    }
  });

  it("cannot manage anything", () => {
    for (const perm of [
      "canManageWorkspace",
      "canManageWorkspaceSettings",
      "canManageRoles",
      "canInviteUsers",
      "canManageProject",
    ]) {
      expect(ROLE_PERMISSIONS.client[perm]).toBeFalsy();
    }
  });

  it("has no reference to the dead canViewPublicProjects key", () => {
    // Checked by no code, and gates a projects.is_public column that does
    // not exist. Keeping it would leave a decorative permission in a role
    // we are making real.
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      expect(ROLE_PERMISSIONS[role]).not.toHaveProperty("canViewPublicProjects");
    }
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/constants/__tests__/role-coherence.test.ts`
Expected: **FAIL** on the traversal, comment, and dead-key cases.

- [ ] **Step 3: Rewrite the client block**

```typescript
  /**
   * External customer. Scoped by role assignment like every other role: a
   * client sees only the workspaces and projects they are assigned to, and
   * within a task only the comments marked visibility='client'.
   *
   * Deliberately absent: every create/update/delete on tasks, and every
   * manage-* permission. A client participates in a conversation; they do
   * not move work.
   */
  client: {
    canViewWorkspace: true,
    canViewProjects: true,
    canViewTasks: true,
    canCreateComments: true,
    canViewReports: true,
    canCreateFeedback: true,
  },
```

Then delete `canViewPublicProjects` from every role that still declares it —
`guest`, `contractor`, and `workspace-manager` (`stakeholder` is already gone
via Task 6).

- [ ] **Step 4: Sanity-check the blast radius of granting canViewTasks**

Run: `cd apps/api && grep -rn '"canViewTasks"' src --include=*.ts | grep -v test | grep -v constants`

Read every hit. Confirm each is scoped by workspace or project — a client must
not gain a workspace-wide or instance-wide task read. If any call site checks
`canViewTasks` without a project or workspace scope, **stop**: that is a leak,
and it must be scoped before this grant lands.

- [ ] **Step 5: Regenerate the mirror and run the suites**

Run:
```bash
cd apps/api && npx vitest run src/constants/__tests__/ && npm run typecheck
```
Expected: `frontend-permission-parity.test.ts` passes after regenerating
`apps/web/src/lib/permissions/backend-matrix.generated.ts`.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(rbac): give the client role a real scoped permission set

A client could not reach a task: its only project permission was
canViewPublicProjects, which no code checks and which gates a
projects.is_public column that does not exist. Grants the three permissions
the workspace -> project -> task path actually requires, plus commenting,
and removes the dead key everywhere."
```

---

### Task 15c: Prove the boundary with a real client session

Every visibility test so far calls the controller directly. This one goes
through the HTTP routes as an authenticated client user, which is the only way
to catch a gap between the permission layer and the query layer.

**Files:**
- Test: `apps/api/src/task-comments/__tests__/client-boundary.integration.test.ts`

**Interfaces:**
- Consumes: Tasks 8, 9, 15, 15b

- [ ] **Step 1: Write the failing test**

Build a fixture with a workspace, a project, a task, a `member` (staff) and a
`client` user with a real role assignment, one internal comment, one client
comment, and one attachment on each. Then drive the **routes**, not the
controllers:

```typescript
it("lets a client read the task", async () => {
  const res = await app.request(`/api/tasks/${taskId}`, {}, clientSession);
  expect(res.status).toBe(200);
});

it("shows a client only the client-visible comments", async () => {
  const res = await app.request(
    `/api/task-comments?taskId=${taskId}`, {}, clientSession,
  );
  const body = await res.json();
  expect(body.map((c) => c.body)).toEqual(["client update"]);
  // The internal text must not appear anywhere in the payload - not in a
  // field the mapper blanked, not in an author record, nowhere.
  expect(JSON.stringify(body)).not.toContain("internal remark");
});

it("forces a client's own comment to client visibility", async () => {
  const res = await app.request(`/api/task-comments`, {
    method: "POST",
    body: JSON.stringify({ taskId, body: "from the client", visibility: "internal" }),
    headers: { "Content-Type": "application/json" },
  }, clientSession);
  expect((await res.json()).visibility).toBe("client");
});

it("hides internal attachments from a client", async () => {
  const res = await app.request(`/api/attachment?taskId=${taskId}`, {}, clientSession);
  const names = (await res.json()).map((a) => a.fileName);
  expect(names).toContain("deliverable.pdf");
  expect(names).not.toContain("internal-notes.pdf");
});

it("refuses to let a client modify the task", async () => {
  for (const [method, path] of [
    ["PATCH", `/api/tasks/${taskId}`],
    ["DELETE", `/api/tasks/${taskId}`],
  ]) {
    const res = await app.request(path, { method }, clientSession);
    expect(res.status).toBe(403);
  }
});

it("refuses a client access to a workspace they are not assigned to", async () => {
  const res = await app.request(`/api/workspaces/${otherWorkspaceId}`, {}, clientSession);
  expect(res.status).toBe(403);
});

it("never notifies a client about an internal comment", async () => {
  // staff posts internal while the client watches the task
  const rows = await db.select().from(notificationTable)
    .where(eq(notificationTable.userId, clientUserId));
  expect(rows).toHaveLength(0);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/task-comments/__tests__/client-boundary.integration.test.ts`

- [ ] **Step 3: Fix whatever it catches**

Do not weaken the test to make it pass. Each assertion encodes a promise made
to a paying customer's data. If the last case fails, the notification filter in
Task 13 is not consulting the same helper the reads use — fix that, not the
expectation.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "test(comments): prove the client boundary over HTTP

Drives the real routes as an authenticated client session rather than
calling controllers, which is the only way to catch a gap between the
permission layer and the query layer."
```

---

### Task 15d: Hide internal navigation from external users

Granting a client the ability to log in and reach a task means they now render
the staff shell. Without this, a client sees nav entries for Security, Audit,
RBAC and Settings — they would 403 on click, but the *existence* of those
entries tells an external party about your internal structure, and an entry
that always fails is the fabricated-UI problem this project exists to remove.

**Files:**
- Modify: `apps/web/src/components/navigation/unified-navigation-config.tsx`
- Test: `apps/web/src/components/navigation/__tests__/external-user-navigation.test.tsx`

**Interfaces:**
- Consumes: `client` permission set (Task 15b)
- Produces: `useDashboardNavigation`, `useUtilityNavigation`, `useSettingsNavigation` all filtered by the caller's permissions

- [ ] **Step 1: Write the failing test**

```typescript
/**
 * NavigationItem already carries an optional `permissions` field. The gap is
 * that items either do not declare one, or the render does not filter on it.
 */
const INTERNAL_ONLY = [
  "security", "audit", "audit-logs", "rbac", "roles-unified",
  "team-management", "workspace-settings", "data-management", "api",
];

it("offers a client no internal navigation", () => {
  const { result } = renderHook(() => useDashboardNavigation(), {
    wrapper: withRole("client"),
  });
  const ids = result.current.map((i) => i.id);
  for (const forbidden of INTERNAL_ONLY) {
    expect(ids).not.toContain(forbidden);
  }
});

it("still offers a client their projects and tasks", () => {
  const { result } = renderHook(() => useDashboardNavigation(), {
    wrapper: withRole("client"),
  });
  const ids = result.current.map((i) => i.id);
  expect(ids).toEqual(expect.arrayContaining(["projects"]));
});

it("offers a workspace-manager the full set", () => {
  const { result } = renderHook(() => useDashboardNavigation(), {
    wrapper: withRole("workspace-manager"),
  });
  expect(result.current.map((i) => i.id)).toEqual(
    expect.arrayContaining(["security", "projects"]),
  );
});

it("declares a permission on every navigation item", () => {
  // An item with no `permissions` is visible to everyone by default, which
  // is the failure mode this test exists to prevent. Fail closed instead:
  // every item states who it is for.
  const { result } = renderHook(() => useDashboardNavigation(), {
    wrapper: withRole("workspace-manager"),
  });
  const undeclared = result.current
    .filter((i) => !i.permissions || i.permissions.length === 0)
    .map((i) => i.id);
  expect(undeclared).toEqual([]);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/web && npx vitest run src/components/navigation/`
Expected: **FAIL** — internal items appear for a client, and several items
declare no permission.

- [ ] **Step 3: Declare permissions on every item and filter**

Give each `NavigationItem` a `permissions` entry, then filter each of the three
hooks by the caller's permissions before returning. Items with no declared
permission must be **excluded**, not included — the default has to be closed,
because a new nav item added later will otherwise be visible to clients by
omission.

- [ ] **Step 4: Verify by hand**

Sign in as a client fixture user. Confirm the sidebar shows only what they can
actually open, and that every visible entry leads somewhere that returns 200 —
no entry that exists only to 403.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(web): filter navigation by permission, fail closed

A client can now log in and reach a task, so they render the staff shell.
Items with no declared permission are excluded rather than shown, so a nav
entry added later is not visible to external users by omission."
```

---
---

# Phase D — Web

The engineering risk in Phase C was data leakage. **The risk in Phase D is a human posting to the wrong audience.** These are different problems, and no amount of server correctness solves the second one.

---

### Task 16: Fetchers and hooks

**Files:**
- Create: `apps/web/src/fetchers/task-comments/{get-task-comments,create-comment,update-comment,delete-comment,retract-comment}.ts`
- Create: `apps/web/src/hooks/queries/task-comments/use-get-task-comments.ts`
- Create: `apps/web/src/hooks/mutations/task-comments/{use-create-comment,use-update-comment,use-delete-comment,use-retract-comment}.ts`
- Test: `apps/web/src/hooks/queries/task-comments/__tests__/use-get-task-comments.test.tsx`

**Interfaces:**
- Consumes: `GET/POST/PATCH/DELETE /api/task-comments` (Tasks 8–11)
- Produces:
  - `type TaskCommentDto = { id: string; taskId: string; body: string; visibility: "internal" | "client"; isEdited: boolean; editedAt: string | null; deletedAt: string | null; createdAt: string; author: { id: string; name: string; email: string } }`
  - `useGetTaskComments(taskId: string)` — query key `["task-comments", taskId]`
  - `useCreateComment(taskId: string)` etc.

- [ ] **Step 1: Write the failing test**

```typescript
it("polls every 15 seconds while mounted", async () => {
  // shouldAdvanceTime is required: waitFor with plain fake timers hangs.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const spy = vi.spyOn(global, "fetch");
  renderHook(() => useGetTaskComments("task-1"), { wrapper });

  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(15_000);
  expect(spy).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

it("passes credentials on every request", async () => {
  const spy = vi.spyOn(global, "fetch");
  renderHook(() => useGetTaskComments("task-1"), { wrapper });
  await waitFor(() => expect(spy).toHaveBeenCalled());
  expect(spy.mock.calls[0][1]).toMatchObject({ credentials: "include" });
});
```

> The `credentials` assertion is not ceremony: 26 fetches in this codebase shipped without it and produced 401s that appeared only in production.

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/web && npx vitest run src/hooks/queries/task-comments/`

- [ ] **Step 3: Implement the fetcher**

```typescript
import { API_BASE_URL } from "@/constants/urls";

export interface TaskCommentDto {
  id: string;
  taskId: string;
  body: string;
  visibility: "internal" | "client";
  isEdited: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  author: { id: string; name: string; email: string };
}

export async function getTaskComments(taskId: string): Promise<TaskCommentDto[]> {
  const response = await fetch(
    `${API_BASE_URL}/task-comments?taskId=${encodeURIComponent(taskId)}`,
    { credentials: "include" },
  );

  if (!response.ok) {
    throw new Error(`Failed to load comments (${response.status})`);
  }

  return response.json();
}
```

- [ ] **Step 4: Implement the query hook**

```typescript
function useGetTaskComments(taskId: string) {
  return useQuery({
    queryKey: ["task-comments", taskId],
    queryFn: () => getTaskComments(taskId),
    enabled: !!taskId,
    // Polling, not WebSocket: real-time infrastructure was deliberately
    // removed in the fork from Kaneo, and a comment thread is not reason
    // enough to reintroduce it.
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}
```

Each mutation invalidates `["task-comments", taskId]` on success.

- [ ] **Step 5: Run, typecheck, commit**

Run: `cd apps/web && npx vitest run src/hooks/ && npx tsc -p tsconfig.app.json --noEmit`

```bash
git add -A
git commit -m "feat(web): task comment fetchers and hooks with 15s polling"
```

---

### Task 17: Render one comment safely

**Files:**
- Create: `apps/web/src/components/task/task-comments/comment-item.tsx`
- Test: `apps/web/src/components/task/task-comments/__tests__/comment-item.test.tsx`

**Interfaces:**
- Consumes: `TaskCommentDto` (Task 16)
- Produces: `<CommentItem comment={...} currentUserId={...} onEdit onDelete onRetract />`

- [ ] **Step 1: Write the failing test**

```typescript
it("renders markdown", () => {
  render(<CommentItem comment={{ ...base, body: "**bold**" }} currentUserId="u1" />);
  expect(screen.getByText("bold").tagName).toBe("STRONG");
});

it("does not render raw HTML", () => {
  render(
    <CommentItem
      comment={{ ...base, body: '<img src=x onerror="alert(1)">' }}
      currentUserId="u1"
    />,
  );
  expect(document.querySelector("img")).toBeNull();
});

it("does not execute script tags", () => {
  render(<CommentItem comment={{ ...base, body: "<script>window.pwned=1</script>" }} currentUserId="u1" />);
  expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
});

it("marks a client-visible comment with a badge", () => {
  render(<CommentItem comment={{ ...base, visibility: "client" }} currentUserId="u1" />);
  expect(screen.getByText(/visible to client/i)).toBeInTheDocument();
});

it("does not badge an internal comment", () => {
  render(<CommentItem comment={{ ...base, visibility: "internal" }} currentUserId="u1" />);
  expect(screen.queryByText(/visible to client/i)).not.toBeInTheDocument();
});

it("shows a tombstone for a deleted comment", () => {
  render(
    <CommentItem
      comment={{ ...base, body: "", deletedAt: "2026-08-29T10:00:00Z" }}
      currentUserId="u1"
    />,
  );
  expect(screen.getByText(/comment deleted/i)).toBeInTheDocument();
});

it("offers edit only to the author", () => {
  render(<CommentItem comment={base} currentUserId="someone-else" />);
  expect(screen.queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/web && npx vitest run src/components/task/task-comments/`

- [ ] **Step 3: Implement**

```tsx
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders the comment body as markdown.
 *
 * `rehype-raw` is deliberately NOT used here. It is installed in this app for
 * other purposes, and it exists to let raw HTML through markdown - combining
 * it with user-authored comment bodies is the standard route to stored XSS.
 * Without it, react-markdown escapes HTML and no dangerouslySetInnerHTML is
 * needed anywhere in this path.
 */
<ReactMarkdown remarkPlugins={[remarkGfm]}>{comment.body}</ReactMarkdown>
```

Visual treatment: a client-visible comment carries a persistent badge reading **Visible to client** and a left border in the accent colour. Internal comments are the quiet default — the marked state is the one with consequences, and the distinction must survive scrolling, screenshots, and being read three weeks later.

A deleted comment renders a tombstone (*"Comment deleted"* + who + when) instead of the body, preserving thread coherence.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(web): comment item with safe markdown rendering

react-markdown + remark-gfm, deliberately without rehype-raw. No
dangerouslySetInnerHTML anywhere in the render path."
```

---

### Task 18: The visibility control

The most important interface decision in the project.

**Files:**
- Create: `apps/web/src/components/task/task-comments/visibility-control.tsx`
- Test: `apps/web/src/components/task/task-comments/__tests__/visibility-control.test.tsx`
- Delete: `apps/web/src/components/comments/__tests__/comment-thread.test.tsx`

**Interfaces:**
- Produces: `<VisibilityControl value={"internal"|"client"} onChange={(v) => void} disabled? />`

- [ ] **Step 1: Write the failing test**

```typescript
it("is a labelled radiogroup", () => {
  render(<VisibilityControl value="internal" onChange={vi.fn()} />);
  expect(screen.getByRole("radiogroup", { name: /who can see/i })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: /internal only/i })).toBeChecked();
});

it("is operable by keyboard", async () => {
  const onChange = vi.fn();
  render(<VisibilityControl value="internal" onChange={onChange} />);
  await userEvent.tab();
  await userEvent.keyboard("{ArrowRight}");
  expect(onChange).toHaveBeenCalledWith("client");
});

it("conveys state with words, not colour alone", () => {
  render(<VisibilityControl value="client" onChange={vi.fn()} />);
  expect(screen.getByText(/visible to client/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

A real `radiogroup` (two radios), labelled *"Who can see this?"*:

```
┌──────────────────────┬────────────────────────┐
│  🔒 Internal only    │  👁 Visible to client   │
└──────────────────────┴────────────────────────┘
```

- Icons **and** words — never colour alone, so the state survives colour-blindness and greyscale.
- Selecting *Visible to client* tints the surrounding composer's border and background, so the change registers in the writer's peripheral vision while typing, not only at the instant of clicking.

- [ ] **Step 4: Delete the orphaned test**

```bash
git rm apps/web/src/components/comments/__tests__/comment-thread.test.tsx
```

> This is a test for a component that was never written — part of the fabrication this project removes. Task 19 supersedes it with a real thread and real tests.

- [ ] **Step 5: Run and commit**

```bash
git add -A
git commit -m "feat(web): comment visibility control

A labelled radiogroup conveying state in words and icons, never colour
alone. Removes the orphaned test for a comment component that never existed."
```

---

### Task 19: The composer

**Files:**
- Create: `apps/web/src/components/task/task-comments/comment-composer.tsx`
- Test: `apps/web/src/components/task/task-comments/__tests__/comment-composer.test.tsx`

**Interfaces:**
- Consumes: `VisibilityControl` (Task 18), `useCreateComment` (Task 16)
- Produces: `<CommentComposer taskId={...} projectMembers={...} />`

> **`projectMembers` shape:** `{ id: string; name: string; email: string; role: UserRole }[]`. The `role` is required — Task 20's autocomplete filters on it. **Source:** the `getWorkspaceUsers` controller already selects `role` from `workspaceUserTable` and is routed under `/api/workspace-user`. No web hook consumes it yet, so add that fetcher and hook in Task 16. Never infer a role client-side.

- [ ] **Step 1: Write the failing test**

```typescript
it("always opens on internal", () => {
  render(<CommentComposer taskId="t1" projectMembers={[]} />);
  expect(screen.getByRole("radio", { name: /internal only/i })).toBeChecked();
});

it("still opens on internal after a client comment was posted", async () => {
  const { unmount } = render(<CommentComposer taskId="t1" projectMembers={[]} />);
  await userEvent.click(screen.getByRole("radio", { name: /visible to client/i }));
  unmount();
  render(<CommentComposer taskId="t1" projectMembers={[]} />);
  expect(screen.getByRole("radio", { name: /internal only/i })).toBeChecked();
});

it("names the audience in the placeholder", async () => {
  render(<CommentComposer taskId="t1" projectMembers={[]} />);
  expect(screen.getByPlaceholderText(/add an internal note/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /visible to client/i }));
  expect(screen.getByPlaceholderText(/your client will see/i)).toBeInTheDocument();
});

it("names the audience on the submit button", async () => {
  render(<CommentComposer taskId="t1" projectMembers={[]} />);
  expect(screen.getByRole("button", { name: /post internal note/i })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /visible to client/i }));
  expect(screen.getByRole("button", { name: /post to client/i })).toBeInTheDocument();
});

it("submits on Cmd/Ctrl+Enter but not plain Enter", async () => {
  const onPost = vi.fn();
  render(<CommentComposer taskId="t1" projectMembers={[]} onPost={onPost} />);
  const box = screen.getByRole("textbox");
  await userEvent.type(box, "hello{Enter}");
  expect(onPost).not.toHaveBeenCalled();
  await userEvent.type(box, "{Control>}{Enter}{/Control}");
  expect(onPost).toHaveBeenCalled();
});

it("keeps the text when posting fails", async () => {
  mockFetch.mockRejectedValueOnce(new Error("network"));
  render(<CommentComposer taskId="t1" projectMembers={[]} />, { wrapper });

  const box = screen.getByRole("textbox");
  await userEvent.type(box, "a reply worth keeping");
  await userEvent.click(screen.getByRole("button", { name: /post internal note/i }));

  await waitFor(() => expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument());
  expect(box).toHaveValue("a reply worth keeping");
});
```

> The second test is the one that matters most. A composer that remembers "client" from last time will eventually send someone's candid internal remark to a paying customer.

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

- **Always mounts on Internal.** Defaults protect people; toggles do not.
- Placeholder and submit label both name the audience: *"Add an internal note…"* / **"Write a comment your client will see…"**, and **Post internal note** / **Post to client**. A generic "Comment" button is what lets mistakes through.
- Auto-growing textarea to ~8 rows, then scrolls. **Cmd/Ctrl+Enter** posts; plain Enter inserts a newline — comments are paragraphs, not chat lines.
- A "Markdown supported" hint and a **Preview** toggle. No WYSIWYG toolbar: a toolbar implies formatting guarantees markdown will not always keep.
- Drag-and-drop a file onto the composer attaches it to *that comment*, inheriting its visibility — the safe path is also the convenient one.
- The draft survives navigation within the task, and a failed post never loses the text.
- Errors surface through `userMessage(error, "post your comment")`.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(web): comment composer that names its audience

Always opens on Internal - including after a client comment was posted.
Placeholder and button both state who will see it."
```

---

### Task 20: Mention autocomplete

**Files:**
- Create: `apps/web/src/components/task/task-comments/mention-autocomplete.tsx`
- Modify: `apps/web/src/components/task/task-comments/comment-composer.tsx`
- Test: `apps/web/src/components/task/task-comments/__tests__/mention-autocomplete.test.tsx`

**Interfaces:**
- Produces: `<MentionAutocomplete query={...} members={...} visibility={...} onSelect={...} />`

- [ ] **Step 1: Write the failing test**

```typescript
it("opens on @ and filters as you type", async () => {
  render(<CommentComposer taskId="t1" projectMembers={members} />);
  await userEvent.type(screen.getByRole("textbox"), "@am");
  expect(screen.getByRole("option", { name: /ama/i })).toBeInTheDocument();
});

it("offers only client-visible members in client mode", async () => {
  render(<CommentComposer taskId="t1" projectMembers={members} />);
  await userEvent.click(screen.getByRole("radio", { name: /visible to client/i }));
  await userEvent.type(screen.getByRole("textbox"), "@");
  expect(screen.queryByRole("option", { name: /internal-only person/i })).not.toBeInTheDocument();
});

it("warns by name when switching to client mode invalidates a mention", async () => {
  render(<CommentComposer taskId="t1" projectMembers={members} />);
  await userEvent.type(screen.getByRole("textbox"), "@priya hello");
  await userEvent.click(screen.getByRole("radio", { name: /visible to client/i }));
  expect(screen.getByText(/priya cannot see client comments/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /post to client/i })).toBeDisabled();
});

it("is keyboard navigable", async () => {
  render(<CommentComposer taskId="t1" projectMembers={members} />, { wrapper });
  const box = screen.getByRole("textbox");
  await userEvent.type(box, "@");

  const list = screen.getByRole("listbox");
  await userEvent.keyboard("{ArrowDown}");
  const active = list.getAttribute("aria-activedescendant");
  expect(active).toBeTruthy();

  await userEvent.keyboard("{Enter}");
  expect(box).toHaveValue(expect.stringContaining("@"));
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

  await userEvent.type(box, " @");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

- Combobox pattern with `aria-activedescendant`; ↑/↓/Enter/Esc.
- **The list is filtered by the composer's current visibility.** People you cannot mention are not offered — the interface prevents the error before the server has to reject it.
- If the mode is switched *after* mentioning someone now invalid, an inline warning **names them** — *"Priya cannot see client comments"* — and blocks submission. This is the one place the server's hard-fail (Task 10) surfaces to the user, and it must read as a specific sentence, never a generic validation error.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(web): mention autocomplete filtered by visibility

People who cannot see the comment are not offered, so the error is prevented
rather than rejected."
```

---

### Task 21: The thread, and its honest states

**Files:**
- Create: `apps/web/src/components/task/task-comments/comment-thread.tsx`
- Test: `apps/web/src/components/task/task-comments/__tests__/comment-thread.test.tsx`

**Interfaces:**
- Consumes: `useGetTaskComments` (16), `CommentItem` (17), `CommentComposer` (19)
- Produces: `<CommentThread taskId={...} projectId={...} canComment={...} />`

> **`canComment`**: `useProjectPermissions` (`lib/permissions/hooks.ts:252`) returns a fixed set of booleans and has **no** comment entry. Add one line to it — `canComment: hasPermission("canCreateComments")` — matching the file's existing pattern, and read it from there. That is the same key the server gates on in Task 9; the backend mirror regenerated in Task 6 keeps the two in agreement.

Every state this replaces currently lies. The replacements must not.

- [ ] **Step 1: Write the failing test**

```typescript
it("shows skeletons while loading, not a zero count", () => {
  mockFetch.mockReturnValueOnce(new Promise(() => {})); // never settles
  render(<CommentThread taskId="t1" projectId="p1" canComment />, { wrapper });

  expect(screen.getAllByTestId("comment-skeleton").length).toBeGreaterThan(0);
  expect(screen.queryByText("0")).not.toBeInTheDocument();
  expect(screen.queryByText(/no comments yet/i)).not.toBeInTheDocument();
});

it("invites a comment only when commenting is possible", () => {
  render(<CommentThread taskId="t1" projectId="p1" canComment />);
  expect(screen.getByText(/no comments yet/i)).toBeInTheDocument();
  expect(screen.getByRole("textbox")).toBeInTheDocument();
});

it("explains itself instead of inviting when the user cannot comment", () => {
  render(<CommentThread taskId="t1" projectId="p1" canComment={false} />);
  expect(screen.getByText(/don't have permission to comment/i)).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByText(/be the first to comment/i)).not.toBeInTheDocument();
});

it("says it failed rather than showing an empty thread", async () => {
  mockFetch.mockRejectedValueOnce(new Error("network"));
  render(<CommentThread taskId="t1" projectId="p1" canComment />, { wrapper });

  expect(await screen.findByText(/couldn't load comments/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  // The original sin: an empty thread on a failed load reads as
  // "there is no discussion here", which is a lie.
  expect(screen.queryByText(/no comments yet/i)).not.toBeInTheDocument();
});

it("announces new comments politely", async () => {
  render(<CommentThread taskId="t1" projectId="p1" canComment />, { wrapper });
  const live = await screen.findByTestId("comment-live-region");

  expect(live).toHaveAttribute("aria-live", "polite");
  expect(live).not.toHaveAttribute("aria-live", "assertive");

  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => [{ ...baseComment, id: "c2", body: "arrived by poll" }],
  });
  await waitFor(() => expect(live).toHaveTextContent(/1 new comment/i));
  // Polling must never move focus away from a half-written reply.
  expect(document.activeElement).not.toBe(screen.getByRole("textbox"));
});
```

> The third test encodes the original sin: an empty thread on a failed load reads as *"there is no discussion"*, which is a lie.

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

| State | Treatment |
|---|---|
| Loading | Skeleton rows shaped like comments — not a spinner, never a `0` badge |
| Empty | *"No comments yet."* + focused composer — **only when the action is possible** |
| Read-only | *"You don't have permission to comment on this task."* No composer, no invitation |
| Failed | *"Couldn't load comments."* + Retry. Never an empty thread |
| Posting | Optimistic insert, dimmed with a spinner; on failure it stays on screen with Retry and the text is never lost |
| Deleted | Tombstone with who and when |

New comments arriving via polling are announced in an `aria-live="polite"` region and never steal focus from the composer. Respect `prefers-reduced-motion` on the insert transition.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(web): comment thread with honest empty and error states

An invitation to comment appears only where commenting is possible, and a
failed load says so rather than rendering as an empty conversation."
```

---

### Task 22: Replace the fabricated sections on the task page

**Files:**
- Modify: `apps/web/src/routes/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId.tsx`
- Create: `apps/web/src/components/task/task-files/task-files-panel.tsx`
- Create: `apps/web/src/components/task/task-activity/task-activity-feed.tsx`
- Test: `apps/web/src/routes/dashboard/.../__tests__/task-detail-page.test.tsx`

**Interfaces:**
- Consumes: `CommentThread` (21), `GET /api/attachment?taskId=` (15), `/team-awareness/activity`

- [ ] **Step 1: Write the failing test**

```typescript
it("contains no hardcoded activity", () => {
  render(<TaskDetailPage />);
  expect(screen.queryByText(/sarah chen/i)).not.toBeInTheDocument();
});

it("renders the real comment thread", () => {
  render(<TaskDetailPage />);
  expect(screen.getByRole("textbox", { name: /comment/i })).toBeInTheDocument();
});

it("has a working file upload control", async () => {
  render(<TaskDetailPage />);
  expect(screen.getByLabelText(/attach a file/i)).toBeInTheDocument();
});

it("renders subtasks that exist", async () => {
  // The panel is currently present but renders nothing even when the task
  // has children - it always shows "No subtasks yet".
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => [
      { ...baseTask, id: "child-1", title: "Draft the brief", parentId: "t1" },
    ],
  });
  render(<TaskDetailPage />, { wrapper });

  expect(await screen.findByText("Draft the brief")).toBeInTheDocument();
  expect(screen.queryByText(/no subtasks yet/i)).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/web && npx vitest run src/routes/dashboard`

- [ ] **Step 3: Guard against the fabrications returning**

Add a repo-level test asserting the string `Sarah Chen` appears nowhere in `apps/web/src` outside fixtures. It is a small test that pins a specific, embarrassing regression.

- [ ] **Step 4: Replace the sections**

Section order in the left column becomes:

```
Description
Subtasks        <- render real children (the panel exists and renders none)
Dependencies    <- already real; surface it here
Comments        <- <CommentThread />
Files           <- <TaskFilesPanel />
Activity        <- <TaskActivityFeed />
```

Comments sit **above** Files and Activity: discussion is why people open a task, and it should not require scrolling past two quieter panels.

Delete the hardcoded `ActivityItem user="Sarah Chen"` block and the static "No files attached" / "No comments yet" markup, and remove the now-unused `ActivityItem` helper if nothing else uses it.

**Files panel:** the dead `+` becomes a real upload plus a drop zone over the panel body. Rows show name, size, uploader, date, and a **visibility badge using the same two words as comments** — never a third synonym. A file attached through a comment shows its originating comment, so the panel explains itself rather than presenting orphans. Upload shows real progress; a failure is actionable and keeps the file selected for retry.

**Activity feed:** real events from `user_activity`, newest first, grouped by day. Copy is specific — *"Ama moved this to In Progress"*, not *"updated the task"*. Vague lines are what made the fake one plausible for so long. Empty state is *"No activity yet"* — never an invented entry.

- [ ] **Step 5: Responsive pass**

Under `md`, the sidebar collapses beneath the content and the composer becomes sticky to the viewport bottom — on a phone, the reply box is the reason the page is open.

- [ ] **Step 6: Run everything**

Run:
```bash
cd apps/web && npx vitest run src/ && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```
Expected: pass. `e2e/*.spec.ts` files are Playwright specs that vitest wrongly collects — that is the known baseline, not a regression.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(web): replace the fabricated task page sections

Comments, Files and Activity now show real data. Deletes the hardcoded
'Sarah Chen created this task' line that appeared on every task."
```

---

### Task 23: Verify end to end and record the limitation

**Files:**
- Modify: `apps/api/src/database/schema.ts` (comment on `visibility`)
- Modify: `docs/superpowers/specs/2026-08-29-real-task-page-design.md` (mark shipped)

- [ ] **Step 1: Run both suites**

Run:
```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit
```

Expected baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts` (undefined `fail()` global); web collects `e2e/*.spec.ts` it should not. **No new failures.** Both suites flake intermittently — re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

Start the API and web, sign in as `admin@meridian.app` / `demo123`, open any task, and confirm by hand:

1. Post an internal comment → appears, no badge.
2. Post a client comment → appears with the badge and accent border.
3. Reload → both persist.
4. Mention a colleague → they receive a notification.
5. Switch the composer to client with an internal-only person mentioned → named warning, submit disabled.
6. Attach a file → appears in Files with a visibility badge.
7. Check Activity → shows *your* real actions. **No Sarah Chen.**
8. Open a second task → the composer is back on **Internal**.

- [ ] **Step 3: Record the known limitation in the code**

Update the comment block on `taskComments.visibility` in `schema.ts`: Phase C2 has landed, so the flag is no longer write-only — a real client login reads it, proven by `client-boundary.integration.test.ts`. State what is still absent instead: no `clients` entity, no project→client link, no external invite flow, no client-facing shell. The point of the comment is unchanged — a future reader must not mistake the scope of what shipped.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "docs: mark the real-task-page spec as shipped

Records that a real client login now reads client-visible comments, and
that the portal itself - clients entity, invite flow, client shell - is
still Project 2."
```

---

## Definition of done

1. No fabricated content remains on the task page; the hardcoded "Sarah Chen" line is deleted and a test prevents its return.
2. `kudos`/`skills`/`mood`/`status` services and their shadow schema definitions are gone; mood and `user_skills` tables dropped; `ActivityTracker` moved and still working from all seven call sites.
3. The duplicate-`pgTable` guard exists and passes.
4. Comments, mentions, watchers, notifications and files work end-to-end for staff, with visibility enforced in the query layer and covered by real-Postgres tests.
5. Every empty state tells the truth, and no state invites an impossible action.
6. A real `client` session reads client-visible comments and nothing else, proven over HTTP; the remaining portal scope is recorded in the schema comment.

## Not in this plan

Sprints (wrong abstraction for agencies), threaded replies, custom fields, saved views, billable rates, and the client portal itself. The portal is Project 2 and begins with building the `client` role's permissions from near-zero — it currently holds three, one of which gates on a `projects.is_public` column that does not exist.
