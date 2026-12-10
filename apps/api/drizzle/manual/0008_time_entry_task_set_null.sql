-- 0008_time_entry_task_set_null.sql
--
-- Deleting a task must not delete the billable time logged against it.
-- project_id is the billing link; task_id is only an optional refinement, so
-- the entry survives with task_id NULL (same project, stamped rates intact).
--
-- Idempotent: DROP CONSTRAINT IF EXISTS then re-add. The runner splits on
-- every semicolon, so no DO blocks.

ALTER TABLE time_entries
  DROP CONSTRAINT IF EXISTS time_entries_task_id_tasks_id_fk;

ALTER TABLE time_entries
  ADD CONSTRAINT time_entries_task_id_tasks_id_fk
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL;
