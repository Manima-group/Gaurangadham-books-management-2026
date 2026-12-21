-- Temple sale ("At the temple"), 2026-12-21.
-- A person takes books from the Temple Store, sells them at the temple, gives the rest back and settles the money there.
-- Counted under the person and their Dham. Everything is OFF by default (app, Dham and person switches).
-- Additive only: run once in the Neon SQL Editor BEFORE deploying (the app reads these columns on every page).

ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "temple_sales_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "temple_same_day_settle" boolean DEFAULT true NOT NULL;
ALTER TABLE "dham" ADD COLUMN IF NOT EXISTS "temple_sales_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "can_temple_sale" boolean DEFAULT false NOT NULL;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "is_temple_store_sevak" boolean DEFAULT false NOT NULL;
ALTER TABLE "stock_movement" ADD COLUMN IF NOT EXISTS "temple_visit_id" integer;
CREATE INDEX IF NOT EXISTS "sm_temple_visit_idx" ON "stock_movement" ("temple_visit_id");

CREATE TABLE IF NOT EXISTS "temple_visit" (
  "id" serial PRIMARY KEY,
  "devotee_id" text NOT NULL,
  "dham_id" integer NOT NULL,
  "visit_date" date NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "cash_paise" integer DEFAULT 0 NOT NULL,
  "upi_paise" integer DEFAULT 0 NOT NULL,
  "upi_ref" text,
  "note" text,
  "settled_at" timestamp,
  "settled_by" text,
  "confirmed_at" timestamp,
  "confirmed_by" text,
  "created_by" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "tv_devotee_idx" ON "temple_visit" ("devotee_id", "status");
CREATE INDEX IF NOT EXISTS "tv_dham_date_idx" ON "temple_visit" ("dham_id", "visit_date");
CREATE INDEX IF NOT EXISTS "tv_status_idx" ON "temple_visit" ("status");

CREATE TABLE IF NOT EXISTS "temple_visit_line" (
  "id" serial PRIMARY KEY,
  "visit_id" integer NOT NULL,
  "book_id" integer NOT NULL,
  "taken_qty" integer NOT NULL,
  "returned_qty" integer DEFAULT 0 NOT NULL,
  "sold_qty" integer DEFAULT 0 NOT NULL,
  "price_paise" integer NOT NULL
);
CREATE INDEX IF NOT EXISTS "tvl_visit_idx" ON "temple_visit_line" ("visit_id");
