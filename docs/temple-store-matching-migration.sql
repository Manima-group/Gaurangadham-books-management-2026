-- Temple Store → Dhams, step 3 (match earlier Sector Sevak entries + tally), 2026-12-22.
-- Additive only: run once in the Neon SQL Editor BEFORE deploying (accepting a Temple Store send and the tally page use these).

ALTER TABLE "temple_send_line" ADD COLUMN IF NOT EXISTS "qty_matched" integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS "temple_send_match" (
  "id" serial PRIMARY KEY,
  "line_id" integer NOT NULL,
  "lot_id" integer NOT NULL,
  "qty" integer NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "tsm_line_idx" ON "temple_send_match" ("line_id");
CREATE INDEX IF NOT EXISTS "tsm_lot_idx" ON "temple_send_match" ("lot_id");
