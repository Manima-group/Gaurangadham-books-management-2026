-- End of Drive Returns — additive only. Safe to run more than once.
-- Run on Neon (production branch AND demo branch) BEFORE merging the PR.

CREATE TABLE IF NOT EXISTS dham_return (
  id           serial PRIMARY KEY,
  dham_id      integer   NOT NULL,
  target       text      NOT NULL,           -- 'central' | 'temple'
  status       text      NOT NULL,           -- 'on_the_way' | 'received' | 'partly_received' | 'recorded'
  reference    text,
  note         text,
  client_key   text,
  sent_by      text      NOT NULL,
  sent_at      timestamp NOT NULL DEFAULT now(),
  received_by  text,
  received_at  timestamp,
  receive_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS dr_client_key_uq ON dham_return (sent_by, client_key);
CREATE INDEX IF NOT EXISTS dr_dham_idx ON dham_return (dham_id, status);

CREATE TABLE IF NOT EXISTS dham_return_line (
  id           serial PRIMARY KEY,
  return_id    integer NOT NULL,
  book_id      integer NOT NULL,
  qty_sent     integer NOT NULL,
  qty_received integer NOT NULL DEFAULT 0,
  qty_short    integer NOT NULL DEFAULT 0,
  qty_damaged  integer NOT NULL DEFAULT 0
);

-- Check: both tables exist (expect 2 rows)
SELECT table_name FROM information_schema.tables WHERE table_name IN ('dham_return','dham_return_line');
