# Solo Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a freelancer sign up and reach a client without meeting a single concept that exists to coordinate people they do not have — without forking the schema, the queries, or the permission model.

**Architecture:** One column, `workspaces.mode` (`solo` | `team`), and one resolver that decides what a surface shows. Nothing underneath changes: same tables, same permission checks, same answers from the API. Solo is a team workspace with one member and a quieter interface, and inviting a second person flips it with no migration.

**Tech Stack:** Hono + Drizzle + PostgreSQL (API), React + TanStack Router/Query (web), Vitest both sides.

**Spec:** `docs/superpowers/specs/2026-08-29-project-8-solo-mode-design.md`
**Program:** `docs/superpowers/specs/2026-08-29-agency-program.md`

---

## Global Constraints

- **Depends on Projects 0 and 1.** The nav permission resolver (P0 T4), the five-role set (P0 T5), `clients` (P1).
- **Solo mode hides screens. It never skips a check.** A solo workspace's API must answer exactly as a team's would — asserted by test, not by intent.
- **Nothing is migrated on the flip.** If a transition needs to move data, the design is wrong: something was missing rather than hidden.
- **No conditional schema.** No solo-only tables, no columns that mean different things by mode, no second query path.
- **One resolver for visibility.** A surface can already be hidden by permission (P0) and by external role (P4). Mode is the third reason, and three independent hiding rules in three places is how a feature becomes unreachable for a user nobody can explain.
- **Test commands:** API `cd apps/api && npm run test:run`; web `cd apps/web && npm run test:run`. Web typecheck **must** be `npx tsc -p tsconfig.app.json --noEmit`.
- **Schema changes: explicit idempotent DDL**, applied with `npm run db:migrate:manual`. Not `db:push`.
- **Accessible by construction (D34).** Every interactive element is reachable and operable by keyboard, has an accessible name, and does not convey state by colour alone. WCAG 2.1 AA. We hold the microenterprise exemption to the European Accessibility Act *today* — this is architectural debt, not a legal task, and it is near-free per component and a rewrite in aggregate.
- **A setting a user is meant to control ships with its control, in the same project.** A migration that adds a column nobody can set is an incomplete task, not a finished one — the column then defaults forever and the feature behind it is unreachable. If this project adds a workspace or client setting, it also adds the screen.
- **Migration numbers are allocated when the file is created, never in advance.** Name it `<max existing number + 1>_<description>.sql`. The runner (`scripts/apply-manual-migrations.ts`) sorts by **filename** and records applied files by filename, so a number reserved months ahead is a guess about build order that goes stale the moment the order changes — and two plans reserving the same number do not collide loudly, they silently run in *alphabetical* order of their descriptions. Before writing one, `ls apps/api/drizzle/manual/`.
- **Commit after every task.**

---

## File Structure

**Created**

| File | Responsibility |
|---|---|
| `apps/api/drizzle/manual/<next>_workspace_mode.sql` | The column |
| `apps/api/src/workspace/controllers/bootstrap-workspace.ts` | Signup creates one |
| `apps/web/src/lib/surface-visibility.ts` | **The one resolver** |
| `apps/web/src/routes/dashboard/welcome.tsx` | First screen after signup |

**Modified**

| File | Change |
|---|---|
| `apps/api/src/user/controllers/sign-up.ts` | Create the workspace |
| `apps/api/src/workspace/index.ts` | **Build** `POST /invitations/accept` (lines 111-171 are commented out; the controller it calls does not exist) and flip to `team` there |
| `apps/api/src/workspace/invites.ts` | The real module — `/resend` and `/generate-link` only, no accept path |
| `apps/web/src/components/navigation/unified-navigation-config.tsx` | Consult the resolver |

---

### Task 1: The column, and signup that produces a usable workspace

**Files:**
- Create: `apps/api/drizzle/manual/<next>_workspace_mode.sql`, `apps/api/src/workspace/controllers/bootstrap-workspace.ts`
- Modify: `apps/api/src/user/controllers/sign-up.ts`, `apps/api/src/database/schema.ts`
- Test: `apps/api/src/user/__tests__/signup-bootstrap.integration.test.ts`

**Interfaces:**
- Produces: `workspaces.mode` (`'solo' | 'team'`, default `'solo'`); `bootstrapWorkspace(tx, { userId, name }): Promise<Workspace>`

- [ ] **Step 1: Write the failing test**

```typescript
it("gives a new user a usable workspace", async () => {
  // Verified before writing this plan: sign-up creates
  // no workspace today, so a person lands with nothing
  // and must find "create workspace" themselves.
  const user = await signUp({ email: "solo@example.com", name: "Ama", password: "x" });
  const workspaces = await workspacesFor(user.id);
  expect(workspaces).toHaveLength(1);
  expect(workspaces[0].mode).toBe("solo");
});

it("makes them workspace-manager without saying so", async () => {
  // Correct, and meaningless to someone who is the
  // only person in it.
  const user = await signUp({ email: "solo2@example.com", name: "Ama", password: "x" });
  const role = await roleFor(user.id, (await workspacesFor(user.id))[0].id);
  expect(role).toBe("workspace-manager");
});

it("creates the workspace in the same transaction as the user", async () => {
  // A user with no workspace is the state this task
  // exists to remove. It must not be reachable by a
  // partial failure.
  vi.spyOn(workspaceRepo, "create").mockRejectedValueOnce(new Error("boom"));
  await expect(signUp({ email: "solo3@example.com", name: "Ama", password: "x" })).rejects.toThrow();

  const users = await db.select().from(userTable).where(eq(userTable.email, "solo3@example.com"));
  expect(users).toHaveLength(0);
});

it("defaults an invited user's workspace to team", async () => {
  // Someone accepting an invitation is by definition
  // not alone.
  const ws = await acceptInvite({ inviteId, userId: newUserId });
  expect(ws.mode).toBe("team");
});
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Write the DDL and the controller**

> **`sign-up.ts` has no transaction today** — it
> is a bare `.insert(userTable)`. Wrapping it is
> part of this task, and it carries Project 3's
> warning: the repo uses `db.transaction` in
> exactly one script and never in a controller, so
> **every write inside must go through `tx`, never
> `getDatabase()`**. A helper reaching for the
> singleton writes on a different connection,
> outside the transaction, and the third test above
> passes anyway.

```sql
-- 0011_workspace_mode.sql
--
-- solo | team. A presentation and defaulting decision,
-- nothing more: a solo workspace is a team workspace
-- with one member and a quieter interface. No query,
-- no permission check and no table behaves differently.
--
-- Defaults to solo because a workspace created at
-- signup has exactly one person in it. Invitation
-- acceptance flips it.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'solo';
```

- [ ] **Step 4: Run, typecheck, commit**

```bash
git commit -m "feat(api): create a workspace at signup, in solo mode

sign-up created no workspace, so a new user landed
with nothing and had to find 'create workspace'
themselves - a concept they did not ask for standing
between them and a client.

Same transaction as the user: a user with no
workspace is the state this removes, and it must not
be reachable by a partial failure."
```

---

### Task 1b: One route resolver

`__root.tsx`'s `beforeLoad` is 93 lines and
already carries three branches, decided by
**substring match** (`pathname.includes("auth")`,
so any path containing "auth" escapes the
guard).

**Three plans now each add a rule to it:**
Project 12 exempts `/p/:token` (a prospect has
no account), Project 9 sends a `client`-role
user to `/portal`, and this project's mode
affects what they land on. Whichever runs
last inherits a function nobody can reason
about, and "why did this user end up at
sign-in" becomes unanswerable.

**Whichever of the three runs first builds
this. The other two consume it.**

**Files:**
- Create: `apps/web/src/lib/route-intent.ts`
- Modify: `apps/web/src/routes/__root.tsx`
- Test: `apps/web/src/lib/__tests__/route-intent.test.ts`

**Interfaces:**
- Produces: `resolveRoute({ user, pathname }): { allow: true } | { redirect: string; reason: string }`

- [ ] **Step 1: Write the failing test**

```typescript
it("allows the landing page and auth pages to anyone", () => {
  for (const p of ["/", "/auth/sign-in", "/auth/reset-password"]) {
    expect(resolveRoute({ user: null, pathname: p })).toEqual({ allow: true });
  }
});

it("matches auth pages by prefix, not by substring", () => {
  // The existing guard uses pathname.includes("auth"),
  // so /dashboard/authors escapes it. Nothing
  // depends on that today; nothing should start.
  const r = resolveRoute({ user: null, pathname: "/dashboard/authors" });
  expect(r).toMatchObject({ redirect: "/auth/sign-in" });
});

it("allows a public proposal link with no account", () => {
  // Project 12. A prospect is unauthenticated by
  // definition.
  expect(resolveRoute({ user: null, pathname: "/p/abc123" })).toEqual({ allow: true });
});

it("sends a client-role user to the portal", () => {
  // Project 9.
  expect(resolveRoute({ user: { role: "client" }, pathname: "/dashboard" }))
    .toMatchObject({ redirect: "/portal" });
});

it("keeps a client out of the dashboard by any path", () => {
  for (const p of ["/dashboard", "/dashboard/clients", "/dashboard/settings/security"]) {
    expect(resolveRoute({ user: { role: "client" }, pathname: p }))
      .toMatchObject({ redirect: "/portal" });
  }
});

it("keeps staff out of the portal", () => {
  expect(resolveRoute({ user: { role: "member" }, pathname: "/portal" }))
    .toMatchObject({ redirect: "/dashboard" });
});

it("waits rather than redirecting while auth is loading", () => {
  // user === undefined means the check has not
  // finished. Redirecting here bounces a signed-in
  // user to sign-in on every cold reload.
  expect(resolveRoute({ user: undefined, pathname: "/dashboard" })).toEqual({ allow: true });
});

it("always gives a reason with a redirect", () => {
  // "Why did this user end up at sign-in" must be
  // answerable from a log line.
  const r = resolveRoute({ user: null, pathname: "/dashboard" });
  expect(r.reason).toBeTruthy();
});
```

- [ ] **Step 2–4: Run, implement, commit**

`beforeLoad` becomes a call to `resolveRoute`
and a throw. **No routing decision lives
inline in `__root.tsx` afterwards.**

---

### Task 2: The visibility resolver

A surface can be hidden by permission (Project 0), by external role (Project 4), and now by mode. **Three independent rules in three places is how a feature becomes unreachable for a user nobody can explain.** One resolver, consulted by everything.

**Files:**
- Create: `apps/web/src/lib/surface-visibility.ts`
- Modify: `apps/web/src/components/navigation/unified-navigation-config.tsx`
- Test: `apps/web/src/lib/__tests__/surface-visibility.test.ts`

**Interfaces:**
- Produces: `isSurfaceVisible(surface, { permissions, role, mode }): { visible: boolean; reason?: "permission" | "external" | "solo" }`

- [ ] **Step 1: Write the failing test**

```typescript
it("hides a team surface in solo mode", () => {
  const r = isSurfaceVisible("team-management", { permissions: all, role: "workspace-manager", mode: "solo" });
  expect(r.visible).toBe(false);
  expect(r.reason).toBe("solo");
});

it("shows the same surface in team mode", () => {
  const r = isSurfaceVisible("team-management", { permissions: all, role: "workspace-manager", mode: "team" });
  expect(r.visible).toBe(true);
});

it("still hides on permission even in team mode", () => {
  const r = isSurfaceVisible("team-management", { permissions: [], role: "member", mode: "team" });
  expect(r.visible).toBe(false);
  expect(r.reason).toBe("permission");
});

it("reports permission before mode when both apply", () => {
  // The reason is shown to a user and logged when
  // someone asks why a screen is missing. The stronger
  // reason is the true one.
  const r = isSurfaceVisible("team-management", { permissions: [], role: "member", mode: "solo" });
  expect(r.reason).toBe("permission");
});

it("hides everything internal from an external role, in either mode", () => {
  for (const mode of ["solo", "team"] as const) {
    expect(isSurfaceVisible("security", { permissions: all, role: "client", mode }).visible).toBe(false);
  }
});

it("never hides client, project or invoice surfaces in solo mode", () => {
  // Solo hides coordination, not the product.
  for (const s of ["clients", "projects", "invoices", "time", "proposals"]) {
    expect(isSurfaceVisible(s, { permissions: all, role: "workspace-manager", mode: "solo" }).visible).toBe(true);
  }
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 3: Solo hides nothing the API enforces

The test that keeps this project honest.

**Files:**
- Test: `apps/api/src/workspace/__tests__/solo-parity.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("answers identically in solo and team mode", async () => {
  // Solo mode hides screens. It does not skip a check.
  // If this ever fails, the mode has become a
  // permission model, which is exactly what this
  // project exists not to build.
  const paths = [
    "/api/clients",
    "/api/projects",
    `/api/engagements`,
    "/api/invoices",
    "/api/time-entry/unbilled",
    "/api/rbac/permissions",
  ];

  for (const path of paths) {
    const solo = await app.request(path, {}, soloManagerSession);
    const team = await app.request(path, {}, teamManagerSession);
    expect(solo.status).toBe(team.status);
  }
});

it("refuses a member the same things in solo mode", async () => {
  const res = await app.request("/api/clients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspaceId: soloWorkspaceId, name: "X", currency: "GBP" }),
  }, soloMemberSession);
  expect(res.status).toBe(403);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 4: The first screen, and the flip

**Files:**
- Create: `apps/web/src/routes/dashboard/welcome.tsx`
- Modify: `apps/api/src/workspace/index.ts` — **build** `POST /invitations/accept`, then flip to `team` in it
- Create: `apps/api/src/workspace/controllers/accept-invitation.ts` — does not exist; line 20's import of it is commented out
- Note: `apps/api/src/workspace-invites/` **is not a directory**. The module is `apps/api/src/workspace/invites.ts`.
- Test: `apps/web/src/routes/dashboard/__tests__/welcome.test.tsx`, `apps/api/src/workspace/__tests__/flip-to-team.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("asks for a client, not a workspace", () => {
  render(<Welcome />, { wrapper: withWorkspace({ mode: "solo" }) });
  expect(screen.getByText(/add your first client/i)).toBeInTheDocument();
  expect(screen.queryByText(/workspace/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/invite/i)).not.toBeInTheDocument();
});

it("offers no workspace switcher in solo mode", () => { /* there is one */ });

it("flips to team when an invitation is accepted", async () => {
  // Accepting one means there is now somebody to
  // coordinate. Nothing is migrated: nothing was
  // missing, only hidden.
  expect((await getWorkspace(id)).mode).toBe("solo");
  await acceptInvite({ inviteId, userId: secondUserId });
  expect((await getWorkspace(id)).mode).toBe("team");
});

it("brings the team surfaces back with no data change", async () => {
  const before = await snapshotWorkspaceRows(id);
  await acceptInvite({ inviteId, userId: secondUserId });
  expect(await snapshotWorkspaceRows(id)).toEqual(before);
});
```

- [ ] **Step 2–4: Run, implement, commit**

---

### Task 5: The activation chain, instrumented

The spec's §6b names Meridian's activation event: **a
client, a project, and one tracked hour.** Without
measurement it stays an opinion, and every later
argument about onboarding will be one too.

**Files:**
- Create: `apps/api/src/analytics/lib/activation.ts`
- Modify: `apps/web/src/routes/dashboard/welcome.tsx`
- Test: `apps/api/src/analytics/lib/__tests__/activation.integration.test.ts`

**Interfaces:**
- Produces: `activationState(workspaceId): { hasClient: boolean; hasProject: boolean; hasTrackedTime: boolean; activatedAt: Date | null; minutesToActivate: number | null }`

- [ ] **Step 1: Write the failing test**

```typescript
it("is not activated with a client alone", async () => {
  await createClient({ workspaceId, name: "ACME", currency: "GHS" });
  const a = await activationState(workspaceId);
  expect(a.hasClient).toBe(true);
  expect(a.activatedAt).toBeNull();
});

it("activates on the first tracked hour, not the first project", async () => {
  // The chain is the point. A project with no time
  // is setup; time against a client is the thing
  // only this product gives you.
  await createClient({ workspaceId, name: "ACME", currency: "GHS" });
  await createProject({ workspaceId, engagementId });
  expect((await activationState(workspaceId)).activatedAt).toBeNull();

  await logTime({ projectId, userId, durationSeconds: 3600, on: "2026-03-01" });
  expect((await activationState(workspaceId)).activatedAt).not.toBeNull();
});

it("measures minutes from signup to activation", async () => {
  // The benchmark is under fifteen. Past thirty,
  // people leave.
  const a = await activationState(workspaceId);
  expect(a.minutesToActivate).toBeGreaterThan(0);
});

it("does not count time on an internal project", async () => {
  // Activation means work against a CLIENT. Time on
  // your own website is not the moment.
  await logTime({ projectId: internalProjectId, userId, durationSeconds: 3600, on: "2026-03-01" });
  expect((await activationState(workspaceId)).activatedAt).toBeNull();
});

it("never un-activates", async () => {
  // Archiving the client later does not undo the
  // fact that it happened.
  await activate(workspaceId);
  await archiveClient(clientId);
  expect((await activationState(workspaceId)).activatedAt).not.toBeNull();
});

it("is scoped to one workspace", async () => { /* real Postgres */ });
```

- [ ] **Step 2: Run and confirm failure (not skipped)**

- [ ] **Step 3: Implement, and wire the welcome screen to it**

The welcome screen shows the chain — client, project,
first hour — and its current position in it. **Three
steps, each one screen.**

- [ ] **Step 4: Write the web test**

```typescript
it("offers a template rather than an empty project form", async () => {
  // Templates remove the blank-canvas problem, and
  // Project 0's inventory already argued for keeping
  // them on agency grounds - a website build is the
  // same forty tasks. Same conclusion, both ends.
  render(<Welcome step="project" />, { wrapper });
  expect(screen.getByText(/start from a template/i)).toBeInTheDocument();
});

it("has no product tour, checklist widget or carousel", () => {
  // The chain IS the onboarding.
  render(<Welcome />, { wrapper });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText(/take a tour/i)).not.toBeInTheDocument();
});

it("disappears once activated", async () => {
  // Not a permanent checklist in the sidebar.
  render(<Welcome />, { wrapper: withActivation(true) });
  expect(screen.queryByText(/add your first client/i)).not.toBeInTheDocument();
});
```

- [ ] **Step 5: Run and commit**

```bash
git commit -m "feat: instrument the activation chain

A client, a project, and one tracked hour - the
smallest path producing something only this product
gives you. Time on an internal project does not
count: activation means work against a client.

Without the measurement this is an opinion, and so
is every later argument about onboarding."
```

---

### Task 5b: Templates that exist

Project 0's inventory decided to **keep and promote**
project templates, on the grounds that a website
build is the same forty tasks every time. Task 5's
onboarding depends on them to remove the blank
canvas.

**They are already fully built** — eight controllers,
five components, a route — and hold **zero rows**.
So this is not a feature to write. **It is content
nobody has authored**, and a decision to keep
something is not a plan to make it useful.

**Files:**
- Create: `apps/api/src/database/seeds/agency-templates.ts`
- Test: `apps/api/src/templates/__tests__/starter-templates.integration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
it("ships a starter template per engagement type", async () => {
  // The three shapes Project 1 models. An agency
  // recognises its own work in one of them or the
  // template picker is furniture.
  const names = (await listStarterTemplates()).map((t) => t.name);
  expect(names).toEqual(expect.arrayContaining([
    expect.stringMatching(/website|build/i),      // fixed fee
    expect.stringMatching(/retainer|monthly/i),   // retainer
    expect.stringMatching(/discovery|sprint/i),   // T&M
  ]));
});

it("gives every template real tasks, not placeholders", async () => {
  for (const t of await listStarterTemplates()) {
    expect(t.tasks.length).toBeGreaterThanOrEqual(6);
    for (const task of t.tasks) {
      expect(task.title).not.toMatch(/task \d|lorem|example|TODO/i);
    }
  }
});

it("carries estimates, because capacity reads them", async () => {
  // Project 7 uses task estimates as one of two
  // sources of forward commitment. A template with
  // none produces a project that is invisible to
  // planning.
  const t = await starterTemplate("website");
  expect(t.tasks.every((x) => x.estimatedHours > 0)).toBe(true);
});

it("sets no rates and no client", async () => {
  // A template is a shape of work. Money is the
  // engagement's, and guessing it here would put a
  // number on an invoice nobody chose.
});

it("is available to a brand-new workspace", async () => {
  // Seeded per workspace or global-and-copied - but
  // present on day one, because that is the day the
  // blank canvas problem exists.
  const ws = await bootstrapWorkspace({ userId, name: "Fresh" });
  expect((await listTemplates(ws.id)).length).toBeGreaterThan(0);
});
```

- [ ] **Step 2–4: Run, write the templates, commit**

Write them as an agency would: **real task names, in
order, with honest estimates.** A template whose tasks
are "Task 1, Task 2" is worse than an empty project,
because it teaches someone the product has nothing to
say about their work.

```bash
git commit -m "feat: starter project templates

Templates were fully built and held zero rows.
Project 0 decided to keep them and Task 5's
onboarding depends on them, but a decision to keep
something is not a plan to make it useful. One per
engagement type, with real task names and real
estimates - capacity reads those."
```

---

### Task 6: Verify end to end

- [ ] **Step 1: Run both suites**

```bash
cd apps/api && npm run test:run && npm run typecheck
cd ../web && npm run test:run && npx tsc -p tsconfig.app.json --noEmit && npm run lint
```

- [ ] **Step 2: Exercise it in the running app**

1. Sign up fresh. **You land somewhere usable, and the first thing asked for is a client.**
2. No workspace switcher, no team, no roles, no invitations anywhere.
3. Create a client, a project, log time, issue an invoice — the whole first slice, without meeting a concept about people.
4. Invite someone. **Team surfaces appear.** Nothing you made has changed.
5. As a member in that workspace, try to create a client — still 403.

- [ ] **Step 3: Commit**

---

## Definition of done

1. Signup produces a usable workspace in one transaction; a user with no workspace is unreachable.
2. The first screen is about a client.
3. Coordination surfaces are absent in solo mode, and present in team mode, decided by **one** resolver.
4. Accepting an invitation flips the mode and migrates nothing.
5. **The API answers identically in both modes**, asserted by test.
