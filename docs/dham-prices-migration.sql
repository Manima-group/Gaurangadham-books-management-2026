-- Dham's own book prices (run once in the Neon SQL Editor). Additive only: nothing existing changes.
-- Off for every Dham until the Chakra Sevak turns on "Dham can set its own book prices" in Dham Settings.

ALTER TABLE dham ADD COLUMN IF NOT EXISTS own_prices_allowed boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS dham_book_price (
  id serial PRIMARY KEY,
  dham_id integer NOT NULL,
  book_id integer NOT NULL,
  price_paise integer NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dham_book_price_uq ON dham_book_price (dham_id, book_id);

-- Official price kept on each sale line sold at a Dham price (null = sold at the official price).
ALTER TABLE daily_report_line ADD COLUMN IF NOT EXISTS official_price_paise integer;
