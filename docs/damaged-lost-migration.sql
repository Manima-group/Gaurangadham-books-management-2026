-- Damaged vs Lost + damaged copies in End of Drive returns — additive only. Safe to run more than once.
-- Run on Neon (production branch AND demo branch) BEFORE merging the PR. Old "damaged" records are not changed.

-- 1. Lost books: the devotee pays the book price (counted as money collected, like a sale)
CREATE TABLE IF NOT EXISTS lost_charge (
  id           serial PRIMARY KEY,
  devotee_id   text      NOT NULL,
  dham_id      integer,
  book_id      integer   NOT NULL,
  qty          integer   NOT NULL,
  amount_paise integer   NOT NULL,
  movement_id  integer,
  note         text,
  created_by   text      NOT NULL,
  created_at   timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lost_charge_devotee_idx ON lost_charge (devotee_id);
CREATE INDEX IF NOT EXISTS lost_charge_dham_idx ON lost_charge (dham_id);

-- 2. End of Drive: damaged copies sent back
ALTER TABLE dham_return_line ADD COLUMN IF NOT EXISTS qty_sent_damaged integer NOT NULL DEFAULT 0;

-- (stock_movement.kind is plain text: the new kinds 'lost' and 'damaged_return' need no change.)

-- Check (expect 2 rows: lost_charge 1, qty_sent_damaged 1)
SELECT 'lost_charge' AS t, count(*) FROM information_schema.tables WHERE table_name = 'lost_charge'
UNION ALL
SELECT 'qty_sent_damaged', count(*) FROM information_schema.columns WHERE table_name = 'dham_return_line' AND column_name = 'qty_sent_damaged';
