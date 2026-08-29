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
- **Calendar** (0 events) — tasks already carry dates and every customer owns Google Calendar. High cost, unproven need.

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

## Definition of done

1. No `Math.random()` remains in any user-facing data path, guarded by a source-level test.
2. `docs/LIVE_SURFACE_INVENTORY.md` covers all 57 routes with a decision and a reason each.
3. Every `cut` names the phase that executes it.
4. No nav entry points at a route that no longer exists, and every nav item declares a permission.
5. No route renders against a backend scheduled for removal.

## Note for later phases

The inventory's `cut` and `rework` rows are the input to each phase's deletion work. Phase owners should read section C before scoping, rather than rediscovering these decisions.
