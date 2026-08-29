# Capacity & Utilisation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Answer *can we take this on, and who is drowning* — utilisation looking back, capacity looking forward — without inventing a number for anyone whose working pattern nobody has set.

**Architecture:** Two derived figures over rows that already exist, plus one new table. Utilisation is billable ÷ available over `time_entries`, read **as logged**, never through approval state. Capacity is available minus committed, where commitment comes from explicit allocations and task estimates — never inferred from past time. Availability comes from declared working patterns in each person's own timezone, and is `unknown` when unset.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-7-capacity-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1, 2 and 6.** `time_entries` with `is_billable` (P2), `workspaceDay`/`periodBounds` (P2 T4), the null-not-zero rule (P6), and **Project 0's inventory decision on `user_availability`** — see the blocker below.
- **Unknown is never a number.** A person with no working pattern has `available: null`, not 40 hours. Defaulting would make them look idle for a reason that is a missing setting.
- **Utilisation reads time as logged**, never `approval_state`. An unapproved hour was still worked; a figure that moves when a manager clicks approve is measuring the manager.
- **Billable means `is_billable`, not `bill_rate != null`.** An hour with no rate set is still billable time.
- **Overallocation warns; it never blocks.** Agencies deliberately overbook, and a tool that refuses will be worked around within a week — after which its numbers are fiction.
- **Money is integer minor units. Time is seconds.**
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()`. Every web `fetch` passes `credentials: "include"`.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## Task 0: Resolve who owns `user_availability` — **blocker**

`user_availability` carries `timezone`, `working_hours_start`, `working_hours_end` and `working_days` — exactly the right shape, and **zero rows**. It is consumed by `services/user-availability-service.ts` (250 lines) behind `/api/smart-profile`.

**That cluster's fate is Project 0's inventory to decide**, and this project must not quietly adopt a table another project is deleting, nor rebuild one that is being kept.

- [ ] **Step 1: Read the decision**

```bash
cd "$(git rev-parse --show-toplevel)"
grep -n "user_availability\|smart-profile\|smart_profile" docs/LIVE_SURFACE_INVENTORY.md
```

- [ ] **Step 2: Branch on it**

| Inventory says | This project does |
|---|---|
| **keep** | Adopt the table. Add nothing; read `timezone`, `working_hours_*`, `working_days`. |
| **rework** | Adopt the columns, and take ownership of them in this project — moving them to a `work_patterns` table if the rest of `smart-profile` is going. |
| **cut** | Create `work_patterns` here with those four columns, and say in the migration that it replaces a deleted table's shape. |
| **not recorded** | **Stop.** This is a blocker, not a detail. Resolve it in Project 0 before continuing. |

- [ ] **Step 3: Record the branch taken**

Write one paragraph at the top of this plan saying which arm was taken and why, so a later reader is not left guessing which table they are looking at.

---

### Task 1: Availability

**Files:**
- Create: `apps/api/src/capacity/lib/availability.ts`
- Test: `apps/api/src/capacity/lib/__tests__/availability.test.ts`

**Interfaces:**
- Produces: `availableSeconds({ pattern, from, to }): number | null`

- [ ] **Step 1: Write the failing test**

```typescript
it("computes a standard week from a declared pattern", () => {
  const s = availableSeconds({
    pattern: { workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timezone: "Europe/London" },
    from: monday, to: nextMonday,
  });
  expect(s).toBe(5 * 8 * 3600);
});

it("honours a four-day week correctly", () => {
  // The reason this is not a constant. An agency with a
  // four-day-week designer computes nonsense otherwise.
  const s = availableSeconds({
    pattern: { workingDays: [1, 2, 3, 4], start: "09:00", end: "17:00", timezone: "Europe/London" },
    from: monday, to: nextMonday,
  });
  expect(s).toBe(4 * 8 * 3600);
});

it("uses the person's timezone, not the workspace's", () => {
  // A week is a different span of instants in Sydney.
});

it("returns null when no pattern is set", () => {
  // Not 40 hours. A person with no pattern is unknown,
  // and defaulting would make them look idle for a
  // reason that is a missing setting.
  expect(availableSeconds({ pattern: null, from: monday, to: nextMonday })).toBeNull();
});

it("handles a part-day pattern", () => {
  const s = availableSeconds({
    pattern: { workingDays: [1, 3], start: "09:30", end: "13:00", timezone: "Europe/London" },
    from: monday, to: nextMonday,
  });
  expect(s).toBe(2 * 3.5 * 3600);
});

it("does not lose or gain an hour across a DST change", () => {
  // A working day is 8 hours in local time whatever the
  // clocks do.
  const s = availableSeconds({
    pattern: { workingDays: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timezone: "America/New_York" },
    from: new Date("2026-03-02T05:00:00Z"), to: new Date("2026-03-09T04:00:00Z"),
  });
  expect(s).toBe(5 * 8 * 3600);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Build on `workspaceDay` from Project 2 for local-day handling; do not re-derive timezone arithmetic.

---

### Task 2: Utilisation

**Files:**
- Create: `apps/api/src/capacity/lib/utilisation.ts`
- Test: `apps/api/src/capacity/lib/__tests__/utilisation.integration.test.ts`

**Interfaces:**
- Produces: `utilisation({ entries, availableSeconds }): { billable: number; logged: number; available: number | null; ratio: number | null }`

- [ ] **Step 1: Write the failing test**

```typescript
it("is billable over available", () => {
  const u = utilisation({ entries: [entry(3600 * 20, { isBillable: true })], availableSeconds: 3600 * 40 });
  expect(u.ratio).toBe(0.5);
});

it("counts non-billable time as logged but not billable", () => {
  const u = utilisation({
    entries: [entry(3600 * 20, { isBillable: true }), entry(3600 * 10, { isBillable: false })],
    availableSeconds: 3600 * 40,
  });
  expect(u.billable).toBe(3600 * 20);
  expect(u.logged).toBe(3600 * 30);
  expect(u.ratio).toBe(0.5);
});

it("counts a billable hour with no rate set", () => {
  // Billable means is_billable, not "has a rate".
  // Excluding it would flatter the number.
  const u = utilisation({ entries: [entry(3600, { isBillable: true, billRate: null })], availableSeconds: 3600 });
  expect(u.ratio).toBe(1);
});

it("does not move when time is approved", async () => {
  // An unapproved hour was still worked. A figure that
  // moves when a manager clicks approve is measuring
  // the manager.
  const before = await utilisationFor(userId, week);
  await approveWeek({ subjectUserId: userId, weekStart: week, actorId: managerId });
  const after = await utilisationFor(userId, week);
  expect(after.ratio).toBe(before.ratio);
});

it("returns null rather than a ratio when availability is unknown", () => {
  const u = utilisation({ entries: [entry(3600)], availableSeconds: null });
  expect(u.ratio).toBeNull();
  expect(u.billable).toBe(3600);   // still countable
});

it("can exceed 1 and is not clamped", () => {
  // Someone working sixty hours in a forty-hour week is
  // the single most important thing this number says.
  const u = utilisation({ entries: [entry(3600 * 60, { isBillable: true })], availableSeconds: 3600 * 40 });
  expect(u.ratio).toBeGreaterThan(1);
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(api): utilisation

Billable over available, read as logged - never
through approval state, because an hour that
was worked was worked whatever a manager has
clicked. Not clamped: over 100% is the most
important thing it says."
```

---

### Task 3: Allocations

**Files:**
- Create: `apps/api/drizzle/manual/<next>_allocations.sql`
- Create: `apps/api/src/capacity/controllers/{create,list,update,delete}-allocation.ts`, `index.ts`
- Test: `apps/api/src/capacity/__tests__/allocations.integration.test.ts`

**Interfaces:**
- Produces: `allocations` table; `GET|POST /api/allocations`, `PATCH|DELETE /api/allocations/:id`

- [ ] **Step 1: Write the failing test**

```typescript
it("allocates a person to a project for a span", async () => {
  const a = await createAllocation({
    workspaceId, projectId, userId, from: monday, to: endOfMarch, secondsPerWeek: 3600 * 16,
  });
  expect(a.secondsPerWeek).toBe(3600 * 16);
});

it("refuses an allocation on another workspace's project", async () => { /* 404 */ });

it("refuses a member creating allocations", async () => {
  // Who works on what is a management decision.
  /* 403 */
});

it("rejects a span that ends before it starts", async () => { /* 400 */ });

it("allows overlapping allocations and reports them", async () => {
  // Overbooking is deliberate and common. The tool
  // shows it; it does not refuse it, because a tool
  // that refuses gets worked around and then its
  // numbers are fiction.
  await createAllocation({ workspaceId, projectId, userId, from: monday, to: friday, secondsPerWeek: 3600 * 30 });
  await expect(
    createAllocation({ workspaceId, projectId: otherProjectId, userId, from: monday, to: friday, secondsPerWeek: 3600 * 30 }),
  ).resolves.toBeDefined();
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0010_allocations.sql
--
-- Forward commitment: what a person is EXPECTED to do.
-- Deliberately explicit rather than inferred from past
-- time entries - inferring says a busy person will
-- stay busy and a free one will stay free, which is
-- exactly backwards for planning.
--
-- Overlaps are allowed. Agencies overbook on purpose.
-- Idempotent.

CREATE TABLE IF NOT EXISTS allocations (
  id                text PRIMARY KEY,
  workspace_id      text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id        text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id           text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_on         timestamptz NOT NULL,
  ends_on           timestamptz NOT NULL,
  seconds_per_week  integer NOT NULL,
  note              text,
  created_by        text REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_allocations_user_span
  ON allocations (user_id, starts_on, ends_on);
CREATE INDEX IF NOT EXISTS idx_allocations_project
  ON allocations (project_id);
```

- [ ] **Step 4: Apply, run, commit**

---

### Task 4: Capacity

**Files:**
- Create: `apps/api/src/capacity/lib/capacity.ts`
- Test: `apps/api/src/capacity/lib/__tests__/capacity.integration.test.ts`

**Interfaces:**
- Produces: `capacity({ pattern, allocations, tasks, from, to }): { available: number | null; committed: number | null; free: number | null; sources: string[] }`

- [ ] **Step 1: Write the failing test**

```typescript
it("subtracts allocations from available time", () => {
  const c = capacity({ pattern: fullTime, allocations: [alloc(3600 * 16)], tasks: [], from: monday, to: nextMonday });
  expect(c.available).toBe(3600 * 40);
  expect(c.committed).toBe(3600 * 16);
  expect(c.free).toBe(3600 * 24);
});

it("prorates part of an allocation that overlaps the window", () => {
  // An allocation running Feb–Mar contributes one
  // week's worth of itself to one week.
});

it("adds task estimates where they exist", () => {
  const c = capacity({ pattern: fullTime, allocations: [], tasks: [taskEstimated(8)], from: monday, to: nextMonday });
  expect(c.committed).toBe(3600 * 8);
  expect(c.sources).toContain("estimates");
});

it("does not double-count a task inside an allocated project", () => {
  // The allocation already says Ama is on ACME two days
  // a week. Adding her ACME tasks on top invents work.
  const c = capacity({
    pattern: fullTime,
    allocations: [alloc(3600 * 16, { projectId })],
    tasks: [taskEstimated(8, { projectId })],
    from: monday, to: nextMonday,
  });
  expect(c.committed).toBe(3600 * 16);
});

it("is unknown when there is no pattern", () => {
  const c = capacity({ pattern: null, allocations: [alloc(3600 * 16)], tasks: [], from: monday, to: nextMonday });
  expect(c.available).toBeNull();
  expect(c.free).toBeNull();
});

it("is unknown when there is neither an allocation nor an estimate", () => {
  // Honest. A capacity built on nothing is not "fully
  // free".
  const c = capacity({ pattern: fullTime, allocations: [], tasks: [], from: monday, to: nextMonday });
  expect(c.committed).toBeNull();
  expect(c.free).toBeNull();
  expect(c.sources).toEqual([]);
});

it("reports negative free time rather than clamping it", () => {
  const c = capacity({ pattern: fullTime, allocations: [alloc(3600 * 60)], tasks: [], from: monday, to: nextMonday });
  expect(c.free).toBeLessThan(0);
});
```

> The fourth case is the one a naive implementation
> gets wrong, and it inflates commitment for exactly
> the people who are most carefully planned.

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 5: Endpoints

**Files:**
- Create: `apps/api/src/capacity/controllers/{get-utilisation,get-capacity}.ts`
- Test: `apps/api/src/capacity/__tests__/capacity-endpoints.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("returns utilisation per person for a window", async () => { /* ... */ });

it("is scoped to the caller's workspace", async () => { /* real Postgres */ });

it("refuses capacity endpoints to a client role", async () => {
  // Who is free is nobody's business but the agency's.
  for (const path of ["/api/capacity", "/api/capacity/utilisation"]) {
    const res = await app.request(path, {}, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("shows a member only their own figures", async () => {
  const res = await app.request("/api/capacity/utilisation", {}, memberSession);
  const rows = await res.json();
  expect(rows.map((r) => r.userId)).toEqual([memberUserId]);
});

it("says unknown with a reason, never zero", async () => {
  const rows = await getUtilisation({ workspaceId, from, to });
  const noPattern = rows.find((r) => r.userId === userWithoutPattern);
  expect(noPattern.ratio).toBeNull();
  expect(noPattern.reason).toMatch(/no working pattern/i);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6: Web — the capacity view

**Files:**
- Create: `routes/dashboard/capacity.tsx`, `components/capacity/{capacity-grid,utilisation-bar,allocation-form}.tsx`
- Modify: `components/navigation/unified-navigation-config.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows unknown as unknown, with a reason", () => {
  render(<CapacityGrid rows={[noPatternRow]} />, { wrapper });
  expect(screen.getByText(/no working pattern set/i)).toBeInTheDocument();
  expect(screen.queryByText("0%")).not.toBeInTheDocument();
});

it("shows overallocation as over, without blocking", async () => {
  render(<AllocationForm />, { wrapper: withExistingAllocations(fullWeek) });
  await fillAndSubmit({ secondsPerWeek: 3600 * 30 });
  expect(screen.getByText(/over allocated/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
});

it("labels utilisation and capacity distinctly", () => {
  // They are confused constantly and the confusion is
  // expensive: one is history, the other a forecast.
  render(<CapacityGrid rows={[row]} />, { wrapper });
  expect(screen.getByText(/billable, last 30 days/i)).toBeInTheDocument();
  expect(screen.getByText(/free, next 4 weeks/i)).toBeInTheDocument();
});

it("does not show other people to a member", () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6b: Unavailability

Without this, **a person on two weeks' leave reads as
eighty free hours** and the grid says yes to work
nobody can do. See the spec's §6b — this reverses a
decline that quietly broke this project's numbers.

**Not leave management.** Somebody is away between
two dates. No entitlements, no balances, no approval,
no holiday calendar.

**Files:**
- Create: `apps/api/drizzle/manual/<next>_availability_exceptions.sql`
- Create: `apps/api/src/capacity/controllers/{create,list,delete}-exception.ts`
- Modify: `apps/api/src/capacity/lib/availability.ts`
- Test: `apps/api/src/capacity/lib/__tests__/availability-exceptions.integration.test.ts`

**Interfaces:**
- Produces: `availability_exceptions`; `availableSeconds` gains an `exceptions` argument

- [ ] **Step 1: Write the failing test**

```typescript
it("subtracts a full week away", () => {
  const s = availableSeconds({
    pattern: fullTime, from: monday, to: nextMonday,
    exceptions: [{ from: monday, to: nextMonday }],
  });
  expect(s).toBe(0);
});

it("subtracts only the working days inside the range", () => {
  // Leave spanning a weekend removes five days, not
  // seven. Counting the weekend would understate
  // availability and look like a bug to the person
  // who booked it.
  const s = availableSeconds({
    pattern: fullTime, from: monday, to: twoMondays,
    exceptions: [{ from: friday, to: tuesday }],   // Fri, Mon, Tue
  });
  expect(s).toBe(7 * 8 * 3600);
});

it("ignores an exception on a non-working day", () => {
  const s = availableSeconds({
    pattern: { ...fullTime, workingDays: [1, 2, 3, 4] },   // no Friday
    from: monday, to: nextMonday,
    exceptions: [{ from: friday, to: friday }],
  });
  expect(s).toBe(4 * 8 * 3600);
});

it("does not go below zero on overlapping exceptions", () => {
  const s = availableSeconds({
    pattern: fullTime, from: monday, to: nextMonday,
    exceptions: [{ from: monday, to: friday }, { from: wednesday, to: friday }],
  });
  expect(s).toBe(0);
});

it("leaves availability unknown when there is no pattern", () => {
  // Unknown minus leave is still unknown, not zero.
  expect(availableSeconds({ pattern: null, from: monday, to: nextMonday, exceptions: [away] }))
    .toBeNull();
});

it("does not touch utilisation", async () => {
  // Utilisation is billable over available. Someone
  // away all week who logged nothing has 0/0 - which
  // reads as unknown, not as 0% performance.
  const u = await utilisationFor(userOnLeave, week);
  expect(u.ratio).toBeNull();
});

it("refuses to record an absence for someone else without permission", async () => { /* 403 */ });
```

> The last-but-one is the one to get right. **A person on holiday must not appear as 0% utilised** — that is a number about their performance, generated by their being away.

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0019_availability_exceptions.sql
--
-- Somebody is away between two dates. NOT leave
-- management: no entitlements, no accrual, no
-- balances, no approval, no holiday calendars. This
-- product needs to know a person is away. It does
-- not need to know why, or how many days they have
-- left.
--
-- Reverses a decline made twice, which quietly made
-- a person on two weeks' leave read as eighty free
-- hours.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS availability_exceptions (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_on    timestamptz NOT NULL,
  ends_on      timestamptz NOT NULL,
  -- Free text, and optional. "Away" is enough; this
  -- product should not hold a taxonomy of why people
  -- are not at work.
  reason       text,
  created_by   text REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_availability_exceptions_user
  ON availability_exceptions (user_id, starts_on, ends_on);
```

- [ ] **Step 4: Web**

```typescript
it("shows who is away on the capacity grid", () => {
  render(<CapacityGrid rows={[awayRow]} />, { wrapper });
  expect(screen.getByText(/away/i)).toBeInTheDocument();
});

it("does not show a reason nobody entered", () => {
  // Optional means optional. An empty "Reason: —"
  // invites people to fill it in.
});
```

- [ ] **Step 5: Run and commit**

```bash
git commit -m "feat: unavailability

Reverses a decline made twice. Without it a person on
two weeks' leave read as eighty free hours and the
grid said yes to work nobody could do - which is the
one thing this project exists to prevent.

Away between two dates, with an optional note. Not
leave management: no entitlements, no balances, no
approval. And someone on holiday reads as unknown
utilisation, never 0%."
```

---

### Task 7: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. A person with no working pattern — **unknown, with a reason. Not 0%, not 40 hours.**
2. Set a four-day pattern; log 16 billable hours — utilisation is 50%, not 40%.
3. Approve the week — **utilisation does not move.**
4. Allocate them 30h/week to one project and 20h to another — overallocation is shown, and the save works.
5. Add an estimated task inside an allocated project — commitment does not double.
6. As a member: only your own row. As a `client` role: refused.

- [ ] **Step 3: Commit**

---

## Definition of done

1. Utilisation is billable ÷ available, read as logged, unmoved by approval.
2. Availability comes from declared patterns in each person's timezone.
3. Unknown is never zero and never 40 hours, and always carries a reason.
4. Allocations exist, overlap freely, and warn.
5. Capacity does not double-count a task inside an allocated project.
6. Neither figure is clamped.
7. A member sees only themselves; an external role sees nothing.
