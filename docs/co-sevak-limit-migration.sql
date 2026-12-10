-- Co-Sevak limit per Dham (PR #41: feat/co-sevak-edit)
-- Additive only. Safe to run twice. Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.
-- Default 1 = each Dham's Sector Sevak can make at most 1 Co-Sevak.
-- Chakra Sevak changes it per Dham on Sevaks & Devotees > Sector Sevaks.
ALTER TABLE dham ADD COLUMN IF NOT EXISTS max_co_sevaks integer NOT NULL DEFAULT 1;

-- Check (must return 1 row):
SELECT column_name, data_type, column_default FROM information_schema.columns
WHERE table_name = 'dham' AND column_name = 'max_co_sevaks';

-- Dhams that already have more Co-Sevaks than 1 (nobody is removed; their Sector Sevak just can't add more):
SELECT d.name AS dham, count(*) AS co_sevaks FROM "user" u JOIN dham d ON d.id = u.dham_id
WHERE u.role = 'manager' AND u.is_co_sevak GROUP BY d.name HAVING count(*) > 1;
