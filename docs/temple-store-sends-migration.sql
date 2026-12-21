-- Temple Store → Dhams, step 1 (sends + Sector Sevak acceptance), 2026-12-22.
-- The Temple Store Sevak records books sent to a Dham; they join the Dham's stock only when its Sector Sevak accepts.
-- Additive only: run once in the Neon SQL Editor BEFORE deploying (stock pages read stock_lot.temple_send_id).

ALTER TABLE "stock_lot" ADD COLUMN IF NOT EXISTS "temple_send_id" integer;

CREATE TABLE IF NOT EXISTS "temple_send" (
  "id" serial PRIMARY KEY,
  "dham_id" integer NOT NULL,
  "send_date" date NOT NULL,
  "place" text,
  "note" text,
  "price_basis" text DEFAULT 'marathon' NOT NULL,
  "status" text DEFAULT 'on_the_way' NOT NULL,
  "sent_by" text NOT NULL,
  "client_key" text,
  "received_by" text,
  "received_at" timestamp,
  "receive_note" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "ts_dham_idx" ON "temple_send" ("dham_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "ts_client_key_uq" ON "temple_send" ("sent_by", "client_key");

CREATE TABLE IF NOT EXISTS "temple_send_line" (
  "id" serial PRIMARY KEY,
  "send_id" integer NOT NULL,
  "book_id" integer NOT NULL,
  "qty_sent" integer NOT NULL,
  "price_paise" integer NOT NULL,
  "qty_received" integer DEFAULT 0 NOT NULL
);
CREATE INDEX IF NOT EXISTS "tsl_send_idx" ON "temple_send_line" ("send_id");
