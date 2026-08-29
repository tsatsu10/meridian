# Billable Time & Rates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build time tracking — which has an API and no UI — and make every entry carry whether it is billable, what it is worth, and what it cost, so Project 3 can produce an invoice.

**Architecture:** `time_entries` gains a required `project_id`, a `user_id`, billing columns, and a renamed `duration_seconds`. A new `rate_cards` table serves a five-rung resolution ladder whose answer is **stamped onto the entry at write time**, never joined at read time. A timer with one running entry per person, plus manual entry. Days and periods are computed in the workspace timezone.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-2-billable-time-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0 and 1.** The five-role set (Project 0, Task 5), `canViewClients` / `canManageClients` (Project 1, Task 4), `engagements` and `clients` (Project 1, Task 2), and `apps/api/src/lib/money.ts` (Project 1, Task 1). If any is absent, run it first rather than stubbing it.
- **Money is integer minor units. Time is seconds.** Reuse `apps/api/src/lib/money.ts` — do not write a second one.
- **Rates are stamped at write time, never joined at read time.** A rate change today must not alter what last month was worth. This is the project's central invariant.
- **The workspace timezone decides the day** (D19). Never `new Date().toDateString()` on the server, never the browser's zone for a billing figure.
- **Schema changes: write explicit DDL, do not use `db:push`.** `push` needs a TTY and on a create/rename diff it asks whether a new table is a rename of an existing one — a wrong answer there renames a live table. Put DDL in `apps/api/drizzle/manual/NNNN_*.sql`, apply with `npm run db:migrate:manual`, keep every statement idempotent, and keep `schema.ts` in step by hand.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`, then `describe.skipIf(!dbAvailable)`. Confirm the run says *failed*, never *skipped*, before implementing.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()` per `components/auth/__tests__/email-verification-banner.test.tsx`. No MSW.
- **Every web `fetch` passes `credentials: "include"`.**
- **User-facing errors go through `userMessage(error, "action")`.**
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `apps/api/drizzle/manual/<next>_billable_time.sql` | Schema change + purge |
| `apps/api/src/time-entry/lib/resolve-rate.ts` | The five-rung ladder |
| `apps/api/src/time-entry/lib/workspace-day.ts` | Instant → day in the workspace zone |
| `apps/api/src/time-entry/controllers/{start,stop}-timer.ts` | Timer |
| `apps/api/src/time-entry/controllers/log-time.ts` | Manual entry |
| `apps/api/src/rate-cards/index.ts` + `controllers/` | Rate card CRUD |
| `apps/api/src/time-entry/controllers/get-unbilled-value.ts` | Unbilled by client/engagement/person |

**Created — Web**

| File | Responsibility |
|---|---|
| `components/time-tracking/time-tracker.tsx` | The timer (the component whose test already exists) |
| `components/time-tracking/log-time-form.tsx` | Manual entry |
| `components/time-tracking/time-entry-list.tsx` | A person's entries by day |
| `routes/dashboard/time.tsx` | My time |
| `components/rate-cards/rate-card-form.tsx` | Rates on an engagement |
| `fetchers/time-entry/*.ts`, `hooks/queries|mutations/time-entry/*.ts` | Data |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/database/schema.ts` | `time_entries` columns, `rate_cards` |
| `apps/api/src/time-entry/index.ts` | New routes, project scoping |
| `apps/api/src/database/seeds/07-time-activity.ts` | Remove time seeding |
| `apps/web/src/components/navigation/unified-navigation-config.tsx` | +Time nav item |

---

# Phase A — Schema

---

### Task 1: Purge the seeded time, then reshape the table

The purge comes first and in the same migration: `project_id` is
required, and 2,219 rows have no project to give them. Backfilling
a project that was never true would put invented data under every
figure this project produces.

**Files:**
- Create: `apps/api/drizzle/manual/<next>_billable_time.sql`
- Modify: `apps/api/src/database/schema.ts`
- Modify: `apps/api/src/database/seeds/07-time-activity.ts`
- Test: `apps/api/src/database/__tests__/time-entries-schema.integration.test.ts`

**Interfaces:**
- Produces: `timeEntryTable` with `durationSeconds`, `projectId`, `userId`, `isBillable`, `billRate`, `costRate`, `invoiceId`, `billedAt`, `source`; `rateCardTable`

> 🛑 **APPROVAL GATE.** This deletes 2,219 rows. Show the count and a
> `pg_dump` path, then stop and wait for an explicit yes.

- [ ] **Step 1: Write the failing test**

```typescript
it("requires a project on every entry", async () => {
  const db = getDatabase();
  await expect(
    db.insert(timeEntryTable).values({
      userId, durationSeconds: 3600, startTime: new Date(),
    } as never),
  ).rejects.toThrow();
});

it("accepts an entry against a project with no task", async () => {
  // The common agency case: a client call, a review, scoping.
  const db = getDatabase();
  const [entry] = await db.insert(timeEntryTable).values({
    projectId, userId, durationSeconds: 1800, startTime: new Date(),
    source: "manual",
  }).returning();
  expect(entry.taskId).toBeNull();
  expect(entry.projectId).toBe(projectId);
});

it("defaults is_billable to false", async () => {
  // Fail closed: an entry written by code that forgot the flag
  // must not silently become money.
  const db = getDatabase();
  const [entry] = await db.insert(timeEntryTable).values({
    projectId, userId, durationSeconds: 60, startTime: new Date(),
  }).returning();
  expect(entry.isBillable).toBe(false);
});

it("has no seeded rows left", async () => {
  const db = getDatabase();
  const [{ count }] = await db.execute(
    sql`select count(*)::int as count from time_entries where user_id is null`,
  );
  expect(count).toBe(0);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/database/__tests__/time-entries-schema.integration.test.ts`
Expected: **FAIL**, not skipped.

- [ ] **Step 3: Back up, show the count, and STOP**

```bash
cd apps/api
node -e "require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});sql\`select count(*)::int c from time_entries\`.then(r=>{console.log('rows to be deleted:',r[0].c);process.exit(0)});"
pg_dump "$DATABASE_URL" -t time_entries -f ../../backup-time-entries-$(date +%Y%m%d).sql
```

Present both. **Wait for an explicit yes.**

- [ ] **Step 4: Write the migration**

```sql
-- 0005_billable_time.sql
--
-- Purges seeded time, then makes time entries billable.
--
-- The purge is first and unavoidable: project_id becomes
-- required and the 2,219 seeded rows (all from
-- seeds/07-time-activity.ts) have no project. Backfilling one
-- that was never true would put invented data under every
-- figure this project produces. They are also in the old unit
-- (undocumented minutes) and would surface as unbilled
-- billable value the moment is_billable lands.
--
-- Money is integer minor units. Time is seconds.
-- Idempotent: safe to re-run.

DELETE FROM time_entries;

ALTER TABLE time_entries
  ADD COLUMN IF NOT EXISTS project_id  text REFERENCES projects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS user_id     text REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS is_billable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bill_rate   integer,
  ADD COLUMN IF NOT EXISTS cost_rate   integer,
  ADD COLUMN IF NOT EXISTS invoice_id  text,
  ADD COLUMN IF NOT EXISTS billed_at   timestamptz,
  ADD COLUMN IF NOT EXISTS source      text NOT NULL DEFAULT 'manual';

-- Renamed, not retyped: every call site must break rather than
-- silently change meaning from minutes to seconds.
ALTER TABLE time_entries RENAME COLUMN duration TO duration_seconds;

ALTER TABLE time_entries ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE time_entries ALTER COLUMN user_id    SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_time_entries_project    ON time_entries (project_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_user_start ON time_entries (user_id, start_time);
CREATE INDEX IF NOT EXISTS idx_time_entries_unbilled   ON time_entries (project_id, is_billable, invoice_id);

-- is_active is nullable today (`.default(false)` with no
-- notNull). A partial index `WHERE is_active` excludes NULL as
-- well as false, so a row with a null flag would escape the
-- constraint entirely. Make it NOT NULL first, or the
-- guarantee below has a hole in it.
UPDATE time_entries SET is_active = false WHERE is_active IS NULL;
ALTER TABLE time_entries ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE time_entries ALTER COLUMN is_active SET NOT NULL;

-- Approval state exists from the start even though the workflow
-- is Project 5. Entries must be able to freeze: the standard
-- semantics are that approved time is locked until reopened,
-- and only open or rejected entries are editable. Retrofitting
-- that after Project 3 has billed against them is far worse.
ALTER TABLE time_entries
  ADD COLUMN IF NOT EXISTS approval_state text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS locked_at      timestamptz;

-- One running timer per person. A partial unique index makes
-- this the database's rule rather than the service's hope.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_running_timer
  ON time_entries (user_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS rate_cards (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- Nullable scope columns are what let one table serve the
  -- whole ladder: engagement+person, engagement+role,
  -- engagement, person, workspace.
  engagement_id text REFERENCES engagements(id) ON DELETE CASCADE,
  user_id       text REFERENCES users(id) ON DELETE CASCADE,
  role          text,
  bill_rate     integer,
  cost_rate     integer,
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_cards_lookup
  ON rate_cards (workspace_id, engagement_id, user_id);
```

Mirror all of it in `schema.ts`, and delete the time-seeding block from `seeds/07-time-activity.ts`.

- [ ] **Step 5: Apply and verify**

```bash
cd apps/api && npm run db:migrate:manual
node -e "require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});sql\`select column_name,is_nullable from information_schema.columns where table_name='time_entries' order by 1\`.then(r=>{console.log(r.map(x=>'  '+x.column_name.padEnd(18)+x.is_nullable).join('\n'));process.exit(0)});"
```

Expected: `duration_seconds` present, `duration` gone, `project_id` and `user_id` both `NO`.

- [ ] **Step 6: Fix the call sites the rename breaks**

This is the bulk of the task, not a footnote. Measured
before writing this plan:

```
 28 references in time-entry API code
252 across the time-entry module and the web app
```

**Every one is the rename doing its job** — each site either
meant minutes (and is now wrong by 60×) or was treating the
value as opaque.

Two things to watch for rather than mechanically renaming:

- **Any site doing `duration * 60` or `duration / 60`** was
  converting. It must lose the conversion, not gain a
  renamed one.
- **Any site formatting `duration` as hours** was dividing by
  60 and must now divide by 3600. `secondsToBillableHours`
  from `lib/money.ts` already does this — use it.

Run: `cd apps/api && npm run typecheck` and work the list down, then
`npx vitest run src/database/` and `cd ../web && npx tsc -p tsconfig.app.json --noEmit`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(db): make time entries billable

project_id is required: task_id was the only work link and
it is nullable, so an entry with no task had no project, no
engagement and no rate - and logging time to a project
without a task is the common agency case, not an edge one.

user_id replaces the users.email FK for the identity on a
money row. duration is RENAMED to duration_seconds so call
sites break rather than silently changing meaning.

Purges 2,219 seeded rows: they have no project to give them,
they are in the old unit, and they would have surfaced as
unbilled billable value."
```

---

# Phase B — Rates

---

### Task 2: The resolution ladder

Five branches, and silently wrong if ordered incorrectly. It gets
its own tests, one per rung.

**Files:**
- Create: `apps/api/src/time-entry/lib/resolve-rate.ts`
- Test: `apps/api/src/time-entry/lib/__tests__/resolve-rate.integration.test.ts`

**Interfaces:**
- Produces: `resolveRate({ workspaceId, engagementId, userId, role, at }): Promise<{ billRate: number | null; costRate: number | null; source: string }>`

- [ ] **Step 1: Write the failing test**

```typescript
it("prefers a person on this engagement over everything", async () => {
  const r = await resolveRate({ workspaceId, engagementId, userId, role: "member", at });
  expect(r.billRate).toBe(20000);
  expect(r.source).toBe("engagement_person");
});

it("falls back to role on this engagement", async () => { /* 17500, "engagement_role" */ });
it("then to the engagement default rate", async () => { /* 15000, "engagement" */ });
it("then to the person's standard rate", async () => { /* 12500, "user" */ });
it("then to the workspace default", async () => { /* 10000, "workspace" */ });

it("returns null rather than guessing when nothing matches", async () => {
  const r = await resolveRate({ workspaceId: emptyWs, engagementId: null, userId, role: null, at });
  expect(r.billRate).toBeNull();
  // A guessed rate is worse than no rate: it produces an
  // invoice line nobody can defend.
});

it("resolves cost rate by the same ladder", async () => {
  const r = await resolveRate({ workspaceId, engagementId, userId, role: "member", at });
  expect(r.costRate).toBe(9000);
});

it("ignores a card that is not yet effective", async () => {
  // effective_from in the future must not apply to today's entry.
  const r = await resolveRate({ workspaceId, engagementId, userId, role: null, at: new Date("2026-01-01") });
  expect(r.billRate).not.toBe(futureRate);
});

it("takes the most recent card that is already effective", async () => { /* ... */ });
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/time-entry/lib/`

- [ ] **Step 3: Implement**

One query ordered by specificity, or five ordered lookups — either, but the ordering is the contract and the `source` string must name the rung that won, so a disputed rate is explicable.

- [ ] **Step 4: Run and commit**

```bash
git commit -m "feat(api): rate resolution ladder

Five rungs, most specific first, cost resolved the same way.
Returns null rather than guessing - a guessed rate produces
an invoice line nobody can defend. The winning rung is
named so a disputed rate is explicable."
```

---

### Task 3: Rate cards CRUD

**Files:**
- Create: `apps/api/src/rate-cards/index.ts`, `controllers/{create,list,update,archive}-rate-card.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/rate-cards/__tests__/rate-cards.integration.test.ts`

**Interfaces:**
- Produces: `GET|POST /api/rate-cards`, `PATCH /api/rate-cards/:id`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a workspace default rate", async () => { /* 201 */ });
it("creates an engagement-scoped rate", async () => { /* 201 */ });

it("refuses a rate card for another workspace's engagement", async () => {
  const res = await app.request("/api/rate-cards", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, engagementId: foreignEngagementId, billRate: 10000 }),
  }, managerSession);
  expect(res.status).toBe(404);
});

it("refuses rate cards to a member", async () => {
  // Rates are commercial terms. A member logging time must not
  // be able to change what their hour is worth.
  const res = await app.request("/api/rate-cards", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, billRate: 99999 }),
  }, memberSession);
  expect(res.status).toBe(403);
});

it("refuses every rate endpoint to a client role", async () => {
  for (const [method, path] of [["GET", "/api/rate-cards"], ["POST", "/api/rate-cards"]]) {
    const res = await app.request(path, { method }, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("rejects a negative rate", async () => { /* 400 */ });

it("never edits a card in place - it supersedes", async () => {
  // Editing a rate would rewrite history for every entry that
  // has not yet been stamped. A new card with a later
  // effective_from is the only correct change.
  await updateRateCard(cardId, { billRate: 20000 });
  const cards = await listRateCards({ workspaceId });
  expect(cards.length).toBe(2);
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Gate reads on `canViewClients`-equivalent and writes on `canManageClients` (Project 1, Task 4) — rates are commercial terms and belong with the people who set engagement terms.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): rate cards

A rate is superseded, never edited: editing would rewrite
what every unstamped entry is worth."
```

---

# Phase C — Entry

---

### Task 4: The workspace day

**Files:**
- Create: `apps/api/src/time-entry/lib/workspace-day.ts`
- Test: `apps/api/src/time-entry/lib/__tests__/workspace-day.test.ts`

**Interfaces:**
- Produces: `workspaceDay(instant: Date, timezone: string): string` (`YYYY-MM-DD`), `periodBounds(month: string, timezone: string): { from: Date; to: Date }`

- [ ] **Step 1: Write the failing test**

```typescript
it("puts a late-evening instant on the local day, not the UTC one", () => {
  // 00:30 UTC on the 2nd is still the 1st in New York. Without
  // this, an evening's work lands on tomorrow and a month
  // boundary moves an entry into the wrong invoice.
  expect(workspaceDay(new Date("2026-03-02T00:30:00Z"), "America/New_York")).toBe("2026-03-01");
  expect(workspaceDay(new Date("2026-03-02T00:30:00Z"), "UTC")).toBe("2026-03-02");
});

it("puts an early-morning instant on the local day east of UTC", () => {
  expect(workspaceDay(new Date("2026-03-01T23:30:00Z"), "Australia/Sydney")).toBe("2026-03-02");
});

it("bounds a month in the workspace zone", () => {
  const { from, to } = periodBounds("2026-03", "America/New_York");
  expect(from.toISOString()).toBe("2026-03-01T05:00:00.000Z");
  expect(to.toISOString()).toBe("2026-04-01T04:00:00.000Z");
});

it("handles a DST transition without losing or duplicating a day", () => {
  // 2026-03-08 is the US spring-forward. The month must still
  // have 31 distinct days.
  const days = new Set<string>();
  for (let d = 0; d < 31; d++) {
    days.add(workspaceDay(new Date(Date.UTC(2026, 2, d + 1, 12)), "America/New_York"));
  }
  expect(days.size).toBe(31);
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Use `Intl.DateTimeFormat` with `timeZone`; do not hand-roll offsets and do not add a date library for this.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): workspace-timezone day and period bounds

An entry at 00:30 UTC belongs to no particular day without
this, and a month boundary moves entries between invoices."
```

---

### Task 5: Timer

**Files:**
- Create: `apps/api/src/time-entry/controllers/{start,stop}-timer.ts`
- Modify: `apps/api/src/time-entry/index.ts`
- Test: `apps/api/src/time-entry/__tests__/timer.integration.test.ts`

**Interfaces:**
- Produces: `POST /api/time-entry/start`, `POST /api/time-entry/stop`, `GET /api/time-entry/running`

- [ ] **Step 1: Write the failing test**

```typescript
it("starts a timer and stamps the rate at write time", async () => {
  const entry = await startTimer({ userId, projectId, description: "Client call" });
  expect(entry.isActive).toBe(true);
  expect(entry.billRate).toBe(15000);   // resolved, not joined
  expect(entry.source).toBe("timer");
});

it("stops the first timer rather than erroring on a second start", async () => {
  // The alternative is a person losing an afternoon to a modal
  // asking which timer they meant.
  const first = await startTimer({ userId, projectId });
  const second = await startTimer({ userId, projectId: otherProjectId });

  const reloaded = await getEntry(first.id);
  expect(reloaded.isActive).toBe(false);
  expect(reloaded.durationSeconds).toBeGreaterThan(0);
  expect(second.isActive).toBe(true);
});

it("computes duration from start and stop, not from the client", async () => {
  // A client-supplied duration is a number someone can type.
  const entry = await startTimer({ userId, projectId });
  const stopped = await stopTimer({ userId, durationSeconds: 99999 } as never);
  expect(stopped.durationSeconds).toBeLessThan(60);
});

it("refuses to start a timer on another workspace's project", async () => {
  await expect(startTimer({ userId, projectId: foreignProjectId })).rejects.toThrow();
});

it("does not change the stamped rate when a rate card changes later", async () => {
  // The central invariant of this project.
  const entry = await startTimer({ userId, projectId });
  await stopTimer({ userId });
  await createRateCard({ workspaceId, billRate: 99999 });

  const reloaded = await getEntry(entry.id);
  expect(reloaded.billRate).toBe(15000);
});

it("flags a timer left running longer than a working day", async () => {
  // The classic time-tracking failure: a timer left on
  // overnight, found next morning claiming 14 hours. Every
  // major tool guards this. Meridian is a web app, so
  // keyboard/mouse idle detection is both unavailable and
  // wrong for this audience - but an implausible entry
  // must not silently become billable value.
  const entry = await startTimerAt(hoursAgo(14), { userId, projectId });
  const stopped = await stopTimer({ userId });

  expect(stopped.needsReview).toBe(true);
  expect(stopped.isBillable).toBe(false);
});

it("leaves a normal day untouched", async () => {
  const entry = await startTimerAt(hoursAgo(3), { userId, projectId });
  const stopped = await stopTimer({ userId });
  expect(stopped.needsReview).toBe(false);
});
```

> **Why flag rather than cap or auto-stop.** Capping invents
> a number; auto-stopping at midnight invents a different
> one. The entry is real and its duration is suspect, so it
> is kept, marked, and held out of billable value until a
> human confirms it. The threshold belongs on the workspace
> (default 10h), not hardcoded.

- [ ] **Step 2–3: Run, confirm failure, implement**

The partial unique index (`uniq_running_timer`) is the backstop; the stop-then-start must happen in one transaction so a crash between them cannot leave two running.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): timer with rate stamped at write

A second start stops the first rather than erroring.
Duration is computed from the clock, never taken from the
clientient. A later rate change leaves stamped entries alone."
```

---

### Task 6: Manual entry and billability

**Files:**
- Create: `apps/api/src/time-entry/controllers/log-time.ts`
- Test: `apps/api/src/time-entry/__tests__/log-time.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("logs time against a project with no task", async () => { /* ... */ });

it("records the source as manual", async () => {
  const e = await logTime({ userId, projectId, durationSeconds: 9000, on: "2026-03-01" });
  expect(e.source).toBe("manual");
});

it("defaults billable from the project's engagement", async () => {
  // A project on an engagement is billable work by default;
  // an internal project (no engagement) never is.
  const billable = await logTime({ userId, projectId, durationSeconds: 3600, on: "2026-03-01" });
  expect(billable.isBillable).toBe(true);

  const internal = await logTime({ userId, projectId: internalProjectId, durationSeconds: 3600, on: "2026-03-01" });
  expect(internal.isBillable).toBe(false);
});

it("cannot mark internal work billable", async () => {
  // There is no client to bill. Allowing it produces revenue
  // attributed to nobody.
  await expect(
    logTime({ userId, projectId: internalProjectId, durationSeconds: 3600, on: "2026-03-01", isBillable: true }),
  ).rejects.toThrow(/no engagement/i);
});

it("rejects a duration that is zero, negative, or over 24 hours", async () => {
  for (const bad of [0, -60, 24 * 3600 + 1]) {
    await expect(logTime({ userId, projectId, durationSeconds: bad, on: "2026-03-01" })).rejects.toThrow();
  }
});

it("places the entry on the workspace's day", async () => {
  const e = await logTime({ userId, projectId, durationSeconds: 3600, on: "2026-03-01" });
  expect(workspaceDay(e.startTime, workspaceTimezone)).toBe("2026-03-01");
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): manual time entry

Billability defaults from the project's engagement, and
internal work cannot be marked billable - there is no client
to bill, and allowing it produces revenue attributed to nobody."
```

---

### Task 7: Unbilled value

**Files:**
- Create: `apps/api/src/time-entry/controllers/get-unbilled-value.ts`
- Test: `apps/api/src/time-entry/__tests__/unbilled-value.integration.test.ts`

**Interfaces:**
- Produces: `GET /api/time-entry/unbilled?groupBy=client|engagement|person`

- [ ] **Step 1: Write the failing test**

```typescript
it("sums billable unbilled entries by client", async () => {
  const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
  expect(rows.find((r) => r.id === clientId).amount).toBe(45000);
});

it("excludes non-billable time", async () => { /* ... */ });

it("excludes entries already on an invoice", async () => {
  await markBilled(entryId, invoiceId);
  const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
  expect(rows.find((r) => r.id === clientId).amount).toBe(0);
});

it("uses the stamped rate, not the current one", async () => {
  await createRateCard({ workspaceId, billRate: 99999 });
  const rows = await getUnbilledValue({ workspaceId, groupBy: "client" });
  expect(rows[0].amount).toBe(45000);
});

it("does not round - rounding is per invoice line (D13)", async () => {
  // Ten 4-minute entries: 40 minutes, not 150.
  const rows = await getUnbilledValue({ workspaceId, groupBy: "engagement" });
  expect(rows[0].seconds).toBe(2400);
});

it("is scoped to the caller's workspace", async () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): unbilled value by client, engagement, person

Uses stamped rates, excludes billed entries, and does not
round - rounding is applied per invoice line in Project 3."
```

---

# Phase D — Web

---

### Task 8: Fetchers and hooks

**Files:**
- Create: `apps/web/src/fetchers/time-entry/*.ts`, `hooks/queries/time-entry/*.ts`, `hooks/mutations/time-entry/*.ts`

**Interfaces:**
- Produces: `useRunningTimer()`, `useStartTimer()`, `useStopTimer()`, `useLogTime()`, `useTimeEntries(from, to)`, `useUnbilledValue(groupBy)`

- [ ] **Step 1: Write the failing test**

```typescript
it("passes credentials", async () => { /* mockFetch call[1] credentials: "include" */ });

it("polls the running timer so a second tab stays honest", async () => {
  // Two tabs, one timer. Without this the stale tab shows a
  // clock that is not running.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const spy = vi.spyOn(global, "fetch");
  renderHook(() => useRunningTimer(), { wrapper });
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(spy).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

it("surfaces a 403 as an error, never an empty list", async () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 9: The timer component

A 344-line test already exists at `components/time-tracking/__tests__/time-tracker.test.tsx` for a component that was never written. **Read it first.** Where it describes reasonable behaviour, honour it; where it tests something this design rejects, rewrite it and say so in the commit.

**Files:**
- Create: `apps/web/src/components/time-tracking/time-tracker.tsx`
- Modify: `apps/web/src/components/time-tracking/__tests__/time-tracker.test.tsx`

- [ ] **Step 1: Read the orphan test and reconcile it**

```bash
cd apps/web && sed -n '1,80p' src/components/time-tracking/__tests__/time-tracker.test.tsx
```

- [ ] **Step 2: Write the failing test**

```typescript
it("shows elapsed time that keeps counting", async () => { /* ... */ });

it("requires a project before it will start", () => {
  render(<TimeTracker />, { wrapper });
  expect(screen.getByRole("button", { name: /start/i })).toBeDisabled();
});

it("says which project is running, not just that something is", () => {
  render(<TimeTracker />, { wrapper: withRunningTimer({ projectName: "ACME Rebuild" }) });
  expect(screen.getByText("ACME Rebuild")).toBeInTheDocument();
});

it("warns before switching projects mid-timer", async () => {
  // Starting a second timer stops the first. That is correct
  // behaviour and a surprise if it happens silently.
  render(<TimeTracker />, { wrapper: withRunningTimer({ projectName: "ACME Rebuild" }) });
  await userEvent.click(screen.getByRole("button", { name: /start/i }));
  expect(screen.getByText(/stop the timer running on ACME Rebuild/i)).toBeInTheDocument();
});

it("keeps counting across a remount, from the server's start time", async () => {
  // Elapsed is derived from start_time, never from a local
  // counter, so a refresh does not reset the clock.
});
```

- [ ] **Step 3–5: Run, implement, commit**

```bash
git commit -m "feat(web): the timer

Elapsed derives from the server's start time, so a refresh
does not reset the clock. Switching projects warns first,
because stopping the running timer is correct but surprising.

Reconciles the orphan test that existed for this component
before the component did."
```

---

### Task 10: Log time, list, and the Time page

**Files:**
- Create: `components/time-tracking/log-time-form.tsx`, `time-entry-list.tsx`, `routes/dashboard/time.tsx`
- Modify: `components/navigation/unified-navigation-config.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("groups entries by the workspace day", async () => { /* ... */ });

it("shows a day total in hours, not seconds", async () => {
  expect(await screen.findByText("6.5h")).toBeInTheDocument();
});

it("marks billable entries distinctly from internal ones", async () => { /* ... */ });

it("says why an internal entry cannot be billable", async () => {
  render(<LogTimeForm projectId={internalProjectId} />, { wrapper });
  expect(screen.getByText(/internal project — no client to bill/i)).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /billable/i })).toBeDisabled();
});

it("does not invite an action it cannot complete", () => {
  // Empty state, no permission: no composer, no "log your
  // first hour" invitation.
});
```

- [ ] **Step 2–4: Run, implement, commit**

The Time nav item declares `permissions` so it is absent for external roles rather than 403-ing on click.

---

### Task 11: Rates UI on the engagement

**Files:**
- Create: `apps/web/src/components/rate-cards/rate-card-form.tsx`
- Modify: the engagement detail surface from Project 1

- [ ] **Step 1: Write the failing test**

```typescript
it("shows the effective rate and where it came from", async () => {
  // "£125.00/h — engagement default". A rate with no visible
  // origin is a rate nobody can defend to a client.
  expect(await screen.findByText(/engagement default/i)).toBeInTheDocument();
});

it("submits money as minor units", async () => {
  await fillAndSubmit({ billRate: "125.00" });
  expect(JSON.parse(mockFetch.mock.calls[0][1].body).billRate).toBe(12500);
});

it("explains that a change applies to future entries only", async () => {
  render(<RateCardForm engagementId="e1" />, { wrapper });
  expect(screen.getByText(/applies to time logged from now on/i)).toBeInTheDocument();
});

it("hides cost rates from anyone who cannot manage clients", () => {
  // Cost rate is what you pay people. It is not a rate; it is
  // payroll, and it must not be visible to the team.
  render(<RateCardForm engagementId="e1" />, { wrapper: withPermissions(["canViewClients"]) });
  expect(screen.queryByLabelText(/cost rate/i)).not.toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): rate cards on the engagement

Shows which rung of the ladder won, states that a change
applies to future entries only, and hides cost rates from
anyone who cannot manage clients - cost rate is payroll."
```

---

### Task 12: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts`; web collects `e2e/*.spec.ts` it should not. **No new failures.** Re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

1. Set a workspace default rate, then an engagement rate. The engagement one wins, and says so.
2. Start a timer on a client project; confirm it names the project.
3. Start a second on another project — warned, first stops, both entries survive.
4. Refresh mid-timer — the clock keeps its real elapsed time.
5. Log 2.5h manually against a project with no task.
6. Log time to an internal project — billable is disabled, with a reason.
7. Change the engagement rate. **Yesterday's entries keep their old value.**
8. Check unbilled value by client — matches hand arithmetic.
9. Sign in as a `client` role — no Time nav item, `/api/rate-cards` refused.

- [ ] **Step 3: Commit**

---

## Definition of done

1. A person can start/stop a timer and log time manually, against a project or a task.
2. Every entry carries `is_billable`, `bill_rate` and `cost_rate`, stamped at write time.
3. **A rate change never alters an existing entry's value** — asserted at the controller and visible in the app.
4. Internal work cannot be billable.
5. Days and periods are computed in the workspace timezone, including across a DST transition.
6. Unbilled value is visible by client, engagement and person, unrounded.
7. No seeded time entries remain, and `duration` no longer exists under that name.

## Notes for Project 3

- `time_entries.invoice_id` exists with no FK. **Project 3 adds the constraint** to `invoices(id)`.
- Rounding is applied when the invoice **line** is built (D13) — never here. `getUnbilledValue` deliberately returns raw seconds.
- Approval does not exist yet (Project 5), so Project 3 will invoice unapproved time. That is correct for a freelancer and wrong for an agency; Project 5 makes approval a per-workspace requirement rather than reordering the program.
