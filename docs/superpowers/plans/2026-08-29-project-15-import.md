# Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let someone bring two years of clients, projects and time entries out of Harvest, Toggl or a spreadsheet — and undo the whole thing in one action if it went wrong.

**Architecture:** CSV with column mapping, not per-source integrations. Four stages — upload, map, dry-run, commit — and nothing is written until the last. Every created row carries a batch id so an import is reversible as a unit, and **everything goes through the service layer**, never straight to SQL, so the invariants Projects 1–3 established are not bypassed by the one path that arrives at volume.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-15-import-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 1 and 2.** `clients`, `engagements`, `projects` (P1), `time_entries` with billing columns (P2).
- **Import goes through the service layer, never straight to SQL.** Every guard Projects 1–3 added — required project, billable defaults, stamped rates, currency freeze — is reached at volume by a path that did not exist when they were written. A bulk `INSERT` bypassing them makes import the hole under every rule in the program.
- **Nothing is written before the user confirms.** Upload, map and dry-run are all read-only.
- **Every created row carries the batch id**, and one action undoes the batch.
- **Guess nothing silently.** Ambiguous dates, durations, rates and currencies are asked about once, or the row is skipped with a reason. **An absent rate stays absent** — a guessed one produces an invoice someone sends.
- **Re-running the same file changes nothing.** Idempotency by source row identity.
- **Money is integer minor units. Time is seconds.** Reuse `apps/api/src/lib/money.ts`. Nothing converts a currency (D8/D32).
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `apps/api/drizzle/manual/<next>_import_batches.sql` | Batch, and `import_batch_id` on four tables |
| `apps/api/src/import/lib/parse-csv.ts` | Rows out of bytes |
| `apps/api/src/import/lib/coerce.ts` | **Dates, durations, money — the ambiguity** |
| `apps/api/src/import/lib/plan-import.ts` | The dry run |
| `apps/api/src/import/lib/apply-import.ts` | Commit, through services |
| `apps/api/src/import/controllers/{upload,preview,commit,undo}-import.ts` | |

**Created — Web**

| File | Responsibility |
|---|---|
| `routes/dashboard/settings/import.tsx` | The wizard |
| `components/import/{column-mapper,import-preview,import-progress}.tsx` | |

---

### Task 1: Batches, and the undo they exist for

**Files:**
- Create: `apps/api/drizzle/manual/<next>_import_batches.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/import-batches.integration.test.ts`

**Interfaces:**
- Produces: `import_batches`; `import_batch_id` on `clients`, `projects`, `tasks`, `time_entries`

- [ ] **Step 1: Write the failing test**

```typescript
it("tags every row an import created", async () => {
  const batch = await createBatch({ workspaceId, source: "harvest" });
  const client = await importClient({ batchId: batch.id, name: "ACME" });
  expect(client.importBatchId).toBe(batch.id);
});

it("leaves hand-created rows untagged", async () => {
  // The undo must never reach something a person made.
  const client = await createClient({ workspaceId, name: "Typed by hand", currency: "GHS" });
  expect(client.importBatchId).toBeNull();
});

it("undoes a batch and nothing else", async () => {
  const before = await countClients(workspaceId);
  const batch = await runImport(fixture);
  await undoBatch(batch.id);
  expect(await countClients(workspaceId)).toBe(before);
});

it("refuses to undo a batch whose rows have been used", async () => {
  // An imported time entry that has since been
  // invoiced cannot vanish - the invoice would
  // reference nothing. Refuse and say which.
  const batch = await runImport(fixture);
  await issueInvoice(draftCoveringImportedTime);
  await expect(undoBatch(batch.id)).rejects.toThrow(/invoiced/i);
});

it("records what a batch did", async () => {
  const batch = await runImport(fixture);
  expect(batch.counts).toMatchObject({ clients: 6, projects: 14, timeEntries: 1842 });
});
```

> The fourth test is the one that matters most, and it is the reason undo is not a plain cascade: **an import's rows stop being disposable the moment money references them.**

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0018_import_batches.sql
--
-- An import is reversible AS A UNIT. Two thousand
-- rows that turn out wrong at row 1,700 must not
-- leave someone hand-deleting.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS import_batches (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- harvest | toggl | clockify | csv
  source        text NOT NULL,
  file_name     text,
  -- The mapping the user chose, kept so a support
  -- conversation can reconstruct what happened.
  mapping       jsonb NOT NULL DEFAULT '{}'::jsonb,
  counts        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- planned | committed | undone
  status        text NOT NULL DEFAULT 'planned',
  created_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  committed_at  timestamptz,
  undone_at     timestamptz
);

-- NULL means a person made this row by hand, and the
-- undo must never reach it.
ALTER TABLE clients      ADD COLUMN IF NOT EXISTS import_batch_id text REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE projects     ADD COLUMN IF NOT EXISTS import_batch_id text REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE tasks        ADD COLUMN IF NOT EXISTS import_batch_id text REFERENCES import_batches(id) ON DELETE SET NULL;
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS import_batch_id text REFERENCES import_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_clients_batch      ON clients (import_batch_id)      WHERE import_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_projects_batch     ON projects (import_batch_id)     WHERE import_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_batch        ON tasks (import_batch_id)        WHERE import_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_time_entries_batch ON time_entries (import_batch_id) WHERE import_batch_id IS NOT NULL;

-- Idempotency by source row identity: re-running the
-- same file changes nothing.
CREATE TABLE IF NOT EXISTS import_row_keys (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- A hash of the source row's identifying fields.
  row_key      text NOT NULL,
  batch_id     text NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, row_key)
);
```

- [ ] **Step 4: Apply, run, commit**

---

### Task 2: Coercion — where every real problem lives

**Files:**
- Create: `apps/api/src/import/lib/coerce.ts`
- Test: `apps/api/src/import/lib/__tests__/coerce.test.ts`

**Interfaces:**
- Produces: `coerceDuration(raw): number | null`, `coerceDate(raw, format): Date | null`, `coerceMoney(raw): number | null`, `detectDateFormat(samples): "dmy" | "mdy" | "iso" | "ambiguous"`

- [ ] **Step 1: Write the failing test**

```typescript
describe("durations — all three appear in real exports", () => {
  it("reads 1:30 as ninety minutes", () => {
    expect(coerceDuration("1:30")).toBe(5400);
  });

  it("reads 1.5 as ninety minutes", () => {
    expect(coerceDuration("1.5")).toBe(5400);
  });

  it("reads 90m and 1h30m", () => {
    expect(coerceDuration("90m")).toBe(5400);
    expect(coerceDuration("1h30m")).toBe(5400);
  });

  it("returns null rather than guessing on nonsense", () => {
    for (const bad of ["", "lunch", "-1", "1:75"]) {
      expect(coerceDuration(bad)).toBeNull();
    }
  });
});

describe("dates — the one that silently corrupts", () => {
  it("detects an unambiguous day-first column", () => {
    // A 13 or higher in the first position settles it.
    expect(detectDateFormat(["13/04/2026", "01/05/2026"])).toBe("dmy");
  });

  it("detects month-first the same way", () => {
    expect(detectDateFormat(["04/13/2026", "05/01/2026"])).toBe("mdy");
  });

  it("reports ambiguous rather than picking", () => {
    // 03/04/2026 is two different days. Choosing one
    // silently moves someone's work by a month.
    expect(detectDateFormat(["03/04/2026", "01/02/2026"])).toBe("ambiguous");
  });

  it("reads ISO without asking", () => {
    expect(detectDateFormat(["2026-03-04"])).toBe("iso");
  });
});

describe("money", () => {
  it("parses to minor units without touching a float", () => {
    expect(coerceMoney("125.00")).toBe(12500);
    expect(coerceMoney("0.29")).toBe(29);
  });

  it("strips grouping and a leading symbol", () => {
    expect(coerceMoney("$1,250.00")).toBe(125000);
    expect(coerceMoney("₵1,250.00")).toBe(125000);
  });

  it("returns null for an empty rate rather than zero", () => {
    // An absent rate stays absent. A guessed one
    // produces an invoice someone sends.
    expect(coerceMoney("")).toBeNull();
  });
});
```

- [ ] **Step 2–4: Run, implement, commit**

Pure functions. No database, no clock, no locale guessing from the server's own settings.

---

### Task 3: The dry run

**Files:**
- Create: `apps/api/src/import/lib/plan-import.ts`
- Test: `apps/api/src/import/lib/__tests__/plan-import.integration.test.ts`

**Interfaces:**
- Produces: `planImport({ rows, mapping, workspaceId }): { creates: {...}; links: {...}; skips: { row: number; reason: string }[] }`

- [ ] **Step 1: Write the failing test**

```typescript
it("writes nothing", async () => {
  // The whole point of a dry run.
  const before = await snapshotCounts(workspaceId);
  await planImport({ rows, mapping, workspaceId });
  expect(await snapshotCounts(workspaceId)).toEqual(before);
});

it("reports every skipped row with a reason", async () => {
  // A skipped row nobody can see is a row someone
  // assumes was imported.
  const plan = await planImport({ rows: withProblems, mapping, workspaceId });
  expect(plan.skips).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ row: 17, reason: expect.stringMatching(/duration/i) }),
      expect.objectContaining({ row: 42, reason: expect.stringMatching(/unknown person/i) }),
    ]),
  );
});

it("offers to link a client that already exists rather than merging", async () => {
  await createClient({ workspaceId, name: "ACME Ltd", currency: "GHS" });
  const plan = await planImport({ rows: [{ client: "ACME Ltd" }], mapping, workspaceId });
  expect(plan.links.clients).toHaveLength(1);
  expect(plan.creates.clients).toHaveLength(0);
});

it("skips a person who does not exist here, and never invents one", async () => {
  const plan = await planImport({ rows: [{ user: "stranger@elsewhere.com" }], mapping, workspaceId });
  expect(plan.creates.users).toBeUndefined();
  expect(plan.skips[0].reason).toMatch(/unknown person/i);
});

it("reports rows already imported by a previous run", async () => {
  await commitImport(plan);
  const second = await planImport({ rows, mapping, workspaceId });
  expect(second.creates.timeEntries).toHaveLength(0);
  expect(second.skips.every((s) => /already imported/i.test(s.reason))).toBe(true);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: Commit, through the services

**Files:**
- Create: `apps/api/src/import/lib/apply-import.ts`, `controllers/*`, `index.ts`
- Test: `apps/api/src/import/__tests__/apply.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates through the service layer, not raw SQL", async () => {
  // Every guard Projects 1-3 added is reached here at
  // volume by a path that did not exist when they
  // were written. A bulk INSERT past them makes
  // import the hole under every rule in the program.
  const spy = vi.spyOn(timeEntryService, "create");
  await commitImport(plan);
  expect(spy).toHaveBeenCalled();
});

it("honours billable defaults from the engagement", async () => {
  // An imported entry on an internal project is not
  // billable, whatever the CSV said.
  await commitImport(planWithInternalProject);
  expect((await importedEntries())[0].isBillable).toBe(false);
});

it("leaves an absent rate absent", async () => {
  await commitImport(planWithNoRates);
  expect((await importedEntries())[0].billRate).toBeNull();
});

it("is atomic per batch", async () => {
  vi.spyOn(timeEntryService, "create").mockRejectedValueOnce(new Error("boom"));
  await expect(commitImport(plan)).rejects.toThrow();

  // A partial import is worse than a failed one.
  expect(await countClients(workspaceId)).toBe(0);
  expect(await countTimeEntries(workspaceId)).toBe(0);
});

it("reports progress for a long run", async () => {
  const seen: number[] = [];
  await commitImport(largePlan, { onProgress: (n) => seen.push(n) });
  expect(seen.length).toBeGreaterThan(1);
});

it("refuses import to a member", async () => { /* 403 */ });

it("refuses import to a client role entirely", async () => { /* 403|404 */ });
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 5: The wizard

**Files:**
- Create: `routes/dashboard/settings/import.tsx`, `components/import/*`

- [ ] **Step 1: Write the failing test**

```typescript
it("guesses a mapping from common headers", async () => {
  // Harvest, Toggl and Clockify exports. The
  // friction people report is matching headers by
  // hand.
  render(<ColumnMapper headers={togglHeaders} />, { wrapper });
  expect(screen.getByLabelText(/duration/i)).toHaveValue("Duration");
});

it("asks about an ambiguous date format, once", async () => {
  render(<ColumnMapper sample={["03/04/2026"]} />, { wrapper });
  expect(screen.getByText(/is 03\/04\/2026 the 3rd of April or the 4th of March/i)).toBeInTheDocument();
});

it("lists skipped rows rather than counting them", async () => {
  render(<ImportPreview plan={planWith23Skips} />, { wrapper });
  expect(screen.getAllByTestId("skipped-row")).toHaveLength(23);
});

it("writes nothing until the last step", async () => {
  render(<ImportWizard />, { wrapper });
  await stepThroughTo("preview");
  expect(mockFetch).not.toHaveBeenCalledWith(
    expect.stringContaining("/commit"), expect.anything(),
  );
});

it("shows a count, not a spinner, on a long import", async () => {
  render(<ImportProgress done={640} total={1842} />, { wrapper });
  expect(screen.getByText(/640 of 1,842/)).toBeInTheDocument();
});

it("offers undo where the doubt happens", async () => {
  // Immediately after, not buried in settings.
  render(<ImportResult batch={committed} />, { wrapper });
  expect(screen.getByRole("button", { name: /undo this import/i })).toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it with a real export**

Export from a real Toggl or Harvest trial account — **not a hand-written fixture**, which will be too clean to find anything.

1. Upload. The mapping is mostly guessed.
2. An ambiguous date column asks once, and says which reading it used.
3. Preview: counts, and **every skipped row listed with a reason**.
4. Confirm. Progress counts up.
5. Spot-check: durations correct, rates preserved, absent rates still absent, nothing on an internal project marked billable.
6. **Undo.** Everything the import made is gone; anything typed by hand is untouched.
7. Re-import the same file — nothing duplicates.
8. Import, invoice some of the imported time, then try to undo — **refused, naming the invoice.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. A real Harvest/Toggl/Clockify export imports clients, projects and time entries.
2. Nothing is written before the final confirmation.
3. Every skipped row is listed with a reason.
4. Ambiguous dates, durations and money are asked about, never guessed.
5. An import undoes as a unit, touches nothing hand-made, and is refused once its rows have been invoiced.
6. Re-running the same file changes nothing.
7. **Everything goes through the service layer**, so no invariant is bypassed at volume.
