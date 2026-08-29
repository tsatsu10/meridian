# Honesty Pass & Live-Feature Inventory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove every remaining user-facing fabrication, and produce the decision document that says which of Meridian's 57 routes survive the agency pivot — so no later project is scoped against an unknown.

**Architecture:** Mostly not code. One deletion (the `Math.random()` analytics mock), one document produced by systematic inspection, and one navigation pass that makes the document's decisions real. The inventory is the deliverable; the code changes are small and follow from it.

**Tech Stack:** The existing repo. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-29-project-0-honesty-and-inventory-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`
**Prior art:** `docs/DEAD_SURFACE_INVENTORY.md` — its method and rules carry over

---

## Global Constraints

- **Grep the table-name string, not the Drizzle symbol.** 47 tables are re-exported under a second `*Table` alias, so a symbol-only search reports false zeros.
- **For any table whose symbol is an ordinary English word** (`files`, `tasks`, `teams`, `label`), verify with the Drizzle call shape:
  `grep -rnoE '\.(insert|update|delete|from|innerJoin|leftJoin)\(\s*SYMBOL\s*[,)]'`
- **Zero rows is a finding, not a verdict.** This product has no customers; an unused feature and an unwanted feature look identical in a row count. Check `git log` for when it was built before reading anything into it.
- **A cut feature loses its route and its nav entry in the same commit.** A nav item pointing at a removed route is a new fabrication.
- **No deletion of dead code happens here** — that belongs to the phase that touches each area — **except** where a live screen asserts something false, which is fixed immediately.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`.
- **Typecheck:** API `npm run typecheck`; web **must** use `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## File Structure

**Created**

| File | Responsibility |
|---|---|
| `docs/LIVE_SURFACE_INVENTORY.md` | Keep/rework/cut/defer per route, with reasons |

**Modified**

| File | Change |
|---|---|
| `apps/web/src/lib/api-client.ts` | Delete the `Math.random()` analytics mock |
| `apps/web/src/components/navigation/unified-navigation-config.tsx` | Remove nav entries for cut features |

---

### Task 1: Delete the fabricated notification analytics

`api-client.ts:491–529` returns `Math.random()` totals, opened and clicked counts, hourly engagement, and hardcoded channel and category tables. It is gated behind `this.useLive` (set at line 43 to `!isTestEnvironment() && !shouldUseMocks()`), so production takes the live path — but it is one boolean away from a real screen, and it is the exact shape of every fabrication already fixed in this codebase.

**Files:**
- Modify: `apps/web/src/lib/api-client.ts`
- Test: `apps/web/src/lib/__tests__/api-client-no-fabrication.test.ts`

**Interfaces:**
- Produces: no new symbols; `analytics.notifications()` either returns real data or throws

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A guard, not a unit test. The fabricated branch was invisible
 * because it was gated behind a boolean that is false in
 * production — so no runtime test would ever have caught it.
 * Read the source.
 */
describe("api-client has no fabricated data", () => {
  const source = readFileSync(
    join(__dirname, "..", "api-client.ts"),
    "utf8",
  );

  it("contains no Math.random in any data path", () => {
    expect(source).not.toContain("Math.random");
  });

  it("does not hardcode notification analytics", () => {
    // The old mock returned channel and category tables inline.
    expect(source).not.toMatch(/opened\s*:\s*Math/);
    expect(source).not.toMatch(/clicked\s*:\s*Math/);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/web && npx vitest run src/lib/__tests__/api-client-no-fabrication.test.ts`
Expected: **FAIL** on the `Math.random` assertion.

- [ ] **Step 3: Delete the mock branch**

Remove lines 491–529 and the `useLive` branch that selects them, so `analytics.notifications()` calls the API unconditionally. If no endpoint exists, **the method throws or is removed entirely** — it must not return invented numbers, and it must not silently return an empty shape that reads as "no engagement yet".

- [ ] **Step 4: Confirm nothing rendered it**

Run: `cd apps/web && grep -rn "analytics.notifications" src --include=*.tsx | grep -v test`

If a component consumes it, that component's screen is showing fabricated numbers today. Fix or hide it in this commit — that is rule 5 of the honesty pass.

- [ ] **Step 5: Run the tests**

Run: `cd apps/web && npx vitest run src/lib/ && npx tsc -p tsconfig.app.json --noEmit`
Expected: **PASS**.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "fix(web): delete fabricated notification analytics

Math.random() totals, opened/clicked counts and hourly
engagement, gated behind a boolean that is false in
production - one flag away from a real screen, and the same
shape as every fabrication already fixed here.

Adds a source-level guard: the branch was invisible to any
runtime test precisely because it never ran in production."
```

---

### Task 2: Enumerate the surface

Mechanical, and deliberately separate from deciding. Producing the list and judging it in one pass is how "cut what I happened to notice" happens.

**Files:**
- Create: `docs/LIVE_SURFACE_INVENTORY.md` (sections A and B only)

- [ ] **Step 1: List every route**

```bash
cd "$(git rev-parse --show-toplevel)"
find apps/web/src/routes -name "*.tsx" | grep -v __tests__ | sed 's|apps/web/src/routes/||' | sort
```

Expected: 57 files. Record every one; a route omitted from the inventory is a decision made by accident.

- [ ] **Step 2: Map each route to its API and tables**

For each route, record the endpoints it calls and the tables behind them. Use the Drizzle call shape for any table whose symbol is an ordinary English word.

- [ ] **Step 3: Get live row counts**

```bash
cd apps/api && node -e "
require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});
(async()=>{const r=await sql\`select relname table_name, n_live_tup::int rows from pg_stat_user_tables order by 1\`;
console.log(r.map(x=>x.table_name.padEnd(30)+x.rows).join('\n'));process.exit(0)})();"
```

- [ ] **Step 4: Date each zero-row feature**

```bash
git log --diff-filter=A --format="%ad %s" --date=short -1 -- <path>
```

A feature added last month with zero rows means something different from one added a year ago. Record the date beside the count.

- [ ] **Step 5: Write sections A and B and commit**

Section A: the method and the three rules. Section B: the table — route, nav entry, API, tables, rows, date added. **No decisions yet.**

```bash
git add docs/LIVE_SURFACE_INVENTORY.md
git commit -m "docs: enumerate the live surface (no decisions yet)

57 routes with their APIs, tables, row counts and dates.
Enumerating and judging in one pass is how 'cut what I
happened to notice' happens."
```

---

### Task 3: Decide

**Files:**
- Modify: `docs/LIVE_SURFACE_INVENTORY.md` (section C)

- [ ] **Step 1: Classify every route**

One of four, each with a reason and — for `cut` — a named phase that executes it:

- **keep** — the agency model needs it
- **rework** — right idea, wrong shape
- **cut** — conflicts with the model, or costs more than it returns
- **defer** — unproven rather than unwanted; revisit with users

The spec's §4 is the starting position, not the answer. Overturn it where the data says otherwise.

- [ ] **Step 2: Resolve the four the spec flags explicitly**

- **`project_templates`** (0 rows) — the spec argues *keep and promote*: a website build is the same forty tasks every time, and template-per-engagement-type is a real selling point for this audience.
- **`teams` + `departments`** (13 and 7 rows) — `department-head` has already been cut from the role model, so `departments` now serves a role that does not exist. Collapse into one concept or cut.
- **`project_notes` + `note_comments`** (0 rows) — decide **against the Project 4 design**, not in isolation. Two comment systems in one product is how this codebase got its duplicate tables.
- **Calendar** (0 events) — tasks already carry dates and every customer owns Google Calendar. High cost, unproven need. **It takes `recurring_patterns` with it:** that table's `event_id` is `NOT NULL UNIQUE` with an `ON DELETE CASCADE` FK to `calendar_events`, so cutting the calendar drops it. That is fine and should be stated rather than discovered — **Project 17 does not adopt it** (it cannot hold a task recurrence at all) and builds its own. Say so in the decision so the next reader does not think retainer recurrence is being deleted.

- [ ] **Step 2a: Settle the settings area as a whole**

**Nineteen of the fifty-seven routes are under
`/dashboard/settings`**, and no project in the program
owns them. They are easy to skip in a route-by-route
pass precisely because each looks minor.

Decide them **as a group**, because the question is not
"keep Appearance?" but *what does this product's
settings area consist of*:

`api`, `appearance`, `audit-logs`, `calendar`,
`data-management`, `email`, `filters`, `notifications`,
`profile`, `roles-unified`, `security`, `shortcuts`,
`team-management`, `workspace`.

Three are already implicated by decisions made
elsewhere and are **not** open questions here:

| Page | Already decided |
|---|---|
| `workspace` | **Grows.** Timezone (P1 T16b), seller identity (P3 T9b), approval switch (P5 T6b) all land here |
| `roles-unified` | Reflects the five-role set (Task 5) |
| `security` | Dead-surface inventory §H.2: drop the metrics layer, keep `audit_log` — repoint or unmount in the same commit |

And one carries a specific warning: **`data-management`
is reported to be entirely broken, with six operations
that fake success.** A stub that returns 200 and does
nothing is the worst thing in this codebase's whole
catalogue — worse than a fabricated number, because a
person believes their data was exported or backed up.
**Verify it, and if true, make it return 501 in this
project rather than waiting for a phase to own it.**
That is rule 5.

- [ ] **Step 2b: Settle the notification subsystem — D43**

Project 18 is blocked on this and says so. It is a **live, mounted feature**, so it belongs here rather than there. Three decisions, all recorded in section C:

- **The module.** `/api/notification` is 15 controllers plus a queue, a delivery service, a grouper, a rule engine, digest generation and templates — roughly 1,500 lines. **Nothing outside it calls `lib/notifications.ts`**: not task assignment, not comments, not invites. It is wired to itself. Adopt it or replace it, and read it before assuming scaffolding written for a feature nobody wired is a head start.
- **The three email services.** `services/email/email-service.ts`, `services/email-service.ts` (real nodemailer, used by workspace invites) and `notification/services/email-service.ts` (simulated — production returns `false` with the implementation in a comment block). Exactly one survives. Name it.
- **The seeded rows.** `notifications` holds 2,872 rows; ~2,838 are nine evenly-sized buckets written by `seeds/08-analytics.ts` inside one 30-day window, two of them (`achievement_unlocked`, `kudos_received`) belonging to the team-awareness gamification this program deleted. Only `workspace` (33) and `time-entry` (1) are organic. **This is the same object as the 2,219 seeded time entries** and should be decided the same way.

Verify the counts before deciding rather than trusting the numbers above — they were taken on one machine on 2026-08-29:

```bash
psql "$DATABASE_URL" -c "select type, count(*), min(created_at)::date, max(created_at)::date from notifications group by 1 order by 2 desc;"
```

**This decision is entangled with Task 1 and with Project 4.** Project 4's inventory found that `digest-generator` and `notification-grouper` both reference the `kudos` table — so deleting the team-awareness services and deciding the notification module are the *same* decision viewed twice, and doing them in two passes is how one of them ends up referencing something the other dropped. Settle both here.

Also record that **three cron schedulers start on every boot** (`index.ts` — digest, alert rules, scheduled reports; D39). Whether they keep running is part of this decision, and a scheduler that runs while its delivery path returns `false` is worse than no scheduler.

- [ ] **Step 2c: Settle `smart-profile` and `user_availability` — Project 7 is blocked on it**

Project 7 §3 says availability "is not this project's to own — it belongs to the `smart-profile` cluster, whose fate **Project 0's inventory decides**", and its §9 calls an unresolved answer "a blocker, not a detail". **This plan did not mention either name.** Deciding it here is the whole of that dependency.

- `apps/api/src/routes/smart-profile.ts` is mounted at `/api/smart-profile` (`index.ts:308`) — a live route, so it belongs in section C like any other.
- `user_availability` holds **zero rows**. Its full shape is `id`, `user_id`, **`status`, `status_message`, `status_emoji`, `auto_status`, `manual_status_until`**, `timezone`, `working_hours_start`, `working_hours_end`, `working_days` — a **presence table with four scheduling columns bolted on**, not a work-schedule table. Only the last four matter to Project 7. Note that Project 4's inventory separately *keeps* the `user_status` table because "a separate, working module uses the good definition": **two presence concepts already exist**, and this decision should not leave three.

**Adopt or replace, and say which.** Project 7 computes available time from a declared working pattern, so if this table is cut, that project must create its own and its plan needs to say so. If it is kept, someone must own the screen that fills it in — a table with the right shape and no way to enter data is how it got to zero rows.

Also note the constraint Project 7 depends on: **a person with no pattern reads `unknown`, never 40 hours.** Whichever way this decision goes, that must survive it.

- [ ] **Step 2d: Record findings referred here by other projects**

Other projects hand this inventory weaknesses they found
but deliberately did not widen their own scope to fix.
Record each with its location and a decision — they are
findings, not chores, and an inventory that quietly drops
them is the same failure as one that never enumerated.

Currently referred here:

- **`__root.tsx:23` — the auth guard is a substring
  match.** `location.pathname.includes("auth")` exempts
  any path containing "auth" *anywhere*, not a prefix —
  so a route like `/dashboard/authors` escapes the
  redirect. Found while writing Project 12, which needs
  its own explicit exemption for `/p/*` and correctly
  did not widen into this. Decide: tighten to a prefix
  match, or replace with an explicit public-path list
  mirroring the API's `isPublicUserRoute`.
- **`__root.tsx:32` — dead statement.**
  `void location.pathname.includes("dashboard");`
  computes a value and discards it. Harmless, and a
  sign the guard has been edited without being reread.
- **`attachments` holds zero rows and `comment_id` has
  no foreign key** (D44). Three projects build on this
  table on the strength of "it has a write path", which
  is true of the code and untrue of the data. Project 4
  adds the FK; **exercise the upload path once** and
  record whether it works, because a fourth project
  assuming it does is how this list gets longer.
- **Workspace invitations are broken at three layers, and one of them is live** (D48). **This is rule 5 of the honesty pass and it has an action, not just a decision** — Project 8 builds the real flow, but it is many projects away and this is minting dead links now.
  1. `POST /workspace/invites/generate-link` **works**, is reachable from `settings/team-management.tsx:292`, **writes a `workspace_invites` row**, and returns `${frontendBaseUrl}/invite/${token}`.
  2. **There is no `/invite/:token` route in the web.** The only invite screen is `/accept-invitation`, and it reads the token from a **query parameter**, not a path segment — so the generated URL is wrong even against the screen that exists.
  3. `/accept-invitation` POSTs to `/api/workspace/invitations/accept`, which is inside a `/* */` block at `workspace/index.ts:111–171` — a **404**.

  **Do this here:** disable or hide the generate-link control, because a manager can send a colleague a link today that dead-ends. Then decide whether `/accept-invitation` is hidden until Project 8 builds the endpoint. Note also that every link already generated is dead, and `workspace_invites` may hold pending rows that can never be accepted — check, and say so in the inventory.
- **`file_comments` survives in the database** while the
  dead-surface inventory ruled the `files` subsystem
  deleted. Confirm it goes with the rest, and that
  nothing has since begun joining to it.

**A note on where these come from.** Reviewing the specs
against each other found that most of this program's
defects are **seams** — an obligation one document
assumed another held. This step is the only mechanism
the program has for catching them, so a referral
recorded here and left undecided is worse than one never
made: it reads as handled. **Every entry gets a verdict
before Task 3 is complete.**

- [ ] **Step 3: Check every decision against a named phase**

A `cut` with no phase is an opinion. Either name the project that does it or change the decision to `defer`.

- [ ] **Step 4: Commit**

```bash
git add docs/LIVE_SURFACE_INVENTORY.md
git commit -m "docs: decide keep/rework/cut/defer per route

Every cut names the phase that executes it. Zero rows is a
finding, not a verdict - this product has no customers, so
an unused feature and an unwanted one look identical."
```

---

### Task 4: Make the navigation honest

The inventory is a document until the UI agrees with it.

**Files:**
- Modify: `apps/web/src/components/navigation/unified-navigation-config.tsx`
- Test: `apps/web/src/components/navigation/__tests__/navigation-honesty.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("offers no navigation entry without a route", () => {
  // A nav item pointing at a removed route is a new
  // fabrication - it promises a page that does not exist.
  const routeFiles = listRouteFiles(); // from apps/web/src/routes
  const { result } = renderHook(() => useDashboardNavigation(), {
    wrapper: withRole("workspace-manager"),
  });

  const orphans = result.current
    .filter((item) => !routeExistsFor(item.href, routeFiles))
    .map((item) => item.id);

  expect(orphans).toEqual([]);
});

it("declares a permission on every navigation item", () => {
  // Fail closed: an item with no declared permission is
  // visible to everyone, including external roles.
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

- [ ] **Step 3: Remove nav entries for cut features**

For every route classified `cut` in Task 3, remove its nav entry **and** its route file in the same commit. For `defer`, leave both alone — deferred is not hidden.

- [ ] **Step 4: Run everything**

```bash
cd apps/web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: web collects `e2e/*.spec.ts` that vitest should not. Both suites flake intermittently — re-run 2–3× before attributing a failure to this work.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore(web): navigation matches the inventory

A cut feature loses its route and its nav entry together.
An item pointing at a removed route promises a page that
does not exist."
```

---

### Task 5: Reduce the role set to five

Eleven roles collapse to five.

Moved here from the task-page plan, where it was sequenced
sixth. It is a foundation: Projects 1 and 2 both add
permissions to the role matrix and both reason about which
roles may do what, and doing that against a role set about
to be halved means writing every grant twice, against a
provisional list.

Everything downstream consumes the five-role set this
produces — Project 1's client permissions, Project 2's rate
gates, Project 4's comment permission and visibility helper.

> ⚠️ **This task rewrites live rows.** Step 4 remaps 35 `workspace_members` and `role_assignment` records. Get explicit sign-off before running it, and take a dump first.

**Files:**
- Modify: `apps/api/src/types/rbac.ts` (the `UserRole` union)
- Modify: `apps/api/src/constants/rbac.ts` (`ROLE_HIERARCHY`, `ROLE_PERMISSIONS`)
- Modify: `apps/api/src/middlewares/security-audit.ts` (`isExternalUser`)
- Modify: `apps/web/src/lib/permissions/types.ts`, `backend-matrix.generated.ts`
- Create: `apps/api/drizzle/manual/<next>_reduce_role_set.sql`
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

Re-rank the hierarchy: `guest: 0`, `client: 1`, `contractor: 1`, `member: 2`, `project-manager: 4`, `workspace-manager: 10`. Keep the existing ordering rule — a read-only role never outranks a role that can write at the same scope.

**Two things about those numbers, because an earlier draft said "with no gaps" and the numbers plainly have them.** Both are deliberate; do not "fix" either.

- **The gaps are free space.** 2 → 4 → 10 leaves room to insert a rung without renumbering every comparison. Only the *order* is load-bearing; `hasHigherRole` and `getHighestRole` compare, they do not count.
- **The tie between `client` and `contractor` is intentional and already safe.** Neither outranks the other, and `requireRole` resolves a caller holding both deterministically — `middlewares/rbac.ts` orders assignments by `assignedAt, id` and its reduce keeps the incumbent on equal rank, so the bound role is stable rather than whichever row the heap returned. **Splitting them to break the tie would be a behaviour change dressed as tidying**, and this is the file where that mistake would be least visible.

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

---

## Definition of done

1. No `Math.random()` remains in any user-facing data path, guarded by a source-level test.
2. `docs/LIVE_SURFACE_INVENTORY.md` covers all 57 routes with a decision and a reason each.
3. Every `cut` names the phase that executes it.
4. No nav entry points at a route that no longer exists, and every nav item declares a permission.
5. No route renders against a backend scheduled for removal.

## Note for later phases

The inventory's `cut` and `rework` rows are the input to each phase's deletion work. Phase owners should read section C before scoping, rather than rediscovering these decisions.
