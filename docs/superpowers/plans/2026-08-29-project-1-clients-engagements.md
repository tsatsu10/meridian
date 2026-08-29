# Clients & Engagements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Meridian the commercial anchor it has never had — a client, an engagement carrying the contract terms, and a project that belongs to one — so that Projects 2 and 3 can answer what an hour is worth, whether it can still be billed, and who to invoice.

**Architecture:** Three new workspace-scoped tables (`clients`, `client_contacts`, `engagements`) plus a nullable `engagement_id` on `projects`. A new `task-comments`-style module per entity following the existing `label/` shape (`controllers/` + `index.ts`). Money is stored in integer minor units and time in seconds throughout. Type-specific engagement validation lives at the service boundary, not in schema constraints.

**Tech Stack:** Hono + Drizzle ORM + PostgreSQL (API), React + TanStack Router/Query + Tailwind/shadcn (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-1-clients-engagements-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

Every task's requirements implicitly include this section.

- **Money is integer minor units. Time is seconds.** No floats anywhere in a money path — not in a column, not in a DTO, not in a test fixture. (D14)
- **The company is a `client`, the person is a `contact`, the RBAC role is written `client` role** — never bare "client" where both could be meant. This applies to identifiers, copy, and comments.
- **Archive, never delete.** No delete endpoint is written for clients or engagements — not a guarded one, none. Invoices will reference these rows permanently.
- **Every list and read is workspace-scoped in the `WHERE` clause**, never filtered after the fact. Follow `middlewares/rbac.ts` `checkWorkspacePermission`.
- **Permission keys are not type-checked.** `PermissionAction` is `type PermissionAction = string` (`types/rbac.ts:20`), so a misspelled key compiles cleanly. Every gate added here needs a test that exercises it.
- **Real Postgres for every scoping, uniqueness and guard test.** The shared mock at `apps/api/tests/helpers/test-database.ts` does `where: vi.fn().mockReturnThis()` and discards predicates — a mocked scoping test passes while leaking. Name these `*.integration.test.ts`.
- **A skipped integration test is a failed one.** Gate with the
  repo's existing helper, not `process.env.DATABASE_URL ? describe :
  describe.skip` — `tests/setup.ts` pins `DATABASE_URL` to a
  `meridian_test` database that may not exist, so the naive gate
  reports five green-looking skips and proves nothing. Copy the
  `connect()` helper from
  `middlewares/__tests__/custom-permission-override.integration.test.ts`
  (try the pinned DB, fall back to `.env`, then
  `describe.skipIf(!dbAvailable)`), and confirm the run says *failed*,
  never *skipped*, before implementing.
- **Web tests mock fetch the repo's way**, not with MSW (installed, unused, no `setupServer`). Follow `components/auth/__tests__/email-verification-banner.test.tsx`: `global.fetch = vi.fn()`, then `const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>`.
- **Every web `fetch` passes `credentials: "include"`.** Omitting it produces 401s that appear only in production.
- **User-facing errors go through `userMessage(error, "action")`** from `@/lib/user-message`. Never hand-write "Failed to X".
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`.
- **Typecheck:** API `cd apps/api && npm run typecheck`. Web **must** use `npx tsc -p tsconfig.app.json --noEmit` — a bare `tsc --noEmit` in `apps/web` checks zero files.
- **Schema changes: write explicit DDL, do not use `db:push` for new
  tables.** `push` requires a TTY, and on a create-tables diff it
  reaches `tablesResolver` and asks whether the new table is a
  **rename** of an existing one — a wrong answer there renames a live
  table instead of creating a new one. Put both additive and
  destructive DDL in `apps/api/drizzle/manual/NNNN_*.sql`, apply with
  `npm run db:migrate:manual`, and keep every statement idempotent
  (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`). Keep the
  Drizzle definition in `schema.ts` in step with the SQL by hand; they
  are two expressions of one shape and `typecheck` will not catch a
  drift between them.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.** Do not batch.

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `apps/api/src/lib/money.ts` | Minor-unit money and seconds→hours helpers |
| `apps/api/src/clients/index.ts` | Client routes |
| `apps/api/src/clients/controllers/{create,list,get,update,archive}-client.ts` | One operation each |
| `apps/api/src/clients/controllers/{add,update,remove}-contact.ts` | Contacts |
| `apps/api/src/clients/lib/currency-guard.ts` | Refuses a currency change after first invoice |
| `apps/api/src/engagements/index.ts` | Engagement routes |
| `apps/api/src/engagements/controllers/{create,list,get,update,archive}-engagement.ts` | One operation each |
| `apps/api/src/engagements/lib/validate-engagement.ts` | Type-specific rules |

**Created — Web** (all under `apps/web/src/`)

| File | Responsibility |
|---|---|
| `lib/money.ts` | Formatting minor units per client currency |
| `fetchers/clients/*.ts`, `fetchers/engagements/*.ts` | Network calls |
| `hooks/queries/clients/*.ts`, `hooks/mutations/clients/*.ts` | React Query |
| `routes/dashboard/clients.tsx` | Clients list |
| `routes/dashboard/clients.$clientId.tsx` | Client detail |
| `components/clients/client-form.tsx` | Create/edit client |
| `components/clients/contact-list.tsx` | Contacts |
| `components/engagements/engagement-form.tsx` | **Type-first** engagement form |
| `components/engagements/engagement-picker.tsx` | Used by the project form |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/database/schema.ts` | +3 tables, +`engagement_id` |
| `apps/api/src/constants/rbac.ts` | +2 permission keys |
| `apps/api/src/index.ts` | Mount 2 routers |
| `apps/api/src/project/controllers/{create,update}-project.ts` | Accept `engagementId` |
| `apps/web/src/lib/permissions/backend-matrix.generated.ts` | Regenerate |
| `apps/web/src/components/navigation/unified-navigation-config.tsx` | +Clients nav item |

---

# Phase A — Schema and permissions

---

### Task 1: Money and time helpers

Written first because every later task's fixtures use them, and because "integer minor units" is a rule that decays the moment someone writes `19.99` in a test.

**Files:**
- Create: `apps/api/src/lib/money.ts`
- Test: `apps/api/src/lib/__tests__/money.test.ts`

**Interfaces:**
- Produces:
  - `type MinorUnits = number` (branded), `toMinorUnits(major: string): MinorUnits`, `formatMinorUnits(m: MinorUnits, currency: string): string`
  - `secondsToBillableHours(seconds: number): number`, `roundUpSeconds(seconds: number, incrementMinutes: number): number`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from "vitest";
import { toMinorUnits, roundUpSeconds, secondsToBillableHours } from "../money";

describe("toMinorUnits", () => {
  it("parses a decimal string exactly", () => {
    expect(toMinorUnits("19.99")).toBe(1999);
    expect(toMinorUnits("100")).toBe(10000);
    expect(toMinorUnits("0.01")).toBe(1);
  });

  it("does not lose a cent to float arithmetic", () => {
    // parseFloat("0.29") * 100 === 28.999999999999996, which
    // truncates to 28. Parsing the string rather than
    // multiplying is the whole point of this module.
    expect(toMinorUnits("0.29")).toBe(29);
    expect(toMinorUnits("8.29")).toBe(829);
    expect(toMinorUnits("1.10")).toBe(110);
  });

  it("rejects more than two decimal places", () => {
    expect(() => toMinorUnits("1.234")).toThrow(/two decimal/i);
  });

  it("rejects a non-numeric string", () => {
    expect(() => toMinorUnits("ten")).toThrow();
    expect(() => toMinorUnits("")).toThrow();
  });
});

describe("roundUpSeconds", () => {
  it("returns the input unchanged when the increment is 0", () => {
    expect(roundUpSeconds(247, 0)).toBe(247);
  });

  it("rounds up to the next increment", () => {
    expect(roundUpSeconds(1, 15)).toBe(900);
    expect(roundUpSeconds(900, 15)).toBe(900);
    expect(roundUpSeconds(901, 15)).toBe(1800);
  });

  it("leaves zero at zero", () => {
    // An empty invoice line must not become 15 minutes.
    expect(roundUpSeconds(0, 15)).toBe(0);
  });
});

describe("secondsToBillableHours", () => {
  it("converts to hours at two decimal places", () => {
    expect(secondsToBillableHours(3600)).toBe(1);
    expect(secondsToBillableHours(5400)).toBe(1.5);
    expect(secondsToBillableHours(900)).toBe(0.25);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/lib/__tests__/money.test.ts`
Expected: **FAIL** — module not found.

- [ ] **Step 3: Implement**

```typescript
/**
 * Money is stored and moved as integer minor units (cents). Never as a
 * float, and never as a float even briefly: `parseFloat("1.005") * 100`
 * is 100.49999999999999, so multiplying a parsed decimal loses a cent
 * on values a user typed themselves.
 *
 * Time is stored as seconds (see the program spec, D14).
 */
export type MinorUnits = number;

export function toMinorUnits(major: string): MinorUnits {
  const trimmed = major.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    if (/^-?\d+\.\d{3,}$/.test(trimmed)) {
      throw new Error("Amounts cannot have more than two decimal places.");
    }
    throw new Error(`Not a valid amount: "${major}"`);
  }
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return sign === "-" ? -cents : cents;
}

export function formatMinorUnits(m: MinorUnits, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(m / 100);
}

/**
 * Rounds a duration up to the next whole increment. `incrementMinutes`
 * of 0 means no rounding. Zero stays zero: an empty invoice line must
 * not become fifteen minutes.
 */
export function roundUpSeconds(seconds: number, incrementMinutes: number): number {
  if (incrementMinutes <= 0 || seconds <= 0) return seconds;
  const step = incrementMinutes * 60;
  return Math.ceil(seconds / step) * step;
}

export function secondsToBillableHours(seconds: number): number {
  return Math.round((seconds / 3600) * 100) / 100;
}
```

- [ ] **Step 4: Run the test**

Run: `cd apps/api && npx vitest run src/lib/__tests__/money.test.ts`
Expected: **PASS**, 11 assertions.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(api): money in minor units and second-based time helpers

Parses decimal strings rather than multiplying floats: 1.005 * 100 is
100.49999999999999, which loses a cent on a value a user typed."
```

---

### Task 2: The three tables

**Files:**
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/clients-schema.integration.test.ts`

**Interfaces:**
- Produces: `clientTable`, `clientContactTable`, `engagementTable` exported from `database/schema`, plus `Client`, `NewClient`, `Engagement`, `NewEngagement` types

- [ ] **Step 1: Write the failing test**

```typescript
/**
 * Constraints that must hold in Postgres, not merely in TypeScript.
 * Run against a real database: the shared mock discards predicates and
 * cannot observe a unique index at all.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDatabase, initializeDatabase } from "../connection";
import { clientTable, clientContactTable, workspaceTable, userTable } from "../schema";

/**
 * setup.ts pins DATABASE_URL to a dedicated `meridian_test`
 * database; fall back to the environment's real one when that
 * has not been created. Same helper as
 * middlewares/__tests__/custom-permission-override.integration.test.ts.
 */
async function connect(): Promise<boolean> {
  if (await initializeDatabase().then(() => true).catch(() => false)) {
    return true;
  }
  const { config } = await import("dotenv");
  const fallback = config({ path: "./.env" }).parsed?.DATABASE_URL;
  if (!fallback) return false;
  process.env.DATABASE_URL = fallback;
  return initializeDatabase().then(() => true).catch(() => false);
}

const dbAvailable = await connect();

describe.skipIf(!dbAvailable)("clients schema", () => {
  let workspaceId: string;
  let userId: string;

  beforeAll(async () => {
    const db = getDatabase();
    const [user] = await db.insert(userTable).values({
      email: `clients-schema-${Date.now()}@example.com`,
      name: "Fixture",
      password: "x",
    }).returning();
    userId = user.id;
    const [ws] = await db.insert(workspaceTable).values({
      name: "Clients Schema WS",
      ownerId: user.id,
    }).returning();
    workspaceId = ws.id;
  });

  afterAll(async () => {
    const db = getDatabase();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, workspaceId));
    await db.delete(userTable).where(eq(userTable.id, userId));
  });

  it("refuses two clients with the same name in one workspace", async () => {
    const db = getDatabase();
    await db.insert(clientTable).values({ workspaceId, name: "Acme", currency: "GBP" });
    await expect(
      db.insert(clientTable).values({ workspaceId, name: "Acme", currency: "GBP" }),
    ).rejects.toThrow();
  });

  it("treats the name case-insensitively", async () => {
    const db = getDatabase();
    await expect(
      db.insert(clientTable).values({ workspaceId, name: "ACME", currency: "GBP" }),
    ).rejects.toThrow();
  });

  it("allows the same client name in a different workspace", async () => {
    const db = getDatabase();
    const [other] = await db.insert(workspaceTable).values({
      name: "Other WS", ownerId: userId,
    }).returning();
    await expect(
      db.insert(clientTable).values({ workspaceId: other.id, name: "Acme", currency: "GBP" }),
    ).resolves.toBeDefined();
    await db.delete(workspaceTable).where(eq(workspaceTable.id, other.id));
  });

  it("allows at most one primary contact per client", async () => {
    const db = getDatabase();
    const [client] = await db.insert(clientTable).values({
      workspaceId, name: "Contacts Co", currency: "GBP",
    }).returning();

    await db.insert(clientContactTable).values({
      clientId: client.id, name: "First", email: "a@example.com", isPrimary: true,
    });
    await expect(
      db.insert(clientContactTable).values({
        clientId: client.id, name: "Second", email: "b@example.com", isPrimary: true,
      }),
    ).rejects.toThrow();

    // A second non-primary contact is fine.
    await expect(
      db.insert(clientContactTable).values({
        clientId: client.id, name: "Third", email: "c@example.com", isPrimary: false,
      }),
    ).resolves.toBeDefined();
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd apps/api && npx vitest run src/database/__tests__/clients-schema.integration.test.ts`
Expected: **FAIL** — `clientTable` is not exported.

- [ ] **Step 3: Add the tables**

Place after the `projects` table in `schema.ts` so related tables stay together.

```typescript
/**
 * A client is a COMPANY you invoice. The person you email is a
 * `client_contacts` row, and the RBAC `client` role is a third,
 * separate thing — see the Project 1 design spec, section 2.
 *
 * Archived, never deleted: invoices reference clients permanently.
 */
export const clients = pgTable(
  "clients",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    // ISO-4217. Per client, deliberately: reports are scoped to one
    // currency and never converted. Frozen once an invoice exists.
    currency: text("currency").notNull().default("USD"),
    billingEmail: text("billing_email"),
    billingAddress: text("billing_address"),
    taxReference: text("tax_reference"),
    notes: text("notes"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    // Two clients with the same name in one workspace is always a
    // mistake. Lower() so "Acme" and "ACME" collide.
    nameUnique: uniqueIndex("uniq_client_workspace_name").on(
      table.workspaceId,
      sql`lower(${table.name})`,
    ),
    workspaceIdx: index("idx_clients_workspace").on(table.workspaceId),
  }),
);

export const clientContacts = pgTable(
  "client_contacts",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    roleTitle: text("role_title"),
    phone: text("phone"),
    isPrimary: boolean("is_primary").notNull().default(false),
    // Bridges a contact to a login carrying the `client` role.
    // Unused until Project 9; nullable forever.
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    clientIdx: index("idx_client_contacts_client").on(table.clientId),
    // Partial unique: at most one primary per client, unlimited others.
    onePrimary: uniqueIndex("uniq_client_primary_contact")
      .on(table.clientId)
      .where(sql`${table.isPrimary}`),
  }),
);

/**
 * The commercial container. Rate, budget and terms live here rather
 * than on the project (a retainer covering four projects has one
 * budget) or on the client (one client can hold two differently
 * priced engagements).
 */
export const engagements = pgTable(
  "engagements",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // 'retainer' | 'fixed_fee' | 'time_and_materials'
    type: text("type").notNull(),
    // 'draft' | 'active' | 'paused' | 'closed'
    status: text("status").notNull().default("draft"),
    startsOn: timestamp("starts_on", { withTimezone: true }),
    endsOn: timestamp("ends_on", { withTimezone: true }),
    // Integer minor units. Never a float.
    defaultBillRate: integer("default_bill_rate"),
    budgetAmount: integer("budget_amount"),
    // Seconds. Hours are presented; seconds are stored.
    budgetSeconds: integer("budget_seconds"),
    // 'monthly' | 'quarterly' | 'none' — retainers only
    period: text("period").notNull().default("none"),
    // 'expire' | 'carry' | 'carry_capped'
    rollover: text("rollover").notNull().default("expire"),
    rolloverCapSeconds: integer("rollover_cap_seconds"),
    // 0 = no rounding. Applied per invoice line, never per entry.
    roundingIncrementMinutes: integer("rounding_increment_minutes").notNull().default(0),
    notes: text("notes"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => ({
    clientIdx: index("idx_engagements_client").on(table.clientId),
    workspaceStatusIdx: index("idx_engagements_workspace_status").on(
      table.workspaceId,
      table.status,
    ),
  }),
);

export const clientTable = clients;
export const clientContactTable = clientContacts;
export const engagementTable = engagements;

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Engagement = typeof engagements.$inferSelect;
export type NewEngagement = typeof engagements.$inferInsert;
```

Ensure `sql` is imported from `drizzle-orm` and `uniqueIndex` from `drizzle-orm/pg-core` at the top of the file; add whichever is missing.

- [ ] **Step 4: Write the DDL, apply it, and verify the constraints landed**

Write `apps/api/drizzle/manual/0003_clients_engagements.sql` mirroring
the Drizzle definitions exactly — `CREATE TABLE IF NOT EXISTS` for the
three tables, `CREATE UNIQUE INDEX IF NOT EXISTS` for both unique
indexes (including the `WHERE is_primary` partial one), and
`ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS timezone`.

Run: `cd apps/api && npm run db:migrate:manual`

Then:
```bash
cd apps/api && node -e "
require('dotenv').config();const p=require('postgres');const sql=p(process.env.DATABASE_URL,{ssl:false,prepare:false});
sql\`select indexname from pg_indexes where tablename in ('clients','client_contacts','engagements') order by 1\`
.then(r=>{console.log(r.map(x=>'  '+x.indexname).join('\n'));process.exit(0)});"
```
Expected: includes `uniq_client_workspace_name` and `uniq_client_primary_contact`. If either is absent the tests in Step 5 cannot pass — fix the schema, do not weaken the test.

- [ ] **Step 5: Run the tests**

Run: `cd apps/api && npx vitest run src/database/__tests__/clients-schema.integration.test.ts`
Expected: **PASS**, 4 cases.

- [ ] **Step 6: Run the duplicate-table guard**

If Project 4's Task 1 guard exists, run it: `cd apps/api && npx vitest run src/database/__tests__/schema-uniqueness.test.ts`
Expected: **PASS** — the three new tables introduced no duplicate names.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(db): add clients, client_contacts and engagements

Money in integer minor units, time in seconds. Case-insensitive
unique client name per workspace; partial unique index giving at
most one primary contact per client. Archived, never deleted -
invoices will reference these rows permanently."
```

---

### Task 3: `projects.engagement_id`

**Files:**
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/clients-schema.integration.test.ts` (extend)

**Interfaces:**
- Produces: `projects.engagementId`, nullable

- [ ] **Step 1: Write the failing test**

```typescript
it("allows a project with no engagement", async () => {
  // Internal work: the agency's own website, admin, business
  // development. Non-billable by construction. This is a permanent
  // part of the model, not a migration artefact.
  const db = getDatabase();
  const [project] = await db.insert(projectTable).values({
    name: "Our own website", workspaceId, ownerId: userId, slug: `internal-${Date.now()}`,
  }).returning();
  expect(project.engagementId).toBeNull();
});

it("attaches a project to an engagement", async () => {
  const db = getDatabase();
  const [client] = await db.insert(clientTable).values({
    workspaceId, name: `Engaged Co ${Date.now()}`, currency: "GBP",
  }).returning();
  const [engagement] = await db.insert(engagementTable).values({
    workspaceId, clientId: client.id, name: "2026 Retainer",
    type: "retainer", period: "monthly", budgetSeconds: 144000,
  }).returning();

  const [project] = await db.insert(projectTable).values({
    name: "Retainer work", workspaceId, ownerId: userId,
    slug: `eng-${Date.now()}`, engagementId: engagement.id,
  }).returning();

  expect(project.engagementId).toBe(engagement.id);
});

it("keeps the project when its engagement is archived", async () => {
  // Archive is not delete. A project must never vanish because
  // someone tidied up an engagement.
  const db = getDatabase();
  const [client] = await db.insert(clientTable).values({
    workspaceId, name: `Archive Co ${Date.now()}`, currency: "GBP",
  }).returning();
  const [engagement] = await db.insert(engagementTable).values({
    workspaceId, clientId: client.id, name: "Old", type: "time_and_materials",
    defaultBillRate: 10000,
  }).returning();
  const [project] = await db.insert(projectTable).values({
    name: "Still here", workspaceId, ownerId: userId,
    slug: `arch-${Date.now()}`, engagementId: engagement.id,
  }).returning();

  await db.update(engagementTable).set({ isArchived: true })
    .where(eq(engagementTable.id, engagement.id));

  const [still] = await db.select().from(projectTable)
    .where(eq(projectTable.id, project.id));
  expect(still).toBeDefined();
  expect(still.engagementId).toBe(engagement.id);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/database/__tests__/clients-schema.integration.test.ts`
Expected: **FAIL** — `engagementId` does not exist on `projects`.

- [ ] **Step 3: Add the column**

In the `projects` table definition:

```typescript
    /**
     * Nullable permanently, by design. A project with no engagement is
     * INTERNAL work — the agency's own site, admin, business
     * development — and time on it is non-billable by construction.
     *
     * Forcing internal work under a fake "Internal" client would
     * corrupt every client-level report. The cost of this nullability
     * is that a real client project can be left unattached by
     * accident; Project 6 reports that state rather than the schema
     * forbidding it.
     *
     * `set null` on delete is unreachable today (engagements are
     * archived, never deleted) and exists so a future hard delete
     * cannot take projects with it.
     */
    engagementId: text("engagement_id").references(() => engagements.id, {
      onDelete: "set null",
    }),
```

Add `engagementIdx: index("idx_projects_engagement").on(table.engagementId)` to the table's index block.

- [ ] **Step 4: Push and run**

Add the column to `schema.ts`, mirror it in a manual migration
(`ALTER TABLE projects ADD COLUMN IF NOT EXISTS engagement_id text
REFERENCES engagements(id) ON DELETE SET NULL`, plus its index), then:

Run: `cd apps/api && npm run db:migrate:manual && npx vitest run src/database/__tests__/`
Expected: **PASS**, 7 cases. The 28 existing projects keep `engagement_id = NULL`, which is the correct state for them — they are demo data with no client.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(db): projects.engagement_id, nullable by design

A project with no engagement is internal work, non-billable by
construction. Forcing it under a fake Internal client would
corrupt every client-level report."
```

---

### Task 4: Permission keys

**Files:**
- Modify: `apps/api/src/constants/rbac.ts`
- Modify: `apps/web/src/lib/permissions/backend-matrix.generated.ts` (regenerate)
- Test: `apps/api/src/constants/__tests__/role-coherence.test.ts`

**Interfaces:**
- Produces: `canViewClients`, `canManageClients`

- [ ] **Step 1: Write the failing test**

```typescript
describe("client permissions", () => {
  it("lets managers and PMs manage clients", () => {
    for (const role of ["workspace-manager", "project-manager"] as const) {
      expect(ROLE_PERMISSIONS[role].canManageClients).toBe(true);
      expect(ROLE_PERMISSIONS[role].canViewClients).toBe(true);
    }
  });

  it("lets a member view but not manage", () => {
    expect(ROLE_PERMISSIONS.member.canViewClients).toBe(true);
    expect(ROLE_PERMISSIONS.member.canManageClients).toBeFalsy();
  });

  /**
   * The clients list is the roster of every other company you work
   * for. An external party must never see it — not hidden in the UI,
   * refused by the server.
   */
  it("hides clients from every external role", () => {
    for (const role of ["client", "contractor", "guest"] as const) {
      expect(ROLE_PERMISSIONS[role]?.canViewClients).toBeFalsy();
      expect(ROLE_PERMISSIONS[role]?.canManageClients).toBeFalsy();
    }
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/constants/__tests__/role-coherence.test.ts`
Expected: **FAIL** — keys undefined.

- [ ] **Step 3: Add the grants**

In `apps/api/src/constants/rbac.ts`, add `canViewClients: true` and `canManageClients: true` to `workspace-manager` and `project-manager`; add only `canViewClients: true` to `member`. Add neither to `client`, `contractor`, or `guest`.

- [ ] **Step 4: Regenerate the mirror and run the suite**

Regenerate `apps/web/src/lib/permissions/backend-matrix.generated.ts` as `frontend-permission-parity.test.ts` directs, then:

Run: `cd apps/api && npx vitest run src/constants/__tests__/ && npm run typecheck`
Expected: **PASS**, parity included.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(rbac): canViewClients and canManageClients

No external role gets either. The clients list is the roster of
every other company you work for."
```

---

# Phase B — API

---

### Task 5: Clients CRUD

**Files:**
- Create: `apps/api/src/clients/index.ts`
- Create: `apps/api/src/clients/controllers/{create,list,get,update,archive}-client.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/clients/__tests__/clients-crud.integration.test.ts`

**Interfaces:**
- Consumes: `clientTable` (Task 2), `canManageClients` (Task 4)
- Produces:
  - `GET /api/clients?includeArchived=` → `ClientDto[]`
  - `POST /api/clients`, `GET /api/clients/:id`, `PATCH /api/clients/:id`
  - `POST /api/clients/:id/archive`
  - `type ClientDto = { id, name, legalName, currency, billingEmail, billingAddress, taxReference, notes, isArchived, createdAt }`

**There is deliberately no DELETE.** Not a guarded one, none.

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a client scoped to the caller's workspace", async () => {
  const res = await app.request("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "Acme Ltd", currency: "GBP" }),
  }, managerSession);
  expect(res.status).toBe(201);
  expect((await res.json()).currency).toBe("GBP");
});

it("hides clients belonging to another workspace", async () => {
  // The single most important test in this task. Scoping must be
  // in the WHERE clause; the shared mock cannot observe it, which
  // is why this runs against real Postgres.
  const res = await app.request("/api/clients?workspaceId=" + workspaceId, {}, managerSession);
  const names = (await res.json()).map((c) => c.name);
  expect(names).toContain("Acme Ltd");
  expect(names).not.toContain("Other Workspace Client");
});

it("refuses a duplicate name case-insensitively with a usable message", async () => {
  const res = await app.request("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "ACME LTD", currency: "GBP" }),
  }, managerSession);
  expect(res.status).toBe(409);
  expect((await res.json()).error).toMatch(/already a client called/i);
});

it("omits archived clients unless asked", async () => {
  await app.request(`/api/clients/${archivedId}/archive`, { method: "POST" }, managerSession);

  const hidden = await (await app.request("/api/clients", {}, managerSession)).json();
  expect(hidden.map((c) => c.id)).not.toContain(archivedId);

  const shown = await (await app.request("/api/clients?includeArchived=true", {}, managerSession)).json();
  expect(shown.map((c) => c.id)).toContain(archivedId);
});

it("exposes no delete route", async () => {
  const res = await app.request(`/api/clients/${clientId}`, { method: "DELETE" }, managerSession);
  expect([404, 405]).toContain(res.status);
});

it("refuses creation by a member", async () => {
  const res = await app.request("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "Sneaky", currency: "GBP" }),
  }, memberSession);
  expect(res.status).toBe(403);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/clients/`
Expected: **FAIL** — module not found.

- [ ] **Step 3: Implement the controllers**

Follow the `label/` module shape (`controllers/` + `index.ts`). Each controller takes plain params and returns data; the router does validation and permissions.

`createClient` maps the unique-index violation (Postgres `23505`) onto a 409 with a message naming the conflict — *"There is already a client called Acme Ltd in this workspace."* A raw constraint error reaching a user is the kind of thing `userMessage` exists to prevent, and it must be handled server-side too.

`listClients` filters `isArchived = false` unless `includeArchived=true`, always inside the same `WHERE` as the workspace scope.

- [ ] **Step 4: Router and mount**

Reads gate on `canViewClients`, writes on `canManageClients`, both via `checkWorkspacePermission`. Mount in `apps/api/src/index.ts`:

```typescript
const clientsRoute = app.route("/api/clients", clients);
```

- [ ] **Step 5: Run the tests**

Run: `cd apps/api && npx vitest run src/clients/ && npm run typecheck`
Expected: **PASS**, 6 cases.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(api): clients CRUD, workspace-scoped

No delete route exists - archive only. Duplicate names map the
unique violation onto a 409 naming the conflict rather than
leaking a constraint error to reach a user."
```

---

### Task 6: The currency freeze

A client's currency changing after they have been invoiced would silently reinterpret historical money. `invoices` does not exist until Project 3, so the guard is written now against a seam that Project 3 fills in, and tested directly.

**Files:**
- Create: `apps/api/src/clients/lib/currency-guard.ts`
- Modify: `apps/api/src/clients/controllers/update-client.ts`
- Test: `apps/api/src/clients/__tests__/currency-freeze.integration.test.ts`

**Interfaces:**
- Produces: `assertCurrencyChangeAllowed({ clientId, from, to }): Promise<void>` — throws `HTTPException(409)` when frozen

- [ ] **Step 1: Write the failing test**

```typescript
it("allows a currency change before any invoice exists", async () => {
  await expect(
    assertCurrencyChangeAllowed({ clientId, from: "USD", to: "GBP" }),
  ).resolves.toBeUndefined();
});

it("allows a no-op 'change' to the same currency", async () => {
  await expect(
    assertCurrencyChangeAllowed({ clientId, from: "GBP", to: "GBP" }),
  ).resolves.toBeUndefined();
});

it("refuses a change once the client has been invoiced", async () => {
  // Project 3 creates the invoices table. Until then this asserts
  // the guard through its seam so the rule cannot be forgotten
  // when the table lands.
  vi.spyOn(guard, "countInvoicesForClient").mockResolvedValue(1);

  await expect(
    assertCurrencyChangeAllowed({ clientId, from: "GBP", to: "EUR" }),
  ).rejects.toThrow(/already been invoiced/i);
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

```typescript
/**
 * A client's currency is fixed once money has been issued against
 * it. Changing it later would not convert anything — it would
 * silently reinterpret every historical amount as a different
 * currency.
 *
 * `invoices` arrives in Project 3. `countInvoicesForClient` is the
 * seam: it returns 0 until that table exists, and the rule is
 * already enforced and tested through it.
 */
export async function countInvoicesForClient(clientId: string): Promise<number> {
  // Project 3: SELECT count(*) FROM invoices WHERE client_id = $1
  return 0;
}

export async function assertCurrencyChangeAllowed(params: {
  clientId: string;
  from: string;
  to: string;
}): Promise<void> {
  if (params.from === params.to) return;
  const invoiced = await countInvoicesForClient(params.clientId);
  if (invoiced > 0) {
    throw new HTTPException(409, {
      message:
        "This client has already been invoiced, so their currency cannot be changed. Create a separate client if they now bill in a different currency.",
    });
  }
}
```

Call it from `updateClient` before writing.

> **Project 3 must replace the body of `countInvoicesForClient`.** Leaving it returning 0 would make the guard permanently inert. Note this in the Project 3 spec when it is written.

- [ ] **Step 4: Run and commit**

```bash
git add -A
git commit -m "feat(api): freeze a client's currency once invoiced

Written against a seam Project 3 fills in, so the rule exists
and is tested before the table it guards."
```

---

### Task 7: Contacts

**Files:**
- Create: `apps/api/src/clients/controllers/{add,update,remove}-contact.ts`
- Modify: `apps/api/src/clients/index.ts`
- Test: `apps/api/src/clients/__tests__/contacts.integration.test.ts`

**Interfaces:**
- Produces: `GET|POST /api/clients/:id/contacts`, `PATCH|DELETE /api/clients/:id/contacts/:contactId`

Contacts **may** be deleted — unlike clients, they carry no financial history.

- [ ] **Step 1: Write the failing test**

```typescript
it("adds a contact", async () => { /* 201, returned in the client's contacts */ });

it("moves primary rather than refusing when a second is marked primary", async () => {
  // The DB has a partial unique index, so a naive insert throws.
  // The user's intent is unambiguous: they are changing who the
  // primary contact is. Demote the old one in the same
  // transaction rather than returning a constraint error.
  await addContact({ clientId, name: "First", email: "a@x.com", isPrimary: true });
  await addContact({ clientId, name: "Second", email: "b@x.com", isPrimary: true });

  const contacts = await listContacts(clientId);
  expect(contacts.filter((c) => c.isPrimary).map((c) => c.name)).toEqual(["Second"]);
});

it("refuses a contact on a client in another workspace", async () => {
  const res = await app.request(`/api/clients/${foreignClientId}/contacts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "X", email: "x@x.com" }),
  }, managerSession);
  expect(res.status).toBe(404);
});

it("leaves user_id null", async () => {
  // The bridge to a `client` role login. Project 9 fills it.
  const [contact] = await listContacts(clientId);
  expect(contact.userId).toBeNull();
});
```

- [ ] **Step 2: Run, confirm failure, implement**

The promote-rather-than-refuse behaviour is a transaction: clear `isPrimary` for the client's other contacts, then insert or update.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(api): client contacts

Marking a second contact primary demotes the first rather than
failing the partial unique index - the intent is unambiguous."
```

---

### Task 8: Engagements CRUD with type-specific validation

The heart of this project.

**Files:**
- Create: `apps/api/src/engagements/index.ts`
- Create: `apps/api/src/engagements/controllers/{create,list,get,update,archive}-engagement.ts`
- Create: `apps/api/src/engagements/lib/validate-engagement.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/engagements/lib/__tests__/validate-engagement.test.ts`
- Test: `apps/api/src/engagements/__tests__/engagements-crud.integration.test.ts`

**Interfaces:**
- Produces: `validateEngagement(input): { ok: true } | { ok: false; errors: { field: string; message: string }[] }`; routes `GET|POST /api/engagements`, `GET|PATCH /api/engagements/:id`, `POST /api/engagements/:id/archive`

- [ ] **Step 1: Write the failing validation test**

```typescript
describe("retainer", () => {
  it("requires a period and a budget", () => {
    const r = validateEngagement({ type: "retainer", period: "none" });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.field).sort()).toEqual(["budget", "period"]);
  });

  it("accepts a monthly retainer with an hours budget", () => {
    expect(validateEngagement({
      type: "retainer", period: "monthly", budgetSeconds: 144000, rollover: "expire",
    }).ok).toBe(true);
  });

  it("requires a cap when rollover is carry_capped", () => {
    const r = validateEngagement({
      type: "retainer", period: "monthly", budgetSeconds: 144000, rollover: "carry_capped",
    });
    expect(r.ok).toBe(false);
    expect(r.errors[0].field).toBe("rolloverCapSeconds");
  });
});

describe("fixed_fee", () => {
  it("requires an amount", () => {
    expect(validateEngagement({ type: "fixed_fee" }).ok).toBe(false);
  });

  it("rejects a period", () => {
    // A fixed fee has no periods, so a form offering one is a bug.
    const r = validateEngagement({
      type: "fixed_fee", budgetAmount: 500000, period: "monthly",
    });
    expect(r.ok).toBe(false);
    expect(r.errors[0].field).toBe("period");
  });

  it("rejects a rollover policy", () => {
    const r = validateEngagement({
      type: "fixed_fee", budgetAmount: 500000, rollover: "carry",
    });
    expect(r.ok).toBe(false);
  });
});

describe("time_and_materials", () => {
  it("requires a rate", () => {
    expect(validateEngagement({ type: "time_and_materials" }).ok).toBe(false);
  });

  it("treats budgetAmount as an optional not-to-exceed cap", () => {
    expect(validateEngagement({
      type: "time_and_materials", defaultBillRate: 12500,
    }).ok).toBe(true);
    expect(validateEngagement({
      type: "time_and_materials", defaultBillRate: 12500, budgetAmount: 1000000,
    }).ok).toBe(true);
  });
});

describe("all types", () => {
  it("rejects an unknown type", () => {
    expect(validateEngagement({ type: "handshake" }).ok).toBe(false);
  });

  it("rejects a negative rate or budget", () => {
    for (const bad of [
      { type: "time_and_materials", defaultBillRate: -1 },
      { type: "fixed_fee", budgetAmount: -1 },
    ]) {
      expect(validateEngagement(bad).ok).toBe(false);
    }
  });

  it("rejects ends_on before starts_on", () => {
    const r = validateEngagement({
      type: "time_and_materials", defaultBillRate: 100,
      startsOn: new Date("2026-06-01"), endsOn: new Date("2026-01-01"),
    });
    expect(r.ok).toBe(false);
  });

  it("rejects a rounding increment that is not a whole positive minute count", () => {
    for (const bad of [-5, 1.5]) {
      expect(validateEngagement({
        type: "time_and_materials", defaultBillRate: 100,
        roundingIncrementMinutes: bad,
      }).ok).toBe(false);
    }
    expect(validateEngagement({
      type: "time_and_materials", defaultBillRate: 100, roundingIncrementMinutes: 0,
    }).ok).toBe(true);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd apps/api && npx vitest run src/engagements/lib/`

- [ ] **Step 3: Implement the validator**

Returns **all** errors, not the first — a form that reveals one problem at a time is how someone ends up submitting five times. Each error carries the field so the UI can attach it.

Rejecting fields that do not belong to the type (a `period` on a fixed fee) matters as much as requiring the ones that do: it is what keeps the type-first form honest and stops a half-filled type change from leaving stale terms behind.

- [ ] **Step 4: Write the CRUD test and implement**

Same shape as Task 5: workspace scoping asserted against real Postgres, archive not delete, `member` refused writes. Plus:

```typescript
it("refuses an engagement whose client is in another workspace", async () => {
  // Scoping is per-request, so a valid-looking clientId from
  // elsewhere must not be usable.
  const res = await app.request("/api/engagements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workspaceId, clientId: foreignClientId, name: "X",
      type: "time_and_materials", defaultBillRate: 10000,
    }),
  }, managerSession);
  expect(res.status).toBe(404);
});

it("clears fields that no longer belong when the type changes", async () => {
  // retainer -> fixed_fee must not leave a period and a rollover
  // policy behind, silently governing nothing.
  await updateEngagement(engagementId, { type: "fixed_fee", budgetAmount: 500000 });
  const e = await getEngagement(engagementId);
  expect(e.period).toBe("none");
  expect(e.rollover).toBe("expire");
  expect(e.budgetSeconds).toBeNull();
});
```

- [ ] **Step 5: Run and commit**

```bash
git add -A
git commit -m "feat(api): engagements with type-specific validation

The validator returns every error rather than the first, and
rejects fields that do not belong to the type - a fixed fee with
a rollover policy is a bug, not a harmless extra. Changing type
clears the terms that no longer apply."
```

---

### Task 9: Attach a project to an engagement

**Files:**
- Modify: `apps/api/src/project/controllers/{create,update}-project.ts`
- Modify: `apps/api/src/project/index.ts`
- Test: `apps/api/src/project/__tests__/project-engagement.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a project with an engagement", async () => { /* 201, engagementId set */ });

it("creates an internal project with no engagement", async () => {
  const res = await app.request("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "Our website" }),
  }, managerSession);
  expect((await res.json()).engagementId).toBeNull();
});

it("refuses an engagement from another workspace", async () => {
  const res = await app.request("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId, name: "X", engagementId: foreignEngagementId }),
  }, managerSession);
  expect(res.status).toBe(404);
});

it("lets a project be detached back to internal", async () => {
  await updateProject(projectId, { engagementId: null });
  expect((await getProject(projectId)).engagementId).toBeNull();
});

it("refuses attaching to an archived engagement", async () => {
  const res = await app.request(`/api/projects/${projectId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ engagementId: archivedEngagementId }),
  }, managerSession);
  expect(res.status).toBe(400);
});
```

> The last case matters: archiving is how an engagement ends. Attaching new work to a finished one silently produces unbillable time.

- [ ] **Step 2: Run, confirm failure, implement**

Accept `engagementId` in both controllers, verifying it belongs to the same workspace and is not archived. `null` is a valid, explicit value meaning internal.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(api): attach projects to engagements

null means internal, and is explicitly settable. Attaching to an
archived engagement is refused - that is how work becomes
unbillable without anyone noticing."
```

---

### Task 10: Prove the external boundary over HTTP

**Files:**
- Test: `apps/api/src/clients/__tests__/client-boundary.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
/**
 * The clients list is the roster of every other company this
 * workspace works for. An external role must be refused by the
 * server, not merely un-linked in the UI.
 */
for (const [label, session] of [["client role", clientSession], ["contractor", contractorSession]]) {
  it(`refuses ${label} every clients endpoint`, async () => {
    for (const [method, path] of [
      ["GET", "/api/clients"],
      ["GET", `/api/clients/${clientId}`],
      ["POST", "/api/clients"],
      ["PATCH", `/api/clients/${clientId}`],
      ["GET", `/api/clients/${clientId}/contacts`],
      ["GET", "/api/engagements"],
      ["GET", `/api/engagements/${engagementId}`],
    ]) {
      const res = await app.request(path, { method }, session);
      expect([403, 404]).toContain(res.status);
    }
  });

  it(`leaks no client name to ${label} through any body`, async () => {
    const res = await app.request("/api/clients", {}, session);
    expect(await res.text()).not.toContain("Acme Ltd");
  });
}

it("still lets a member read clients", async () => {
  expect((await app.request("/api/clients", {}, memberSession)).status).toBe(200);
});
```

- [ ] **Step 2: Run it**

Expected: **FAIL** wherever a gate is missing. **Do not weaken the test** — fix the gate. Every assertion here is a promise that a client cannot see your other clients.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "test(clients): prove the external boundary over HTTP

Drives real routes as client-role and contractor sessions.
Permission keys are plain strings, so a typo compiles cleanly -
only a test that exercises the gate can catch it."
```

---

# Phase C — Web

---

### Task 11: Money formatting

**Files:**
- Create: `apps/web/src/lib/money.ts`
- Test: `apps/web/src/lib/__tests__/money.test.ts`

**Interfaces:**
- Produces: `formatMoney(minorUnits: number, currency: string): string`, `parseMoneyInput(text: string): number | null`

- [ ] **Step 1: Write the failing test**

```typescript
it("formats minor units in the client's currency", () => {
  expect(formatMoney(125000, "GBP")).toMatch(/1,250\.00/);
  expect(formatMoney(0, "USD")).toMatch(/0\.00/);
});

it("never renders a float artefact", () => {
  // 8.29 as a float prints 8.289999999999999 through some paths.
  expect(formatMoney(829, "USD")).toMatch(/8\.29/);
});

it("parses user input to minor units", () => {
  expect(parseMoneyInput("1,250.00")).toBe(125000);
  expect(parseMoneyInput("99")).toBe(9900);
});

it("returns null rather than guessing on bad input", () => {
  for (const bad of ["", "abc", "1.234", "--5"]) {
    expect(parseMoneyInput(bad)).toBeNull();
  }
});
```

- [ ] **Step 2–4: Run, implement, commit**

Mirror `apps/api/src/lib/money.ts`. Strip grouping separators before parsing; never `parseFloat` then multiply.

```bash
git commit -m "feat(web): money formatting in minor units"
```

---

### Task 12: Fetchers and hooks

**Files:**
- Create: `apps/web/src/fetchers/clients/*.ts`, `fetchers/engagements/*.ts`
- Create: `apps/web/src/hooks/queries/clients/use-get-clients.ts`, `use-get-client.ts`
- Create: `apps/web/src/hooks/mutations/clients/*.ts`, `hooks/queries/engagements/*.ts`
- Test: `apps/web/src/hooks/queries/clients/__tests__/use-get-clients.test.tsx`

**Interfaces:**
- Produces: `useGetClients(workspaceId)` — key `["clients", workspaceId]`; `useGetClient(clientId)`; `useCreateClient()`, `useUpdateClient()`, `useArchiveClient()`; `useGetEngagements(clientId?)`

- [ ] **Step 1: Write the failing test**

```typescript
it("passes credentials", async () => {
  renderHook(() => useGetClients("ws-1"), { wrapper });
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  expect(mockFetch.mock.calls[0][1]).toMatchObject({ credentials: "include" });
});

it("does not fetch without a workspace", () => {
  renderHook(() => useGetClients(undefined), { wrapper });
  expect(mockFetch).not.toHaveBeenCalled();
});

it("surfaces a 403 as an error rather than an empty list", async () => {
  // An empty list would read as "you have no clients", which is a
  // lie. Same failure this whole effort exists to remove.
  mockFetch.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) });
  const { result } = renderHook(() => useGetClients("ws-1"), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
});
```

- [ ] **Step 2–4: Run, implement, commit**

Mutations invalidate `["clients", workspaceId]`.

```bash
git commit -m "feat(web): client and engagement fetchers and hooks

A 403 surfaces as an error, never as an empty list - an empty
list would read as 'you have no clients'."
```

---

### Task 13: Clients list

**Files:**
- Create: `apps/web/src/routes/dashboard/clients.tsx`
- Create: `apps/web/src/components/clients/client-form.tsx`
- Modify: `apps/web/src/components/navigation/unified-navigation-config.tsx`
- Test: `apps/web/src/routes/dashboard/__tests__/clients.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows skeletons while loading, not an empty state", () => {
  mockFetch.mockReturnValueOnce(new Promise(() => {}));
  render(<ClientsPage />, { wrapper });
  expect(screen.getAllByTestId("client-skeleton").length).toBeGreaterThan(0);
  expect(screen.queryByText(/no clients yet/i)).not.toBeInTheDocument();
});

it("invites the first client only when the user may create one", () => {
  render(<ClientsPage />, { wrapper: withPermissions(["canViewClients", "canManageClients"]) });
  expect(screen.getByRole("button", { name: /new client/i })).toBeInTheDocument();
});

it("does not offer creation to a viewer", () => {
  render(<ClientsPage />, { wrapper: withPermissions(["canViewClients"]) });
  expect(screen.queryByRole("button", { name: /new client/i })).not.toBeInTheDocument();
  expect(screen.queryByText(/add your first client/i)).not.toBeInTheDocument();
});

it("says it failed rather than showing an empty list", async () => {
  mockFetch.mockRejectedValueOnce(new Error("network"));
  render(<ClientsPage />, { wrapper });
  expect(await screen.findByText(/couldn't load clients/i)).toBeInTheDocument();
  expect(screen.queryByText(/no clients yet/i)).not.toBeInTheDocument();
});

it("hides archived clients behind a toggle", async () => { /* ... */ });
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Nav item declares `permissions: ["canViewClients"]` so it is absent for external roles rather than 403-ing on click.

The empty state invites an action **only when that action is possible** — the rule from Project 4. A viewer sees "No clients yet", not "Add your first client".

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(web): clients list

Empty states invite an action only where the action is possible;
a failed load says so rather than rendering as an empty list."
```

---

### Task 14: Client detail

**Files:**
- Create: `apps/web/src/routes/dashboard/clients.$clientId.tsx`
- Create: `apps/web/src/components/clients/contact-list.tsx`
- Test: `apps/web/src/routes/dashboard/__tests__/client-detail.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows contacts, engagements and projects", async () => { /* ... */ });

it("marks the primary contact", async () => {
  render(<ClientDetail />, { wrapper });
  expect(await screen.findByText(/primary/i)).toBeInTheDocument();
});

it("shows amounts in the client's currency, not the workspace's", async () => {
  // Currency is per client (D8). A EUR client's engagement must
  // not render with a pound sign.
  render(<ClientDetail />, { wrapper: withClient({ currency: "EUR" }) });
  expect(await screen.findByText(/€/)).toBeInTheDocument();
  expect(screen.queryByText(/£/)).not.toBeInTheDocument();
});

it("offers archive, never delete", () => {
  render(<ClientDetail />, { wrapper: withPermissions(["canManageClients"]) });
  expect(screen.getByRole("button", { name: /archive/i })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^delete/i })).not.toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): client detail

Amounts render in the client's own currency. Archive is offered;
delete is not, because invoices reference clients permanently."
```

---

### Task 15: The type-first engagement form

**Files:**
- Create: `apps/web/src/components/engagements/engagement-form.tsx`
- Test: `apps/web/src/components/engagements/__tests__/engagement-form.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("asks for the type before anything else", () => {
  render(<EngagementForm clientId="c1" />, { wrapper });
  expect(screen.getByRole("radiogroup", { name: /type of engagement/i })).toBeInTheDocument();
  // Nothing else is asked until a type is chosen: the fields
  // depend on the answer.
  expect(screen.queryByLabelText(/budget/i)).not.toBeInTheDocument();
});

it("shows period and rollover for a retainer", async () => {
  render(<EngagementForm clientId="c1" />, { wrapper });
  await userEvent.click(screen.getByRole("radio", { name: /retainer/i }));
  expect(screen.getByLabelText(/billing period/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/unused hours/i)).toBeInTheDocument();
});

it("shows neither for a fixed fee", async () => {
  render(<EngagementForm clientId="c1" />, { wrapper });
  await userEvent.click(screen.getByRole("radio", { name: /fixed fee/i }));
  expect(screen.queryByLabelText(/billing period/i)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/unused hours/i)).not.toBeInTheDocument();
  expect(screen.getByLabelText(/total fee/i)).toBeInTheDocument();
});

it("reveals the cap field only for carry-with-a-cap", async () => { /* ... */ });

it("labels rounding in words, not jargon", async () => {
  // Terms someone agreed with a client and will be asked about.
  render(<EngagementForm clientId="c1" />, { wrapper });
  await userEvent.click(screen.getByRole("radio", { name: /time and materials/i }));
  expect(
    screen.getByText(/round each invoice line up to the nearest/i),
  ).toBeInTheDocument();
});

it("shows every validation error at once", async () => {
  render(<EngagementForm clientId="c1" />, { wrapper });
  await userEvent.click(screen.getByRole("radio", { name: /retainer/i }));
  await userEvent.click(screen.getByRole("button", { name: /create/i }));
  expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
});

it("submits money as minor units", async () => {
  // The single most likely place a float sneaks in.
  await fillAndSubmit({ type: "fixed_fee", totalFee: "5,000.00" });
  expect(JSON.parse(mockFetch.mock.calls[0][1].body).budgetAmount).toBe(500000);
});

it("keeps rounding at none unless deliberately changed", async () => {
  await fillAndSubmit({ type: "time_and_materials", rate: "125.00" });
  expect(JSON.parse(mockFetch.mock.calls[0][1].body).roundingIncrementMinutes).toBe(0);
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Fields are **absent** for types that do not have them, not disabled. A form showing every field with most greyed out is how someone ends up with a retainer that has no period.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(web): type-first engagement form

Choosing the type decides which fields exist - they are absent,
not disabled. Money submits as minor units; rounding defaults to
none and its control is labelled in plain words."
```

---

### Task 16: The project engagement picker

**Files:**
- Create: `apps/web/src/components/engagements/engagement-picker.tsx`
- Modify: the project create/edit form
- Test: `apps/web/src/components/engagements/__tests__/engagement-picker.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("groups engagements by client", async () => { /* ... */ });

it("offers an explicit internal option", () => {
  render(<EngagementPicker />, { wrapper });
  expect(screen.getByRole("option", { name: /internal — no client/i })).toBeInTheDocument();
});

it("starts unselected so the choice must be made", () => {
  // Not defaulted to internal: leaving a client project unbilled
  // must be a decision someone made, not one they missed.
  render(<EngagementPicker />, { wrapper });
  expect(screen.getByRole("combobox")).toHaveValue("");
});

it("omits archived engagements", async () => { /* ... */ });
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): engagement picker on the project form

Starts unselected with an explicit 'Internal - no client'
option: leaving a client project unbilled must be a choice."
```

---

### Task 16b: The workspace timezone, on a screen

Task 2 adds `workspaces.timezone` and **nothing lets
anyone set it.** It would default to `UTC` forever —
and D19 makes it decide which day an hour belongs to,
when a billing period ends, and which year an invoice
number takes. A Ghanaian agency silently on UTC is a
whole class of wrong numbers with no visible cause.

**Files:**
- Modify: `apps/web/src/routes/dashboard/settings/workspace.tsx`
- Modify: `apps/api/src/workspace/controllers/update-workspace.ts`
- Test: `apps/web/src/routes/dashboard/settings/__tests__/workspace-timezone.test.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows the workspace's current timezone", () => {
  render(<WorkspaceSettings />, { wrapper: withWorkspace({ timezone: "Africa/Accra" }) });
  expect(screen.getByLabelText(/timezone/i)).toHaveValue("Africa/Accra");
});

it("says what the timezone decides", () => {
  // Not a preference. It decides which day an hour
  // lands on and when a month closes, and someone
  // changing it should know that.
  render(<WorkspaceSettings />, { wrapper });
  expect(
    screen.getByText(/decides which day time is logged against, and when billing periods end/i),
  ).toBeInTheDocument();
});

it("offers real IANA zones, not an offset", () => {
  // "+00:00" cannot survive a DST transition.
  render(<WorkspaceSettings />, { wrapper });
  expect(screen.getByRole("option", { name: /Africa\/Accra/ })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /^\+/ })).not.toBeInTheDocument();
});

it("warns that changing it moves existing entries between days", async () => {
  // It does. Silently re-bucketing a month of
  // someone's work is not acceptable without saying
  // so first.
  await userEvent.selectOptions(screen.getByLabelText(/timezone/i), "America/New_York");
  expect(screen.getByText(/already-logged time may move/i)).toBeInTheDocument();
});

it("refuses the change to anyone but a workspace manager", () => { /* ... */ });
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

Validate against `Intl.supportedValuesOf("timeZone")` — an
invalid zone would make every day boundary throw at read
time, far from the settings page that caused it.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(web): set the workspace timezone

Task 2 added the column and nothing could set it, so
it would have defaulted to UTC forever - while
deciding which day an hour lands on, when a billing
period ends, and which year an invoice number takes."
```

---

### Task 17: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts` (undefined `fail()` global); web collects `e2e/*.spec.ts` it should not. **No new failures.** Both suites flake intermittently — re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

Sign in as `admin@meridian.app` / `demo123`:

1. Create a client with a currency of EUR and two contacts; mark the second primary — the first demotes.
2. Create one engagement of each type. Confirm the fixed fee never offers a period or rollover.
3. Attach a project to an engagement; create another marked **Internal — no client**.
4. Open the client — amounts render in €, and there is an Archive button and no Delete.
5. Archive an engagement, then try to attach a project to it — refused.
6. Sign in as a `client`-role user: **no Clients nav item at all**, and `/dashboard/clients` refuses.

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "chore: verify Project 1 end to end"
```

---

## Definition of done

1. A client exists with contacts, a currency, and engagements of all three types.
2. A project belongs to an engagement, or is explicitly internal.
3. No delete endpoint exists for clients or engagements.
4. Money is integer minor units everywhere; no float touches a money path.
5. A `client`-role or `contractor` session is refused every clients and engagements endpoint, proven over HTTP.
6. A client's currency cannot change once invoiced — asserted through the seam Project 3 will fill.
7. Every empty state tells the truth, and none invites an impossible action.

## Note for Project 3

`clients/lib/currency-guard.ts` contains `countInvoicesForClient`, which returns 0 until the `invoices` table exists. **Project 3 must replace its body**, or the currency freeze stays permanently inert.
