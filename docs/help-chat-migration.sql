-- Help chat (Grantha Sahayak) — additive only. Safe to run more than once.
-- Run on Neon (production branch AND demo branch). The chat works before this is run;
-- only the Chakra Sevak's "Help insights" page stays empty until it is.

-- Totals-only log: no user id, so nobody can see who asked what.
CREATE TABLE IF NOT EXISTS help_log (
  id         serial PRIMARY KEY,
  role       text      NOT NULL,
  kind       text      NOT NULL,
  topic_id   text,
  words      text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS help_log_created_idx ON help_log (created_at);

-- Old rows are not needed for long: keep 90 days (the app also deletes older rows itself).
DELETE FROM help_log WHERE created_at < now() - interval '90 days';

-- Check (expect: 1)
SELECT count(*) AS help_log_table FROM information_schema.tables WHERE table_name = 'help_log';
