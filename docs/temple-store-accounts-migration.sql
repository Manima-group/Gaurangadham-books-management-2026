-- Temple Store → Dhams, step 2 (returns confirmed by the Temple Store Sevak + Dham accounts), 2026-12-22.
-- Additive only: run once in the Neon SQL Editor BEFORE deploying (the Temple Store accounts page reads this table).

CREATE TABLE IF NOT EXISTS "temple_payment" (
  "id" serial PRIMARY KEY,
  "dham_id" integer NOT NULL,
  "pay_date" date NOT NULL,
  "cash_paise" integer DEFAULT 0 NOT NULL,
  "upi_paise" integer DEFAULT 0 NOT NULL,
  "upi_ref" text,
  "note" text,
  "received_by" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "tp_dham_idx" ON "temple_payment" ("dham_id");
