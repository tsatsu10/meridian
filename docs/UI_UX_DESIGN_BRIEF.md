# Meridian — UI/UX Design Brief

Oct 16, 2026 · @Elikem Tsatsu Degbotse

## 1. The product and this brief

Meridian is work management for agencies and freelancers that runs the whole business: tasks and projects, then the money they turn into. That means clients, contracts, tracked time, invoices and payments. Design every screen listed in this brief. Each one comes from the feature ledger (`docs/FEATURE_LEDGER.md`, 2026-09-02) and the 20 project specs behind it.

**The ledger in one line:** 21 features work today and keep their place, 4 are kept but rebuilt, 7 are undecided, and 19 build projects are new.

**What the product has to become:** today it is a task tracker. After the build it is something a freelancer can run a business on, and a small agency can staff, bill and profit-check from.

### Design goals

1. **Honest numbers only.** Every figure on screen comes from a query someone could check by hand. Mock-ups use realistic data, but never decorative scores, invented health badges or fake trend arrows. The previous UI shipped fabricated panels, and removing them is a project of its own (P0).
2. **Money is precise and permanent.** Issued invoices, signed contracts, approved timesheets and stamped rates do not change. The UI has to make that permanence obvious: locked states, version numbers, and void or supersede actions instead of edit.
3. **Solo first, team when needed.** A freelancer never sees workspaces, roles or team management. The same product opens up the moment a second person joins (P8).
4. **Two audiences, one boundary.** Some screens are seen by the client (proposal, signing, invoice, portal). Inside the app, anything a client could see must be visibly marked as client-visible.
5. **Calm and dense.** This is a tool people work in all day. Tables, boards and timers over hero graphics.

### How to read this brief

- Sections 2 to 4 set the frame: who uses the product, the brand, and the navigation.
- Section 5 lists every feature, kept and new, with the screens each needs.
- Section 6 is the screen-by-screen checklist to design against.
- Section 7 covers the patterns every screen shares. Section 8 lists deliverables and open questions.

## 2. Users, roles and what each one sees

Meridian has two customers who are the same person at different scales. A freelancer gets a strict subset of the agency product, so every screen must work for a team of one and a team of twenty.

### Personas

| Persona | Who | What they need from the UI |
| --- | --- | --- |
| **Freelancer** | One person, several clients | What to work on, how long it took, what to bill. Useful within an hour of signing up. |
| **Agency owner / manager** | Runs a team of several people with many clients | All of the above, plus capacity, timesheet approval, margin, and telling a client something without telling them everything |
| **Team member** | Employee at an agency | Their tasks, their timer, their week. Never payroll figures. |
| **Subcontractor** | External worker | Only the work assigned to them. Never the client list. |
| **Client contact** | A person at the company being invoiced | Proposal link, signing, the client portal, approvals, their own invoices |
| **Accountant** | Receives exports | A clean CSV of invoices and lines. No login of their own. |

### The five roles

The product had eleven roles, and they are now five. Role pickers show exactly these five, in this order. A sixth, `guest`, is an internal fallback and never appears in any picker.

| Role | Type | Can do | Never sees |
| --- | --- | --- | --- |
| **Workspace manager** | Internal | Everything: clients, rates, invoices, settings, team, approval, webhooks | — |
| **Project manager** | Internal | Manage clients and engagements, approve time, see cost and margin, delete or retract any comment | Workspace-level settings that need workspace manager |
| **Member** | Internal | Work on tasks, log time, view the client list | Cost rates, margin, booked revenue, other people's capacity rows |
| **Contractor** | External | Only the tasks assigned to them | The client list, other work, rates |
| **Client** | External | The client portal only: their projects, client-visible comments and files, milestones, approvals, their invoices | Other clients, rates, cost, margin, internal comments and files, the team, settings |

### Rules that shape every screen

- **Absent, not disabled.** When a person lacks a permission, the control is not on the page at all. Where the gap would confuse, one line says why, for example "Someone else must approve your time". No greyed buttons with tooltips.
- **A member's view is not a manager's view with numbers blanked.** Design member variants of analytics and capacity as their own layouts. Cost and margin are absent from them, and nothing hints that other rows exist.
- **Wording:** write "client" for the company and "contact" for a person at it. When the role is meant, write "`client` role".
- **Solo mode (P8)** hides team surfaces regardless of role: the workspace switcher, team and members, invitations, roles, timesheet approval, capacity, and cost and margin. Section 5 covers the rules for the switch to team mode.

## 3. Brand and visual direction

The logo and its two colours are fixed. Everything else here is a starting point you are asked to turn into a proper token system. The old `docs/design-system.md` (April 2026) describes an "electric blue" brand that no longer exists. Treat it as history, not as the spec.

### Fixed

| Asset | Value | Notes |
| --- | --- | --- |
| Logomark | "Longitude": a globe ring pierced by one pole-to-pole meridian line | Chosen because it reads at 16 px. Source: `apps/web/public/meridian-logomark.svg`, `components/branding/meridian-mark.tsx` |
| Brand navy | `#1B2559` | Ring, app-icon tile, browser theme colour |
| Brand teal | `#2DD4BF` | The meridian line; the one accent |
| App icon | Navy rounded tile, white ring, teal line | Full favicon / Android / Apple / MS set already generated |
| Loading mark | Light travels round the ring, mark topples and rises | Static fallback under reduced motion |
| Name | **Meridian** in product chrome, MERIDIAN only in marketing headers | Never "meridian" lower case |

### Starting point, to be finalised by you

- **Type:** Inter for the product UI. Space Grotesk for headings is already used on the landing page and the auth screens. A monospace face for invoice numbers, IDs and API keys. Money columns need tabular figures.
- **Surfaces:** the auth screens ("aurora" surface) are dark navy with teal. The app itself must work in light and dark themes with the same meaning in both.
- **Semantic colour:** success, warning, error and info are needed and are not yet defined. Money states (overdue, paid, partially paid, void) and approval states (submitted, approved, rejected) depend on them. Colour never carries meaning alone.
- **Shape and motion:** 4 px base grid. Default radius is 0.75 rem today. Hovers run 150–220 ms ease-out, and nothing moves under `prefers-reduced-motion`.

### Do not carry forward

- The blue-to-purple gradient look, including a global dark-mode rule that paints every button with a purple gradient. It is an AI-template cliché and fights the navy/teal brand.
- Glassmorphism (blurred translucent cards). It has already been removed from light mode.
- Decorative "health" scores, risk badges and gradient stat numbers. They displayed fabricated data.
- Stock photos of people round a laptop. Use real product UI or abstract geometry from the meridian line.

### Voice

Direct, plain and specific. Verbs over hype: "Send invoice", "Approve week", "Start timer". Talk about money exactly: "USD 4,200.00 overdue by 12 days", not "Payment issue". There is no claim on any screen that the product cannot back up.

## 4. Information architecture and navigation

Meridian has three separate front doors, and each needs its own shell. The staff sidebar is regrouped around the money chain.

**Navigation map: three shells, four staff groups, one money chain**

```
STAFF APP (managers, members, contractors)
├── Work
│   ├── Home
│   ├── All tasks
│   ├── Projects → task page
│   ├── Board · list · timeline
│   └── Time: timer, log, my time
├── Clients and money
│   ├── Clients → engagements
│   ├── Proposals
│   ├── Invoices + payments
│   ├── Expenses
│   └── Unbilled value
├── Team                     (hidden in solo mode)
│   ├── Timesheets + approvals
│   ├── Capacity + allocations
│   ├── Members + invites
│   └── Roles and permissions
└── Insights and settings
    ├── Analytics (managers)
    ├── Notifications inbox
    ├── Settings
    └── Import, webhooks, fields

CLIENT PORTAL (client role)  — seen by clients
├── Home: what needs you
├── Projects: client-visible only
├── Approvals
└── Their invoices

PUBLIC LINKS (no login)      — seen by clients
├── Proposal and signing, /p/:token
└── Invoice pay page (route open)

Every money screen follows one chain:
Client → Engagement → Project → Task → Time entry → Invoice → Payment
```

A single rule decides what each person sees, and it combines three filters: their role, whether they are an external user, and whether the workspace is in solo mode. The same sidebar must render correctly for all of these.

- **Solo freelancer:** Work, Clients and money, Insights and settings. No Team group and no workspace switcher.
- **Team member:** everything except money management, cost and margin, and other people's capacity.
- **Contractor:** Work only, limited to the tasks assigned to them. No Clients.
- **`client` role:** redirected from the staff app to the portal. Staff are never shown the portal.

**Inside a project** the tabs are Overview, Board, List, Timeline and Milestones, plus Settings for managers. The current Notes, Analytics, Teams and Calendar tabs are being cut or reworked.

**Global, on every staff screen:** the running timer, the bell, Cmd/Ctrl+K, and the avatar menu (profile, settings, sign out). Solo mode hides the workspace switcher.

## 5. Feature inventory

The product has 21 features that already work and need a visual pass, 4 that must be redesigned from scratch, and 18 new projects to design. P13 is deferred. Design in build order: the commercial spine (5.2) first, because everything else hangs off it.

### 5.1 Features we keep

| Feature | Design job | Notes |
| --- | --- | --- |
| Workspaces | Restyle | The tenant. Hidden entirely in solo mode. |
| Projects | Restyle + extend | Gains a client and engagement (P1). Project create needs the engagement picker. |
| Tasks | Restyle | The most-used surface: assignees, dates, priority, estimate, description |
| Board, list and timeline views | Restyle | Drag-and-drop kanban with custom columns, dense list, timeline. Calendar view is proposed **cut**. |
| Custom status columns | Restyle | Reorder and insert between columns |
| Milestones | Restyle | Progress comes from tasks credited to them. No invented health. |
| Task dependencies | Restyle | "This blocks that." Shown on the new task page. |
| Labels | Restyle | Most-used classification |
| Goals | **Hold** | Fate undecided in P0. Do not invest until decided. |
| Sign-in, sign-up, 2FA, password reset | Already redesigned | "Aurora" two-step surface. Sign-up becomes email + name + password only (P8). |
| Roles and permissions | Restyle | Role pickers show the five roles only. Hidden in solo mode. |
| Members and teams | Rework | Teams collapse into "disciplines" (design, engineering, copy). Departments go. |
| Audit trail | Restyle | Who changed what, before and after |
| Search + command palette | Restyle | Across projects and tasks; add clients and invoices as they arrive |
| Activity feed | Restyle | Becomes the real feed on the task page (P4) |
| Profiles and avatars | Restyle | Name, phone, photo |
| Settings | Restyle + extend | Workspace, profile, appearance, security, API keys, shortcuts. New screens arrive from P1, P3, P5, P10, P15 and P18. |
| API keys | Restyle | Pairs with webhooks (P18) |
| Time tracking | **New UI** | API exists, but there has never been a web UI. P2 designs it. |
| Project notes | **Hold** | Decided against the new task-page comments |
| Favourites | **Hold** | Proposed cut |
| Project templates | **Design** | Built but never used. Promoted: it feeds onboarding step 2. |

**Rebuild from scratch:** workspace invitations (P8 builds the invite and accept flow), the notifications bell (P18), file attachments (P4) and the task detail page (P4). Their current screens show broken or fabricated content, so do not use them as reference.

**Do not design:** the calendar, monitoring and system-health dashboards, and the old analytics (replaced by P6). The removed features stay removed: mood check-ins, kudos, skills, gamification, the backlog page and the old finance screens.

### 5.2 The commercial spine

These seven projects turn a task tracker into something a freelancer can run a business on. The chain is: client → engagement → project → task → time entry → invoice → payment.

#### P0 — Honesty pass

This project produces no new screens. It sets the rules every other screen follows:

- **A cut feature leaves no trace:** no nav entry, no link to it, no empty page apologising.
- **A panel that showed invented data is removed,** or it reads "not available" with the reason.
- **No "coming soon" pattern** and no disabled control with an explanatory tooltip.
- **Role pickers show exactly five roles.**

#### P1 — Clients and engagements

- **Clients list** (`/dashboard/clients`)
  - Columns: name, engagements, open value, last activity.
  - Archived clients sit behind a "Show archived" toggle.
  - New client is available to managers only.
- **Client detail** (`/dashboard/clients/$clientId`)
  - Contacts (one marked Primary), engagements, projects, and later invoices.
  - This is the one place to see every project for a client.
  - **Archive only, never Delete:** invoices reference the client forever.
- **Client form**
  - Fields: name (unique), legal name, currency (ISO code), billing email, billing address, country, tax reference, payment terms (default 30 days), notes.
  - Currency shows as locked once the client has been invoiced, with the reason.
- **Contact editor:** name, email, role title, phone, primary.
- **Engagement form — type first**
  - Step one is a choice: Retainer / Fixed fee / Time and materials. Nothing else shows until it is chosen.
  - Fields that don't apply to the chosen type are absent.
  - **Retainer:** billing period (monthly or quarterly), budget in hours or money, and unused hours (expire / carry / carry with a cap).
  - **Fixed fee:** total fee.
  - **Time and materials:** default bill rate, plus an optional not-to-exceed cap.
  - All types: name, start date, optional end date, rounding ("Round each invoice line up to the nearest 15 minutes"), payment terms override, notes.
  - Status: draft / active / paused / closed.
- **Engagement detail:** terms, budget burn and rate cards. No route has been specified yet, so propose one.
- **Engagement picker** on project create
  - Engagements grouped by client, plus an explicit "Internal — no client".
  - It starts **unselected**, so that Internal is a deliberate choice.
- **Workspace timezone setting:** a city-based zone picker, with a warning that already-logged time may move between days.

#### P2 — Billable time and rates

- **Global timer** — the most-touched component in the product, used about eight times a day.
  - It is visible on every screen while running and names its project ("ACME Rebuild · 1:42:10").
  - It survives a refresh and stays in sync across tabs.
  - Start stays disabled until a project is picked; the task is optional.
  - Switching project asks "Stop the timer running on ACME Rebuild?"
- **Log time (manual entry)** sits beside the timer as an equal, not tucked in a menu.
  - Fields: project, task, duration (accepts "1:30" and "1.5h"), date, description, billable.
  - On an internal project, billable is off with the reason "Internal project — no client to bill".
- **My time** (`/dashboard/time`)
  - Entries are grouped by day with day totals ("6.5h").
  - Badges: billable vs internal, timer vs manual, approval state, and billed.
  - An entry over 10h is flagged "Needs review" with a Confirm action.
- **Rate cards** on the engagement
  - Show the effective rate and where it comes from: "£125.00/h — engagement default".
  - The ladder runs: person on engagement → role on engagement → engagement default → person standard → workspace default.
  - A rate is never edited in place. Saving creates a new rate from a date, so show the rate history.
  - **Cost rate is only ever shown to managers.**
- **Unbilled value** — a summary grouped by client, engagement or person, shown before invoicing.

#### P12 — Proposals and contracts

- **Proposals list:** number, title, client, total, status, valid until, sent and decided dates.
  - Statuses: draft / sent / accepted / declined / expired / withdrawn.
- **Proposal editor**
  - Fields: client (a new prospect is created as a client), title, summary, a Markdown body for scope and terms, line items, valid-until date.
  - Line items: description, quantity, unit (hour / day / fixed) and price. They can be reordered.
  - Engagement terms use the same type-first form as P1.
  - **Send** warns that the proposal freezes. The share link appears only after sending, with Copy. Withdraw kills the link.
  - After sending, the screen shows an **event trail** (created, sent, viewed, accepted, declined, withdrawn, with time and device). "Viewed 3 times" is the most useful line on the screen.
  - After acceptance it links to the new engagement and shows the signature record: name, email, time, IP and content fingerprint.
- **Public proposal page `/p/:token` — client-facing, see 6.2**
  - The agency's document with no Meridian chrome. Mobile first.
  - Signing: an "I agree to these terms" checkbox, a typed full name and email, and "This creates a binding agreement" placed above an **Accept and sign** button. There is also a Decline action.

#### P3 — Invoicing

- **Invoices list**
  - Columns: number (blank for drafts, which are labelled "Draft"), client, period, total, status, issued, due.
  - An outstanding total sits at the top.
  - Statuses: draft / issued / partially paid / paid / void.
- **Outstanding view**
  - Shows the balance per invoice: "12 days late" or "due in 6 days".
  - **Totals are per currency and never added across currencies.**
  - When nothing is owed it reads "Everything is paid".
- **Invoice builder (draft)**
  - Pick an engagement and a period, then group lines by person, task or project.
  - Lines are proposed from unbilled time (T&M) or as one fee line (fixed fee, retainer).
  - Every line is editable: description, quantity, unit, price, and VAT category and rate.
  - Rounded lines state it: "Rounded up to the nearest 15 minutes", with actual vs billed time.
  - When there is nothing to bill, it says so as an answer, not an error.
  - Missing business details show a warning that does not block.
- **Issue confirmation** — says what becomes true before it happens: "This gets number INV-2026-0014 and cannot be edited or deleted."
- **Invoice detail** (read-only once issued)
  - Actions: Mark sent, Record payment, Print / PDF, Export CSV, Void (requires a reason).
  - **Void and Delete are different words, never adjacent, never alike.** Drafts delete; issued invoices void.
  - A void invoice keeps its number and is stamped VOID, on screen and on the document.
- **Printable invoice — client-facing, see 6.2.** Black on white, no app chrome, and tax shown even when zero.
- **Settings additions**
  - Business identity: legal name, address, VAT number.
  - Invoice numbering: prefix (default INV), padding and starting number.
  - Number format: `INV-2026-0001`, gapless, reset yearly, allocated only at issue.

#### P14 — Invoice payments

- **Payments panel** on the invoice detail
  - Shows amount paid, balance, and each payment: method (card or manual), amount, state, date, recorded by.
  - Payment states: pending / succeeded / failed / expired.
- **Record payment modal** (managers only): amount, date, reference.
- **Pay by card — client-facing, see 6.2.**
  - Completes in the page, including the bank's 3-D Secure check.
  - If the currency can't be paid online, there is no button, only the line "This invoice can't be paid online".
- **Display rules**
  - **Pending:** explained in words, never as a spinner, and never shown as paid.
  - **Partial:** shown as progress ("£400.00 of £1,000.00 paid").
  - **Overpaid:** says "Overpaid by £12.00".
  - **Failed:** gives the reason in plain words.
  - **Void:** an invoice with a successful payment cannot be voided, and the message says what to do instead.

#### P18 — Notifications and webhooks

- **Bell and inbox (rebuilt)**
  - Each item is one actionable sentence that links to the item itself.
  - Only overdue invoices and failed payments are marked "needs attention", with a word as well as a red dot.
  - An overdue item stays until the invoice is paid.
- **Notification preferences** (`/settings/notifications`)
  - Per event and per workspace, grouped under **Money**, **Waiting on you** and **Activity**.
  - Email can be off / immediate / digest. Activity offers off / digest only.
  - Defaults are visible without touching anything.
- **Events**
  - Money: invoice issued, invoice overdue, invoice paid, payment received, payment failed, budget exceeded, engagement ending.
  - Waiting on you: approval requested or decided; timesheet submitted, approved or changes requested; proposal viewed, accepted or declined.
  - Activity: mentioned, commented.
- **Webhooks** (`/settings/webhooks`, managers only)
  - Endpoint list: URL, events, active or disabled with the reason, and failure count.
  - Create endpoint: HTTPS URL plus an event multi-select.
  - **The signing secret is shown exactly once.** Design a "copy it now, you won't see it again" moment.
  - Delivery log: event, attempt, state, response code, next retry, and a Redeliver action.
  - Status in words: "Last delivery failed 4 hours ago — 502 from your endpoint".
- **Digest email:** honest about its window ("12 things since Monday"), and never sent when nothing happened.
- **Accounting export:** an invoice-and-line CSV with columns named for accountants.

### 5.3 Living in it and running a team

#### P4 — The real task page

Every route into a task lands here: board card, list row, All Tasks and notification links.

- **Layout**
  - Two columns. Right sidebar: status, priority, assignee, dates, estimate, labels.
  - Left column, in order: Description, Subtasks, Dependencies, **Comments**, Files, Activity.
  - Below tablet width the sidebar moves under the content and the composer sticks to the bottom of the screen.
- **Comment composer**
  - A two-option control labelled **"Who can see this?"**: 🔒 Internal only / 👁 Visible to client. It always opens on Internal.
  - In client mode the whole composer changes look (tinted border and background). The placeholder becomes "Write a comment your client will see…" and the button becomes **Post to client**.
  - In internal mode the button reads **Post internal note**. There is never a generic "Comment" button.
  - Markdown with a Preview toggle and no toolbar. Cmd/Ctrl+Enter posts. Files dropped on the composer attach to that comment.
- **Mentions:** `@` opens the project members. In client mode the list only shows people who can see client comments.
  - Switching mode after mentioning someone shows "Priya cannot see client comments" and disables posting until it is fixed.
- **Thread**
  - A client-visible comment carries a **"Visible to client"** badge and an accent left border. Internal comments have no badge.
  - Edit is author only. Delete and Retract (back to internal) are open to the author or a project manager.
  - A deleted comment leaves a "Comment deleted" tombstone with who and when.
- **Watchers:** people are added automatically when they comment or are assigned. An unwatch sticks.
- **Files panel**
  - The whole panel is a drop zone, with real progress.
  - Each row shows name, size, uploader, date and a visibility badge in the same words as comments.
  - Task files are internal by default and have a "Share with client" action.
- **Activity:** real events grouped by day, in specific words: "Ama moved this to In Progress".
- **States:** skeleton loading, "No comments yet.", a no-permission line with no composer, "Couldn't load comments" with Retry, and failed posts kept with Retry. New comments are announced politely and never jump the scroll position.

#### P5 — Timesheets and approval (off by default)

- **Workspace setting:** a "Require time approval" switch with the line "only approved time can be invoiced".
  - Turning it on shows how much time it affects ("142 hours will need approving") and an "already invoiced" checkbox.
  - In a one-person workspace it is disabled: "needs a second person to approve".
  - **When the setting is off, none of this UI exists.**
- **My week** (`/dashboard/timesheets`)
  - A week grid with daily totals, in the workspace timezone.
  - The submit bar warns that the week locks once submitted.
  - When changes are requested, the approver's comment is the most prominent thing on the week.
- **Approvals** (`/dashboard/timesheets/approvals`)
  - A queue of weeks waiting. Approving several in a row is the normal case.
  - Request changes needs a comment before it enables.
  - On your own week the approve button is absent, with the line "Someone else must approve your time".
- **States:** open / submitted / approved (locked) / changes requested. "Rejected" is never displayed.
  - An approver can reopen an approved week, with a comment.
- **Invoice builder tie-in:** shows "Awaiting approval: 12 entries" instead of "Nothing to invoice".

#### P6 — Profitability and forward revenue

- **Analytics** replaces the old dashboard. It has an engagement health view and a workspace summary.
- **Budget consumption** depends on the engagement type, and the basis is always labelled:
  - retainer: hours used of the period's hours
  - fixed fee: **labour cost against the fee**
  - T&M: billed + unbilled against the cap
- **Margin:** revenue, cost and margin per engagement, client, project and person. Negative margin is shown plainly.
- **Realization** is said in words: "62% of your billable work was invoiced". It can exceed 100%.
- **Booked revenue:** two separate lines, "Booked recurring" and "Booked project work", **never summed**.
  - Caveats are written as sentences ("Excludes 2 open-ended retainers").
  - Label it as signed work not yet delivered, not as a forecast.
- **Needs attention list:** ended with unbilled time, ending soon, retainer over budget, fixed fee over cost, project without engagement.
- **Number rules**
  - Over 100% is shown as over, and bars are never clamped.
  - A missing figure reads "Not available — No cost rates set", never 0.
  - Members get a layout without cost, margin or booked revenue.

#### P7 — Capacity and utilisation

- **Capacity grid** (`/dashboard/capacity`): one row per person, across weeks.
- **Two figures that must not look alike**
  - **Utilisation** looks back: "Billable, last 30 days".
  - **Capacity** looks forward: "Free, next 4 weeks".
- **Unknown state:** a person with no working pattern reads "Unknown — No working pattern set" with a Fix link. Never 0% or 40h, and never left off the list.
- **Over-allocation** is shown: over 100%, and negative free time.
- **Allocation form:** person, project, start, end, hours per week, note. An overlap warns "over allocated" but still saves.
- **Time away:** person, from, to, optional reason. The grid shows "Away". When there is no reason, no empty "Reason: —" line appears.
- **Working pattern screen:** working days, start and end hours, and the person's own timezone. Not specified yet, but needed (see 8).
- **Members** see only their own row.

#### P8 — Solo mode and onboarding

- **Sign-up:** email, name, password. Nothing else, ever.
- **Onboarding is three single screens**
  1. Add a client.
  2. Add a project, starting from a template.
  3. Start a timer.
- **No onboarding chrome:** no tour, checklist widget or carousel. The goal is a client, a project and one tracked hour in under 15 minutes.
- **Solo mode hides:** the workspace switcher, team, members, invitations, roles, approval, capacity, and cost and margin. It shows no upsell and no locked panels.
- **Invite flow (new):** the invite form uses the five-role picker. The accept-invitation screen has valid, expired or invalid, and already-accepted states.
- **Switch to team mode:** when someone accepts an invite, the team surfaces appear. The copy should feel like arrival ("Now there's someone to coordinate with"), not an upgrade. A manual "Turn on team mode" control is also needed, and where it lives is open.

#### P9 — Client portal and approvals

This surface is **client-facing**; see 6.2.

- **Portal shell** (`/portal`)
  - Its own navigation: their projects, their invoices, and what needs them.
  - No workspace switcher, no settings and no "powered by".
- **Portal home** leads with "2 things need your approval".
- **Approval card**
  - Shows the deliverable (task, milestone or file) and its version ("v3").
  - Exactly two actions: **Approve** and **Request changes**, which needs a comment. Never "Reject", and never called a signature.
  - After a decision it shows what was approved and when, with the version.
  - Mobile first at 390 px: both buttons in thumb reach on the first screen.
- **Staff side**
  - Request approval on a deliverable.
  - Invite and revoke a contact's portal access.
  - When the email failed, the request shows "We couldn't reach this address".
  - Approval statuses: pending / approved / changes requested / withdrawn.

#### P10 — Custom fields and saved views

- **Custom fields settings**
  - Fields belong to task, project, client or engagement.
  - Types: text, number, date, select, checkbox, URL.
  - Actions: create, rename, reorder, edit options and archive. The archive confirmation says "existing values are kept".
- **Values:** each type uses its proper control. An empty value shows "—", and a removed select option shows as "no longer offered".
- **Saved views**
  - Available on six lists: tasks, all tasks, projects, clients, invoices and time.
  - A view saves a filter, a grouping, a sort and a column set.
  - Views are private by default. "Share" makes them visible to everyone in the workspace.
  - Each view has its own URL, so it can be pasted into Slack.
  - A view-switcher sits on each list.
- **Warning:** a view that uses an archived field still runs and shows a banner.

#### P11 — Expenses and pass-through costs

- **Expenses list:** description, category, date, cost, charge, billable, receipt or missing, approval state, billed, and project.
- **Expense form**
  - Two money fields in words: **"What it cost you"** and **"What the client pays"**.
  - The charge auto-fills from the engagement markup (500.00 at 15% gives 575.00) and stays editable. The currency is stated beside the fields.
  - Billable is off by default, and choosing non-billable must look like a normal choice.
  - Receipt drop zone. A billable expense with no receipt warns "No receipt attached" but still saves.
- **Invoice builder:** expenses appear as lines at their charge.
- **Engagement form:** gains a default markup.

### 5.4 Named, not yet scheduled

These projects are lower priority. Design them after 5.2 and 5.3, but keep their hooks in mind: P16 changes the approval card, and P17 adds a marker to tasks.

#### P15 — Import from Harvest, Toggl, Clockify or CSV

Import is a four-step wizard: **Upload → Map → Preview → Import**. Nothing is written until the last step. Admins and managers only.

- **Upload:** pick the source (Harvest / Toggl / Clockify / CSV) and drop a file.
- **Map**
  - The user points our fields at their columns. Common headers are guessed for them.
  - An ambiguous date format is asked once: "Is 03/04/2026 the 3rd of April or the 4th of March?"
- **Preview (dry run).** "This is the product."
  - A summary line: "1,842 time entries, 14 projects, 6 clients. 23 rows skipped."
  - **Every skipped row is listed** with its row number and reason, such as "unknown person" or "already imported".
  - Near-matches are offered as "link to existing". Creates and links are shown separately.
- **Import:** shows a real progress count ("640 of 1,842"). The result screen has a visible **Undo this import** button.
  - Undo is refused if any imported time has been invoiced, and the message names the invoice.

#### P16 — Deliverable versions

- **Deliverable view:** the current version is prominent and the history is one click away. It must not look like a pile of files that share a name.
- **Version list:** v1, v2, v3. Numbers are assigned by the system, never typed.
  - Each version shows who uploaded it and when, a current or superseded label, an **Approved** badge on the approved one, and Download.
- **Upload new version dialog** says, before upload:
  - the new file becomes current
  - the old one stays available
  - an existing approval stays on the version it was given for
- **Portal approval card** shows "Approved v2" with the exact file.

#### P17 — Recurring work

- **Recurrence picker** on a task: daily, weekly, monthly or quarterly, with an optional end date. Nothing fancier.
- **Editing a pattern** says the change affects future occurrences only.
- **Stop repeating** keeps everything already created. It is not a delete.
- **Occurrences are ordinary tasks** with a small "Repeats monthly" marker that links to the pattern. Each can be skipped, renamed, reassigned or completed on its own.

#### P13 — Subscriptions and seats (deferred)

Do not design this yet. If it is ever built, it needs:

- a plan card
- a seat summary ("4 seats · 6 client contacts, free")
- a past-due banner: "You can still view and export everything".

## 6. Screen inventory

There are 60 screens and screen-level components to design. Each row lists its states. Design every state in the row, not only the happy path. Track progress in the last column.

**Who:** All = every internal role · Mgr = workspace and project managers · Client = `client` role in the portal · Public = anyone holding a link.

### 6.1 Checklist

| # | Screen | Project | Who | States to design | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | App shell: sidebar, header, running-timer indicator, bell, avatar menu | P0, P2, P18 | All | Solo vs team nav; collapsed rail; mobile drawer; timer running vs idle | Not started |
| 2 | Command palette (Cmd/Ctrl+K) | Keep | All | Empty query, results by type, no results | Not started |
| 3 | Notification bell dropdown + full inbox | P18 | All | Empty, loading, unread, needs attention (overdue), read | Not started |
| 4 | Home / dashboard | Rework | All | Solo, team manager, member; first day with no data | Not started |
| 5 | Sign in, forgot / reset password, 2FA | Done | Public | Review only: already redesigned on the aurora surface | Not started |
| 6 | Sign up | P8 | Public | Email + name + password; validation; email already used | Not started |
| 7 | Onboarding 1: add a client | P8 | New user | Default, validation, saving, error | Not started |
| 8 | Onboarding 2: add a project from a template | P8 | New user | Template picker, blank option, error | Not started |
| 9 | Onboarding 3: start a timer | P8 | New user | Ready, running, first hour reached | Not started |
| 10 | Accept invitation | P8 | Invitee | Valid, expired or invalid, already accepted, signed in as someone else | Not started |
| 11 | Projects list | Keep | All | Grouped by client, internal projects, empty, archived | Not started |
| 12 | New project modal (template + engagement picker) | P1, P8 | Mgr | Internal — no client, no engagements yet | Not started |
| 13 | Project overview | Keep | All | Real figures only; no engagement attached | Not started |
| 14 | Board (kanban) | Keep | All | Custom columns, drag, empty column, filters | Not started |
| 15 | List view | Keep | All | Dense rows, custom-field columns, saved view applied | Not started |
| 16 | Timeline | Keep | All | Dependencies, milestones, no dates set | Not started |
| 17 | Milestones | Keep | All | Progress from tasks, overdue, empty | Not started |
| 18 | Project settings | Keep | Mgr | Change engagement, archive | Not started |
| 19 | Templates browser | Keep | Mgr | Empty, preview, create from project | Not started |
| 20 | All tasks | Keep | All | Filters, saved views, empty | Not started |
| 21 | Task page (comments, files, activity, watchers) | P4 | All | Internal vs client composer, mention warning, every thread state in 5.3, member vs PM actions | Not started |
| 22 | Recurrence picker + "Repeats monthly" marker | P17 | All | New, edit (future only), stopped | Not started |
| 23 | Clients list | P1 | All but contractor | Manager vs viewer empty, archived toggle, error | Not started |
| 24 | Client detail (contacts, engagements, projects, invoices) | P1 | All but contractor | No engagements yet, archived client, currency locked | Not started |
| 25 | Client form + contact editor | P1 | Mgr | Duplicate name, locked currency, primary contact swap | Not started |
| 26 | Engagement form (type first) | P1, P11 | Mgr | Each of 3 types; carry with a cap; validation (all errors at once) | Not started |
| 27 | Engagement detail: terms, burn, rate cards, rate history | P1, P2, P6 | Mgr | Over budget, ended, no cost rates, member view | Not started |
| 28 | Timer popover + Log time modal | P2 | All | Running, switch-project warning, internal project, invalid duration | Not started |
| 29 | My time | P2 | All | Day groups, needs review, billed, locked, empty | Not started |
| 30 | Unbilled value | P2 | Mgr | By client, engagement or person; nothing unbilled | Not started |
| 31 | Proposals list | P12 | Mgr | Each status, empty | Not started |
| 32 | Proposal editor + event trail | P12 | Mgr | Draft, send confirm, sent with link, viewed, accepted, declined, expired, withdrawn | Not started |
| 33 | Invoices list + outstanding | P3, P14 | Mgr | Draft has no number, overdue, partially paid, void, two currencies, "Everything is paid" | Not started |
| 34 | Invoice builder (draft) | P3, P5, P11 | Mgr | T&M lines, fixed fee, retainer, rounding note, nothing to bill, awaiting approval, missing business details | Not started |
| 35 | Invoice detail + payments panel | P3, P14 | Mgr | Issued (read-only), sent, partially paid, paid, overpaid, void, pending payment | Not started |
| 36 | Modals: issue, void, delete draft, record payment | P3, P14 | Mgr | Void blocked by a payment; reason required | Not started |
| 37 | Expenses list + expense form | P11 | All | Markup auto-fill, override, no receipt warning, internal project, locked | Not started |
| 38 | My week (timesheet) | P5 | All | Open, submitted, approved, changes requested with comment | Not started |
| 39 | Approvals queue | P5 | Mgr | Several waiting, own week, request changes needs a comment, reopen | Not started |
| 40 | Analytics: profitability, realization, booked revenue, needs attention | P6 | Mgr (member variant) | Not available, over 100%, negative margin, member layout | Not started |
| 41 | Capacity grid | P7 | Mgr (member: own row) | Unknown, away, over allocated | Not started |
| 42 | Allocation form + time away form | P7 | Mgr | Overlap warning, end before start | Not started |
| 43 | Working pattern editor | P7 | All (own), Mgr (others) | Not set, set, other timezone | Not started |
| 44 | Team: members, disciplines, invite | P8 | Mgr | Hidden in solo; pending invites; five-role picker | Not started |
| 45 | Roles and permissions | Keep | Workspace manager | Five built-in roles, custom role | Not started |
| 46 | Deliverable view + version history + upload new version | P16 | All | One version, approved v2 with current v3, superseded | Not started |
| 47 | Activity feed + audit log | Keep | Mgr | Filters, empty | Not started |
| 48 | Profile | Keep | All | Own vs someone else's | Not started |
| 49 | Settings shell + workspace settings (timezone, business identity, invoice numbering, time approval, team mode) | P1, P3, P5, P8 | Workspace manager | Timezone change warning, approval switch impact, one-person disabled | Not started |
| 50 | Notification preferences | P18 | All | Defaults, per workspace, activity limited to digest | Not started |
| 51 | Webhooks: list, create, secret shown once, delivery log | P18 | Workspace manager | Empty, healthy, failing, disabled, redeliver | Not started |
| 52 | Custom fields settings | P10 | Mgr | Each type, select options, archive confirm, duplicate name | Not started |
| 53 | Saved view builder + view switcher (component) | P10 | All | Private, shared, archived-field warning | Not started |
| 54 | Import wizard: upload, map, preview, import, result + undo | P15 | Mgr | Ambiguous date question, skipped rows, link to existing, progress, undo refused | Not started |
| 55 | Other settings: profile, appearance, security, API keys, shortcuts | Keep | All | Restyle only | Not started |
| 56 | Public proposal page + signing | P12 | Public | Reading, signing, signed confirmation, declined, no longer available, tampered; phone first | Not started |
| 57 | Printable invoice (PDF) | P3 | Client (printed) | Standard, rounded lines, zero-rated tax, VOID stamp, partially paid | Not started |
| 58 | Pay invoice page | P14 | Public / Client | Pay by card, 3-D Secure pending, failed, expired, paid, can't be paid online | Not started |
| 59 | Client portal: home, project view, invoices | P9 | Client | "2 things need your approval", nothing pending, client-visible comments and files only | Not started |
| 60 | Portal approval card | P9, P16 | Client | Pending, approved (with version), changes requested (comment required), withdrawn; 390 px wide | Not started |

The landing page (`/`) already exists and was rewritten to make only true claims. Restyling it is optional and comes after everything above.

### 6.2 Client-facing screens

Screens 56–60 are seen by the agency's clients. They need their own visual treatment.

- **No Meridian chrome:** no app nav, no sign-in prompt, no "powered by". The proposal and invoice read as the agency's own documents.
- **Phone first:** a proposal link or approval email is usually opened on a phone. Design at 390 px first.
- **Never leak internal data:** no cost rates, other clients, internal comments, team names or settings.
- **Dead links read calmly.** An expired, withdrawn or invalid link says "This is no longer available — ask for a new one". It never looks like an error, and an invalid link looks the same as a missing one.
- **The signed confirmation is seen once.** The link dies after signing, so prompt the signer to save or print a copy.
- **The printable invoice** is black on white and works with background colours turned off. It uses a real heading hierarchy and puts the rounding note on the line it applies to.
- **No over-claiming.** An approval is never called a signature. The proposal says "This creates a binding agreement", and nothing more legal than that.

## 7. Patterns every screen shares

These rules recur across all 20 specs. Define each one once as a pattern and reuse it everywhere.

### 7.1 States

| State | Rule | Example |
| --- | --- | --- |
| Loading | Skeletons shaped like the content. Never a spinner alone, and never a `0` badge while loading. | Comment-shaped grey rows |
| Empty, can act | Invite the action | "Add your first client" |
| Empty, can't act | State the fact only | "No clients yet" |
| Load failed | Say it failed and offer Retry. Never show an empty list. | "Couldn't load clients." + Retry |
| No permission | The control is absent. One line explains only where needed. | "Someone else must approve your time" |
| Not available | Shown where the number would be, with the reason. Never zero. | "Not available — No cost rates set" |
| Unknown | Same treatment as Not available, plus a way to fix it | "Unknown — No working pattern set · Set it" |
| Locked / immutable | A lock icon and a word, plus the reason, plus the allowed alternative | "Issued — can't be edited. Void and reissue instead." |
| Warning, not blocking | Inline warning; the primary action stays enabled | "Over allocated", "No receipt attached" |
| Answer, not error | A neutral message, not an error style | "Nothing to invoice for this period" |

### 7.2 Numbers, money and time

- Money is shown in the **client's currency**, in major units with the right symbol or code. Amounts in different currencies are never added together; show one total per currency.
- Use tabular figures in every money and time column. Durations read as hours ("6.5h") or h:mm in the timer.
- Never clamp: 130% reads 130%, and a bar runs past its track. Negative margin and negative free time are shown plainly, without parentheses.
- **Ratios are said in words** beside the number: "62% of your billable work was invoiced".
- Dates and day boundaries follow the workspace timezone. Overdue reads "12 days late", never "-12 days".
- **Stamped values:** an entry or invoice shows the rate it was written with, not today's rate. Make that clear where rates appear: "£125.00/h at the time".

### 7.3 Status vocabulary

Use these exact words. Each needs a badge style that carries meaning without relying on colour.

| Object | Statuses shown to users |
| --- | --- |
| Engagement | Draft, Active, Paused, Closed, Archived |
| Proposal | Draft, Sent, Viewed, Accepted, Declined, Expired, Withdrawn |
| Invoice | Draft, Issued, Sent, Partially paid, Paid, Overdue, Void |
| Payment | Pending, Succeeded, Failed, Expired |
| Time entry | Open, Submitted, Approved, Changes requested, Billed, Needs review |
| Client approval | Pending, Approved, Changes requested, Withdrawn |
| Webhook delivery | Pending, Succeeded, Failed; endpoint Active or Disabled |
| Import | Planned, Imported, Undone |
| Visibility | Internal only, Visible to client |

### 7.4 Copy rules

- Say what happened and what to do next. Errors follow one pattern: "Couldn't {action}. {reason}". For example: "Couldn't issue the invoice. The client has no billing address." Never write a bare "Failed to X".
- Buttons name the outcome: Post to client, Accept and sign, Issue invoice, Void invoice, Approve week. Avoid Submit, OK and Comment.
- **Confirmation dialogs** say what becomes true before it happens: "cannot be edited once issued".
- **Destructive pairs are never adjacent or alike:** Void vs Delete, Stop repeating vs Delete, Archive vs Delete.
- **Plain words for settings:** "Round each invoice line up to the nearest 15 minutes", not "increment: 15".
- Never claim more than is true: no "legally binding e-signature", no "sent to client" (users send invoices themselves), and no invented numbers.

### 7.5 Accessibility (WCAG 2.1 AA, required)

- Contrast is 4.5:1 for body text and 3:1 for large text and icons, in both themes.
- Every control works by keyboard and has a visible focus ring and an accessible name.
- Status never relies on colour alone. Pair it with a word or icon, as in "Overdue" next to the red dot.
- Touch targets are at least 44 × 44 px. Motion respects reduced-motion settings.
- Live updates (new comments, payment landed) are announced politely and never steal focus.

### 7.6 Responsive

- **Desktop first** for staff screens; the product is used all day at a desk. Every screen still works at tablet width.
- **Phone first** for screens 56–60 (client-facing).
- On phones the staff app must at least cover the timer, logging time, task comments, approving a week and the bell.
- No horizontal page scroll. Wide tables scroll inside their own container with a sticky first column.

### 7.7 Keyboard

The existing shortcuts stay: Cmd/Ctrl+K for the palette, Shift+? for help, N for a new task, and / to focus search. Cmd/Ctrl+Enter posts a comment. Propose shortcuts for the timer (start/stop) and for Log time.

## 8. Deliverables, handoff and open questions

### 8.1 What to deliver

1. **Foundations first** (before any screen):
   - Colour tokens for light and dark, including the semantic and money/approval states.
   - Type scale with tabular figures.
   - Spacing, radius, elevation and motion.
   - Icon set.
2. **Component library.**
   - Restyle the existing primitives: button, input, select, checkbox, radio group, switch, dialog, sheet, popover, dropdown, tabs, table, badge, avatar, tooltip, toast, skeleton, command palette.
   - Add the new ones: money input with currency, duration input, global timer, status badge set, visibility control, mention picker, file drop zone, week grid, capacity cell, metric tile with a "not available" variant, event trail, stepper (import, onboarding), and empty / error / locked state blocks.
3. **Every screen in 6.1, in every state listed.** Desktop at 1440 px for staff screens, 390 px for client-facing ones, plus tablet and phone where 7.6 says so.
4. **Flows as clickable prototypes:**
   - onboarding (sign-up to the first tracked hour)
   - proposal send to client signing
   - unbilled time to issued invoice to card payment
   - timesheet submit and approve
   - comment as internal vs client
   - portal approval on a phone
5. **Handoff notes** for each component: tokens used, states, keyboard behaviour, accessible name.

### 8.2 Notes for the build

- The web app uses React, Tailwind and shadcn-style tokens (`apps/web/src/index.css`, `tailwind.config.js`). Name tokens so they map onto CSS variables.
- **The app sets `html { font-size: 67% }`**, so 1 rem is about 10.7 px. Specify sizes in px, and flag whether this scaling should be removed.
- The current app chrome is blue (light) and purple (dark), with dark-glass gradients in the sidebar. Only the logo and auth screens use navy and teal. The new system replaces this; the colour rules in 3 take precedence.
- Users can already change font, density and theme under Settings → Appearance. Components must hold up in compact density and in high-contrast mode.

### 8.3 Open questions for the product owner

- [ ] **Design tool and file:** Figma or Penpot, and who owns the file?
- [ ] **Home dashboard:** what belongs on it for a solo user, a manager and a member? No spec defines it.
- [ ] **Pay invoice page:** no route or entry point is specified. It could be a public link, part of the portal, or both.
- [ ] **Tax on invoices:** the specs disagree on whether VAT lines show when no tax reference exists. The later decision (D33) says show tax even when zero-rated. Confirm.
- [ ] **"Mark paid" vs "Record payment":** once payments exist, does Mark paid become a manual payment?
- [ ] **Engagement detail:** no route is specified. Is it a page, or a panel within client detail?
- [ ] **Turn on team mode manually:** where does this control live?
- [ ] **Does team mode start** when an invite is sent or when it is accepted? The specs say both.
- [ ] **Working pattern screen:** which table backs it is still open, but the screen is needed either way.
- [ ] **Undecided features:** goals, project notes, favourites, monitoring dashboards. Design or drop?
- [ ] **Terms of service checkbox** on sign-up: it was removed in the redesign. Is it needed for legal reasons?
- [ ] **Mobile and offline time capture** is undecided. The timer is web-only for now.
- [ ] **Positioning:** the ledger says no build feature is a reason to switch. The landing page and onboarding copy wait on that answer.

### 8.4 Sources

All in the repo under `docs/`:

- `FEATURE_LEDGER.md` (the build document)
- `superpowers/specs/2026-08-29-agency-program.md`, plus the 19 project specs alongside it
- `superpowers/plans/` for routes and component names
- `superpowers/specs/2026-07-28-aurora-auth-surface-design.md` for the auth screens
- `design-system.md` (dated April 2026; superseded where it conflicts with section 3)
