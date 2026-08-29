# Client Portal & Approvals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a client contact a login that shows them their own work and lets them approve it — without a single row, field or payload belonging to anyone else reaching them.

**Architecture:** No new identity model. `client_contacts.user_id` — nullable and unused since Project 1, put there for this — becomes a real user carrying the `client` role. Everything they see is scoped by **engagement**, in the `WHERE` clause, per endpoint. Approvals are a small state machine against a deliverable, deliberately not a signature.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Router/Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-9-client-portal-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0, 1, 2, 3, 4 and 12.** `client_contacts` (P1), comment visibility (P4), invoices (P3), the five-role set (P0 T5), and the mail path (§Task 0).
- **Scope by engagement, in the query, per endpoint.** Not by workspace, not in a mapper, not in a middleware anyone can forget. This codebase has four documented IDORs and this is its largest authenticated external surface.
- **Assert what is absent from the payload, not what fails to render.** Project 4's Task 15c established the shape: drive the real routes as a client session and grep the response body.
- **A login belongs to a person, never to a company.** Revoking one contact must leave the others working.
- **Approval is not signature.** No content hash, no intent ceremony, no legal claim. Project 12 does signatures and this must not drift toward it.
- **An unapproved deliverable is a fact, never a block.** Work continues.
- **Money is integer minor units. Time is seconds.**
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **A skipped integration test is a failed one.** Gate with the `connect()` helper from `middlewares/__tests__/custom-permission-override.integration.test.ts`.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## Task 0: The mail path — **blocker**

D16 declined to own outbound email for invoices, deliberately. **A portal breaks that**: a client who is never told there is something to approve will not approve it, the work sits waiting, and the agency believes it is with the client.

Transactional email is currently **disabled at startup** for want of an API key (`nodemailer` and `@sendgrid/mail` are installed).

- [ ] **Step 1: Establish who owns it**

Project 13 needs the same path for signup and verification. **It cannot be nobody.** Either:

| If | Then |
|---|---|
| Project 13 has landed | Use its sender; add templates only. |
| It has not | **This project builds the minimum**: one sender, two templates (approval requested, decision made), retries, and a failure that is visible rather than silent. |

- [ ] **Step 2: Record which arm was taken** at the top of this plan, so a later reader is not left guessing where the sender lives.

> D16 is unchanged: **invoices are still download-only.** This is notification, not delivery of documents.

---

# Phase A — Identity

---

### Task 1: Give a contact a login

**Files:**
- Create: `apps/api/src/clients/controllers/{invite-contact,revoke-contact-access}.ts`
- Test: `apps/api/src/clients/__tests__/contact-login.integration.test.ts`

**Interfaces:**
- Produces: `POST /api/clients/:id/contacts/:contactId/invite`, `DELETE …/access`

- [ ] **Step 1: Write the failing test**

```typescript
it("creates a user and links it to the contact", async () => {
  // client_contacts.user_id has been nullable and
  // unused since Project 1, put there for exactly this.
  await inviteContact({ clientId, contactId });
  const [contact] = await contactsFor(clientId);
  expect(contact.userId).not.toBeNull();
});

it("gives them the client role, scoped to this workspace", async () => {
  const role = await roleFor(contactUserId, workspaceId);
  expect(role).toBe("client");
  expect(await roleFor(contactUserId, otherWorkspaceId)).toBeNull();
});

it("gives a login to a person, not a company", async () => {
  // Two contacts at one client are two users. Revoking
  // one must leave the other working.
  await inviteContact({ clientId, contactId: first });
  await inviteContact({ clientId, contactId: second });
  await revokeContactAccess({ clientId, contactId: first });

  expect((await contactById(first)).userId).toBeNull();
  expect((await contactById(second)).userId).not.toBeNull();
  expect(await canSignIn(secondUserId)).toBe(true);
});

it("refuses to invite a contact of another workspace's client", async () => { /* 404 */ });

it("refuses inviting to anyone but a client manager", async () => {
  await expect(inviteContact({ clientId, contactId }, memberSession)).rejects.toThrow();
});

it("does not reuse an existing staff account", async () => {
  // A person who is a member here and a contact at a
  // client must not have their staff account demoted.
  await expect(
    inviteContact({ clientId, contactId: contactWithStaffEmail }),
  ).rejects.toThrow(/already has an account/i);
});
```

> The last case is the one that would be discovered in production: an agency invites a contact whose email is already a member, and the safest answer is to refuse and say so.

- [ ] **Step 2–4: Run, implement, commit**

---

# Phase B — What they see

---

### Task 2: Engagement scoping

The single most important task in this project.

**Files:**
- Create: `apps/api/src/portal/lib/client-scope.ts`
- Test: `apps/api/src/portal/lib/__tests__/client-scope.integration.test.ts`

**Interfaces:**
- Produces: `engagementIdsFor(userId): Promise<string[]>`, `assertEngagementVisible(userId, engagementId)`

- [ ] **Step 1: Write the failing test**

```typescript
it("resolves the engagements of the contact's client", async () => {
  const ids = await engagementIdsFor(contactUserId);
  expect(ids.sort()).toEqual([engagementA, engagementB].sort());
});

it("excludes engagements of other clients in the same workspace", async () => {
  const ids = await engagementIdsFor(contactUserId);
  expect(ids).not.toContain(otherClientEngagement);
});

it("excludes archived engagements", async () => { /* ... */ });

it("returns nothing for a revoked contact", async () => {
  await revokeContactAccess({ clientId, contactId });
  expect(await engagementIdsFor(contactUserId)).toEqual([]);
});

it("returns nothing for a staff user", async () => {
  // Not an error, and not everything. Staff reach work
  // through the normal permission path; this helper is
  // only ever the client's answer.
  expect(await engagementIdsFor(memberUserId)).toEqual([]);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 3: The portal read endpoints

**Files:**
- Create: `apps/api/src/portal/index.ts`, `controllers/get-{projects,project,invoices}.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/portal/__tests__/portal-boundary.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("shows a client their own projects", async () => {
  const res = await app.request("/api/portal/projects", {}, clientSession);
  expect(res.status).toBe(200);
  const names = (await res.json()).map((p) => p.name);
  expect(names).toContain("ACME Rebuild");
});

it("leaks nothing about anyone else, in any payload", async () => {
  // Assert on the BODY, not on what renders. Project 4
  // Task 15c established this shape.
  for (const path of [
    "/api/portal/projects",
    `/api/portal/projects/${projectId}`,
    "/api/portal/invoices",
  ]) {
    const body = await (await app.request(path, {}, clientSession)).text();

    expect(body).not.toContain(otherClientName);
    expect(body).not.toContain(internalCommentText);
    expect(body).not.toContain("costRate");
    expect(body).not.toContain("billRate");
    expect(body).not.toContain("margin");
    expect(body).not.toMatch(/utilisation|utilization/i);
  }
});

it("refuses another client's project by id", async () => {
  // The IDOR test. Guessing an id must not work.
  const res = await app.request(`/api/portal/projects/${otherClientProjectId}`, {}, clientSession);
  expect(res.status).toBe(404);
});

it("shows only client-visible comments and files", async () => {
  const body = await (await app.request(`/api/portal/projects/${projectId}`, {}, clientSession)).text();
  expect(body).toContain("client update");
  expect(body).not.toContain("internal remark");
  expect(body).not.toContain("internal-notes.pdf");
});

it("shows their invoices and only theirs", async () => { /* ... */ });

it("refuses every staff endpoint to a client session", async () => {
  for (const path of ["/api/clients", "/api/rate-cards", "/api/capacity", "/api/analytics/summary"]) {
    const res = await app.request(path, {}, clientSession);
    expect([403, 404]).toContain(res.status);
  }
});

it("refuses the portal to a staff session", async () => {
  // Not a security hole, a correctness one: staff
  // reading through the portal would see a filtered
  // world and think it complete.
  const res = await app.request("/api/portal/projects", {}, memberSession);
  expect([403, 404]).toContain(res.status);
});
```

- [ ] **Step 2–4: Run, implement, commit**

Every controller resolves `engagementIdsFor` and puts it in the `WHERE`. Every response is a hand-written DTO — **never a row**.

---

# Phase C — Approvals

---

### Task 4: The approval state machine

**Files:**
- Create: `apps/api/drizzle/manual/<next>_approvals.sql`, `apps/api/src/portal/controllers/{request-approval,decide-approval}.ts`
- Test: `apps/api/src/portal/__tests__/approvals.integration.test.ts`

**Interfaces:**
- Produces: `approval_requests`, `approval_events`; `POST /api/approvals`, `POST /api/portal/approvals/:id/decide`

- [ ] **Step 1: Write the failing test**

```typescript
it("requests approval of a deliverable", async () => {
  const r = await requestApproval({ subjectType: "task", subjectId: taskId, contactId });
  expect(r.status).toBe("pending");
});

it("lets the client approve", async () => {
  await decideApproval({ id, decision: "approved" }, clientSession);
  expect((await getApproval(id)).status).toBe("approved");
});

it("lets the client request changes, with a comment", async () => {
  // Not rejection. It is the common case, it is
  // iterative, and a client who feels they are failing
  // someone's work goes back to email.
  await decideApproval({ id, decision: "changes_requested", comment: "Logo too small" }, clientSession);
  const a = await getApproval(id);
  expect(a.status).toBe("changes_requested");
  expect(a.lastComment).toBe("Logo too small");
});

it("requires a comment when changes are requested", async () => { /* 400 */ });

it("records who decided, and when", async () => {
  const events = await approvalEvents(id);
  expect(events.at(-1)).toMatchObject({ type: "changes_requested", actorUserId: contactUserId });
});

it("refuses a decision from another client's contact", async () => {
  const res = await app.request(`/api/portal/approvals/${id}/decide`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision: "approved" }),
  }, otherClientSession);
  expect(res.status).toBe(404);
});

it("does not block anything", async () => {
  // An unapproved deliverable is a fact to show, never
  // a gate. Work continues.
  await requestApproval({ subjectType: "task", subjectId: taskId, contactId });
  await expect(updateTask(taskId, { status: "done" })).resolves.toBeDefined();
  await expect(issueInvoice(draftId)).resolves.toBeDefined();
});

it("is not a signature", async () => {
  // Project 12 does signatures: content hash, intent
  // ceremony, legal instrument. This is a project
  // record, and the distinction must not drift.
  const a = await getApproval(id);
  expect(a).not.toHaveProperty("contentHash");
  expect(a).not.toHaveProperty("intentStatement");
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL**

```sql
-- 0012_approvals.sql
--
-- Sign-off on a deliverable. Deliberately NOT a
-- signature: Project 12 does those, with a content
-- hash and an intent ceremony, because a contract is a
-- legal instrument. This is a project record, and
-- conflating them would either overbuild this or
-- undermine that.
--
-- Idempotent.

CREATE TABLE IF NOT EXISTS approval_requests (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  engagement_id text NOT NULL REFERENCES engagements(id) ON DELETE CASCADE,
  -- task | milestone | file
  subject_type  text NOT NULL,
  subject_id    text NOT NULL,
  -- What was approved, not just that something was.
  -- The expectation is a discrete approval event tied
  -- to a SPECIFIC VERSION and date - otherwise
  -- "approved" on a deliverable that has since
  -- changed twice means nothing, and the argument it
  -- exists to prevent is exactly the one it causes.
  --
  -- Deliberately a label, not a hash: this is a
  -- project record, and Project 12 owns content
  -- hashing because a contract is a legal instrument.
  subject_version text,
  contact_id    text NOT NULL REFERENCES client_contacts(id) ON DELETE CASCADE,
  -- pending | approved | changes_requested | withdrawn
  status        text NOT NULL DEFAULT 'pending',
  requested_by  text REFERENCES users(id) ON DELETE SET NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_engagement
  ON approval_requests (engagement_id, status);
CREATE INDEX IF NOT EXISTS idx_approval_requests_subject
  ON approval_requests (subject_type, subject_id);

-- Append-only.
CREATE TABLE IF NOT EXISTS approval_events (
  id            text PRIMARY KEY,
  request_id    text NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  type          text NOT NULL,
  actor_user_id text REFERENCES users(id) ON DELETE SET NULL,
  comment       text,
  occurred_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approval_events_request
  ON approval_events (request_id, occurred_at);
```

- [ ] **Step 4: Run, implement, commit**

---

# Phase D — Web

---

### Task 5: The portal surface

**Files:**
- Create: `apps/web/src/routes/portal.tsx`, `portal.projects.$projectId.tsx`, `components/portal/*`

> A client signing in must not land in the staff dashboard with things hidden. **A different shell**, at `/portal`, with its own navigation: their projects, their invoices, what needs them.

- [ ] **Step 1: Write the failing test**

```typescript
it("sends a client-role user to the portal, not the dashboard", () => {
  // Via Project 8's route-intent resolver if it
  // exists; build it here (Project 8, Task 1b) if not.
  // Three plans add a rule to __root's beforeLoad, and
  // whichever runs last inherits a function nobody can
  // reason about.
  expect(resolveRoute({ user: { role: "client" }, pathname: "/dashboard" }))
    .toMatchObject({ redirect: "/portal" });
});

it("shows no staff navigation at all", () => {
  render(<PortalShell />, { wrapper: withRole("client") });
  for (const gone of [/clients/i, /capacity/i, /security/i, /settings/i, /team/i]) {
    expect(screen.queryByText(gone)).not.toBeInTheDocument();
  }
});

it("leads with what needs them", () => {
  render(<PortalHome />, { wrapper: withPending(2) });
  expect(screen.getByText(/2 things need your approval/i)).toBeInTheDocument();
});

it("words 'request changes' as iterative, not as failure", () => {
  render(<ApprovalCard request={pending} />, { wrapper });
  expect(screen.getByRole("button", { name: /request changes/i })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /reject/i })).not.toBeInTheDocument();
});

it("requires a comment before changes can be requested", async () => { /* ... */ });

it("never claims an approval is a signature", () => {
  render(<ApprovalCard request={pending} />, { wrapper });
  expect(screen.queryByText(/sign|signature|legally/i)).not.toBeInTheDocument();
});

it("says what version was approved", () => {
  // "Approved" on a deliverable that has since
  // changed twice means nothing, and causes the
  // argument it existed to prevent.
  render(<ApprovalCard request={{ ...decided, subjectVersion: "v3" }} />, { wrapper });
  expect(screen.getByText(/v3/)).toBeInTheDocument();
});

it("is usable on a phone", () => {
  // Clients review on phones, between meetings.
  // A portal that is awkward there adds days to
  // every approval cycle - which is the whole
  // thing this project exists to shorten.
  window.innerWidth = 390;
  render(<ApprovalCard request={pending} />, { wrapper });

  const approve = screen.getByRole("button", { name: /approve/i });
  const changes = screen.getByRole("button", { name: /request changes/i });

  // Both actions reachable without horizontal
  // scroll, and large enough to hit.
  expect(document.body.scrollWidth).toBeLessThanOrEqual(390);
  for (const b of [approve, changes]) {
    expect(b).toBeVisible();
  }
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 6: Notification

**Files:**
- Create: `apps/api/src/portal/services/notify-approval.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("tells the contact when approval is requested", async () => { /* ... */ });

it("tells the requester when a decision is made", async () => { /* ... */ });

it("makes a send failure visible, never silent", async () => {
  // A portal nobody is notified about is worse than no
  // portal: the work sits waiting and the agency
  // believes it is with the client.
  mailer.send.mockRejectedValueOnce(new Error("smtp"));
  const r = await requestApproval({ subjectType: "task", subjectId: taskId, contactId });
  expect(r.notification).toMatchObject({ delivered: false });
});

it("does not fail the request when mail fails", async () => {
  // The approval exists. Only the telling failed.
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 7: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. Two contacts at one client, both invited. Both sign in.
2. **Open the network tab.** Confirm no payload contains another client's name, a rate, a cost, or an internal comment.
3. Guess another client's project id in the URL — **404**.
4. Request approval of a task; the contact is emailed; they request changes with a comment; the requester is told.
5. Approve. The work was never blocked at any point.
6. Revoke one contact. **The other still signs in.**
7. Sign in as staff and open `/api/portal/projects` — refused.

- [ ] **Step 3: Commit**

---

## Definition of done

1. A contact has a login that belongs to a person; revoking one leaves the others working.
2. Everything a client sees is scoped by engagement **in the query**, per endpoint.
3. **No payload contains another client, a rate, a cost, a margin or an internal comment**, proven over HTTP.
4. Approvals record who and when, require a comment on changes, and block nothing.
5. An approval is never presented as a signature.
6. A failed notification is visible.
