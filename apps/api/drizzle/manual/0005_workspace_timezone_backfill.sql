-- 0005_workspace_timezone_backfill.sql
--
-- Project 1: workspaces.timezone (D19) became the single source of truth for
-- which day logged time belongs to, when billing periods end and which year an
-- invoice number takes. Before it existed, the Workspace Settings page wrote a
-- timezone into the settings JSONB. Carry any such value across so a workspace
-- that already chose a zone does not silently fall back to UTC.
--
-- Only touches rows where the column is still the default 'UTC' and the JSON
-- value is a real, canonical zone: an Area/Location name (it contains a '/')
-- that exists in pg_timezone_names. So it never overwrites a zone chosen
-- through the new control, never copies garbage, and never copies a
-- slash-less abbreviation such as EST, which the settings screen cannot
-- show. A JSON value of "UTC" is a no-op by construction.
--
-- settings.timezone is deliberately left in the JSON: this file only adds.
--
-- Idempotent: after one run no row still matches the WHERE clause.

UPDATE workspaces
SET timezone = settings->>'timezone'
WHERE timezone = 'UTC'
  AND settings->>'timezone' IS NOT NULL
  AND settings->>'timezone' <> 'UTC'
  AND settings->>'timezone' LIKE '%/%'
  AND EXISTS (
    SELECT 1 FROM pg_timezone_names n WHERE n.name = settings->>'timezone'
  );
