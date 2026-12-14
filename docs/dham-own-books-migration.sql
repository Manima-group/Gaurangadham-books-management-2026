-- Dham's own books (2026-12-13): a Dham can receive its own copies (e.g. last year's stock).
-- They count in every book total and sales count, but their money is never owed to the temple.
-- Additive only: run once in the Neon SQL Editor before deploying. Existing data is not changed.

-- stock_lot.source is plain text; the new value 'dham_own' needs no type change.
ALTER TABLE "stock_lot" ADD COLUMN IF NOT EXISTS "owner_dham_id" integer;
CREATE INDEX IF NOT EXISTS "lot_owner_dham_idx" ON "stock_lot" ("owner_dham_id") WHERE "source" = 'dham_own';
