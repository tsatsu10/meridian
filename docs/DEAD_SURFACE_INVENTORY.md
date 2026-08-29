# Dead Surface Inventory

**Date:** 2026-08-29
**Branch:** `feat/aurora-auth-surface`
**Purpose:** A written record of every fabricated / unconsumed feature before the agency pivot begins.
This document deletes nothing. It exists so that "delete as we go" cannot degrade into
"delete what I happened to notice."

**Method.** Every `pgTable(...)` definition in `apps/api/src/database/` was enumerated
(111 distinct table names across 116 definitions). For each, the Drizzle symbol, *its alias
export*, and **the raw table-name string** were searched across `apps/api/src`, excluding
`database/`, seeds, and tests. The raw-name pass is what catches a table referenced only from
hand-written `sql\`...\`` — it was run over all 24 candidates below and came back clean, so no
entry here is hiding a raw-SQL consumer.
Web-side consumption was checked separately against `apps/web/src`. Counting the symbol alone
is not sufficient — 47 tables are re-exported under a second `*Table` alias at
`schema.ts:1429-1673`, and a symbol-only search reports false zeros for those.

---

## A. Duplicate table definitions — highest priority, not a deletion

Five physical tables have **two** Drizzle definitions each, with different columns. Because
`schema.ts` re-exports the subfiles, both definitions are live in the type system while only
one shape exists in Postgres. Whichever lost the last migration is being read with a shape the
database does not have.

| Table | Definition A | Definition B | Consumed by |
|---|---|---|---|
| `user_skills` | `schema.ts:1183` (`userEmail`, int `proficiency_level`) | `schema/team-awareness.ts:159` (`userId`+`workspaceId`, text level **and** int score) | B, via `services/team-awareness/skills-service.ts:123` |
| `kudos` | `schema.ts:1124` | `schema/team-awareness.ts:88` | B, via `services/team-awareness/kudos-service.ts` |
| `user_status` | `schema.ts:1110` | `schema/team-awareness.ts:53` | B, via `services/team-awareness/user-status-service.ts` |
| `tasks` | `schema.ts` (full) | `schema/tasks.ts:5` (6 columns) | A, everywhere |
| `users` | `schema.ts` | `schema/users.ts:5` | both referenced |

**The rule this implies:** before any `DROP TABLE`, grep the **table-name string**, not the
Drizzle symbol. Symbol-level "no consumers" is not table-level safety. The correct fix for
these five is to delete the *losing definition* and keep the table — a code change, not a
migration.

`tasks` and `users` matter most: the agency work adds foreign keys pointing at both. Confirm
which definition the live table matches before adding a single FK.

---

## B. Tables with zero consumers anywhere (24)

No reference in `apps/api/src` outside `database/`, seeds, and tests. Checked under the symbol,
its alias, and the raw table-name string.

**Fabricated commercial metrics** — ironically the closest thing to the agency model, but
entirely unbacked:
- `roi_metrics`, `revenue_metrics`, `financial_metrics`, `project_revenue`,
  `project_financials`, `customer_health`, `satisfaction_surveys`
- All in `schema-features.ts`. **Do not "revive" these for the billing slice** — they were
  written speculatively with no write path. Model billing fresh against real time entries.

**Team-awareness leftovers:**
- `mood_checkins`, `mood_analytics` (`schema.ts:1147`, `:1165`) — only the seed
  `database/seeds/07-time-activity.ts` writes them
- `team_availability` (`schema/team-awareness.ts:199`)

**Compliance / ops scaffolding:**
- `gdpr_data_requests`, `gdpr_data_retention_policies`, `gdpr_user_consent`
- `two_factor_status` *(see §D — the 2FA table is dead but 2FA is not)*
- `automation_rules`, `automation_executions`, `analytics_exports`, `risk_alerts`,
  `health_alerts`, `notification_preferences`, `user_activity_sessions`, `user_sessions`

**Not in this list, despite looking like they belong** — these have real consumers and are
self-consuming clusters (§C), not zero-consumer tables:
`security_metrics_history` → `security-metrics/index.ts`;
`api_rate_limits` and `api_usage_metrics` → `monitoring/index.ts`.

**Files feature, partially built:**
- `file_shares`, `file_comments` (`schema/files.ts:96`, `:145`) — inspected; **do not adopt
  for the attachment-visibility work.** They hang off the `files` table, not `attachments`.
  Full analysis in §I.

## B2. Near-dead (1-2 consumers) — verify before assuming live

`note_versions` (1), `settings_preset` (1), `project_settings` (2), `user_preferences_extended` (2).

---

## C. Dead feature clusters — code, not just schema

### Team awareness (kudos / mood / skills / status) — ~2,190 lines
`apps/api/src/services/team-awareness/` holds five services. Four of them —
`kudos-service.ts` (427), `mood-tracker-service.ts` (498), `skills-service.ts` (534),
`user-status-service.ts` (381) — are imported by **exactly one** file,
`routes/team-awareness/core.ts`, which is the router that exposes them. Nothing else in the
API calls them. On the web side, `team-awareness` appears in exactly one non-test file
(`fetchers/activity/get-activities.ts`) and `kudos` in one component
(`components/profile/team-member/team-member-profile-modal.tsx`).

**Carve-out — keep `activity-tracker.ts` (350 lines).** It is genuinely live, called from
`project/controllers/{create,delete,update}-project.ts` and
`task/controllers/{create,delete,update}-task.ts`, and backs the activity feed. Its table
`user_activity` stays.

### Goals — 22 files, ~2,555 lines
`apps/api/src/goals/` with five tables (`goals`, `goal_key_results`, `goal_milestones`,
`goal_progress`, `goal_reflections`), mounted at `/api/goals`. **The web app never calls it.** There is no `/api/goals` fetch anywhere in
`apps/web/src`, no `goalKeyResults`/`goal_key_results` reference, and no `goals` route file.
The seven web files that match the string "goals" do so incidentally (milestone/team copy);
none is a consumer. Verified by both symbol and raw-name search. Decide: OKRs are plausible for agencies (client objectives per engagement), but
this is speculative code with no entry point. Default to deletion; it is recoverable from git.

### Security metrics — 6 files, ~1,426 lines
`apps/api/src/security-metrics/`, backed by `security_metrics_history` — which is read by
`security-metrics/index.ts`, i.e. dead the way `backlog_themes` is dead (a cluster that only
feeds itself), not zero-consumer. **Unlike the other clusters, this one is user-reachable
today:** `routes/dashboard/security.tsx` is a live route, and
`components/audit/security-dashboard.tsx` still exists. Do not unmount it as if it were
orphaned backend — decide the feature's fate first. The hardcoded fabricated 50% here was
already fixed (commits `7d791a91` / `92d5c30e` / `1b97ed2a`); what remains is whether the
feature belongs in an agency product at all.

### Backlog themes
`backlog_themes` table + `/api/backlog-themes` router are still mounted, with **zero** web
references — the Backlog page and its route were already deleted. This is orphaned backend
from that removal. Clean deletion, no risk.

---

## D. Mounted API routes with no web consumer

From `apps/api/src/index.ts`, cross-referenced against `apps/web/src`:

| Route | Web references | Note |
|---|---|---|
| `/api/backlog-themes` | 0 | page already deleted |
| `/api/goals` | 0 actual calls | no fetch, no route; 7 incidental string matches |
| `/api/team-awareness` | 1 fetcher | activity feed only |
| `/api/file-versions` | — | **dead by construction**: 404s on every call, nothing ever inserts into `files` (§I) |

Routes that look dead by table but are **not** dead by feature: `/api/2fa` and
`/api/auth/two-factor` are live. The `two_factor_status` *table* is unused because 2FA state
lives on the `users` table as `two_factor_enabled` / `two_factor_secret` /
`two_factor_backup_codes` (verified). Do not infer route death from table death.

---

## E. Fabricated data still in the web bundle

`apps/web/src/lib/api-client.ts:491-529` — `analytics.notifications()` returns
`Math.random()`-generated totals, opened/clicked counts, and hourly engagement, plus
hardcoded channel and category tables.

**Severity: low.** It is gated behind `this.useLive`, set at line 43 to
`!isTestEnvironment() && !shouldUseMocks()`, so production takes the live path. But this is
the exact shape of the bugs already found (`Math.random()` milestone health, the fabricated
50%): plausible-looking numbers sitting one boolean away from a real screen. Delete the mock
branch rather than leave it.

Other `Math.random()` hits in `apps/web/src` were checked and are legitimate — ID generation,
loading-skeleton bar heights, animation seeds, performance sampling. The
`milestone-dashboard.tsx:191` occurrence is a comment describing the bug that was already
fixed.

---

## F. Deletion rules

1. Grep the **table-name string**, not the Drizzle symbol (§A).
2. Delete the schema definition, the service, the route, and the web component in the **same
   commit** as the migration — a stale definition left behind gets resurrected by `export *`.
3. **Almost nothing here is covered by tests** — `security-metrics`, `team-awareness`,
   `file-versioning`, `backlog-themes`, `file_shares`, and the fabricated-metrics tables have
   **zero** test files between them, so their deletion cannot fail red. Verify by running the
   app, not the suite. Two exceptions that *will* go red and must be deleted alongside their
   subjects: `src/goals/__tests__/goals.test.ts` (goals) and
   `src/middlewares/__tests__/security-audit.test.ts` (references GDPR).
4. Take a `pg_dump` before any batch of drops.
5. Anything user-facing that asserts something false gets hidden **now**, independent of the
   phase schedule. Unmounting a route is zero-risk; a dishonest screen is not.

---

## G. Scale

- 111 tables; **24 with zero consumers** (verified by symbol, alias, and raw table name), 5 duplicated definitions, 4 near-dead
- **~6,200 lines** of API service/route code in the three dead clusters alone
  (team-awareness minus activity-tracker ≈ 1,840; goals ≈ 2,555; security-metrics ≈ 1,426;
  plus backlog-themes)
- Roughly **a quarter of the schema** is unreferenced

## H. Decisions (resolved 2026-08-29)

1. **Goals — DELETE.** Router, services, mount, and all five tables (`goals`,
   `goal_key_results`, `goal_milestones`, `goal_progress`, `goal_reflections`).
   ~2,555 lines. Recoverable from git if per-engagement client objectives are wanted later.
2. **Security metrics — DROP the metrics layer, KEEP `audit_log`.** The audit log is real
   (2,299 rows, route added in `7d791a91`) and supports the client-access story. The derived
   scoring/metrics layer and `security_metrics_history` go. Because
   `routes/dashboard/security.tsx` is a **live route**, this needs a UI decision in the same
   commit — either repoint the page at the audit log or unmount it. Do not leave it rendering
   against a removed backend.
3. **GDPR tables — DELETE now.** `gdpr_data_requests`, `gdpr_data_retention_policies`,
   `gdpr_user_consent`. No write path, no route; consent records that were never written are
   worthless as records. Note `security-metrics/gdpr.ts` references `attachments` and will
   need checking when the security-metrics cluster goes (see §2).
4. **`file_shares` — see §I. Do not adopt as-is.**

---

## I. `file_shares` and the `files` / `attachments` question — RESOLVED

**They are not two competing live systems. `attachments` is the real one; `files` is the
never-written root of an unfinished document-management subsystem.**

My first pass overstated this. Grepping the bare word `files` returned 22 API files, but that
is a false positive on an extremely common English word. Filtering to actual Drizzle usage of
the table symbol gives a very different answer:

| | `attachments` (`schema.ts:618`) | `files` (`schema/files.ts:24`) |
|---|---|---|
| Writers | `attachment/controllers/create-attachment.ts`, `modules/upload/index.ts` | **none — nothing ever inserts a row** |
| All usage | 8 files, insert/select/update/delete | 1 file, `.update()` only (`services/file-versioning/version-service.ts:102,265`) |
| Reached via | `/api/attachment`, `/api/upload` | nothing |

### Why the confusion — three unrelated things are called "files"

1. **`/api/files`** (`modules/static-files/index.ts`, 180 lines — **renamed from
   `modules/files/` on 2026-08-29**, see below) serves static bytes off disk —
   `GET /:subdir/:filename` and `GET /download/:subdir/:filename`. It never touches the
   `files` table. This was the biggest source of the false positives.
2. **`/api/upload`** (`modules/upload/index.ts`, 308 lines) is the real upload path and writes
   **`attachments`** (`:164` insert, `:246` select, `:299` delete), scoped by
   `taskId`/`projectId`/`workspaceId`.
3. **The `files` table** belongs to a separate document-management design —
   `files` + `file_versions` + `file_activity_log` + `file_shares` + `file_comments` — that
   was never wired to an upload path.

### The consequence: `/api/file-versions` is dead by construction

`version-service.ts` selects the file first and throws `NotFoundError("File")` when it is
missing (`:60`). Since **nothing inserts into `files`**, that lookup can never succeed, so
every versioning call 404s. `file_versions.file_id` is also `notNull().references(files.id)`
(`schema/files.ts:228`), so even bypassing the guard, an insert would fail the foreign key.

The feature fails *closed* with a plausible 404 rather than erroring visibly — which is
exactly why it survived. Same signature as the Backlog page (hardcoded empty arrays) and the
six backup stubs (success-faking): broken in a way that reads as "no data yet."

### Decisions this settles

- **There is no "which is the future" question.** `attachments` is the file system; it is the
  only one with a write path. Build the agency file story on it.
- **Delete the whole `files` subsystem**: `files`, `file_versions`, `file_activity_log`,
  `file_shares`, `file_comments`, `services/file-versioning/`, `modules/file-versions/`, and
  the `/api/file-versions` mount. This upgrades `file_versions` and `file_activity_log` from
  "live" (§B classified them as having consumers) to "live only within a dead cluster" — the
  same self-consuming pattern as `backlog_themes`.
- **Keep the static file server — DONE, renamed 2026-08-29.** `modules/files/` →
  `modules/static-files/` (`git mv`, history preserved); the Hono instance `files` →
  `staticFiles`; `index.ts:54` import and `index.ts:319` `filesRoute` → `staticFilesRoute`.
  **The public URL prefix `/api/files` is deliberately unchanged** — renaming it would break
  stored file links. A header comment on the module now states that it touches no table.
  `tsc --noEmit` and `biome check` both clean; runtime serving not yet re-verified.
  Do not delete this module along with the `files` table.
- **`file_shares` is not reusable** for the attachment-visibility work: it FKs to a table with
  no rows. Build a narrow `attachment_shares` against `attachments`, borrowing only
  `sharedWithUserId`, `sharedBy`, `sharedWithEmail`, and `createdAt`. Leave out the public
  `shareToken`, `passwordHash`, `expiresAt`, and the four-way canView/canDownload/canEdit/
  canDelete matrix — public unauthenticated token links are a materially larger security
  surface than "internal until deliberately shared," and this codebase has a history of IDORs.

### Method note

This is the second time in this inventory that a plain-symbol grep produced a wrong answer —
first the alias false-negatives (§B), now a common-word false-positive here. For any table
whose symbol is an ordinary English word (`files`, `tasks`, `teams`, `label`, `goals`), verify
with the Drizzle call shape, not the bare identifier:

```bash
grep -rnoE '\.(insert|update|delete|from|innerJoin|leftJoin)\(\s*SYMBOL\s*[,)]'
```
