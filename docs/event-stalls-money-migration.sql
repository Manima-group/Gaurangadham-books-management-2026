-- Event Stalls, phase 3: money hand-over for an event stall day.
-- Additive only, safe to run more than once. Run in the Neon SQL Editor BEFORE deploying this change:
-- the money pages read this column, so they fail if it is missing.
-- Needs docs/event-stalls-migration.sql and docs/event-stalls-books-migration.sql to have been run first.

ALTER TABLE money_submission ADD COLUMN IF NOT EXISTS event_stall_day_id integer;
CREATE INDEX IF NOT EXISTS money_event_day_idx ON money_submission (event_stall_day_id);
