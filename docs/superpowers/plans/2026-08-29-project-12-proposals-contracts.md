# Proposals & Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Meridian the front half of quote-to-cash — a proposal a prospect can open without an account, read, and sign, which on acceptance becomes an engagement carrying copied terms.

**Architecture:** A proposal is a draft engagement with a client-facing face: it carries the Project 1 term columns, validated by the *same* `validateEngagement`, and on acceptance copies them into a real engagement in one transaction with the signature. Access for the unauthenticated signer is a single high-entropy, expiring, revocable, single-purpose token — the one place in this program where a public link is justified. Every view and decision is an append-only event carrying a content hash.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Query (web), Vitest both sides. `react-markdown` + `remark-gfm` for the body — **never `rehype-raw`**.

**Spec:** `docs/superpowers/specs/2026-08-29-project-12-proposals-contracts-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1 and 2.** The five-role set (P0 T5), `clients` and `engagements` (P1 T2), `canManageClients` (P1 T4), `validateEngagement` (P1 T8), `lib/money.ts` (P1 T1). If any is absent, run it first rather than stubbing it.
- **Money is integer minor units. Time is seconds.**
- **Terms are copied onto the engagement, never referenced.** A proposal records what was agreed on a date and must not change when the engagement does.
- **The public token grants read of one proposal and a decision on that proposal. Nothing else, ever.** It is not a session. Any task that widens it is wrong.
- **`validateEngagement` is shared with Project 1 — one function, not a copy.** If proposals need a rule Project 1 lacks, add it there and let both callers get it.
- **Never `rehype-raw`**, and no `dangerouslySetInnerHTML` anywhere in the render path.
- **Schema changes: explicit idempotent DDL** in `apps/api/drizzle/manual/NNNN_*.sql`, applied with `npm run db:migrate:manual`. Not `db:push` — it needs a TTY and asks whether a new table is a rename.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`, then `describe.skipIf(!dbAvailable)`. Confirm the run says *failed*, never *skipped*.
- **Web tests mock fetch the repo's way:** `global.fetch = vi.fn()`. No MSW.
- **Authenticated web `fetch` passes `credentials: "include"`.** The public proposal view deliberately does **not** — it must work with no cookie at all.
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
| `apps/api/drizzle/manual/<next>_proposals.sql` | Four tables |
| `apps/api/src/proposals/index.ts` | Authenticated routes |
| `apps/api/src/proposals/public.ts` | The unauthenticated token routes |
| `apps/api/src/proposals/controllers/{create,list,get,update,send,withdraw}-proposal.ts` | Authoring |
| `apps/api/src/proposals/controllers/{accept,decline}-proposal.ts` | The signer's side |
| `apps/api/src/proposals/lib/proposal-token.ts` | Mint, hash, verify, revoke |
| `apps/api/src/proposals/lib/content-hash.ts` | Hash what was sent |
| `apps/api/src/proposals/lib/record-event.ts` | Append-only audit |

**Created — Web**

| File | Responsibility |
|---|---|
| `routes/dashboard/proposals.tsx`, `proposals.$proposalId.tsx` | Authoring |
| `routes/p.$token.tsx` | **Public** — no dashboard chrome, no auth |
| `components/proposals/proposal-editor.tsx`, `proposal-lines.tsx` | Authoring |
| `components/proposals/proposal-view.tsx` | What the client reads |
| `components/proposals/signature-ceremony.tsx` | Consent, name, accept |

---

# Phase A — Schema

---

### Task 1: The four tables

**Files:**
- Create: `apps/api/drizzle/manual/<next>_proposals.sql`
- Modify: `apps/api/src/database/schema.ts`
- Test: `apps/api/src/database/__tests__/proposals-schema.integration.test.ts`

**Interfaces:**
- Produces: `proposalTable`, `proposalLineTable`, `proposalEventTable`, `proposalSignatureTable`

- [ ] **Step 1: Write the failing test**

```typescript
it("stores a proposal with engagement terms", async () => {
  const db = getDatabase();
  const [p] = await db.insert(proposalTable).values({
    workspaceId, clientId, title: "Website rebuild",
    engagementType: "fixed_fee", budgetAmount: 1500000, currency: "GBP",
  }).returning();
  expect(p.status).toBe("draft");
  expect(p.engagementId).toBeNull();
});

it("defaults status to draft", async () => { /* fail-closed: nothing is sent by accident */ });

it("refuses two proposals with the same number in one workspace", async () => {
  const db = getDatabase();
  await db.insert(proposalTable).values({ workspaceId, clientId, title: "A", number: "P-001" });
  await expect(
    db.insert(proposalTable).values({ workspaceId, clientId, title: "B", number: "P-001" }),
  ).rejects.toThrow();
});

it("keeps lines in order", async () => { /* position */ });

it("cascades lines when a draft proposal is deleted", async () => { /* ... */ });

it("has no update path for events", async () => {
  // Append-only. The audit trail is the evidence; a mutable
  // audit trail is not evidence of anything.
  const db = getDatabase();
  await db.insert(proposalEventTable).values({
    proposalId, type: "created", occurredAt: new Date(),
  });
  // asserted by the absence of an update controller, and by
  // the DB grant in step 3 if the deployment supports it
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

Run: `cd apps/api && npx vitest run src/database/__tests__/proposals-schema.integration.test.ts`

- [ ] **Step 3: Write the DDL**

```sql
-- 0006_proposals.sql
--
-- The front half of quote-to-cash. A proposal is a draft
-- engagement with a client-facing face: it carries the Project 1
-- term columns and, on acceptance, COPIES them into a real
-- engagement. Copied, never referenced - a proposal records what
-- was agreed on a date, and must not change when the engagement
-- does.
--
-- Money is integer minor units. Idempotent.

CREATE TABLE IF NOT EXISTS proposals (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  client_id     text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  -- Human reference. Deliberately NOT gapless: this is not an
  -- invoice, and D12's sequence rules do not apply.
  number        text,
  title         text NOT NULL,
  summary       text,
  -- Markdown. Rendered without rehype-raw, like task comments.
  body          text,
  status        text NOT NULL DEFAULT 'draft',
  currency      text NOT NULL DEFAULT 'USD',
  valid_until   timestamptz,

  -- The Project 1 engagement shape, validated by the SAME
  -- validateEngagement. If these drift from engagements, an
  -- accepted proposal will produce an engagement nobody agreed to.
  engagement_type           text,
  default_bill_rate         integer,
  budget_amount             integer,
  budget_seconds            integer,
  period                    text NOT NULL DEFAULT 'none',
  rollover                  text NOT NULL DEFAULT 'expire',
  rounding_increment_minutes integer NOT NULL DEFAULT 0,

  -- Set on acceptance. The link forward.
  engagement_id text REFERENCES engagements(id) ON DELETE SET NULL,

  -- SHA-256 of what was sent. eIDAS requires a signature be
  -- linked to the signer AND to the data; without this you can
  -- prove someone signed something, not what they signed.
  content_hash  text,

  sent_at       timestamptz,
  decided_at    timestamptz,
  created_by    text REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_proposal_number
  ON proposals (workspace_id, number) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_proposals_client ON proposals (client_id);
CREATE INDEX IF NOT EXISTS idx_proposals_workspace_status
  ON proposals (workspace_id, status);

CREATE TABLE IF NOT EXISTS proposal_lines (
  id          text PRIMARY KEY,
  proposal_id text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  position    integer NOT NULL DEFAULT 0,
  description text NOT NULL,
  quantity    integer NOT NULL DEFAULT 1,
  unit_amount integer NOT NULL,          -- minor units
  unit        text NOT NULL DEFAULT 'fixed',  -- hour | day | fixed
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_proposal_lines_proposal
  ON proposal_lines (proposal_id, position);

-- Append-only. A mutable audit trail is not evidence.
CREATE TABLE IF NOT EXISTS proposal_events (
  id            text PRIMARY KEY,
  proposal_id   text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  type          text NOT NULL,
  actor_user_id text REFERENCES users(id) ON DELETE SET NULL,
  actor_email   text,
  ip_address    text,
  user_agent    text,
  content_hash  text,
  occurred_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_proposal_events_proposal
  ON proposal_events (proposal_id, occurred_at);

CREATE TABLE IF NOT EXISTS proposal_signatures (
  id              text PRIMARY KEY,
  proposal_id     text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  signer_name     text NOT NULL,
  signer_email    text NOT NULL,
  -- What the signer actually did, verbatim, so intent is
  -- evidenced rather than asserted.
  intent_statement text NOT NULL,
  content_hash    text NOT NULL,
  ip_address      text,
  user_agent      text,
  signed_at       timestamptz NOT NULL DEFAULT now()
);

-- One signature per proposal. A second is a bug, not a co-signer:
-- co-signing is not in scope and must not arrive by accident.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_proposal_signature
  ON proposal_signatures (proposal_id);

CREATE TABLE IF NOT EXISTS proposal_tokens (
  id           text PRIMARY KEY,
  proposal_id  text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  -- The token itself is never stored. Only its hash.
  token_hash   text NOT NULL,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_proposal_token_hash
  ON proposal_tokens (token_hash);
```

Mirror in `schema.ts`.

- [ ] **Step 4: Apply and verify**

```bash
cd apps/api && npm run db:migrate:manual
npx vitest run src/database/__tests__/proposals-schema.integration.test.ts
npx vitest run src/database/__tests__/schema-uniqueness.test.ts
```

Expected: schema tests pass; the duplicate-table guard still passes.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(db): proposals, lines, events, signatures, tokens

A proposal carries the Project 1 engagement shape and copies
it into a real engagement on acceptance. Events are
append-only - a mutable audit trail is not evidence. Tokens
store only a hash."
```

---

# Phase B — Authoring

---

### Task 2: Proposal CRUD

**Files:**
- Create: `apps/api/src/proposals/index.ts`, `controllers/{create,list,get,update}-proposal.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/proposals/__tests__/proposals-crud.integration.test.ts`

**Interfaces:**
- Produces: `GET|POST /api/proposals`, `GET|PATCH /api/proposals/:id`, plus line management

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a draft scoped to the caller's workspace", async () => { /* 201, status draft */ });

it("validates terms with the same rules as engagements", async () => {
  // A fixed fee with a rollover policy is a bug in Project 1
  // and must be a bug here. One validator, not two.
  const res = await app.request("/api/proposals", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workspaceId, clientId, title: "X",
      engagementType: "fixed_fee", budgetAmount: 500000, rollover: "carry",
    }),
  }, managerSession);
  expect(res.status).toBe(400);
});

it("copies the client's currency and freezes it once sent", async () => { /* ... */ });

it("refuses a client from another workspace", async () => { /* 404 */ });

it("refuses authoring to a member", async () => { /* 403 - proposals are commercial terms */ });

it("refuses every proposal endpoint to a client role", async () => {
  // The proposals list is your pipeline. An external party
  // must never see it.
  for (const [method, path] of [["GET", "/api/proposals"], ["POST", "/api/proposals"]]) {
    const res = await app.request(path, { method }, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("cannot edit a proposal once accepted", async () => {
  // The signed document is a record. Editing it after
  // signature is the failure the content hash exists to expose.
  await expect(updateProposal(acceptedId, { title: "Changed" })).rejects.toThrow(/accepted/i);
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Reads gate on `canViewClients`, writes on `canManageClients` — proposals carry rates and budgets, so they belong with whoever sets engagement terms.

Import `validateEngagement` from `apps/api/src/engagements/lib/validate-engagement.ts`. **Do not copy it.**

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): proposal authoring

Terms are validated by the same validateEngagement as
Project 1 - one function, so an accepted proposal cannot
produce an engagement nobody agreed to. Accepted proposals
are immutable."
```

---

### Task 3: Content hash and events

**Files:**
- Create: `apps/api/src/proposals/lib/content-hash.ts`, `lib/record-event.ts`
- Test: `apps/api/src/proposals/lib/__tests__/content-hash.test.ts`

**Interfaces:**
- Produces: `hashProposalContent(proposal, lines): string`, `recordEvent({ proposalId, type, actor, request }): Promise<void>`

- [ ] **Step 1: Write the failing test**

```typescript
it("is stable for identical content", () => {
  expect(hashProposalContent(p, lines)).toBe(hashProposalContent({ ...p }, [...lines]));
});

it("changes when the body changes", () => {
  expect(hashProposalContent({ ...p, body: "new" }, lines)).not.toBe(hashProposalContent(p, lines));
});

it("changes when a line changes", () => {
  const changed = [{ ...lines[0], unitAmount: 999 }, ...lines.slice(1)];
  expect(hashProposalContent(p, changed)).not.toBe(hashProposalContent(p, lines));
});

it("changes when line order changes", () => {
  // Reordering changes what the document says.
  expect(hashProposalContent(p, [...lines].reverse())).not.toBe(hashProposalContent(p, lines));
});

it("ignores fields that are not part of the document", () => {
  // updated_at moving must not invalidate a signature.
  expect(hashProposalContent({ ...p, updatedAt: new Date() }, lines)).toBe(hashProposalContent(p, lines));
});

it("covers every term the client is agreeing to", () => {
  for (const field of [
    "engagementType", "defaultBillRate", "budgetAmount",
    "budgetSeconds", "period", "rollover", "roundingIncrementMinutes",
    "currency", "validUntil",
  ]) {
    const mutated = { ...p, [field]: mutate(p[field]) };
    expect(hashProposalContent(mutated, lines)).not.toBe(hashProposalContent(p, lines));
  }
});
```

> The last case is the important one. A hash that covers the
> prose but not the **rate** would let terms change under a
> signature — exactly what eIDAS's "linked to the data" clause
> is about.

- [ ] **Step 2–3: Run, confirm failure, implement**

Hash a canonical JSON projection: an explicit field list in a fixed order, lines sorted by position. **Explicit list, never `JSON.stringify(proposal)`** — a serialiser that picks up a new column silently changes every historical hash.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): proposal content hashing and event log

Hashes an explicit canonical projection, not the row: a
serialiser that picks up a new column would silently
invalidate every historical signature."
```

---

### Task 4: Send, and mint the token

**Files:**
- Create: `apps/api/src/proposals/lib/proposal-token.ts`, `controllers/{send,withdraw}-proposal.ts`
- Test: `apps/api/src/proposals/lib/__tests__/proposal-token.integration.test.ts`

**Interfaces:**
- Produces: `mintToken(proposalId, expiresAt): Promise<string>` (returns the plaintext **once**), `verifyToken(token): Promise<{ proposalId } | null>`, `revokeTokens(proposalId)`

- [ ] **Step 1: Write the failing test**

```typescript
it("returns a high-entropy token and stores only its hash", async () => {
  const token = await mintToken(proposalId, tomorrow);
  expect(token.length).toBeGreaterThanOrEqual(32);

  const rows = await db.select().from(proposalTokenTable)
    .where(eq(proposalTokenTable.proposalId, proposalId));
  expect(rows[0].tokenHash).not.toBe(token);
  expect(JSON.stringify(rows[0])).not.toContain(token);
});

it("verifies a good token", async () => { /* ... */ });

it("refuses an expired token", async () => {
  const token = await mintToken(proposalId, yesterday);
  expect(await verifyToken(token)).toBeNull();
});

it("refuses a revoked token", async () => {
  const token = await mintToken(proposalId, tomorrow);
  await revokeTokens(proposalId);
  expect(await verifyToken(token)).toBeNull();
});

it("refuses a token for a different proposal", async () => {
  // Single-purpose. It is not a session.
  const token = await mintToken(proposalId, tomorrow);
  const resolved = await verifyToken(token);
  expect(resolved.proposalId).toBe(proposalId);
  expect(resolved.proposalId).not.toBe(otherProposalId);
});

it("does not distinguish a bad token from a missing one", async () => {
  // Identical response, so the link cannot be probed for
  // which proposals exist.
  expect(await verifyToken("nonsense")).toBeNull();
  expect(await verifyToken(await mintToken(otherId, yesterday))).toBeNull();
});

it("kills the link when the proposal is withdrawn", async () => { /* ... */ });

it("never expires later than valid_until", async () => {
  const p = await createProposal({ validUntil: tomorrow });
  await sendProposal(p.id);
  const [row] = await db.select().from(proposalTokenTable)
    .where(eq(proposalTokenTable.proposalId, p.id));
  expect(row.expiresAt.getTime()).toBeLessThanOrEqual(tomorrow.getTime());
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

`crypto.randomBytes(32).toString("base64url")`; store `sha256`. Sending computes and stores `content_hash`, mints the token, writes a `sent` event, sets `status = 'sent'`. Withdrawing revokes.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): proposal share tokens

High-entropy, hash-stored, expiring with valid_until,
revocable, single-purpose. A bad token and a missing one
return the same thing, so links cannot be probed."
```

---

# Phase C — The signer

---

### Task 5: The public read

**Files:**
- Create: `apps/api/src/proposals/public.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/proposals/__tests__/public-view.integration.test.ts`

**Interfaces:**
- Produces: `GET /api/p/:token` → the proposal as the client sees it

> **This router is unauthenticated by necessity, and there is
> no "outside" to mount it in.** Auth is applied globally at
> `apps/api/src/index.ts:159` — `app.use("*", …)` — with an
> **explicit allowlist** of public paths (`isPublicUserRoute`:
> sign-in, two-factor verify, forgot-password, reset-password).
>
> **Add `/api/p/*` to that allowlist**, exactly as password
> recovery already is, and for exactly the same stated reason:
> the route authenticates its own caller with a single-purpose
> token rather than a session. Put the reason in a comment
> beside theirs — that block is the list of every hole in the
> auth gate, and it must stay readable as one.

Everything it returns is deliberate; nothing is returned by
default.

- [ ] **Step 1: Write the failing test**

```typescript
it("returns the proposal with no session at all", async () => {
  const res = await app.request(`/api/p/${token}`);   // no cookie
  expect(res.status).toBe(200);
});

it("returns only what the client should see", async () => {
  const res = await app.request(`/api/p/${token}`);
  const body = await res.text();

  // Present: the document.
  expect(body).toContain("Website rebuild");

  // Absent: everything else about your business.
  expect(body).not.toContain("cost_rate");
  expect(body).not.toContain("costRate");
  expect(body).not.toContain(internalNote);
  expect(body).not.toContain(otherClientName);
  expect(body).not.toMatch(/workspace_id|workspaceId/);
});

it("records a viewed event with ip and user agent", async () => { /* ... */ });

it("404s an expired, revoked, draft or withdrawn proposal", async () => {
  for (const t of [expiredToken, revokedToken, draftToken, withdrawnToken]) {
    expect((await app.request(`/api/p/${t}`)).status).toBe(404);
  }
});

it("is rate-limited by IP", async () => {
  // NOT via checkRateLimit() - that takes a userId, and
  // this caller has none. `middlewares/rate-limit.ts`
  // already keys on x-forwarded-for / x-real-ip; use
  // veryStrictRateLimit on this router.
  const codes = [];
  for (let i = 0; i < 40; i++) {
    codes.push(
      (await app.request(`/api/p/${token}`, {
        headers: { "x-forwarded-for": "203.0.113.7" },
      })).status,
    );
  }
  expect(codes).toContain(429);
});

it("sets no-store, so a revoked link cannot be re-read from cache", async () => {
  // cache-headers.ts defaults to `private, no-cache,
  // must-revalidate`, which is right for a session
  // response. This one is a revocable document opened on
  // devices you do not control.
  const res = await app.request(`/api/p/${token}`);
  expect(res.headers.get("cache-control")).toContain("no-store");
});

it("shows a tampered proposal as tampered, never silently re-rendered", async () => {
  await db.update(proposalTable).set({ body: "changed after sending" })
    .where(eq(proposalTable.id, proposalId));
  const res = await app.request(`/api/p/${token}`);
  expect((await res.json()).tampered).toBe(true);
});
```

- [ ] **Step 2–3: Run, confirm failure, implement**

Return an explicit DTO — a hand-written field list, never the row. Re-verify `content_hash` on every read.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): public proposal view

Unauthenticated by necessity, so /api/p/* joins the
explicit public-path allowlist beside password recovery -
it authenticates its own caller with a single-purpose
token. Returns a hand-written DTO, never the row. A
proposal changed after sending is shown as tampered
rather than silently re-rendered."
```

---

### Task 6: Accept and decline

The transaction the whole project exists for.

**Files:**
- Create: `apps/api/src/proposals/controllers/{accept,decline}-proposal.ts`
- Test: `apps/api/src/proposals/__tests__/accept.integration.test.ts`

**Interfaces:**
- Produces: `POST /api/p/:token/accept`, `POST /api/p/:token/decline`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates an engagement carrying copied terms", async () => {
  const res = await app.request(`/api/p/${token}/accept`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      signerName: "Ama Mensah", signerEmail: "ama@acme.com", consent: true,
    }),
  });
  expect(res.status).toBe(200);

  const p = await getProposal(proposalId);
  expect(p.status).toBe("accepted");
  expect(p.engagementId).not.toBeNull();

  const e = await getEngagement(p.engagementId);
  expect(e.defaultBillRate).toBe(12500);
  expect(e.type).toBe("time_and_materials");
  expect(e.clientId).toBe(p.clientId);
});

it("does not change the proposal when the engagement changes later", async () => {
  // A proposal is a record of what was agreed on a date.
  await updateEngagement(engagementId, { defaultBillRate: 20000 });
  const p = await getProposal(proposalId);
  expect(p.defaultBillRate).toBe(12500);
});

it("refuses without consent", async () => {
  // Intent must be an affirmative act. A one-click accept
  // records no intent and is what fails in a dispute.
  const res = await app.request(`/api/p/${token}/accept`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signerName: "Ama", signerEmail: "a@b.com", consent: false }),
  });
  expect(res.status).toBe(400);
});

it("refuses a signature on a changed document", async () => {
  await db.update(proposalTable).set({ body: "changed" })
    .where(eq(proposalTable.id, proposalId));
  const res = await app.request(`/api/p/${token}/accept`, { method: "POST", /* ... */ });
  expect(res.status).toBe(409);
});

it("stores the hash of what was signed", async () => {
  const [sig] = await db.select().from(proposalSignatureTable)
    .where(eq(proposalSignatureTable.proposalId, proposalId));
  expect(sig.contentHash).toBe(sentHash);
  expect(sig.intentStatement).toMatch(/agree/i);
  expect(sig.ipAddress).toBeTruthy();
});

it("cannot be accepted twice", async () => {
  await acceptProposal(token, signer);
  await expect(acceptProposal(token, signer)).rejects.toThrow();

  const engagements = await listEngagements({ clientId });
  expect(engagements.length).toBe(1);   // not two
});

it("leaves nothing behind when the engagement write fails", async () => {
  // A signature with no engagement, or an engagement from an
  // unsigned proposal, are both worse than an error.
  vi.spyOn(engagementRepo, "create").mockRejectedValueOnce(new Error("boom"));
  await expect(acceptProposal(token, signer)).rejects.toThrow();

  const sigs = await db.select().from(proposalSignatureTable)
    .where(eq(proposalSignatureTable.proposalId, proposalId));
  expect(sigs).toHaveLength(0);
  expect((await getProposal(proposalId)).status).toBe("sent");
});

it("does not create a login for the signer", async () => {
  // Acceptance creates an engagement, not an account. Portal
  // access is Project 9.
  await acceptProposal(token, signer);
  const users = await db.select().from(userTable)
    .where(eq(userTable.email, "ama@acme.com"));
  expect(users).toHaveLength(0);
});

it("kills the token once decided", async () => { /* accept then re-GET -> 404 */ });
```

- [ ] **Step 2–3: Run, confirm failure, implement**

**One transaction**: verify token → verify status and expiry → re-verify hash → write signature → write event → create engagement with copied terms → set status, `engagement_id`, `decided_at` → revoke token. Any failure rolls back all of it.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(api): accept and decline

One transaction: signature, event and engagement, or none of
them. Terms are copied so the proposal still shows what was
signed after the engagement moves on. Consent is required,
and a changed document refuses the signature."
```

---

# Phase D — Web

---

### Task 7: Authoring UI

**Files:**
- Create: `routes/dashboard/proposals.tsx`, `proposals.$proposalId.tsx`, `components/proposals/{proposal-editor,proposal-lines}.tsx`
- Modify: `components/navigation/unified-navigation-config.tsx`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows the total from the lines, in the client's currency", async () => {
  expect(await screen.findByText(/£1,500\.00/)).toBeInTheDocument();
});

it("submits money as minor units", async () => {
  await fillAndSubmit({ unitAmount: "1,250.00" });
  expect(JSON.parse(mockFetch.mock.calls[0][1].body).lines[0].unitAmount).toBe(125000);
});

it("is type-first for engagement terms, like the engagement form", async () => {
  // Same rule as Project 1: fields for a type are absent,
  // not disabled.
  await userEvent.click(screen.getByRole("radio", { name: /fixed fee/i }));
  expect(screen.queryByLabelText(/billing period/i)).not.toBeInTheDocument();
});

it("warns that sending freezes the document", async () => {
  await userEvent.click(screen.getByRole("button", { name: /send/i }));
  expect(screen.getByText(/cannot be edited once sent/i)).toBeInTheDocument();
});

it("shows the share link only after sending", async () => { /* ... */ });

it("renders markdown without raw HTML", async () => {
  render(<ProposalEditor initial={{ body: '<img src=x onerror="alert(1)">' }} />, { wrapper });
  expect(document.querySelector("img")).toBeNull();
});

it("shows the event trail on a sent proposal", async () => {
  // "Viewed 3 times" is the most useful thing on this screen.
  expect(await screen.findByText(/viewed/i)).toBeInTheDocument();
});
```

- [ ] **Step 2–4: Run, implement, commit**

Nav item declares `permissions: ["canViewClients"]` so it is absent for external roles.

---

### Task 8: The public page and signature ceremony

**Files:**
- Create: `routes/p.$token.tsx`, `components/proposals/{proposal-view,signature-ceremony}.tsx`

> This page renders for someone with **no account, no cookie, and
> no idea what Meridian is.** No dashboard chrome, no nav, no
> login prompt. It is the only page in the product a stranger
> sees, so it is also the whole first impression.

> 🔴 **The router will redirect them to sign-in unless this is
> fixed first.** `apps/web/src/routes/__root.tsx:23`
> `beforeLoad` throws `redirect({ to: "/auth/sign-in" })` for
> any unauthenticated visitor whose path is not exactly `/`
> and does not **contain the substring** `"auth"`. A prospect
> opening `/p/<token>` is unauthenticated by definition, so
> **the feature is dead on arrival without an explicit
> exemption.** Fix that in Step 1 below, before building the
> page.

- [ ] **Step 0: Exempt the public route from the auth redirect**

**If Project 8's `route-intent.ts` exists, add the rule
there and consume it.** Three plans touch this function —
this one, Project 8 and Project 9 — and whichever runs
last inherits a `beforeLoad` nobody can reason about.

```typescript
// apps/web/src/lib/route-intent.ts
// A prospect opening a proposal link has no account by
// definition. This is the only unauthenticated page in the
// product; it authenticates its own caller with a
// single-purpose token, like /api/p/* on the server.
if (pathname.startsWith("/p/")) {
  return { allow: true };
}
```

If it does not exist yet, **build it here** — the shape is
in Project 8, Task 1b — rather than adding a fourth inline
branch to `__root.tsx`.

Write the failing test first:

```typescript
it("does not redirect an unauthenticated visitor away from /p/:token", async () => {
  const result = await rootRoute.options.beforeLoad({
    context: { user: null },
    location: { pathname: "/p/abc123" },
  });
  expect(result).toBeUndefined();   // no redirect thrown
});

it("still redirects an unauthenticated visitor from the dashboard", async () => {
  await expect(
    rootRoute.options.beforeLoad({
      context: { user: null },
      location: { pathname: "/dashboard/projects" },
    }),
  ).rejects.toMatchObject({ to: "/auth/sign-in" });
});
```

> While here, note but **do not fix**: the existing guard uses
> `pathname.includes("auth")`, a substring match, so any path
> containing "auth" anywhere escapes it. That is a
> pre-existing weakness, not this project's to change — record
> it for Project 0's inventory rather than widening this
> task's blast radius.

- [ ] **Step 1: Write the failing test**

```typescript
it("renders with no session", async () => { /* no auth calls at all */ });

it("shows no application chrome", () => {
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument();
});

it("requires consent before the accept button works", async () => {
  render(<SignatureCeremony />, { wrapper });
  expect(screen.getByRole("button", { name: /accept and sign/i })).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: /i agree/i }));
  await userEvent.type(screen.getByLabelText(/full name/i), "Ama Mensah");
  expect(screen.getByRole("button", { name: /accept and sign/i })).toBeEnabled();
});

it("labels the action as signing, not as a form submit", () => {
  // Intent has to be legible to the person performing it.
  expect(screen.getByRole("button", { name: /accept and sign/i })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^submit$/i })).not.toBeInTheDocument();
});

it("states plainly what happens on acceptance", () => {
  expect(screen.getByText(/binding agreement/i)).toBeInTheDocument();
});

it("shows an expired proposal as expired, not as an error", async () => {
  // A prospect opening a stale link should be told to ask
  // for a new one, not shown a 404 page.
  expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();
});

it("shows a tampered proposal as tampered and blocks signing", async () => { /* ... */ });

it("confirms what was signed after acceptance", async () => {
  // The signer keeps no copy otherwise.
  expect(await screen.findByText(/you accepted this on/i)).toBeInTheDocument();
});

it("is readable on a phone", () => { /* the link is opened on a phone more often than not */ });
```

- [ ] **Step 2–4: Run, implement, commit**

```bash
git commit -m "feat(web): public proposal page and signature ceremony

The only page a stranger sees: no chrome, no login prompt.
Consent is a separate affirmative act and the button says
'Accept and sign', because intent must be legible to the
person performing it."
```

---

### Task 9: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

Known baseline: API has 13 pre-existing failures in `tests/unit/Validator.test.ts`; web collects `e2e/*.spec.ts` it should not. **No new failures.** Re-run 2–3× before attributing a failure to this work.

- [ ] **Step 2: Exercise it in the running app**

1. Draft a proposal with three lines and time-and-materials terms; the total matches hand arithmetic.
2. Send it. Copy the link. **Open it in a private window** — it renders with no login.
3. Confirm no cost rate, no other client's name, no internal note appears in the page **or its network payload**.
4. Accept with consent and a name. An engagement appears, carrying the terms.
5. Open the link again — dead.
6. Change the engagement's rate. **The proposal still shows what was signed.**
7. Send a second proposal, then edit its body directly in the database. Open the link — **shown as tampered, signing blocked**.
8. Let one expire (`valid_until` in the past). The link says "no longer available", not "error".
9. Sign in as a `client` role — no Proposals nav item, and `/api/proposals` refuses.

- [ ] **Step 3: Commit**

---

## Definition of done

1. A proposal is drafted with lines and terms, validated by the same rules as engagements.
2. A prospect with no account opens a link, reads it, and accepts or declines.
3. Acceptance creates an engagement with copied terms, in one transaction with the signature — or nothing at all.
4. Every view and decision is recorded with timestamp, IP and content hash.
5. A document changed after sending cannot be presented or signed as the original.
6. A withdrawn, expired or decided link is dead, and an invalid token is indistinguishable from a missing one.
7. Acceptance creates no login.

## Notes for later projects

- **Project 3** builds invoices from *time*, not from proposal lines. The lines are what the client agreed to, not what they owe.
- **Project 9** (portal) is where a client contact gets a login. Nothing here should anticipate it — `client_contacts.user_id` stays null.
- **Project 13** (billing) will want proposal counts for plan limits. The `status` column is the source; do not add a counter.
