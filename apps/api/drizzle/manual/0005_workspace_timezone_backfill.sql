-- 0005_workspace_timezone_backfill.sql
--
-- Project 1: workspaces.timezone (D19) became the single source of truth for
-- which day logged time belongs to, when billing periods end and which year an
-- invoice number takes. Before it existed, the Workspace Settings page wrote a
-- timezone into the settings JSONB. Carry any such value across so a workspace
-- that already chose a zone does not silently fall back to UTC.
--
-- Only touches rows where the column is still the default 'UTC' and the JSON
-- value is a real zone (checked against pg_timezone_names), so it never
-- overwrites a zone chosen through the new control and never copies garbage.
-- A JSON value of "UTC" is a no-op by construction.
--
-- Idempotent: after one run no row still matches the WHERE clause.

UPDATE workspaces
SET timezone = settings->>'timezone'
WHERE timezone = 'UTC'
  AND settings->>'timezone' IS NOT NULL
  AND settings->>'timezone' <> 'UTC'
  AND EXISTS (
    SELECT 1 FROM pg_timezone_names n WHERE n.name = settings->>'timezone'
  );
