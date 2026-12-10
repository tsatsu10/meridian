-- 0004_projects_engagement_id.sql
--
-- Project 1: attach a project to an engagement. Nullable permanently:
-- a project with no engagement is INTERNAL work (non-billable by
-- construction). ON DELETE SET NULL so a future hard delete of an
-- engagement can never take projects with it.
--
-- Idempotent: safe to re-run.

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS engagement_id text
  REFERENCES engagements(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_projects_engagement
  ON projects (engagement_id);
