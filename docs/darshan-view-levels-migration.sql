-- Darshan Sevak view levels (Chakra / Sector / Devotee view) — PR feat/darshan-view-levels
-- Needs docs/darshan-sevak-migration.sql (access_until) too. Additive only. Safe to run twice.
-- Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.
-- Existing Darshan Sevaks keep the Chakra Sevak view (NULL = all Dhams).
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS access_until date;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS view_as text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS view_user_id text;

-- Check (must return 3 rows):
SELECT column_name FROM information_schema.columns
WHERE table_name = 'user' AND column_name IN ('access_until', 'view_as', 'view_user_id');
