-- Event Stalls, phase 2: books and selling at a stall (run once in the Neon SQL Editor, BEFORE deploying).
-- Additive only: nothing existing changes. Safe to run twice. Needs docs/event-stalls-migration.sql (phase 1) first.

-- One stall on one day. Books given to it stay with their holder in the ledger but are kept aside until the day is closed.
CREATE TABLE IF NOT EXISTS event_stall_day (
  id serial PRIMARY KEY,
  stall_id integer NOT NULL,
  event_id integer NOT NULL,
  dham_id integer NOT NULL,
  day date NOT NULL,
  status text NOT NULL DEFAULT 'open',          -- open | closed
  in_charge_id text,                             -- who was in-charge when the day was closed
  opened_by text NOT NULL,
  opened_at timestamp NOT NULL DEFAULT now(),
  closed_by text,
  closed_at timestamp,
  note text
);
CREATE INDEX IF NOT EXISTS event_day_stall_idx ON event_stall_day (stall_id, day);
-- At most one open day per stall.
CREATE UNIQUE INDEX IF NOT EXISTS event_day_one_open ON event_stall_day (stall_id) WHERE status = 'open';

-- Books put on a stall day: from the Dham shelf (holder dham:<id>) or a devotee's own books (holder devotee:<userId>).
CREATE TABLE IF NOT EXISTS event_stall_issue (
  id serial PRIMARY KEY,
  day_id integer NOT NULL,
  stall_id integer NOT NULL,
  holder text NOT NULL,
  book_id integer NOT NULL,
  qty integer NOT NULL,
  added_by text NOT NULL,
  client_key text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_issue_day_idx ON event_stall_issue (day_id);
CREATE INDEX IF NOT EXISTS event_issue_holder_idx ON event_stall_issue (holder);
CREATE UNIQUE INDEX IF NOT EXISTS event_issue_key_uq ON event_stall_issue (day_id, client_key);

-- Quick Sell at a stall day. An undo is another row with negative amounts (reversal_of); nothing is deleted.
CREATE TABLE IF NOT EXISTS event_stall_sale (
  id serial PRIMARY KEY,
  day_id integer NOT NULL,
  stall_id integer NOT NULL,
  client_key text NOT NULL,
  operator_id text NOT NULL,
  recipient_id text NOT NULL,
  mode text NOT NULL,                            -- cash | upi | split
  total_paise integer NOT NULL,
  cash_paise integer NOT NULL DEFAULT 0,
  upi_paise integer NOT NULL DEFAULT 0,
  reversal_of integer,
  reversed_by integer,
  note text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS event_sale_key_uq ON event_stall_sale (day_id, client_key);
CREATE INDEX IF NOT EXISTS event_sale_recipient_idx ON event_stall_sale (recipient_id);

CREATE TABLE IF NOT EXISTS event_stall_sale_line (
  id serial PRIMARY KEY,
  sale_id integer NOT NULL,
  day_id integer NOT NULL,
  book_id integer NOT NULL,
  qty integer NOT NULL,                          -- negative on an undo
  price_paise integer NOT NULL,
  official_price_paise integer NOT NULL,
  amount_paise integer NOT NULL
);
CREATE INDEX IF NOT EXISTS event_sale_line_day_idx ON event_stall_sale_line (day_id, book_id);

-- Day-end result per holder and book: given, sold, back on their shelf / in their hands, missing.
CREATE TABLE IF NOT EXISTS event_stall_close_line (
  id serial PRIMARY KEY,
  day_id integer NOT NULL,
  holder text NOT NULL,
  book_id integer NOT NULL,
  given integer NOT NULL,
  sold integer NOT NULL,
  back integer NOT NULL,
  missing integer NOT NULL
);
CREATE INDEX IF NOT EXISTS event_close_day_idx ON event_stall_close_line (day_id);

-- A devotee who brought own books confirms they got them back (or says something is wrong).
CREATE TABLE IF NOT EXISTS event_stall_ack (
  id serial PRIMARY KEY,
  day_id integer NOT NULL,
  user_id text NOT NULL,
  status text NOT NULL,                          -- ok | problem
  note text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS event_ack_uq ON event_stall_ack (day_id, user_id);

-- Ledger rows posted when a stall day is closed (sold / missing copies).
ALTER TABLE stock_movement ADD COLUMN IF NOT EXISTS event_stall_day_id integer;
CREATE INDEX IF NOT EXISTS sm_event_day_idx ON stock_movement (event_stall_day_id);

-- Helpers who are not registered in the app (name + optional mobile) on a stall team. They can't log in,
-- so they can't sell, hold stall money or be in-charge. Removing keeps the row (removed_at) as history.
CREATE TABLE IF NOT EXISTS event_stall_guest (
  id serial PRIMARY KEY,
  event_id integer NOT NULL,
  stall_id integer NOT NULL,
  name text NOT NULL,
  phone text,
  added_by text NOT NULL,
  added_at timestamp NOT NULL DEFAULT now(),
  removed_at timestamp,
  removed_by text
);
CREATE INDEX IF NOT EXISTS event_guest_event_idx ON event_stall_guest (event_id);
