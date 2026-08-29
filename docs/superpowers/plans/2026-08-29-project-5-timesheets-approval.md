# Timesheets & Approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an agency require that someone has looked at a junior's hours before they reach a client's invoice — without making anything harder for the freelancer who bills their own.

**Architecture:** No new core table. Project 2 already added `approval_state` and `locked_at` to `time_entries`. This builds the workflow over them: a week derived in the workspace timezone, submission as an event that stamps every entry in the window, approval or rejection with a required comment, and a lock enforced in every write path. Whether approval is required at all is a workspace setting.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-5-timesheets-approval-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1, 2 and 3.** `approval_state`/`locked_at` (P2 T1), `workspaceDay`/`periodBounds` (P2 T4), the five-role set (P0 T5), invoicing (P3) for the billable-only rule.
- **The lock is only as good as its enforcement.** Every write path to `time_entries` must respect it — the timer, manual entry, edits, deletes, and anything a later project adds. A single unguarded path makes the control decorative, which is this codebase's most repeated failure.
- **Nobody approves their own time.** Asserted by test, not by convention.
- **Weeks are bounded in the workspace timezone** (D19). Never the server's zone, never the browser's.
- **With `requires_time_approval` off, nothing about Projects 1–3 changes.** Every test in this plan runs both ways where the setting is relevant.
- **Schema changes: explicit idempotent DDL** in `apps/api/drizzle/manual/NNNN_*.sql`, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`, then `describe.skipIf(!dbAvailable)`.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()`. Every web `fetch` passes `credentials: "include"`.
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
| `apps/api/drizzle/manual/<next>_time_approval.sql` | The setting, the audit table, the permission |
| `apps/api/src/timesheets/index.ts` | Routes |
| `apps/api/src/timesheets/lib/week.ts` | Week bounds in the workspace zone |
| `apps/api/src/timesheets/lib/assert-editable.ts` | **The lock**, used by every write path |
| `apps/api/src/timesheets/controllers/get-timesheet.ts` | A person's week |
| `apps/api/src/timesheets/controllers/submit-week.ts` | |
| `apps/api/src/timesheets/controllers/{approve,reject,reopen}-week.ts` | |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/time-entry/controllers/*` | Call `assertEditable` before every write |
| `apps/api/src/invoices/lib/build-lines.ts` | Exclude unapproved time when the setting is on |
| `apps/api/src/constants/rbac.ts` | `canApproveTime` |

**Created — Web**

| File | Responsibility |
|---|---|
| `routes/dashboard/timesheets.tsx` | My week, submit |
| `routes/dashboard/timesheets.approvals.tsx` | Awaiting approval |
| `components/timesheets/{week-grid,submit-bar,approval-list}.tsx` | |

---

### Task 1: The setting, the permission, the audit

**Files:**
- Create: `apps/api/drizzle/manual/<next>_time_approval.sql`
- Modify: `apps/api/src/database/schema.ts`, `apps/api/src/constants/rbac.ts`
- Test: `apps/api/src/constants/__tests__/role-coherence.test.ts`

**Interfaces:**
- Produces: `workspaces.requires_time_approval` (default false), `time_approval_events`, `canApproveTime`

- [ ] **Step 1: Write the failing test**

```typescript
it("gives canApproveTime to managers only", () => {
  for (const role of ["workspace-manager", "project-manager"] as const) {
    expect(ROLE_PERMISSIONS[role].canApproveTime).toBe(true);
  }
  for (const role of ["member", "contractor", "client", "guest"] as const) {
    expect(ROLE_PERMISSIONS[role]?.canApproveTime).toBeFalsy();
  }
});

it("defaults workspaces to not requiring approval", async () => {
  // A freelancer must not be handed a workflow they
  // have no second person for.
  const db = getDatabase();
  const [ws] = await db.insert(workspaceTable)
    .values({ name: "Solo", ownerId: userId }).returning();
  expect(ws.requiresTimeApproval).toBe(false);
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0008_time_approval.sql
--
-- The approval WORKFLOW. Project 2 already added
-- approval_state and locked_at to time_entries, ahead of
-- it, because Project 3 bills against those rows and
-- adding the dimension after money had been drawn from
-- them would have been far worse.
--
-- Idempotent.

-- Off by default. With it off, Projects 1-3 behave
-- exactly as they do today: entries are billable the
-- moment they are logged. That is correct for a
-- freelancer and must not become harder for them.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS requires_time_approval boolean NOT NULL DEFAULT false;

-- Append-only. Who decided what, when, and why.
CREATE TABLE IF NOT EXISTS time_approval_events (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- Whose week.
  subject_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Week start, at midnight in the workspace timezone.
  week_start   timestamptz NOT NULL,
  -- submitted | approved | rejected | reopened
  type         text NOT NULL,
  actor_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Required on reject. "Rejected" with no reason is a
  -- task returned with no instruction.
  comment      text,
  entry_count  integer NOT NULL DEFAULT 0,
  occurred_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_time_approval_events_week
  ON time_approval_events (workspace_id, subject_user_id, week_start);
```

Add `canApproveTime: true` to `project-manager` and `workspace-manager` in `constants/rbac.ts`, regenerate the web mirror, mirror the schema.

- [ ] **Step 4: Apply, run, commit**

```bash
cd apps/api && npm run db:migrate:manual && npx vitest run src/constants/ src/database/
```

```bash
git commit -m "feat(db): time approval setting, events and permission

Off by default: with it off, Projects 1-3 behave
exactly as today. A freelancer must not be handed a
workflow they have no second person for."
```

---

### Task 2: The week

**Files:**
- Create: `apps/api/src/timesheets/lib/week.ts`
- Test: `apps/api/src/timesheets/lib/__tests__/week.test.ts`

**Interfaces:**
- Produces: `weekBounds(instant: Date, timezone: string, weekStartsOn: 0|1): { start: Date; end: Date }`, `weekStartFor(instant, timezone, weekStartsOn): Date`

- [ ] **Step 1: Write the failing test**

```typescript
it("bounds a week in the workspace zone, not the server's", () => {
  const { start, end } = weekBounds(new Date("2026-03-04T12:00:00Z"), "America/New_York", 1);
  expect(start.toISOString()).toBe("2026-03-02T05:00:00.000Z");
  expect(end.toISOString()).toBe("2026-03-09T04:00:00.000Z");
});

it("puts a late Sunday-evening instant in the right week", () => {
  // 00:30 UTC Monday is still Sunday in New York, so it
  // belongs to the week that is ending, not the one
  // starting. Getting this wrong moves someone's Sunday
  // work into next week's submission.
  const start = weekStartFor(new Date("2026-03-09T00:30:00Z"), "America/New_York", 1);
  expect(start.toISOString()).toBe("2026-03-02T05:00:00.000Z");
});

it("honours a Sunday week start", () => { /* weekStartsOn: 0 */ });

it("survives a DST transition with seven distinct days", () => {
  // 2026-03-08 is the US spring-forward.
  const { start, end } = weekBounds(new Date("2026-03-04T12:00:00Z"), "America/New_York", 1);
  const days = new Set<string>();
  for (let d = new Date(start); d < end; d = new Date(d.getTime() + 86_400_000)) {
    days.add(workspaceDay(d, "America/New_York"));
  }
  expect(days.size).toBe(7);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Build on `workspaceDay` from Project 2 — do not re-derive timezone handling.

---

### Task 3: The lock

The task everything else depends on. It is a single function precisely so it cannot be half-applied.

**Files:**
- Create: `apps/api/src/timesheets/lib/assert-editable.ts`
- Modify: every write path in `apps/api/src/time-entry/controllers/`
- Test: `apps/api/src/timesheets/lib/__tests__/assert-editable.integration.test.ts`

**Interfaces:**
- Produces: `assertEditable(entry: TimeEntry): void` — throws `HTTPException(409)` unless `approval_state` is `open` or `rejected`

- [ ] **Step 1: Write the failing test**

```typescript
it("allows editing an open or rejected entry", () => {
  for (const state of ["open", "rejected"]) {
    expect(() => assertEditable({ ...entry, approvalState: state })).not.toThrow();
  }
});

it("refuses a submitted or approved entry", () => {
  for (const state of ["submitted", "approved"]) {
    expect(() => assertEditable({ ...entry, approvalState: state })).toThrow(/submitted|approved/i);
  }
});

it("guards every write path", async () => {
  // The lock is only as good as its enforcement. A single
  // unguarded path makes the whole control decorative,
  // which is this codebase's most repeated failure.
  const approved = await createApprovedEntry();

  await expect(updateTimeEntry(approved.id, { description: "x" })).rejects.toThrow();
  await expect(setBillable(approved.id, false)).rejects.toThrow();
  await expect(stopTimer({ userId, entryId: approved.id })).rejects.toThrow();
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement, then find every caller**

```bash
cd apps/api && grep -rlE '\.(update|delete|insert)\(\s*timeEntr' src --include=*.ts | grep -v test
```

**Read every hit.** Each is a write path and each needs `assertEditable` first. A hit that does not get one is a hole, and the third test above is the guard — extend it as paths are found rather than trusting the grep.

> **Expect the list to be short and to have grown.** Before Project 2 there were four hits and two were seeds, leaving `create-time-entry.ts` and `update-time-entry.ts`. Project 2 adds `start-timer`, `stop-timer` and `log-time`.
>
> **There is no delete path at all** — `time-entry/controllers/` has no `delete-time-entry.ts`, and neither Project 2 nor this plan creates one. So do not write a test asserting a delete is refused; there is nothing to refuse. If a delete controller is ever added, **adding `assertEditable` to it is part of adding it**, and this test grows a case then.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): the approval lock, enforced in every write path

A submitted or approved entry cannot be edited,
deleted or made non-billable. One function, called
by every writer - a single unguarded path makes the
control decorative."
```

---

### Task 4: Submit, approve, reject, reopen

**Files:**
- Create: `apps/api/src/timesheets/controllers/{get-timesheet,submit-week,approve-week,reject-week,reopen-week}.ts`, `index.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/timesheets/__tests__/workflow.integration.test.ts`

**Interfaces:**
- Produces: `GET /api/timesheets?userId=&week=`, `POST /api/timesheets/submit`, `POST /api/timesheets/:userId/:week/{approve,reject,reopen}`

- [ ] **Step 1: Write the failing test**

```typescript
it("submits every entry in the week, and nothing outside it", async () => {
  await submitWeek({ userId, weekStart });
  expect((await entriesIn(weekStart)).every((e) => e.approvalState === "submitted")).toBe(true);
  expect((await entriesIn(previousWeek)).every((e) => e.approvalState === "open")).toBe(true);
});

it("refuses to submit an empty week", async () => { /* 400 */ });

it("approves and locks", async () => {
  await submitWeek({ userId, weekStart });
  await approveWeek({ subjectUserId: userId, weekStart, actorId: managerId });
  const entries = await entriesIn(weekStart);
  expect(entries.every((e) => e.approvalState === "approved")).toBe(true);
  expect(entries.every((e) => e.lockedAt !== null)).toBe(true);
});

it("refuses approval without a comment on reject", async () => {
  await expect(
    rejectWeek({ subjectUserId: userId, weekStart, actorId: managerId, comment: "" }),
  ).rejects.toThrow(/comment/i);
});

it("makes a rejected week editable and resubmittable", async () => {
  await rejectWeek({ subjectUserId: userId, weekStart, actorId: managerId, comment: "Wrong project" });
  expect((await entriesIn(weekStart)).every((e) => e.approvalState === "rejected")).toBe(true);
  await expect(updateTimeEntry(entryId, { description: "fixed" })).resolves.toBeDefined();
  await expect(submitWeek({ userId, weekStart })).resolves.toBeDefined();
});

it("refuses to let anyone approve their own time", async () => {
  // Otherwise the control is theatre.
  await submitWeek({ userId: managerId, weekStart });
  await expect(
    approveWeek({ subjectUserId: managerId, weekStart, actorId: managerId }),
  ).rejects.toThrow(/own own own time/i);
});

it("refuses approval to a member", async () => { /* 403 */ });

it("records every decision with actor, comment and count", async () => {
  const events = await eventsFor(userId, weekStart);
  expect(events.map((e) => e.type)).toEqual(["submitted", "rejected", "submitted", "approved"]);
  expect(events[1].comment).toBe("Wrong project");
  expect(events.every((e) => e.actorUserId)).toBeTruthy();
});

it("reopens an approved week deliberately, and records it", async () => {
  await reopenWeek({ subjectUserId: userId, weekStart, actorId: managerId, comment: "Client queried it" });
  const entries = await entriesIn(weekStart);
  expect(entries.every((e) => e.approvalState === "open")).toBe(true);
  expect(entries.every((e) => e.lockedAt === null)).toBe(true);
});

it("does not reopen approval when an invoice is voided", async () => {
  // Different questions: one is "was this work done",
  // the other is "was it billed correctly".
  await voidInvoice(invoiceId, { reason: "wrong period" });
  expect((await entriesIn(weekStart)).every((e) => e.approvalState === "approved")).toBe(true);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Each transition is one transaction: stamp the entries, write the event.

---

### Task 5: Only bill approved time

**Files:**
- Modify: `apps/api/src/invoices/lib/build-lines.ts`
- Test: `apps/api/src/invoices/lib/__tests__/build-lines.integration.test.ts` (extend)

This closes the gap Project 3 shipped with, and it closes it as a **setting** rather than a reordering, because both behaviours are correct for their audience.

- [ ] **Step 1: Write the failing test**

```typescript
it("bills unapproved time when the workspace does not require approval", () => {
  // The freelancer. Nothing changes for them.
  const lines = buildLines({
    engagement: tAndM, entries: [openEntry], requiresApproval: false,
  });
  expect(lines).toHaveLength(1);
});

it("bills only approved time when the workspace requires it", () => {
  const lines = buildLines({
    engagement: tAndM,
    entries: [openEntry, submittedEntry, approvedEntry, rejectedEntry],
    requiresApproval: true,
  });
  expect(lines[0].entryIds).toEqual([approvedEntry.id]);
});

it("says why a period looks empty when everything is unapproved", () => {
  // "Nothing to invoice" when six days sit in
  // `submitted` is a lie the user will chase.
  const result = draftFor({ entries: [submittedEntry], requiresApproval: true });
  expect(result.lines).toEqual([]);
  expect(result.withheld).toEqual({ awaitingApproval: 1 });
});
```

- [ ] **Step 2–4: Run, implement, commit**

The third case matters: the draft must distinguish *there was no work* from *the work is not approved yet*, and the UI must say which.

---

### Task 6: Web — my week and approvals

**Files:**
- Create: `routes/dashboard/timesheets.tsx`, `timesheets.approvals.tsx`, `components/timesheets/{week-grid,submit-bar,approval-list}.tsx`
- Modify: `components/navigation/unified-navigation-config.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows the week in the workspace timezone with a day total", async () => { /* ... */ });

it("warns that submitting freezes the week", async () => {
  await userEvent.click(screen.getByRole("button", { name: /submit/i }));
  expect(screen.getByText(/cannot edit .* once submitted/i)).toBeInTheDocument();
});

it("shows the rejection comment prominently on a rejected week", async () => {
  // It is the only instruction the person has.
  render(<WeekGrid week={rejectedWeek} />, { wrapper });
  expect(await screen.findByText(/wrong project/i)).toBeInTheDocument();
});

it("does not offer approve on your own week", () => {
  render(<ApprovalList rows={[ownWeek]} />, { wrapper: withUser(managerId) });
  expect(screen.queryByRole("button", { name: /approve/i })).not.toBeInTheDocument();
  expect(screen.getByText(/someone else must approve your time/i)).toBeInTheDocument();
});

it("requires a comment before reject is enabled", async () => { /* ... */ });

it("hides the whole feature when the workspace does not require approval", () => {
  render(<TimesheetsPage />, { wrapper: withWorkspace({ requiresTimeApproval: false }) });
  expect(screen.queryByRole("button", { name: /submit/i })).not.toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

The nav item declares `permissions` and is absent when the setting is off — an entry that leads to a workflow the workspace does not use is clutter, not a feature.

---

### Task 6b: The switch that turns this on

Task 1 adds `workspaces.requires_time_approval` and
**nothing sets it.** Every other task in this plan
builds a workflow behind a flag that would stay
`false` forever — the entire project, unreachable.

**Files:**
- Modify: `apps/web/src/routes/dashboard/settings/workspace.tsx`
- Test: `apps/web/src/routes/dashboard/settings/__tests__/approval-setting.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("is off by default and says what turning it on does", () => {
  render(<WorkspaceSettings />, { wrapper });
  expect(screen.getByRole("switch", { name: /require time approval/i })).not.toBeChecked();
  expect(screen.getByText(/only approved time can be invoiced/i)).toBeInTheDocument();
});

it("warns that existing time becomes unbillable until approved", async () => {
  // The spec's §10 risk, made visible at the moment
  // it is caused. Turning this on quietly strands a
  // month of unbilled work.
  render(<WorkspaceSettings />, { wrapper: withUnapprovedTime(142) });
  await userEvent.click(screen.getByRole("switch", { name: /require time approval/i }));

  expect(screen.getByText(/142 hours of logged time will need approving before it can be invoiced/i))
    .toBeInTheDocument();
});

it("offers to approve what has already been invoiced", async () => {
  // Time already on an issued invoice was implicitly
  // accepted. Making someone re-approve it is busywork
  // over a decision already taken.
  await userEvent.click(screen.getByRole("switch", { name: /require time approval/i }));
  expect(screen.getByRole("checkbox", { name: /already invoiced/i })).toBeChecked();
});

it("says a one-person workspace cannot use it", () => {
  // Nobody approves their own time (§6), so with one
  // person the setting approves nothing. The product
  // should say so rather than let them switch it on
  // and find out.
  render(<WorkspaceSettings />, { wrapper: withStaffCount(1) });
  expect(screen.getByText(/needs a second person to approve/i)).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: /require time approval/i })).toBeDisabled();
});

it("is absent in solo mode", () => { /* Project 8's resolver */ });

it("refuses the change to anyone but a workspace manager", () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): the time-approval switch

Task 1 added the flag and nothing set it, so the
entire workflow this plan builds would have been
unreachable. Turning it on says how much logged
time it strands, and offers to approve what is
already invoiced."
```

---

### Task 7: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts`; web collects `e2e/*.spec.ts` it should not. **No new failures.**

- [ ] **Step 2: Exercise it in the running app**

**With the setting off** — log time, invoice it. Nothing has changed. This is the freelancer path and it is the one most easily broken by this project.

**With it on:**

1. Log a week, submit it. Try to edit an entry — refused.
2. As a manager, reject with a comment. The person sees the comment.
3. Edit, resubmit, approve. Entries are locked.
4. Draft an invoice — only approved time appears.
5. Submit your own week as the manager — no approve button, and it says why.
6. Reopen an approved week. It is editable, and the reopen is recorded.
7. Void an invoice — approval is untouched.

- [ ] **Step 3: Commit**

---

## Definition of done

1. A week submits, locks, rejects with a required comment, and resubmits.
2. Approved entries are uneditable through **every** write path.
3. Nobody approves their own time.
4. With the setting on, only approved time is billable, and a withheld period says so.
5. With it off, Projects 1–3 are unchanged.

## Note for Project 7

Capacity reporting reads the same entries. **It must read actual time, never approval state** — an unapproved hour was still worked, and utilisation that moves when a manager clicks approve is measuring the manager.
