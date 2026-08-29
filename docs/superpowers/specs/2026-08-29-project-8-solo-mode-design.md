# Project 8 — Solo Mode — Design Spec

**Date:** 2026-08-29
**Program:** `2026-08-29-agency-program.md` — Project 8
**Status:** Approved design, pending implementation plan

---

## 1. Why

The freelancer is half this product's market, and
Projects 1–3 and 12 already serve their whole
workflow. **What stops them is the front door.**

A person signs up alone to invoice a client, and
meets workspaces, role assignment, team management,
member invitations and a permission matrix — every
one of which exists to coordinate people they do
not have.

**A subset is not a product.** Same tables, same
code, different front door.

## 2. What actually happens today

Verified: **`sign-up` creates no workspace.** A new
user lands with nothing and must find "create
workspace" themselves — and creating one
self-assigns them `workspace-manager`, a role whose
name means nothing to someone who is the only
person in it.

So the first minute of the product is a concept
they did not ask for, standing between them and a
client.

## 3. Solo mode is a shape, not a plan

**`workspaces.mode`: `solo` | `team`, defaulting to
`solo` for a workspace created at signup.**

It is a presentation and defaulting decision.
**Nothing underneath changes**: the workspace
exists, the role exists, the permission checks run
exactly as they do in team mode. A solo workspace
is a team workspace with one member and a quieter
interface.

That constraint is what stops this project
becoming a second product to maintain. Anything
that would require a *different* query, a
*different* permission answer, or a *different*
table is out of scope by construction.

## 3a. Signup asks nothing. Not even which one you are.

Considered and rejected: a question at signup —
*"agency or freelancer?"*, or the softer *"is it just
you, or a team?"*

**Rejected, deliberately.**

A segmentation question is a survey, and people answer
those aspirationally: a person hoping to build an
agency picks agency, and is then shown a Team page
with one name on it — furniture, and a product that
looks like it is for someone else.

The softer version is better but still buys little.
**The answer is derivable from behaviour**: inviting
someone is what makes a workspace a team, and an
agency does that within minutes. Inference costs
nothing when it is wrong, because `mode` changes only
what is *shown* — and it self-corrects the moment
somebody is invited.

So signup collects an email, a name and a password.
**Nothing else, ever.** Any future proposal to add a
field here is answered by this section.

## 4. What signup does instead

Sign up → **a workspace exists, named for them,
and they are in it** → the first screen asks for a
client, not a concept.

No workspace picker, no "invite your team", no
role selection. `workspace-manager` is assigned
silently, because it is correct and because
saying it would mean explaining it.

## 5. What solo mode hides

| Hidden | Why |
|---|---|
| Workspace switcher | There is one |
| Team management, members, invitations | There is nobody to manage |
| Role assignment and the RBAC screens | One person, one role, and it is the top one |
| Timesheet approval (Project 5) | Already off by default; nobody approves their own time |
| Capacity and utilisation (Project 7) | A person knows whether they are busy |
| Cost rates and margin (Project 6) | Your own cost rate is your salary |

**Hidden, not deleted.** Every one returns the
moment the workspace becomes a team, and nothing
is migrated when it does.

## 6. Becoming a team

**Inviting a second person flips the workspace to
`team`.** That is the whole transition: accepting an
invite means there is now somebody to coordinate.

The flip is one-way and needs no data change,
because nothing was ever missing — only hidden.

### The invite flow this depends on does not work

**Correction — the earlier claim here was wrong.** This
spec said "the invite already exists (`accept-invitation`
and the workspace-invites module are built)". Verified
against the codebase, none of that holds:

- **`apps/api/src/workspace/index.ts:111–171` is inside
  a `/* */` block.** It contains *both* `POST
  /:id/invite` and `POST /invitations/accept`, disabled
  with the comment *"pending schema implementation"*.
- **`controllers/accept-invitation` does not exist.**
  Its import on line 20 is commented out too.
- **The live invite module is
  `apps/api/src/workspace/invites.ts`** — not
  `workspace-invites/` — and it offers exactly two
  routes: `/resend` and `/generate-link`. **There is no
  accept path at all.**
- **The web ships the other half.**
  `routes/accept-invitation.tsx` is a complete screen
  that POSTs to `/api/workspace/invitations/accept`,
  which returns **404**.

So accepting a workspace invitation is broken today,
and it is broken in the direction this program cares
about most: **a finished-looking screen in front of an
endpoint that is not there.**

**And there is a third break, in the one piece that
works.** `POST /workspace/invites/generate-link` is
live, reachable from `settings/team-management.tsx`,
writes a real `workspace_invites` row, and returns
`${frontendBaseUrl}/invite/${token}` — but **the web
has no `/invite/:token` route**, and the screen that
does exist reads its token from a **query parameter**.
So the link is wrong against the wrong screen in front
of a missing endpoint, three ways out of three.

`workspace_invites` is empty today, so nothing is owed
to a real person yet — but the button that mints dead
links is live, and **Project 0 disables it now** rather
than waiting for this project.

**What that means for this project.** Building the
accept path is **in scope here**, not assumed. It is
the load-bearing step of the entire solo→team
transition, and of D35's "invited a colleague"
milestone — the flip cannot be triggered by a flow that
404s.

**And do not simply uncomment the block.** Its role
enum is `["member", "team-lead", "project-manager",
"department-head"]`, and Project 0 deletes `team-lead`
and `department-head`. Reviving it verbatim would
reintroduce two roles the program removed, in a
validator, where the failure is a rejected invite
nobody can explain.

## 6a. UX — the first minute decides

A freelancer signing up has given this product
about a minute before deciding it is another
tool that wants setting up.

**The first screen asks for a client**, not a
workspace, a team, a plan or a role. Nothing
about coordination appears before there is any
work in the product.

**Hidden means absent, never disabled.** A greyed
"Invite your team" with a tooltip is worse than
no button: it says the product is for someone
else and you are using the small version.

**No empty team screens.** A solo workspace has no
Team page showing one person, no Roles page
showing one role, no capacity grid showing one
row. Those are not features at one person; they
are furniture.

**The flip to team feels like arrival, not an
upgrade prompt.** Inviting someone reveals the
coordination surfaces because there is now
somebody to coordinate — and the copy says that,
rather than congratulating anyone on a tier.

**And nothing solo is a nag.** No banner
counting what you are missing, no locked panels.
The product is complete for one person, because
it is.

## 6b. Activation — the thing this project is actually for (D35)

**75% of users abandon in the first week if they
struggle to start**, and the single action correlating
most with retention is the *activation event*. For a
project-management tool it is a chain rather than a
moment, which is why "sign up and see a dashboard" is
not it.

**Meridian's activation event: a client, a project,
and one tracked hour.**

That is the smallest path producing something only
this product gives you — a record of billable work
against a named client. Anything shorter is setup;
anything longer is a tour.

**Target: under fifteen minutes, unassisted.** The
guidance is five to fifteen; past thirty, people
leave.

### What that means for the first screen

- **Ask for a client, then a project, then start a
  timer** — in that order, each one screen, none
  skippable-but-mandatory.
- **Templates remove the blank canvas.** Project 0's
  inventory argued for keeping project templates on
  agency grounds (a website build is the same forty
  tasks); the onboarding literature argues the same
  from the other end. **They meet here** — the second
  screen offers a template instead of an empty form.
- **No product tour, no checklist widget, no modal
  carousel.** The chain *is* the onboarding.

### And measure it

Instrument the three steps and the time between
signup and the first tracked hour. **Day-7 retention
above 40% is the benchmark.** Without the
instrumentation this is an opinion, and every
later argument about onboarding will be one too.

## 7. Where this must not go

**Not a separate pricing tier's feature set.**
Project 13 decides what a plan includes; this
decides what a lone user is shown. A solo user on
a paid plan who wants capacity reporting should be
able to turn team mode on and get it.

**Not a stripped schema.** No "solo tables", no
conditional columns, no second query path.

**Not permission bypass.** Solo mode hides screens.
It does not skip a check, and a solo workspace's
API answers exactly as a team's would.

## 8. Done means

1. Signing up produces a usable workspace with no
   setup step.
2. The first screen after signup is about a client
   or a project, never about a workspace or a role.
3. Team-coordination surfaces are absent, not
   disabled-with-a-tooltip.
4. Inviting someone flips the workspace to `team`,
   and everything appears — with no migration.
5. **No permission check behaves differently in
   solo mode**, asserted by test.

## 9. Risks

- **Hiding by mode is one more reason a nav item
  can be absent**, on top of permissions (Project 0)
  and external-role filtering (Project 4). Three
  independent reasons to hide one thing is how a
  feature becomes unreachable for a user nobody
  can explain. One resolver, one place, tested for
  all three.
- **Solo is the default, so it is the path most
  users see first** — including agency users who
  will immediately invite someone. The flip must
  be obvious and reversible-feeling, or the
  product looks like it is missing what it has.
