-- 0006_engagement_dates_as_date.sql
--
-- Project 1: an engagement's start and end are contract dates ("15 January"),
-- not instants. 0003 stored them as timestamptz, so 15 January became
-- 2026-01-15T00:00Z and rendered as 14 January for anyone west of UTC.
-- Store them as plain calendar dates instead.
--
-- Every value written so far was UTC midnight of the chosen day, so the
-- UTC calendar date is the date the user entered.
--
-- The session time zone is pinned to UTC for the conversion and reset after.
-- That makes a re-run a no-op: on a column that is already date, the
-- implicit date -> timestamptz cast happens at UTC midnight and converting
-- it back with AT TIME ZONE 'UTC' gives the same day. (A DO block with an
-- information_schema check cannot be used here: the runner splits files on
-- every semicolon, including those inside a dollar-quoted body.)
--
-- Idempotent: safe to re-run.

SET TIME ZONE 'UTC';

ALTER TABLE engagements
  ALTER COLUMN starts_on TYPE date USING (starts_on AT TIME ZONE 'UTC')::date;

ALTER TABLE engagements
  ALTER COLUMN ends_on TYPE date USING (ends_on AT TIME ZONE 'UTC')::date;

RESET TIME ZONE;
