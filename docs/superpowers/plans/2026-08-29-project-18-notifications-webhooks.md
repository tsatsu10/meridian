# Notifications, Digests & Webhooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the product tell someone — an invoice went overdue, a payment arrived, an approval is waiting — through one event stream with three sinks (in-app, email, outbound webhook), so that a signed webhook to Zapier is the entire integration story.

**Architecture:** Features emit typed domain events; a dispatcher fans them out to sinks. Two events have no actor — `invoice.overdue` and `engagement.ending` — and are materialised on read (D38, D40) rather than by a timer. Webhook delivery is the only asynchronous part, and it is the only thing allowed to retry.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides. `nodemailer` (already a dependency). No queue library, no Redis, no new runtime dependency.

**Spec:** `docs/superpowers/specs/2026-08-29-project-18-notifications-and-webhooks-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md` — D39–D43, D46, D47

---

## Global Constraints

- **Task 1 is a gate, not a warm-up.** The spec (§4) defers the fate of the existing 1,500-line notification module to Project 0's inventory (D43), and **Project 0 has not run.** Task 1 makes that decision and writes it down. No code in Tasks 2+ may assume the answer.
- **Every event carries a `workspace_id`, and an event without one must not be constructible** (D15a). This is a type-level requirement, not a validation.
- **Money events and blocked decisions default to email on; everything else defaults off** (spec §9). "Waiting on a person" is the test, not "has an amount".
- **Nothing in this project emails a client.** Internal recipients only. Project 9 owns the widening (D16, as clarified).
- **Cron may carry conveniences; nothing money-correct may depend on it** (spec §6). `invoice.overdue` is materialised on read, never scheduled.
- **Imported rows emit nothing** (Project 15 §4 rule 4). Bulk paths pass an explicit suppression flag.
- **Schema changes: explicit idempotent DDL** in `apps/api/drizzle/manual/`, applied with `npm run db:migrate:manual`. Not `db:push` — `push` needs a TTY and asks whether a new table is a rename.
- **Migration numbers are allocated when the file is created, never in advance** (D47). Name it `<max existing + 1>_<description>.sql`; `ls apps/api/drizzle/manual/` first.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`, then `describe.skipIf(!dbAvailable)`. Confirm the run says *failed*, never *skipped*, before implementing.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()`. No MSW. Every web `fetch` passes `credentials: "include"`.
- **User-facing errors go through `userMessage(error, "action")`.**
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** WCAG 2.1 AA; keyboard reachable, accessible name, never colour alone.
- **Commit after every task.**

---

## File Structure

**Created — API**

| File | Responsibility |
|---|---|
| `docs/NOTIFICATION_MODULE_DECISION.md` | Task 1's verdict — adopt or replace, per surface |
| `apps/api/src/events/catalogue.ts` | The event union and its metadata (class, default channels) |
| `apps/api/src/events/emit.ts` | `emitEvent(tx, event)` — persist + fan out |
| `apps/api/src/events/sinks/in-app.ts` | Event → `notifications` row |
| `apps/api/src/events/sinks/email.ts` | Event → one email, immediate |
| `apps/api/src/events/sinks/webhook.ts` | Event → queued deliveries |
| `apps/api/src/events/lib/preferences.ts` | Per person, per event type, with defaults |
| `apps/api/src/events/lib/recipients.ts` | Who cares about this event |
| `apps/api/src/events/materialise/overdue.ts` | `invoice.overdue` on read, idempotent |
| `apps/api/src/events/materialise/engagement-ending.ts` | `engagement.ending` on read |
| `apps/api/src/webhooks/index.ts` | Endpoint CRUD + delivery log routes |
| `apps/api/src/webhooks/lib/sign.ts` | HMAC signature + timestamp |
| `apps/api/src/webhooks/lib/deliver.ts` | Send, retry with backoff, disable |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/database/schema.ts` | `domain_events`, `webhook_endpoints`, `webhook_deliveries`, `event_preferences`; `notifications.workspace_id` |
| `apps/api/src/index.ts` | Mount `/api/webhooks`; scheduler decision from Task 1 |
| `apps/api/src/invoices/controllers/issue-invoice.ts` | Emit `invoice.issued` (retrofit) |
| `apps/api/src/invoices/controllers/mark-paid-invoice.ts` | Emit `invoice.paid` (retrofit) |
| `apps/api/src/proposals/**` | Emit `proposal.viewed` / `accepted` / `declined` (retrofit). **Exact paths come from Project 12's plan** — that module does not exist yet, and this project must not invent its file names |

**Created — Web**

| File | Responsibility |
|---|---|
| `apps/web/src/routes/dashboard/settings/notifications.tsx` | Per-event-type preferences |
| `apps/web/src/routes/dashboard/settings/webhooks.tsx` | Endpoints + delivery log |
| `apps/web/src/components/notifications/notification-bell.tsx` | The bell, rebuilt honestly |

---

### Task 1: Decide the existing module — the D43 gate

**This task writes a document, not code**, and nothing else in this plan may start until it is committed. The spec defers this to Project 0's inventory; Project 0 has not run, so this plan makes the decision and Project 0 inherits it.

**Files:**
- Create: `docs/NOTIFICATION_MODULE_DECISION.md`

**Interfaces:**
- Produces: a verdict of `adopt` | `replace` for each of: the queue, `notification-delivery`, `notification-grouper`, the rule engine, the digest generator, and each of the three email services. Tasks 2+ read this file.

- [ ] **Step 1: Establish the facts, freshly**

```bash
cd "$(git rev-parse --show-toplevel)"
psql "$DATABASE_URL" -c "select type, count(*), min(created_at)::date, max(created_at)::date from notifications group by 1 order by 2 desc;"
psql "$DATABASE_URL" -c "select count(*) from notification_preferences; select count(*) from digest_metrics; select count(*) from email_templates;"
CG_OK=1 grep -rn "lib/notifications" apps/api/src --include=*.ts | grep -v "^apps/api/src/lib/notifications.ts"
wc -l apps/api/src/services/queue/notification-queue.ts apps/api/src/notification/services/*.ts apps/api/src/notification/services/rules/*.ts
```

Expected, as recorded 2026-08-29 — **confirm rather than trust**: ~2,872 `notifications` rows of which ~2,838 are nine evenly-sized buckets in one 30-day window from `seeds/08-analytics.ts`; zero rows in the other three tables; **no consumer of `lib/notifications.ts` outside the module**.

- [ ] **Step 2: Record a verdict per surface, with a reason**

The default is **replace**, and adoption must be argued. This is scaffolding written for a feature nobody wired, by the same hand as the six fabricated finance tables — 1,500 lines is a cost, not an asset.

Three specific decisions the spec requires:

1. **The three email services.** Exactly one survives. The verified consumer map:

   | Service | Imported by | Notes |
   |---|---|---|
   | `services/email/email-service.ts` | `auth/email-verification-service.ts` | "unified, SendGrid/SES/SMTP", **no nodemailer** |
   | `services/email-service.ts` | `notification-delivery.ts`, `rules/rule-engine.ts` | **real nodemailer**; named for invitations, which do not run (D48) |
   | `notification/services/email-service.ts` | `digest-scheduler.ts` | **simulated** — production returns `false` |

   **Recommendation: keep `services/email/email-service.ts`** (auth already depends on it and it is the only one with a provider abstraction), give it a real SMTP transport in Task 7, and delete the other two.

2. **The three cron schedulers** (D39) — digest, alert rules, scheduled reports, started at `index.ts:434`, `:445` and just after. A scheduler that runs while its delivery path returns `false` is worse than none. Decide whether each keeps running.

3. **The seeded rows and the two gamification types** (`achievement_unlocked`, `kudos_received`). They go the way the 2,219 seeded time entries go. Note the entanglement flagged in Project 0's Step 2b: `digest-generator` and `notification-grouper` both reference the `kudos` table.

- [ ] **Step 3: Commit**

```bash
git add docs/NOTIFICATION_MODULE_DECISION.md
git commit -m "docs: decide the notification module's fate (D43)

Adopt-or-replace per surface, with the consumer map verified
rather than assumed. Project 0's inventory inherits this."
```

---

### Task 2: The event catalogue

The union of what can happen, and the metadata that decides how each is delivered. Pure data plus types — no I/O — so the rules are testable without a database.

**Files:**
- Create: `apps/api/src/events/catalogue.ts`
- Test: `apps/api/src/events/__tests__/catalogue.test.ts`

**Interfaces:**
- Produces:

```typescript
export type EventName =
  | "invoice.issued" | "invoice.overdue" | "invoice.paid"
  | "payment.received" | "payment.failed"
  | "approval.requested" | "approval.decided"
  | "proposal.viewed" | "proposal.accepted" | "proposal.declined"
  | "timesheet.submitted" | "timesheet.approved" | "timesheet.rejected"
  | "engagement.ending" | "budget.exceeded"
  | "task.mentioned" | "task.commented";

export type EventClass = "money" | "blocked-decision" | "activity";

export type EventSpec = {
  name: EventName;
  klass: EventClass;
  emailDefault: boolean;
  emailImmediateAllowed: boolean;
  webhookable: boolean;
};

export const EVENT_CATALOGUE: Record<EventName, EventSpec>;
export function specFor(name: EventName): EventSpec;
```

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from "vitest";
import { EVENT_CATALOGUE, specFor } from "../catalogue";

describe("event catalogue", () => {
  it("defaults money events to email on", () => {
    expect(specFor("invoice.overdue").emailDefault).toBe(true);
    expect(specFor("payment.failed").emailDefault).toBe(true);
  });

  it("defaults blocked decisions to email on", () => {
    // Spec §9. A submitted timesheet carries no money, but
    // NOTHING PROCEEDS until someone acts on it. An earlier
    // draft said "money only", under which this defaulted
    // off — the exact hole Project 5 exists to close.
    expect(specFor("timesheet.submitted").emailDefault).toBe(true);
    expect(specFor("approval.requested").emailDefault).toBe(true);
  });

  it("defaults activity to email off", () => {
    expect(specFor("task.mentioned").emailDefault).toBe(false);
    expect(specFor("task.commented").emailDefault).toBe(false);
  });

  it("never allows immediate email for activity", () => {
    // Project 4 §6.4: mentions and watched-task comments are
    // digest-only when someone opts in. A mention that emails
    // instantly is how a bell becomes a filter rule.
    expect(specFor("task.mentioned").emailImmediateAllowed).toBe(false);
    expect(specFor("invoice.overdue").emailImmediateAllowed).toBe(true);
  });

  it("never webhooks task chatter", () => {
    // Spec §5. Task events ride the stream for the bell only.
    expect(specFor("task.commented").webhookable).toBe(false);
    expect(specFor("task.mentioned").webhookable).toBe(false);
    expect(specFor("invoice.paid").webhookable).toBe(true);
  });

  it("classifies every event exactly once and leaves none unspecified", () => {
    // A new event added to the union without a catalogue entry
    // would otherwise silently deliver nowhere.
    const names = Object.keys(EVENT_CATALOGUE) as Array<keyof typeof EVENT_CATALOGUE>;
    expect(names).toHaveLength(17);
    for (const n of names) {
      expect(EVENT_CATALOGUE[n].name).toBe(n);
      expect(["money", "blocked-decision", "activity"]).toContain(EVENT_CATALOGUE[n].klass);
    }
  });

  it("keeps emailDefault consistent with class", () => {
    // The rule stated once, asserted rather than remembered.
    for (const spec of Object.values(EVENT_CATALOGUE)) {
      expect(spec.emailDefault).toBe(spec.klass !== "activity");
    }
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd apps/api && npx vitest run src/events/__tests__/catalogue.test.ts`
Expected: **FAIL** — `../catalogue` cannot be resolved.

- [ ] **Step 3: Implement**

A `Record` literal, one line per event. Derive `emailDefault` from `klass` rather than typing it per row, so the last test cannot drift.

- [ ] **Step 4: Run to verify it passes** — 7 tests.

- [ ] **Step 5: Commit**

---

### Task 3: The tables

**Files:**
- Create: `apps/api/drizzle/manual/<next>_events_and_webhooks.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/events-schema.integration.test.ts`

**Interfaces:**
- Produces: `domainEventTable`, `webhookEndpointTable`, `webhookDeliveryTable`, `eventPreferenceTable`; `notifications.workspace_id`

- [ ] **Step 1: Write the failing test**

```typescript
it("refuses an event with no workspace", async () => {
  // D15a, at the point it is most often broken. The literature
  // names queues and background paths as where tenant context
  // silently disappears.
  const db = getDatabase();
  await expect(
    db.insert(domainEventTable).values({
      name: "invoice.issued", subjectType: "invoice", subjectId: invoiceId,
      workspaceId: null as unknown as string, payload: {},
    }),
  ).rejects.toThrow();
});

it("refuses a second event for the same subject and dedupe key", async () => {
  // invoice.overdue is materialised on READ (D40). Without this
  // constraint an invoice goes overdue once per page view.
  const db = getDatabase();
  const row = {
    name: "invoice.overdue" as const, workspaceId, subjectType: "invoice",
    subjectId: invoiceId, dedupeKey: `invoice.overdue:${invoiceId}`, payload: {},
  };
  await db.insert(domainEventTable).values(row);
  await expect(db.insert(domainEventTable).values(row)).rejects.toThrow();
});

it("allows repeatable events to recur", async () => {
  // A null dedupe key must not collide with another null one.
  // The reason is the PARTIAL predicate — `WHERE dedupe_key IS
  // NOT NULL` keeps these rows out of the index entirely. (Plain
  // UNIQUE would also permit it, because Postgres treats NULLs as
  // distinct, but relying on that would break the day someone
  // "tidies" the index by dropping the WHERE clause.)
  const db = getDatabase();
  const row = {
    name: "invoice.issued" as const, workspaceId, subjectType: "invoice",
    subjectId: invoiceId, dedupeKey: null, payload: {},
  };
  await db.insert(domainEventTable).values(row);
  await db.insert(domainEventTable).values(row);
  const rows = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.subjectId, invoiceId));
  expect(rows).toHaveLength(2);
});

it("gives notifications a workspace", async () => {
  // The existing table has user_id and user_email and NO
  // workspace column at all, so nothing in it can be scoped.
  const cols = await getDatabase().execute(
    sql`select column_name from information_schema.columns
        where table_name = 'notifications' and column_name = 'workspace_id'`,
  );
  expect(cols).toHaveLength(1);
});

it("stores an endpoint secret that is never returned by a select of the list shape", async () => {
  const db = getDatabase();
  const [ep] = await db.insert(webhookEndpointTable).values({
    workspaceId, url: "https://hooks.example.com/x", secret: "whsec_test",
    events: ["invoice.paid"], isActive: true,
  }).returning();
  expect(ep.secret).toBe("whsec_test");
});

it("cascades deliveries when an endpoint is deleted", async () => {
  const db = getDatabase();
  await db.delete(webhookEndpointTable).where(eq(webhookEndpointTable.id, endpointId));
  const left = await db.select().from(webhookDeliveryTable)
    .where(eq(webhookDeliveryTable.endpointId, endpointId));
  expect(left).toHaveLength(0);
});
```

- [ ] **Step 2: Run and confirm it FAILS, not skips**

Run: `cd apps/api && npx vitest run src/database/__tests__/events-schema.integration.test.ts`
Expected: **FAIL**. If the output says *skipped*, the `connect()` gate did not reach the database and the run proved nothing — fix that first.

- [ ] **Step 3: Write the DDL**

```sql
-- Idempotent. Applied by: npm run db:migrate:manual
CREATE TABLE IF NOT EXISTS domain_events (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  subject_type  text NOT NULL,
  subject_id    text NOT NULL,
  -- NULL for repeatable events; set for materialised-on-read ones,
  -- which is what makes "overdue once, not once per page view" true.
  dedupe_key    text,
  actor_user_id text REFERENCES users(id) ON DELETE SET NULL,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_domain_event_dedupe
  ON domain_events (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_domain_events_workspace_created
  ON domain_events (workspace_id, created_at DESC);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS workspace_id text
  REFERENCES workspaces(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_notifications_workspace
  ON notifications (workspace_id);

CREATE TABLE IF NOT EXISTS event_preferences (
  id            text PRIMARY KEY,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  event_name    text NOT NULL,
  email_mode    text NOT NULL DEFAULT 'off',   -- off | immediate | digest
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_event_pref
  ON event_preferences (user_id, workspace_id, event_name);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  url           text NOT NULL,
  secret        text NOT NULL,
  events        jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active     boolean NOT NULL DEFAULT true,
  -- Set when consecutive failures cross the threshold. A dead
  -- endpoint is disabled with a visible reason, not retried forever.
  disabled_at     timestamptz,
  disabled_reason text,
  failure_streak  integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id            text PRIMARY KEY,
  endpoint_id   text NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_id      text NOT NULL REFERENCES domain_events(id) ON DELETE CASCADE,
  attempt       integer NOT NULL DEFAULT 0,
  state         text NOT NULL DEFAULT 'pending', -- pending|succeeded|failed
  response_code integer,
  error         text,
  next_attempt_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due
  ON webhook_deliveries (state, next_attempt_at);
```

Then mirror all four tables in `schema.ts` by hand, plus the `notifications.workspaceId` column. **`notifications.workspace_id` is nullable** — 2,872 existing rows have no workspace, and a `NOT NULL` here would fail on a table Task 1 may be about to empty anyway. New writes always set it; Task 5 asserts that.

- [ ] **Step 4: Apply and re-run**

```bash
cd apps/api && npm run db:migrate:manual && npx vitest run src/database/__tests__/events-schema.integration.test.ts
```
Expected: **PASS**, 6 tests.

- [ ] **Step 5: Commit**

---

### Task 4: `emitEvent` — one way in

**Files:**
- Create: `apps/api/src/events/emit.ts`
- Test: `apps/api/src/events/__tests__/emit.integration.test.ts`

**Interfaces:**
- Consumes: `EventName`, `specFor` (Task 2); `domainEventTable` (Task 3)
- Produces:

```typescript
export type EmitInput = {
  name: EventName;
  workspaceId: string;          // required by the type — D15a
  subjectType: string;
  subjectId: string;
  actorUserId?: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
  suppressDelivery?: boolean;   // bulk paths: Project 15 §4 rule 4
};

export async function emitEvent(
  tx: Transaction | Database,
  input: EmitInput,
): Promise<{ eventId: string; deduped: boolean }>;
```

- [ ] **Step 1: Write the failing test**

```typescript
it("persists an event and reports it as new", async () => {
  const r = await emitEvent(getDatabase(), {
    name: "invoice.issued", workspaceId, subjectType: "invoice", subjectId: invoiceId,
  });
  expect(r.deduped).toBe(false);
  expect(r.eventId).toBeTruthy();
});

it("is idempotent on a dedupe key and does not throw", async () => {
  // The materialise-on-read paths call this on every page view.
  // Raising would turn an invoice list into a 500 the second
  // time anyone opened it.
  const input = {
    name: "invoice.overdue" as const, workspaceId, subjectType: "invoice",
    subjectId: invoiceId, dedupeKey: `invoice.overdue:${invoiceId}`,
  };
  const first = await emitEvent(getDatabase(), input);
  const second = await emitEvent(getDatabase(), input);
  expect(first.deduped).toBe(false);
  expect(second.deduped).toBe(true);
  expect(second.eventId).toBe(first.eventId);
});

it("writes nothing outside the caller's transaction when it rolls back", async () => {
  // An event announcing an invoice that was never issued is
  // worse than no event. Emission joins the caller's tx.
  const db = getDatabase();
  await db.transaction(async (tx) => {
    await emitEvent(tx, {
      name: "invoice.issued", workspaceId, subjectType: "invoice", subjectId: "rolled-back",
    });
    throw new Error("deliberate rollback");
  }).catch(() => undefined);

  const rows = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.subjectId, "rolled-back"));
  expect(rows).toHaveLength(0);
});

it("delivers to no sink when suppressed", async () => {
  // Project 15: an import writes thousands of rows in one action.
  // ALL THREE sinks must stay quiet — checking only the bell would
  // pass while every webhook subscriber got a few thousand POSTs,
  // which is the actual failure this flag prevents.
  await emitEvent(getDatabase(), {
    name: "invoice.issued", workspaceId, subjectType: "invoice",
    subjectId: importedInvoiceId, suppressDelivery: true,
  });
  const db = getDatabase();

  const notifs = await db.select().from(notificationTable)
    .where(eq(notificationTable.resourceId, importedInvoiceId));
  expect(notifs).toHaveLength(0);

  const [event] = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.subjectId, importedInvoiceId));
  const deliveries = await db.select().from(webhookDeliveryTable)
    .where(eq(webhookDeliveryTable.eventId, event.id));
  expect(deliveries).toHaveLength(0);

  expect(emailSendSpy).not.toHaveBeenCalled();
});

it("still records a suppressed event", async () => {
  // Suppression is about delivery, not about history. The
  // import happened and the row should say so.
  const rows = await getDatabase().select().from(domainEventTable)
    .where(eq(domainEventTable.subjectId, importedInvoiceId));
  expect(rows).toHaveLength(1);
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Implement**

Insert with `ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`, then `RETURNING id`; on an empty return, select the existing row and report `deduped: true`. Fan-out to sinks happens **after** the insert, inside the same transaction for the in-app sink and **after commit** for email and webhooks — a delivered email for a rolled-back invoice cannot be recalled.

**The `tx`-versus-singleton trap applies here** (the constraint Project 3's plan names): a helper reaching for `getDatabase()` inside a transaction writes on a *different connection*, outside the transaction, and the atomicity is fake while every test passes. `emitEvent` takes its handle as the first argument for exactly this reason.

- [ ] **Step 4: Run to verify it passes** — 5 tests.

- [ ] **Step 5: Commit**

---

### Task 5: The in-app sink

**Files:**
- Create: `apps/api/src/events/sinks/in-app.ts`, `apps/api/src/events/lib/recipients.ts`
- Test: `apps/api/src/events/__tests__/in-app-sink.integration.test.ts`

**Interfaces:**
- Produces: `deliverInApp(tx, event, recipients): Promise<void>`; `recipientsFor(tx, event): Promise<Recipient[]>` where `Recipient = { userId: string; email: string }`

- [ ] **Step 1: Write the failing test**

```typescript
it("writes one notification per recipient, with a workspace", async () => {
  await emitEvent(getDatabase(), {
    name: "invoice.overdue", workspaceId, subjectType: "invoice",
    subjectId: invoiceId, dedupeKey: `invoice.overdue:${invoiceId}`,
  });
  const rows = await getDatabase().select().from(notificationTable)
    .where(eq(notificationTable.resourceId, invoiceId));
  expect(rows.length).toBeGreaterThan(0);
  // Every new row is scoped. The 2,872 pre-existing rows are not,
  // which is why the column is nullable and this assertion is here.
  expect(rows.every((r) => r.workspaceId === workspaceId)).toBe(true);
});

it("never notifies the actor about their own action", async () => {
  await emitEvent(getDatabase(), {
    name: "invoice.issued", workspaceId, subjectType: "invoice",
    subjectId: invoiceId, actorUserId: managerId,
  });
  const rows = await getDatabase().select().from(notificationTable)
    .where(eq(notificationTable.resourceId, invoiceId));
  expect(rows.map((r) => r.userId)).not.toContain(managerId);
});

it("never notifies someone outside the workspace", async () => {
  // D15a. The most consequential test in this task.
  const rows = await getDatabase().select().from(notificationTable)
    .where(eq(notificationTable.resourceId, invoiceId));
  const outsiders = rows.filter((r) => r.userId === otherWorkspaceUserId);
  expect(outsiders).toHaveLength(0);
});

it("populates both user_id and user_email", async () => {
  // The table requires BOTH and both are NOT NULL. Writing only
  // user_id fails at insert; writing only user_email orphans the
  // row against the newer FK convention.
  const [row] = await getDatabase().select().from(notificationTable)
    .where(eq(notificationTable.resourceId, invoiceId)).limit(1);
  expect(row.userId).toBeTruthy();
  expect(row.userEmail).toContain("@");
});

it("is idempotent with the event", async () => {
  // A deduped event delivers nothing a second time.
  const input = {
    name: "invoice.overdue" as const, workspaceId, subjectType: "invoice",
    subjectId: invoiceId, dedupeKey: `invoice.overdue:${invoiceId}`,
  };
  await emitEvent(getDatabase(), input);
  await emitEvent(getDatabase(), input);
  const rows = await getDatabase().select().from(notificationTable)
    .where(eq(notificationTable.resourceId, invoiceId));
  expect(rows).toHaveLength(1);
});
```

- [ ] **Step 2–3: Run, then implement**

`recipientsFor` is a switch on event class, and it is the file where "who cares" lives so no controller has to guess:

- `invoice.*`, `payment.*`, `budget.exceeded`, `engagement.ending` → workspace members holding `canManageClients`.
- `timesheet.submitted` → members holding `canApproveTime`, minus the submitter.
- `timesheet.approved` / `rejected` → the submitter.
- `approval.requested` → the assignee; `approval.decided` → the requester.
- `proposal.*` → the proposal's owner.
- `task.*` → mentioned users plus watchers, minus the author (Project 4 §6.4 owns the fan-out; this sink calls it).

**Every branch filters by workspace membership**, and the third test exists because that is the one an implementer skips.

- [ ] **Step 4: Run to verify it passes** — 5 tests.

- [ ] **Step 5: Commit**

---

### Task 6: Preferences, and the default rule

**Files:**
- Create: `apps/api/src/events/lib/preferences.ts`
- Test: `apps/api/src/events/__tests__/preferences.integration.test.ts`

**Interfaces:**
- Produces: `emailModeFor(tx, userId, workspaceId, name): Promise<"off" | "immediate" | "digest">`; `setEmailMode(tx, …): Promise<void>`

- [ ] **Step 1: Write the failing test**

```typescript
it("falls back to the catalogue default when nothing is set", async () => {
  expect(await emailModeFor(db, userId, workspaceId, "invoice.overdue")).toBe("immediate");
  expect(await emailModeFor(db, userId, workspaceId, "task.mentioned")).toBe("off");
});

it("lets a person turn a money event off", async () => {
  // Conservative defaults are not a lock. Someone who does not
  // want these emails must be able to stop them, or they filter
  // the sender and lose the ones that matter.
  await setEmailMode(db, userId, workspaceId, "invoice.overdue", "off");
  expect(await emailModeFor(db, userId, workspaceId, "invoice.overdue")).toBe("off");
});

it("refuses immediate for an activity event and stores digest instead", async () => {
  // Project 4 §6.4: digest-only when on. Enforced here rather
  // than in the UI, because the UI is not the only caller.
  await setEmailMode(db, userId, workspaceId, "task.mentioned", "immediate");
  expect(await emailModeFor(db, userId, workspaceId, "task.mentioned")).toBe("digest");
});

it("keeps preferences per workspace", async () => {
  // Someone in two workspaces may want noise from one and not
  // the other; a global preference makes that impossible.
  await setEmailMode(db, userId, workspaceA, "invoice.overdue", "off");
  expect(await emailModeFor(db, userId, workspaceB, "invoice.overdue")).toBe("immediate");
});

it("rejects an unknown event name", async () => {
  await expect(
    setEmailMode(db, userId, workspaceId, "invoice.exploded" as EventName, "off"),
  ).rejects.toThrow();
});
```

- [ ] **Step 2–5: Run, implement, verify, commit** — 5 tests.

---

### Task 7: Email that actually sends

**Files:**
- Create: `apps/api/src/events/sinks/email.ts`
- Modify: the email service Task 1 chose; delete the two it rejected
- Test: `apps/api/src/events/__tests__/email-sink.test.ts`

**Interfaces:**
- Produces:

```typescript
export type EmailDeps = {
  send: (to: string, subject: string, body: string) => Promise<boolean>;
  modes: Record<string, "off" | "immediate" | "digest">;  // keyed by userId
};

export async function deliverEmail(
  event: DomainEvent,
  recipients: Recipient[],
  deps: EmailDeps,
): Promise<{ sent: number; skipped: number }>;
```

**The transport and the modes are injected**, so this file has no database and no SMTP client in it. That is what lets every test below be a unit test with a `vi.fn()` rather than an integration test that needs a mail server to prove a routing rule.

- [ ] **Step 1: Write the failing test**

```typescript
it("sends to recipients whose mode is immediate", async () => {
  const send = vi.fn().mockResolvedValue(true);
  const r = await deliverEmail(overdueEvent, [alice, bob], { send, modes: { alice: "immediate", bob: "off" } });
  expect(send).toHaveBeenCalledTimes(1);
  expect(r.sent).toBe(1);
  expect(r.skipped).toBe(1);
});

it("never sends to a client contact", async () => {
  // Spec §6. This project has internal recipients only, and
  // Project 9 owns the widening. The boundary is asserted, not
  // remembered, because it erodes one ticket at a time.
  const send = vi.fn();
  await deliverEmail(approvalEvent, [clientContact], { send, modes: { client: "immediate" } });
  expect(send).not.toHaveBeenCalled();
});

it("reports a transport failure rather than swallowing it", async () => {
  // The defect this project exists to fix is a sender that
  // logs a warning and returns false. Silence is the bug.
  const send = vi.fn().mockRejectedValue(new Error("SMTP 550"));
  await expect(
    deliverEmail(overdueEvent, [alice], { send, modes: { alice: "immediate" } }),
  ).rejects.toThrow(/SMTP 550/);
});

it("does not send for a digest-mode recipient", async () => {
  const send = vi.fn();
  await deliverEmail(mentionEvent, [alice], { send, modes: { alice: "digest" } });
  expect(send).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run to confirm failure**

- [ ] **Step 3: Implement, and make the transport real**

Give the surviving service a configured SMTP transport. **A production path that logs and returns `false` is not an implementation of this task** — it is the defect (§6). If SMTP is unconfigured, the sink must *throw at startup*, not at send time, so a misconfiguration is loud on deploy rather than silent for a week.

- [ ] **Step 4: Delete the two rejected email services** in this commit, with their imports rewired.

- [ ] **Step 5: Run to verify it passes** — 4 tests. Then commit.

---

### Task 8: `invoice.overdue` and `engagement.ending`, materialised on read

The two events with no actor, and the reason this project needs no scheduler (D38, D40).

**Files:**
- Create: `apps/api/src/events/materialise/overdue.ts`, `apps/api/src/events/materialise/engagement-ending.ts`
- Modify: `apps/api/src/invoices/index.ts` (list route), `apps/api/src/clients/index.ts` (engagement list)
- Test: `apps/api/src/events/__tests__/materialise.integration.test.ts`

**Interfaces:**
- Produces:

```typescript
// `only*` narrows the sweep to one row. It exists FOR THE TESTS —
// each assertion below needs to isolate one invoice from the
// fixture set — and it is also what the retrofit in Task 11 uses
// to check a single invoice cheaply on a detail page.
export type MaterialiseOptions = { onlyInvoice?: string };
export type EndingOptions = { onlyEngagement?: string };

export async function materialiseOverdue(
  tx: Transaction | Database,
  workspaceId: string,
  now: Date,
  options?: MaterialiseOptions,
): Promise<number>;   // how many were NEWLY raised

export async function materialiseEngagementEnding(
  tx: Transaction | Database,
  workspaceId: string,
  now: Date,
  options?: EndingOptions,
): Promise<number>;
```

- [ ] **Step 1: Write the failing test**

```typescript
it("raises overdue once, however many times the list is opened", async () => {
  const now = new Date("2026-04-01T00:00:00Z");
  expect(await materialiseOverdue(db, workspaceId, now)).toBe(1);
  expect(await materialiseOverdue(db, workspaceId, now)).toBe(0);
  expect(await materialiseOverdue(db, workspaceId, now)).toBe(0);
});

it("does not raise overdue for a paid invoice", async () => {
  // Paid after the due date is late, not outstanding. Telling
  // someone a settled invoice is overdue is worse than silence.
  const now = new Date("2026-04-01T00:00:00Z");
  expect(await materialiseOverdue(db, workspaceId, now, { onlyInvoice: paidLateInvoiceId })).toBe(0);
});

it("does not raise overdue for a draft or a voided invoice", async () => {
  const now = new Date("2026-04-01T00:00:00Z");
  expect(await materialiseOverdue(db, workspaceId, now, { onlyInvoice: draftInvoiceId })).toBe(0);
  expect(await materialiseOverdue(db, workspaceId, now, { onlyInvoice: voidedInvoiceId })).toBe(0);
});

it("uses the workspace timezone for the boundary", async () => {
  // D19. An invoice due 31 March is not overdue at 00:30 on
  // 1 April in a workspace running UTC-5, and a client in that
  // workspace would be told they were late while their own
  // calendar says otherwise.
  await setWorkspaceTimezone(workspaceId, "America/New_York");
  const justAfterUtcMidnight = new Date("2026-04-01T00:30:00Z");
  expect(await materialiseOverdue(db, workspaceId, justAfterUtcMidnight)).toBe(0);
});

it("raises engagement.ending inside the notice window and not before", async () => {
  // ends_on 2026-04-30, 14-day window.
  expect(await materialiseEngagementEnding(db, workspaceId, new Date("2026-04-10T00:00:00Z"))).toBe(0);
  expect(await materialiseEngagementEnding(db, workspaceId, new Date("2026-04-20T00:00:00Z"))).toBe(1);
});

it("never raises engagement.ending for an open-ended engagement", async () => {
  // ends_on is nullable for open-ended retainers (Project 1).
  // A null must read as "no end", never as "ended long ago".
  expect(
    await materialiseEngagementEnding(db, workspaceId, new Date("2030-01-01T00:00:00Z"),
      { onlyEngagement: openEndedId }),
  ).toBe(0);
});

it("scopes to one workspace", async () => {
  const raised = await materialiseOverdue(db, workspaceId, new Date("2030-01-01T00:00:00Z"));
  const otherEvents = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.workspaceId, otherWorkspaceId));
  expect(otherEvents).toHaveLength(0);
  expect(raised).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Implement**

Both are a `SELECT` for candidates followed by `emitEvent` with a dedupe key of `invoice.overdue:<id>` / `engagement.ending:<id>`. **The uniqueness constraint does the work** — do not add a "have I already?" read, which races with itself under two concurrent page loads.

Call them from the list routes, **after** the response data is gathered and never blocking it: if materialisation throws, the list still renders. A failure to notify must not become a failure to show someone their invoices.

- [ ] **Step 4: Run to verify it passes** — 7 tests.

- [ ] **Step 5: Commit**

---

### Task 9: Webhook endpoints, signed

**Files:**
- Create: `apps/api/src/webhooks/index.ts`, `apps/api/src/webhooks/lib/sign.ts`
- Modify: `apps/api/src/index.ts` (mount `/api/webhooks`)
- Test: `apps/api/src/webhooks/__tests__/sign.test.ts`, `apps/api/src/webhooks/__tests__/endpoints.integration.test.ts`

**Interfaces:**
- Produces: `signPayload(secret, timestamp, body): string`; `verifySignature(secret, header, body, now): boolean`; REST routes `GET|POST|PATCH|DELETE /api/webhooks/endpoints`, `GET /api/webhooks/deliveries`, `POST /api/webhooks/deliveries/:id/redeliver`

- [ ] **Step 1: Write the failing test**

```typescript
it("produces a stable signature for the same input", () => {
  const a = signPayload("whsec_x", 1735689600, '{"a":1}');
  const b = signPayload("whsec_x", 1735689600, '{"a":1}');
  expect(a).toBe(b);
});

it("changes when the body changes by one byte", () => {
  expect(signPayload("whsec_x", 1735689600, '{"a":1}'))
    .not.toBe(signPayload("whsec_x", 1735689600, '{"a":2}'));
});

it("rejects a replayed signature outside the tolerance", () => {
  // The timestamp is IN the signed material, so an attacker
  // cannot move it without invalidating the signature — and a
  // captured request stops working after the window.
  const ts = 1735689600;
  const header = `t=${ts},v1=${signPayload("whsec_x", ts, "{}")}`;
  expect(verifySignature("whsec_x", header, "{}", new Date(ts * 1000))).toBe(true);
  expect(verifySignature("whsec_x", header, "{}", new Date((ts + 3600) * 1000))).toBe(false);
});

it("compares in constant time", () => {
  // Asserted structurally: the implementation must use
  // timingSafeEqual. A === comparison leaks the secret one
  // byte at a time to anyone who can measure.
  const src = readFileSync(join(__dirname, "..", "lib", "sign.ts"), "utf8");
  expect(src).toContain("timingSafeEqual");
  expect(src).not.toMatch(/expected\s*===\s*provided/);
});

it("never returns an endpoint secret over the API", async () => {
  const res = await app.request("/api/webhooks/endpoints", {}, managerSession);
  const body = await res.json();
  expect(JSON.stringify(body)).not.toContain("whsec_");
});

it("shows the secret exactly once, at creation", async () => {
  const res = await app.request("/api/webhooks/endpoints", {
    method: "POST",
    body: JSON.stringify({ url: "https://hooks.example.com/x", events: ["invoice.paid"] }),
  }, managerSession);
  expect((await res.json()).secret).toMatch(/^whsec_/);
});

it("refuses an endpoint in another workspace", async () => {
  const res = await app.request(`/api/webhooks/endpoints/${otherWorkspaceEndpointId}`,
    { method: "DELETE" }, managerSession);
  expect(res.status).toBe(404);
});

it("refuses an event name that is not in the catalogue", async () => {
  const res = await app.request("/api/webhooks/endpoints", {
    method: "POST",
    body: JSON.stringify({ url: "https://x.example.com", events: ["invoice.exploded"] }),
  }, managerSession);
  expect(res.status).toBe(400);
});

it("refuses a non-https url", async () => {
  const res = await app.request("/api/webhooks/endpoints", {
    method: "POST",
    body: JSON.stringify({ url: "http://x.example.com", events: ["invoice.paid"] }),
  }, managerSession);
  expect(res.status).toBe(400);
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

HMAC-SHA256 over `${timestamp}.${body}`, header `t=<unix>,v1=<hex>`, five-minute tolerance, `crypto.timingSafeEqual`. Routes guarded by `canManageWorkspace` and **scoped by `workspaceId` in the `WHERE` clause, not by a check afterwards** — the repo has four documented scoping failures, and a 404-not-403 for another workspace's row is the fail-closed shape.

**Not-a-`GET`-away:** the secret is returned only in the creation response. There is no "reveal secret" endpoint; a lost secret is rotated.

- [ ] **Step 4: Run to verify it passes** — 9 tests.

- [ ] **Step 5: Commit**

---

### Task 10: Delivery — retry, backoff, and an endpoint that dies visibly

**Files:**
- Create: `apps/api/src/webhooks/lib/deliver.ts`, `apps/api/src/events/sinks/webhook.ts`
- Test: `apps/api/src/webhooks/__tests__/deliver.integration.test.ts`

**Interfaces:**
- Produces: `queueDeliveries(tx, event): Promise<number>`; `attemptDelivery(deliveryId, fetchImpl?): Promise<"succeeded" | "retrying" | "failed">`; `drainDue(now, limit): Promise<number>`

- [ ] **Step 1: Write the failing test**

```typescript
it("queues one delivery per subscribed endpoint", async () => {
  // Two endpoints subscribe to invoice.paid, one does not.
  expect(await queueDeliveries(db, invoicePaidEvent)).toBe(2);
});

it("queues nothing for a non-webhookable event", async () => {
  // Task chatter never leaves the building (spec §5).
  expect(await queueDeliveries(db, taskCommentedEvent)).toBe(0);
});

it("queues nothing for a disabled endpoint", async () => {
  await db.update(webhookEndpointTable).set({ isActive: false })
    .where(eq(webhookEndpointTable.id, endpointId));
  expect(await queueDeliveries(db, invoicePaidEvent)).toBe(0);
});

it("marks a 2xx as succeeded", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
  expect(await attemptDelivery(deliveryId, fetchImpl)).toBe("succeeded");
});

it("retries a 500 with a growing delay", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("", { status: 500 }));
  expect(await attemptDelivery(deliveryId, fetchImpl)).toBe("retrying");
  const [d1] = await db.select().from(webhookDeliveryTable).where(eq(webhookDeliveryTable.id, deliveryId));
  const firstGap = d1.nextAttemptAt!.getTime() - Date.now();

  await attemptDelivery(deliveryId, fetchImpl);
  const [d2] = await db.select().from(webhookDeliveryTable).where(eq(webhookDeliveryTable.id, deliveryId));
  const secondGap = d2.nextAttemptAt!.getTime() - Date.now();
  expect(secondGap).toBeGreaterThan(firstGap);
});

it("does not retry a 400", async () => {
  // A malformed payload will be malformed again. Retrying a
  // client error is how queues become landfill.
  const fetchImpl = vi.fn().mockResolvedValue(new Response("", { status: 400 }));
  expect(await attemptDelivery(deliveryId, fetchImpl)).toBe("failed");
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("disables an endpoint after the failure threshold, with a reason", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("", { status: 502 }));
  for (let i = 0; i < 10; i++) await attemptDelivery(await freshDelivery(), fetchImpl);
  const [ep] = await db.select().from(webhookEndpointTable).where(eq(webhookEndpointTable.id, endpointId));
  expect(ep.isActive).toBe(false);
  expect(ep.disabledReason).toMatch(/502/);
  expect(ep.disabledAt).toBeTruthy();
});

it("resets the failure streak on a success", async () => {
  const ok = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
  await attemptDelivery(await freshDelivery(), ok);
  const [ep] = await db.select().from(webhookEndpointTable).where(eq(webhookEndpointTable.id, endpointId));
  expect(ep.failureStreak).toBe(0);
});

it("signs what it sends", async () => {
  let seen: RequestInit | undefined;
  const fetchImpl = vi.fn().mockImplementation((_u, init) => { seen = init; return Promise.resolve(new Response("", { status: 200 })); });
  await attemptDelivery(deliveryId, fetchImpl);
  const sig = (seen!.headers as Record<string, string>)["Meridian-Signature"];
  expect(verifySignature(endpointSecret, sig, seen!.body as string, new Date())).toBe(true);
});

it("sends a timeout to retrying, not to failed", async () => {
  const fetchImpl = vi.fn().mockRejectedValue(Object.assign(new Error("timeout"), { name: "AbortError" }));
  expect(await attemptDelivery(deliveryId, fetchImpl)).toBe("retrying");
});
```

- [ ] **Step 2: Run and confirm failure**

- [ ] **Step 3: Implement**

Backoff `1m, 5m, 30m, 2h, 6h`, then give up on that delivery. Ten consecutive endpoint failures disable it. Every attempt has a **timeout** (10s) and follows **no redirects** — a webhook URL that redirects is a URL the subscriber did not register.

**`drainDue` is where the scheduler question lands.** Per §6's trust gradient, deliveries are a *convenience*: attempt them inline after commit, and let `drainDue` catch stragglers when called. Whether a cron calls it is Task 1's decision; **the function must be correct without one**, and a webhook is never money-correctness.

- [ ] **Step 4: Run to verify it passes** — 10 tests.

- [ ] **Step 5: Commit**

---

### Task 11: Retrofit the features that already exist

Spec §5: Projects 3 and 12 ship before this one and write invoices and proposals with no events at all. Their emission points are added **here**.

**Files:**
- Modify: `apps/api/src/invoices/controllers/issue-invoice.ts`, `mark-paid-invoice.ts`
- Modify: `apps/api/src/proposals/controllers/{accept,decline,view}-proposal.ts`
- Test: `apps/api/src/events/__tests__/retrofit.integration.test.ts`

**Interfaces:**
- Consumes: `emitEvent` (Task 4)

- [ ] **Step 1: Write the failing test**

```typescript
it("emits invoice.issued inside the issuing transaction", async () => {
  await issueInvoice({ invoiceId, actorUserId: managerId });
  const [ev] = await db.select().from(domainEventTable)
    .where(and(eq(domainEventTable.name, "invoice.issued"), eq(domainEventTable.subjectId, invoiceId)));
  expect(ev).toBeTruthy();
  expect(ev.workspaceId).toBe(workspaceId);
});

it("emits nothing when issuing fails", async () => {
  // The invoice number is allocated in the same transaction
  // (D12). An event for an invoice that was never issued would
  // announce a number that does not exist.
  await expect(issueInvoice({ invoiceId: alreadyIssuedId })).rejects.toThrow();
  const evs = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.subjectId, alreadyIssuedId));
  expect(evs).toHaveLength(0);
});

it("emits invoice.paid with the amount and the balance", async () => {
  await markPaid({ invoiceId, amount: 50000, actorUserId: managerId });
  const [ev] = await db.select().from(domainEventTable)
    .where(and(eq(domainEventTable.name, "invoice.paid"), eq(domainEventTable.subjectId, invoiceId)));
  expect(ev.payload).toMatchObject({ amountMinor: 50000, currency: "GBP" });
});

it("emits proposal.viewed at most once per day per proposal", async () => {
  // A prospect refreshing a proposal five times is not five
  // events. Without a dedupe key this is the noisiest event
  // in the catalogue, and it is the one on a PUBLIC route.
  await viewProposal({ token });
  await viewProposal({ token });
  const evs = await db.select().from(domainEventTable)
    .where(and(eq(domainEventTable.name, "proposal.viewed"), eq(domainEventTable.subjectId, proposalId)));
  expect(evs).toHaveLength(1);
});

it("does not emit invoice.overdue from the issuing path", async () => {
  // Overdue is materialised on read and owned by Task 8. Two
  // producers for one event is how it fires twice.
  const evs = await db.select().from(domainEventTable)
    .where(eq(domainEventTable.name, "invoice.overdue"));
  expect(evs).toHaveLength(0);
});
```

- [ ] **Step 2–3: Run, then implement**

Each retrofit is **one line inside an existing transaction**, passing `tx`. Do not restructure the controllers. `proposal.viewed` uses a dedupe key of `proposal.viewed:<id>:<yyyy-mm-dd in workspace tz>`.

`payment.*` is emitted by **Project 14 when it lands** — it is not retrofitted here, because there is nothing to retrofit and D49 has reopened that project's position. The catalogue carries the names so the contract is fixed; the emission point is Project 14's task.

- [ ] **Step 4: Run to verify it passes** — 5 tests. Then commit.

---

### Task 12: Web — the bell, preferences, webhook settings

**Files:**
- Create: `apps/web/src/components/notifications/notification-bell.tsx`, `apps/web/src/routes/dashboard/settings/notifications.tsx`, `apps/web/src/routes/dashboard/settings/webhooks.tsx`
- Test: `apps/web/src/components/notifications/__tests__/notification-bell.test.tsx`, `apps/web/src/routes/dashboard/settings/__tests__/webhooks.test.tsx`

- [ ] **Step 1: Write the failing test**

There is no *exported* `jsonResponse` helper in the repo — `lib/api/__tests__/api-error.test.ts` defines one file-locally. Follow that precedent and define it at the top of this file rather than importing one that does not exist:

```typescript
const jsonResponse = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as unknown as Response;

it("links a notification to the thing, not to a list", async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse([
    { id: "n1", type: "invoice.overdue", resourceType: "invoice", resourceId: "inv-9", title: "Invoice INV-2026-0004 is overdue" },
  ]));
  render(<NotificationBell />, { wrapper });
  const link = await screen.findByRole("link", { name: /INV-2026-0004/ });
  expect(link).toHaveAttribute("href", "/dashboard/invoices/inv-9");
});

it("marks overdue as needing attention and a mention as not", async () => {
  // If everything is urgent the badge is decoration (spec §9).
  render(<NotificationBell />, { wrapper });
  const overdue = await screen.findByTestId("notification-n1");
  expect(overdue).toHaveAttribute("data-attention", "true");
  const mention = await screen.findByTestId("notification-n2");
  expect(mention).toHaveAttribute("data-attention", "false");
});

it("does not convey attention by colour alone", async () => {
  // D34. The red dot needs a word next to it.
  const overdue = await screen.findByTestId("notification-n1");
  expect(overdue).toHaveTextContent(/overdue/i);
});

it("says what a failing endpoint did, in words", async () => {
  global.fetch = vi.fn().mockResolvedValue(jsonResponse([{
    id: "ep1", url: "https://hooks.example.com/x", isActive: false,
    disabledReason: "502 from your endpoint", disabledAt: "2026-08-30T10:00:00Z",
  }]));
  render(<WebhookSettings />, { wrapper });
  expect(await screen.findByText(/502 from your endpoint/)).toBeInTheDocument();
  // Never a green dot that means nothing.
  expect(screen.queryByTestId("status-dot-only")).not.toBeInTheDocument();
});

it("offers redeliver on a failed delivery", async () => {
  render(<WebhookSettings />, { wrapper });
  expect(await screen.findByRole("button", { name: /redeliver/i })).toBeEnabled();
});

it("shows the secret once and never again", async () => {
  const { rerender } = render(<WebhookSettings />, { wrapper });
  // After creation the response carries it…
  expect(await screen.findByText(/whsec_/)).toBeInTheDocument();
  rerender(<WebhookSettings />);
  await waitFor(() => expect(screen.queryByText(/whsec_/)).not.toBeInTheDocument());
});
```

- [ ] **Step 2–5: Run, implement, verify, commit** — 6 tests.

Preferences render **grouped by class** — "Money", "Waiting on you", "Activity" — with the defaults visible, so someone can see that activity is off without toggling anything.

---

### Task 13: Verify end to end

- [ ] **Step 1: Run everything**

```bash
cd apps/api && npm run test:run && npm run typecheck && npm run lint
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: `tests/unit/Validator.test.ts` fails on an undefined `fail()` global (13 pre-existing); web collects `e2e/*.spec.ts` that vitest should not. Both suites flake — re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

1. Issue an invoice with a due date in the past. Open the invoice list. **It reads overdue, and the bell has one item.** Reload five times — **still one item.**
2. That item links to the invoice itself.
3. Mark it paid. **No new overdue event appears** on the next list load.
4. Turn `invoice.overdue` email off in settings; issue another. **In-app yes, email no.**
5. Register a webhook against `https://webhook.site/...` for `invoice.paid`. Mark an invoice paid. **It arrives, signed**, and verifies against the secret.
6. Point an endpoint at a URL returning 502. Watch the delivery log show attempts with growing gaps, then the endpoint **disabled with "502 from your endpoint"**.
7. Redeliver a failed delivery after fixing the receiver. **It succeeds.**
8. Comment on a task mentioning someone. **Bell yes, email no, webhook never** — check the delivery log is empty.
9. Sign in as a member of another workspace. **None of the above is visible.**

- [ ] **Step 3: Commit**

---

## Definition of done

1. The notification module's fate is decided and written down (D43), and this project follows it.
2. Every event in the catalogue carries a workspace and cannot be constructed without one.
3. `invoice.overdue` and `engagement.ending` are produced on read, idempotently, with no scheduler.
4. Email sends for real, is opt-in per event type per workspace, and never reaches a client.
5. Money events and blocked decisions default on; activity defaults off and is digest-only.
6. A signed, retried, inspectable webhook delivers the same events; task chatter never leaves.
7. A dead endpoint is disabled with a reason a person can read.
8. Imported and bulk-written rows emit nothing.
9. No notification exists that a user cannot act on.
