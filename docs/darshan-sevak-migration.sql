-- Darshan Sevak (view-only role) — PR feat/darshan-sevak
-- Additive only. Safe to run twice. Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.
-- The role itself needs no change: user.role is plain text, the new value is 'viewer'.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS access_until date;

-- Check (must return 1 row):
SELECT column_name, data_type FROM information_schema.columns
WHERE table_name = 'user' AND column_name = 'access_until';
