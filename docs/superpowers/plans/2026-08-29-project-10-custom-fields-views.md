# Custom Fields & Saved Views Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an agency add the field this product does not have, and save the list they rebuild every Monday — without either becoming a database product.

**Architecture:** A definition per workspace, and values as one GIN-indexed `jsonb` column on each entity. (An EAV draft was reversed — see the migration comment in Task 2: EAV's join-per-field cost is immediate at any scale, and JSONB's is not reached two orders of magnitude above this product's.) Views save a filter, grouping, sort and column set against **one shared list-query shape** — which the six existing list surfaces do not have yet, and which is the real work here.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Router/Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-10-custom-fields-views-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1 and 2.** Project 0's inventory decision on the Filters page and `settings_preset` (see Task 0), `clients`/`engagements` (P1).
- **Values are `jsonb` on the entity, keyed by definition id, GIN-indexed.** Type is enforced by `setValue` against the definition — the column no longer does it, so the validation tests are the only thing standing between this and a bag of anything.
- **Unfilled is absent, never zero or empty.** Project 6's rule again: a "Budget code" nobody filled must not read as `0`.
- **A view never changes what a user may see.** Scoping is the query's job. A view that filtered rows for safety is a permission model built by accident — asserted by test.
- **Six field types. Not seven.** No formula, no rollup, no relation. Each turns a schema question into a support question.
- **Custom fields attach to task, project, client, engagement only.** Not time entries — a data-entry tax paid by the person with the least time. Not invoice lines.
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## Task 0: Read the inventory on filters — **blocker**

There is a Filters settings page, and `settings_preset` has a Drizzle definition with **no table behind it**. What both are for is Project 0's inventory to record.

- [ ] **Step 1: Read the decision**

```bash
cd "$(git rev-parse --show-toplevel)"
grep -n "settings_preset\|filters" docs/LIVE_SURFACE_INVENTORY.md
```

| Inventory says | This project does |
|---|---|
| **keep** | Saved views extend it; read its shape first. |
| **rework** | This project is the rework. Say so in the migration. |
| **cut** | Build fresh; the migration notes what it replaces. |
| **not recorded** | **Stop.** Resolve it in Project 0 first. |

- [ ] **Step 2: Record the branch taken** at the top of this plan.

---

## Task 1: One list-query shape — **the actual project**

The feature is small. Making six list surfaces — tasks, all-tasks, projects, clients, invoices, time — share one query shape is not. **Doing this first is what stops the refactor being discovered halfway.**

**Files:**
- Create: `apps/api/src/lib/list-query.ts`
- Test: `apps/api/src/lib/__tests__/list-query.integration.test.ts`

**Interfaces:**
- Produces: `buildListQuery({ entity, scope, filters, sort, group, page }): { rows; total }`

- [ ] **Step 1: Survey what the six do today**

```bash
cd apps/api && grep -rln "\.from(\(taskTable\|projectTable\|clientTable\|invoiceTable\|timeEntryTable\)" src --include=*.ts | grep -v test
```

Read each. Record, in a comment at the top of `list-query.ts`, **which surfaces this replaces and which it does not yet** — a half-migrated listing layer nobody documented is worse than two.

- [ ] **Step 2: Write the failing test**

```typescript
it("applies scope before anything else", () => {
  // Scoping is not a filter and must not be
  // expressible as one. A view cannot widen it.
  const q = buildListQuery({ entity: "task", scope: { workspaceId }, filters: [] });
  expect(sqlOf(q)).toMatch(/workspace_id/);
});

it("cannot be widened by a filter", async () => {
  const rows = await buildListQuery({
    entity: "client",
    scope: { workspaceId },
    filters: [{ field: "workspaceId", op: "eq", value: otherWorkspaceId }],
  });
  expect(rows).toEqual([]);
});

it("filters, sorts and pages consistently across entities", async () => { /* four entities, same shape */ });

it("returns a total that survives paging", async () => { /* ... */ });
```

- [ ] **Step 3–4: Implement, migrate the six surfaces, commit**

Migrate them **one per commit**, each with its existing tests still green. A surface that cannot move keeps its query and is named in the comment from Step 1.

---

## Task 2: Field definitions and typed values

**Files:**
- Create: `apps/api/drizzle/manual/<next>_custom_fields.sql`, `apps/api/src/custom-fields/*`
- Test: `apps/api/src/custom-fields/__tests__/custom-fields.integration.test.ts`

**Interfaces:**
- Produces: `custom_field_defs`; `entity.custom_fields` (jsonb, GIN); `GET|POST /api/custom-fields`, `PATCH /api/custom-fields/:id`, `setValue({ defId, entityId, value })`

- [ ] **Step 1: Write the failing test**

```typescript
it("defines a field of each type on each entity", async () => {
  for (const type of ["text", "number", "date", "select", "checkbox", "url"]) {
    for (const entity of ["task", "project", "client", "engagement"]) {
      await expect(createFieldDef({ workspaceId, entity, type, name: `${entity}-${type}` }))
        .resolves.toBeDefined();
    }
  }
});

it("refuses a seventh type", async () => {
  // The line is formulas and relations. Holding it is
  // what stops this becoming a database product with
  // an invoicing feature.
  await expect(createFieldDef({ workspaceId, entity: "task", type: "formula", name: "x" }))
    .rejects.toThrow();
});

it("refuses to attach to a time entry", async () => {
  await expect(createFieldDef({ workspaceId, entity: "time_entry", type: "text", name: "x" }))
    .rejects.toThrow();
});

it("stores a value under its definition id", async () => {
  await setValue({ defId: numberDefId, entityId: taskId, value: 42 });
  const [task] = await db.select().from(taskTable).where(eq(taskTable.id, taskId));
  expect(task.customFields[numberDefId]).toBe(42);
});

it("keeps the value's JSON type", async () => {
  // A number stored as "42" cannot be sorted or
  // compared without casting every row. The service
  // is the only thing enforcing this now that the
  // column no longer does.
  const [task] = await db.select().from(taskTable).where(eq(taskTable.id, taskId));
  expect(typeof task.customFields[numberDefId]).toBe("number");
});

it("validates against the definition", async () => {
  await expect(setValue({ defId: numberDefId, entityId: taskId, value: "banana" })).rejects.toThrow();
  await expect(setValue({ defId: selectDefId, entityId: taskId, value: "not-an-option" })).rejects.toThrow();
  await expect(setValue({ defId: urlDefId, entityId: taskId, value: "not a url" })).rejects.toThrow();
});

it("reads an unfilled field as absent, not as zero", async () => {
  // The rule from Project 6. A Budget code nobody
  // filled must not read as 0. In jsonb that means
  // the KEY IS ABSENT - never null, never 0.
  const values = await valuesFor(taskId);
  expect(values[unfilledNumberDefId]).toBeUndefined();

  const [task] = await db.select().from(taskTable).where(eq(taskTable.id, taskId));
  expect(unfilledNumberDefId in task.customFields).toBe(false);
});

it("removes the key when a value is cleared", async () => {
  // Not set to null. Absent and null would then mean
  // the same thing in two ways, and one of them
  // would eventually be read as a value.
  await setValue({ defId: numberDefId, entityId: taskId, value: null });
  const [task] = await db.select().from(taskTable).where(eq(taskTable.id, taskId));
  expect(numberDefId in task.customFields).toBe(false);
});

it("archives a definition and keeps its values", async () => {
  // A field removed by mistake would otherwise take
  // a year of data with it. The jsonb key is
  // untouched; only the definition is archived.
  await archiveFieldDef(defId);
  const [task] = await db.select().from(taskTable).where(eq(taskTable.id, taskId));
  expect(defId in task.customFields).toBe(true);
});

it("takes a task's values with it when the task is deleted", async () => {
  // Free, now that values live on the entity. The
  // EAV draft needed an orphan sweep for this.
  await deleteTask(taskId);
  expect(await db.select().from(taskTable).where(eq(taskTable.id, taskId))).toEqual([]);
});

it("keeps a removed select option readable on rows that hold it", async () => {
  await removeSelectOption(selectDefId, "Phase 1");
  const values = await valuesFor(taskId);
  expect(values[selectDefId]).toEqual({ value: "Phase 1", removed: true });
});

it("is scoped to the workspace", async () => { /* real Postgres */ });
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0013_custom_fields.sql
--
-- Typed by column, never a jsonb bag: filtering,
-- sorting and validating a JSON blob is how custom
-- fields become the slowest screen in a product.
--
-- Six types, and the list is closed. Formula, rollup
-- and relation are each a step toward a database
-- product, and each turns a schema question into a
-- support question.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS custom_field_defs (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- task | project | client | engagement. Deliberately
  -- not time_entry: a custom field there is a
  -- data-entry tax paid by the person with the least
  -- time.
  entity      text NOT NULL,
  -- text | number | date | select | checkbox | url
  type        text NOT NULL,
  name        text NOT NULL,
  description  text,
  -- Ordered, for select.
  options     jsonb,
  position    integer NOT NULL DEFAULT 0,
  -- Archived, never deleted: values outlive the
  -- definition on purpose.
  is_archived  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_custom_field_name
  ON custom_field_defs (workspace_id, entity, lower(name))
  WHERE is_archived = false;

-- Values live on the entity, as one GIN-indexed
-- jsonb column keyed by definition id.
--
-- This replaces an EAV design (a value row per
-- entity per field) that the first draft of this
-- plan specified. The prevailing guidance is to
-- escape EAV, land on JSONB, index with GIN, and
-- extract a field to a typed column only once it is
-- provably hot. Bare JSONB is fine below roughly
-- 100,000 rows; the benchmark that scares people
-- (160x slower, 6x larger) is measured at a million.
--
-- An agency has thousands of tasks. EAV's costs, by
-- contrast, are immediate at any scale: a list of 50
-- tasks with 3 custom fields is 150 value rows to
-- join or pivot on the most-used screen, plus a row
-- insert per field on every write.
--
-- Escape hatch, recorded rather than discovered: if
-- one field becomes hot, extract it to a typed
-- column. custom_field_defs already knows its type.

ALTER TABLE tasks       ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE projects    ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE clients     ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE engagements ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_tasks_custom_fields       ON tasks       USING gin (custom_fields);
CREATE INDEX IF NOT EXISTS idx_projects_custom_fields    ON projects    USING gin (custom_fields);
CREATE INDEX IF NOT EXISTS idx_clients_custom_fields     ON clients     USING gin (custom_fields);
CREATE INDEX IF NOT EXISTS idx_engagements_custom_fields ON engagements USING gin (custom_fields);
```

> **A value on the entity has no orphan problem**, which the EAV draft did have: it needed an `entity_id` with no possible foreign key, pointing at one of four tables, plus a periodic orphan sweep. Deleting a task now takes its values with it, for free.
>
> **The cost moved rather than vanishing:** type is enforced in the service, not by the column. Every write goes through `setValue`, which validates against the definition — and the tests below are the only thing standing between that and a `jsonb` bag of anything.

- [ ] **Step 4: Run, implement, commit**

---

## Task 3: Filter and sort on custom fields

**Files:**
- Modify: `apps/api/src/lib/list-query.ts`
- Test: `apps/api/src/lib/__tests__/list-query-custom-fields.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("filters on a custom field value", async () => {
  const rows = await buildListQuery({
    entity: "task", scope: { workspaceId },
    filters: [{ customFieldId: budgetCodeDefId, op: "eq", value: "AC-2026" }],
  });
  expect(rows.map((r) => r.id)).toEqual([taskId]);
});

it("sorts on a custom field, with unfilled rows last", async () => {
  // Absent is not zero and not empty string: it
  // sorts as unknown, at the end, in both directions.
  const asc = await buildListQuery({ entity: "task", scope, sort: { customFieldId: numberDefId, dir: "asc" } });
  expect(asc.at(-1).id).toBe(taskWithNoValue);

  const desc = await buildListQuery({ entity: "task", scope, sort: { customFieldId: numberDefId, dir: "desc" } });
  expect(desc.at(-1).id).toBe(taskWithNoValue);
});

it("filters on absence explicitly", async () => {
  const rows = await buildListQuery({
    entity: "task", scope, filters: [{ customFieldId: numberDefId, op: "is_empty" }],
  });
  expect(rows.map((r) => r.id)).toEqual([taskWithNoValue]);
});

it("still cannot be widened past the scope", async () => { /* the rule again */ });

it("ignores a custom field belonging to another workspace", async () => { /* 400 or empty, never leak */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

## Task 4: Saved views

**Files:**
- Create: `apps/api/drizzle/manual/<next>_saved_views.sql`, `apps/api/src/saved-views/*`
- Test: `apps/api/src/saved-views/__tests__/saved-views.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("saves filter, grouping, sort and columns", async () => { /* ... */ });

it("is private by default and shareable deliberately", async () => {
  const v = await createView({ workspaceId, entity: "task", name: "My week", definition });
  expect(v.isShared).toBe(false);
});

it("shows a shared view to colleagues and a private one to nobody else", async () => {
  const mine = await listViews({ workspaceId }, otherMemberSession);
  expect(mine.map((v) => v.id)).toContain(sharedViewId);
  expect(mine.map((v) => v.id)).not.toContain(privateViewId);
});

it("NEVER changes what rows a user may see", async () => {
  // The rule this project must not break. A view that
  // filtered rows for safety would be a permission
  // model built by accident.
  const withView = await runView(viewId, memberSession);
  const without = await buildListQuery({ entity: "task", scope: scopeFor(memberSession), filters: [] });

  for (const row of withView.rows) {
    expect(without.rows.map((r) => r.id)).toContain(row.id);
  }
});

it("refuses to run another workspace's view", async () => { /* 404 */ });

it("survives a custom field being archived", async () => {
  // A view filtering on an archived field must
  // degrade to a warning, never to an error page or
  // to silently ignoring the filter.
  await archiveFieldDef(defId);
  const r = await runView(viewFilteringOnIt);
  expect(r.warnings).toContainEqual(expect.objectContaining({ reason: "field_archived" }));
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

## Task 5: Web — fields, values and views

**Files:**
- Create: `routes/dashboard/settings/custom-fields.tsx`, `components/custom-fields/*`, `components/views/*`

- [ ] **Step 1: Write the failing test**

```typescript
it("renders each type with its own control", () => { /* six */ });

it("shows an unfilled field as empty, never as 0", () => {
  render(<CustomFieldValue def={numberDef} value={undefined} />, { wrapper });
  expect(screen.queryByText("0")).not.toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
});

it("shows a removed select option as its old value", () => {
  render(<CustomFieldValue def={selectDef} value={{ value: "Phase 1", removed: true }} />, { wrapper });
  expect(screen.getByText("Phase 1")).toBeInTheDocument();
});

it("warns before archiving a field, and says values are kept", async () => {
  await userEvent.click(screen.getByRole("button", { name: /archive/i }));
  expect(screen.getByText(/existing values are kept/i)).toBeInTheDocument();
});

it("puts the view in the URL", async () => {
  await selectView("Monday list");
  expect(window.location.search).toContain("view=");
});

it("says a shared view is visible to the workspace", async () => {
  await userEvent.click(screen.getByRole("checkbox", { name: /share/i }));
  expect(screen.getByText(/everyone in this workspace/i)).toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

## Task 6: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. Define one field of each of the six types on tasks.
2. Fill some; leave others. **Unfilled shows as — , never 0.**
3. Filter on a custom field; sort on it — unfilled rows sit last both ways.
4. Save a view, share it, paste its URL to a colleague; they see the same list.
5. Archive a field a view filters on — **the view warns and still runs.**
6. As a member with narrower access, open a shared view. **It shows fewer rows, and no row you could not otherwise see.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. Six field types, four entities, values as GIN-indexed `jsonb` on the entity, type enforced by the service.
2. Unfilled reads as absent everywhere — API and UI.
3. Archiving a definition keeps its values; a removed select option stays readable.
4. Lists filter and sort on custom fields, and scope cannot be widened.
5. Views save filter, grouping, sort and columns; are private by default; have URLs.
6. **No view changes what any user may see**, asserted by test.
7. The six list surfaces share one query shape, or the exceptions are named in `list-query.ts`.
