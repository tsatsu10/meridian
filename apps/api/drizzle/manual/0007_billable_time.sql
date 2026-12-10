-- 0007_billable_time.sql
--
-- Purges seeded time, then makes time entries billable.
--
-- The purge is first and unavoidable: project_id becomes required and the
-- seeded rows (all from seeds/07-time-activity.ts) have no project.
-- Backfilling one that was never true would put invented data under every
-- figure this project produces. They are also in the old unit (undocumented
-- minutes) and would surface as unbilled billable value the moment
-- is_billable lands.
--
-- Money is integer minor units. Time is seconds.
--
-- Idempotent: safe to re-run. The runner splits on every semicolon, so no DO
-- blocks; guards are written as plain statements instead. The DELETE only
-- fires while the legacy user_email column still exists (that column is
-- dropped below), so a re-run can never delete real entries.

DELETE FROM time_entries
WHERE EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = current_schema()
    AND table_name = 'time_entries'
    AND column_name = 'user_email'
);

ALTER TABLE time_entries
  ADD COLUMN IF NOT EXISTS project_id  text REFERENCES projects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS user_id     text REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS is_billable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bill_rate   integer,
  ADD COLUMN IF NOT EXISTS cost_rate   integer,
  ADD COLUMN IF NOT EXISTS invoice_id  text,
  ADD COLUMN IF NOT EXISTS billed_at   timestamptz,
  ADD COLUMN IF NOT EXISTS source      text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duration_seconds integer NOT NULL DEFAULT 0;

-- duration -> duration_seconds is a rename in effect: the table is empty
-- here, so adding the new column and dropping the old one loses nothing, and
-- unlike RENAME COLUMN it is safe to re-run. Every call site must break
-- rather than silently change meaning from minutes to seconds.
ALTER TABLE time_entries DROP COLUMN IF EXISTS duration;

-- user_id is the only identity on a money row; the email FK is retired.
ALTER TABLE time_entries DROP COLUMN IF EXISTS user_email;

ALTER TABLE time_entries ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE time_entries ALTER COLUMN user_id    SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_time_entries_project    ON time_entries (project_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_user_start ON time_entries (user_id, start_time);
CREATE INDEX IF NOT EXISTS idx_time_entries_unbilled   ON time_entries (project_id, is_billable, invoice_id);

-- is_active was nullable. A partial index WHERE is_active excludes NULL as
-- well as false, so a null flag would escape the one-timer rule below. Make
-- it NOT NULL first.
UPDATE time_entries SET is_active = false WHERE is_active IS NULL;
ALTER TABLE time_entries ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE time_entries ALTER COLUMN is_active SET NOT NULL;

-- Approval state exists from the start even though the workflow is Project 5:
-- approved time must be able to freeze before anything bills against it.
ALTER TABLE time_entries
  ADD COLUMN IF NOT EXISTS approval_state text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS locked_at      timestamptz;

-- One running timer per person, as the database's rule.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_running_timer
  ON time_entries (user_id) WHERE is_active;

-- Per-workspace threshold (seconds) past which a stopped timer needs review.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS plausible_day_seconds integer NOT NULL DEFAULT 36000;

CREATE TABLE IF NOT EXISTS rate_cards (
  id            text PRIMARY KEY,
  workspace_id  text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- Nullable scope columns let one table serve the whole ladder:
  -- engagement+person, engagement+role, engagement, person, workspace.
  engagement_id text REFERENCES engagements(id) ON DELETE CASCADE,
  user_id       text REFERENCES users(id) ON DELETE CASCADE,
  role          text,
  bill_rate     integer,
  cost_rate     integer,
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_cards_lookup
  ON rate_cards (workspace_id, engagement_id, user_id);
